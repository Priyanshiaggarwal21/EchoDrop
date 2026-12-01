import {createCollaborationStore} from './collaboration-store.mjs';
import {createSecureContentStore} from './secure-content-store.mjs';
import {guardianSourceRevision} from './guardian-authority.mjs';
import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import https from 'node:https';
import {webcrypto,randomUUID} from 'node:crypto';
import {createBrowserEnrollment} from './browser-enrollment.mjs';
import {createEnrollmentHTTPS,validateEnrollmentTLS} from './browser-enrollment-https.mjs';
import {createTestCredentials} from './test-credentials.mjs';
const {certificate,key}=await createTestCredentials('127.0.0.1',[{type:7,ip:'127.0.0.1'}]);
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-browser-'));const reserved=net.createServer();await new Promise(r=>reserved.listen(0,'127.0.0.1',r));const port=reserved.address().port;await new Promise(r=>reserved.close(r));const origin='https://127.0.0.1:'+port,projectId=randomUUID();let clock=Date.now(),authorized=true;const sealed=new Map(),protection={seal(text){const id=randomUUID();sealed.set(id,text);return id;},open(id){if(!sealed.has(id))throw Error();return sealed.get(id);}};const file=path.join(root,'enrollment.json');const options={protection,origin:()=>origin,authorize:async id=>{if(!authorized||id!==projectId)throw Error('denied');return 'a'.repeat(64);},now:()=>clock};const otherId=randomUUID(),projects=async()=>({projects:[{id:projectId,name:'Selected project'},{id:otherId,name:'Other project'}]});const store=createCollaborationStore(path.join(root,'collaboration.json'),projects,undefined,protection);await store.snapshot(projectId);await store.snapshot(otherId);const content=createSecureContentStore(path.join(root,'content'),store);options.authorize=id=>store.withGuardianAuthority(null,id,undefined,async a=>{if(!a.canPlan)throw Error('denied');return guardianSourceRevision(a);});options.membership=(id,d,a)=>store.browserMembership(id,d,a);options.access=(id,d,action='access')=>store.browserMembership(id,d,action);options.content=content.handle;options.projectLabel=async()=> 'Selected project';const enrollment=createBrowserEnrollment(file,options);const config={origin,certificate,key};const server=createEnrollmentHTTPS(config,enrollment);await server.start();t.after(async()=>{await server.stop();assert.equal(path.dirname(root),os.tmpdir());assert(path.basename(root).startsWith('echodrop-browser-'));await fs.rm(root,{recursive:true,force:true});});const post=(route,body,overrides={})=>new Promise((resolve,reject)=>{const request=https.request(origin+route,{method:'POST',agent:false,ca:certificate,headers:{Origin:origin,'Content-Type':'application/json'},...overrides},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>{try{const result=JSON.parse(text);res.statusCode===200?resolve(result):reject(Error(result.error));}catch(e){reject(e);}});});request.on('error',reject);request.end(JSON.stringify(body));});return{root,file,options,enrollment,server,config,origin,projectId,post,store,content,otherId,advance:ms=>clock+=ms,revokeAuthority:()=>authorized=false};}
async function identity(){const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);const publicKey=await webcrypto.subtle.exportKey('jwk',keys.publicKey);return{keys,publicKey};}
async function proof(f,device,operation,payload={}){const c=await f.post('/challenge',{operation,publicKey:device.publicKey,payload});const signature=await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},device.keys.privateKey,new TextEncoder().encode(c.message));return{id:c.id,signature:Buffer.from(signature).toString('base64url')};}
const act=async(f,d,o,p)=>{try{return await f.post('/prove',await proof(f,d,o,p));}catch(error){throw Error(`${o}/${p?.action??''}: ${error.message}`,{cause:error});}};

async function claim(f,d){const invite=await f.enrollment.local(f.projectId,'invite');return act(f,d,'claim',{invitation:new URLSearchParams(new URL(invite.url).hash.slice(1)).get('invite'),name:'Browser recipient'});}
async function approve(f,d,p){await f.enrollment.local(f.projectId,'approve',{fingerprint:p.fingerprint,verifiedFingerprint:p.fingerprint});return act(f,d,'complete');}
const query=(f,d,q)=>act(f,d,'content',{version:1,projectId:f.projectId,...q});
const digest=b=>createHash('sha256').update(b).digest('hex');
test('real HTTPS enrollment creates only selected membership; shared upload/download, retained resume and revoke',async t=>{
 const f=await fixture(t),d=await identity(),p=await claim(f,d);
 assert.equal(p.projectId,f.projectId);assert.equal(p.projectName,'Selected project');
 await assert.rejects(query(f,d,{action:'content-info'}));
 await assert.rejects(f.enrollment.local(f.otherId,'approve',{fingerprint:p.fingerprint,verifiedFingerprint:p.fingerprint}));
 await approve(f,d,p);
 const info=await query(f,d,{action:'content-info'}),host=info.recipients.find(r=>r.displayName==='Host administrator');
 assert((await f.store.snapshot(f.projectId)).members.some(m=>m.principalId===info.principalId&&m.role==='member'));
 assert(!(await f.store.snapshot(f.otherId)).members.some(m=>m.principalId===info.principalId));
 await assert.rejects(query(f,d,{action:'content-list',projectId:f.otherId}));
 await assert.rejects(query(f,d,{action:'content-list',contextId:randomUUID()}));
 const bytes=Buffer.alloc(1048576+97,73),id=randomUUID(),meta={action:'content-create',id,name:'same.bin',size:bytes.length,sha256:digest(bytes),recipientId:host.id};
 await query(f,d,meta);await query(f,d,{action:'content-chunk',id,index:0,data:bytes.subarray(0,1048576).toString('base64')});
 await f.server.stop();const restored=createBrowserEnrollment(f.file,f.options),server=createEnrollmentHTTPS(f.config,restored);await server.start();t.after(()=>server.stop());
 await act(f,d,'reconnect');assert.equal((await query(f,d,meta)).retainedBytes,1048576);
 await query(f,d,{action:'content-chunk',id,index:1,data:bytes.subarray(1048576).toString('base64')});assert.equal((await query(f,d,{action:'content-complete',id})).state,'completed');
 const local=q=>f.content.handle(null,{version:1,projectId:f.projectId,...q});
 const received=Buffer.concat(await Promise.all([0,1].map(async index=>Buffer.from((await local({action:'content-read',id,index})).data,'base64'))));assert.equal(digest(received),digest(bytes));
 const down=randomUUID();await local({...meta,id:down,recipientId:info.principalId});for(const index of [0,1])await local({action:'content-chunk',id:down,index,data:bytes.subarray(index*1048576,(index+1)*1048576).toString('base64')});await local({action:'content-complete',id:down});
 const output=Buffer.concat(await Promise.all([0,1].map(async index=>Buffer.from((await query(f,d,{action:'content-read',id:down,index})).data,'base64'))));assert.equal(digest(output),digest(bytes));
 await query(f,d,{action:'content-receipt',id:down,delivery:'Delivered',sha256:digest(bytes)});
 assert.equal((await local({action:'content-list'})).filter(r=>r.name==='same.bin').length,2);
 const inFlight=await proof(f,d,'content',{version:1,projectId:f.projectId,action:'content-read',id:down,index:0});
 await restored.local(f.projectId,'revoke',{fingerprint:p.fingerprint});
 await assert.rejects(f.post('/prove',inFlight));await assert.rejects(query(f,d,{action:'content-read',id:down,index:0}));await assert.rejects(query(f,d,meta));await assert.rejects(act(f,d,'reconnect'));
 assert(!(await local({action:'content-info'})).recipients.some(r=>r.id===info.principalId));
});
test('stale approval, rejection, expired grant and removed membership fail closed',async t=>{
 const f=await fixture(t),a=await identity(),p=await claim(f,a);
 await f.enrollment.local(f.projectId,'approve',{fingerprint:p.fingerprint,verifiedFingerprint:p.fingerprint});
 const approvalRevision=await f.options.authorize(f.projectId);
 await f.store.execute(f.projectId,{action:'add-project-member',displayName:'Changed roster',role:'member'});
 await assert.rejects(f.store.browserMembership(f.projectId,{...p,approvalRevision},'accept'),/stale/);
 await assert.rejects(act(f,a,'complete'));
 await approve(f,a,p);
 const info=await query(f,a,{action:'content-info'});
 await f.store.execute(f.projectId,{action:'change-project-member',principalId:info.principalId,remove:true});
 await assert.rejects(query(f,a,{action:'content-list'}));await assert.rejects(act(f,a,'reconnect'));
 const b=await identity(),pending=await claim(f,b);await f.enrollment.local(f.projectId,'deny',{fingerprint:pending.fingerprint});await assert.rejects(act(f,b,'complete'));await assert.rejects(query(f,b,{action:'content-info'}));
 const c=await identity(),pc=await claim(f,c);await approve(f,c,pc);const at=Date.now();t.mock.method(Date,'now',()=>at+86400001);await assert.rejects(query(f,c,{action:'content-info'}));await assert.rejects(act(f,c,'reconnect'));
});
test('browser cancellation, recipient rejection and final corruption rejection use existing content engine',async t=>{
 const f=await fixture(t),d=await identity(),p=await claim(f,d);await approve(f,d,p);const info=await query(f,d,{action:'content-info'}),host=info.recipients[0];
 const id=randomUUID(),meta={action:'content-create',id,name:'check.txt',size:3,sha256:digest(Buffer.from('yes')),recipientId:host.id};await query(f,d,meta);await query(f,d,{action:'content-chunk',id,index:0,data:Buffer.from('bad').toString('base64')});await assert.rejects(query(f,d,{action:'content-complete',id}));await query(f,d,{action:'content-cancel',id});await assert.rejects(query(f,d,meta));
 const next=randomUUID(),local=q=>f.content.handle(null,{version:1,projectId:f.projectId,...q});await local({...meta,id:next,recipientId:info.principalId});await query(f,d,{action:'content-reject',id:next});await assert.rejects(local({action:'content-chunk',id:next,index:0,data:Buffer.from('yes').toString('base64')}));
});

test('signed sign-out revokes only the signing browser and survives host restart',async t=>{
 const f=await fixture(t),a=await identity(),b=await identity();
 await approve(f,a,await claim(f,a));await approve(f,b,await claim(f,b));
 const info=await query(f,a,{action:'content-info'}),bInfo=await query(f,b,{action:'content-info'});
 const inFlight=await proof(f,a,'content',{version:1,projectId:f.projectId,action:'content-list'});
 const result=await act(f,a,'sign-out');assert.equal(result.status,'revoked');
 await assert.rejects(f.post('/prove',inFlight));await assert.rejects(act(f,a,'reconnect'));await assert.rejects(query(f,a,{action:'content-info'}));
 assert.equal((await query(f,b,{action:'content-info'})).principalId,bInfo.principalId);
 assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===info.principalId)?.status,'removed');
 await f.server.stop();const restored=createBrowserEnrollment(f.file,f.options),server=createEnrollmentHTTPS(f.config,restored);await server.start();t.after(()=>server.stop());
 assert.equal((await act(f,a,'status')).status,'revoked');assert.equal((await act(f,a,'sign-out')).status,'revoked');
 await assert.rejects(act(f,a,'reconnect'));await assert.rejects(claim(f,a));
 assert.equal((await act(f,b,'reconnect')).status,'accepted');
});

test('signed resume recovers pending, active, expired and revoked identities without extending permissions',async t=>{
 const f=await fixture(t), device=await identity();
 const state=async()=> (await act(f,device,'resume')).status;
 assert.equal(await state(),'new');
 const first=await claim(f,device);
 assert.equal(await state(),'pending');
 f.advance(300001);
 assert.equal(await state(),'expired');
 const pending=await claim(f,device);
 assert.equal(pending.fingerprint,first.fingerprint);
 await f.enrollment.local(f.projectId,'approve',{fingerprint:pending.fingerprint,verifiedFingerprint:pending.fingerprint});
 const beforeCommit=await fs.readFile(f.file);
 await act(f,device,'complete');
 await fs.writeFile(f.file,beforeCommit); // Crash between the two durable writes.

 assert.equal(await state(),'accepted');
 const original=await query(f,device,{action:'content-info'});
 const signed=await proof(f,device,'resume');
 await f.post('/prove',signed);
 await assert.rejects(f.post('/prove',signed));
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 t.mock.timers.tick(86400001);
 assert.equal(await state(),'expired');
 await assert.rejects(query(f,device,{action:'content-info'}));
 const fresh=await claim(f,device);
 assert.equal(await state(),'pending');
 await assert.rejects(act(f,device,'complete'));
 await approve(f,device,fresh);
 assert.equal(await state(),'accepted');
 assert.equal((await query(f,device,{action:'content-info'})).principalId,original.principalId);
 await f.enrollment.local(f.projectId,'revoke',{fingerprint:fresh.fingerprint});
 assert.equal(await state(),'revoked');
 await assert.rejects(claim(f,device));
});

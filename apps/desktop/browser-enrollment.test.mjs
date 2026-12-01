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
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-browser-'));const reserved=net.createServer();await new Promise(r=>reserved.listen(0,'127.0.0.1',r));const port=reserved.address().port;await new Promise(r=>reserved.close(r));const origin='https://127.0.0.1:'+port,projectId=randomUUID();let clock=Date.now(),authorized=true;const sealed=new Map(),protection={seal(text){const id=randomUUID();sealed.set(id,text);return id;},open(id){if(!sealed.has(id))throw Error();return sealed.get(id);}};const file=path.join(root,'enrollment.json');const options={protection,origin:()=>origin,authorize:async id=>{if(!authorized||id!==projectId)throw Error('denied');return 'a'.repeat(64);},now:()=>clock};const enrollment=createBrowserEnrollment(file,options);const config={origin,certificate,key};const server=createEnrollmentHTTPS(config,enrollment);await server.start();t.after(async()=>{await server.stop();assert.equal(path.dirname(root),os.tmpdir());assert(path.basename(root).startsWith('echodrop-browser-'));await fs.rm(root,{recursive:true,force:true});});const post=(route,body,overrides={})=>new Promise((resolve,reject)=>{const request=https.request(origin+route,{method:'POST',agent:false,ca:certificate,headers:{Origin:origin,'Content-Type':'application/json'},...overrides},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>{try{const result=JSON.parse(text);res.statusCode===200?resolve(result):reject(Error(result.error));}catch(e){reject(e);}});});request.on('error',reject);request.end(JSON.stringify(body));});return{root,file,options,enrollment,server,config,origin,projectId,post,advance:ms=>clock+=ms,revokeAuthority:()=>authorized=false};}
async function identity(){const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);const publicKey=await webcrypto.subtle.exportKey('jwk',keys.publicKey);return{keys,publicKey};}
async function proof(f,device,operation,payload={}){const c=await f.post('/challenge',{operation,publicKey:device.publicKey,payload});const signature=await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},device.keys.privateKey,new TextEncoder().encode(c.message));return{id:c.id,signature:Buffer.from(signature).toString('base64url')};}
const act=async(f,d,o,p)=>f.post('/prove',await proof(f,d,o,p));
test('new unknown browser key enrolls over verified HTTPS, requires both approvals, restores and revokes',async t=>{const f=await fixture(t),device=await identity();assert.equal(device.keys.privateKey.extractable,false);await assert.rejects(act(f,device,'reconnect'));const invite=await f.enrollment.local(f.projectId,'invite');const invitation=new URLSearchParams(new URL(invite.url).hash.slice(1)).get('invite');const pending=await act(f,device,'claim',{invitation,name:'New Android browser'});assert.equal(pending.status,'pending');await assert.rejects(act(f,device,'complete'));await assert.rejects(f.enrollment.local(f.projectId,'approve',{fingerprint:pending.fingerprint,verifiedFingerprint:'wrong'}));await f.enrollment.local(f.projectId,'approve',{fingerprint:pending.fingerprint,verifiedFingerprint:pending.fingerprint});assert.equal((await act(f,device,'complete')).status,'accepted');assert((await act(f,device,'reconnect')).lastSeen);const restored=createBrowserEnrollment(f.file,f.options);assert.equal((await restored.local(f.projectId,'list'))[0].status,'accepted');await f.server.stop();const restarted=createEnrollmentHTTPS(f.config,restored);await restarted.start();try{assert.equal((await act(f,device,'reconnect')).status,'accepted');await restored.local(f.projectId,'revoke',{fingerprint:pending.fingerprint});await assert.rejects(act(f,device,'reconnect'));assert.equal((await act(f,device,'status')).status,'revoked');}finally{await restarted.stop();}assert(!(await fs.readFile(f.file,'utf8')).includes('New Android browser'));});
test('invitation replay, unauthorized enrollment, forged proof and challenge replay are rejected',async t=>{const f=await fixture(t),a=await identity(),b=await identity();await assert.rejects(act(f,a,'claim',{invitation:'x'.repeat(43),name:'Unauthorized'}));const invite=await f.enrollment.local(f.projectId,'invite'),invitation=new URLSearchParams(new URL(invite.url).hash.slice(1)).get('invite');const request=await proof(f,a,'claim',{invitation,name:'A'});await f.post('/prove',request);await assert.rejects(f.post('/prove',request));await assert.rejects(act(f,b,'claim',{invitation,name:'B'}));const forged=await proof(f,a,'status');forged.signature=Buffer.alloc(64).toString('base64url');await assert.rejects(f.post('/prove',forged));});
test('expiry, denial, challenge expiry and project permission removal fail closed',async t=>{const f=await fixture(t),d=await identity();let invite=await f.enrollment.local(f.projectId,'invite');f.advance(300001);await assert.rejects(act(f,d,'claim',{invitation:new URLSearchParams(new URL(invite.url).hash.slice(1)).get('invite'),name:'Late'}));invite=await f.enrollment.local(f.projectId,'invite');const pending=await act(f,d,'claim',{invitation:new URLSearchParams(new URL(invite.url).hash.slice(1)).get('invite'),name:'Pending'});await f.enrollment.local(f.projectId,'deny',{fingerprint:pending.fingerprint});await assert.rejects(act(f,d,'complete'));const p=await proof(f,d,'status');f.advance(60001);await assert.rejects(f.post('/prove',p));f.revokeAuthority();await assert.rejects(act(f,d,'status'));});
test('normal certificate validation, same-origin protection and malformed public keys are enforced',async t=>{const f=await fixture(t),d=await identity();await assert.rejects(f.post('/challenge',{operation:'status',publicKey:d.publicKey,payload:{}},{ca:undefined}));await assert.rejects(f.post('/challenge',{operation:'status',publicKey:d.publicKey,payload:{}},{headers:{Origin:'https://attacker.invalid','Content-Type':'application/json'}}));await assert.rejects(f.post('/challenge',{operation:'status',publicKey:{...d.publicKey,d:'private'},payload:{}}));assert.throws(()=>validateEnrollmentTLS({...f.config,origin:'https://wrong.invalid:8443'}));});
test('corruption is preserved and blocks enrollment rather than resetting trust',async t=>{const f=await fixture(t);await f.enrollment.local(f.projectId,'invite');await fs.writeFile(f.file,'corrupt');await assert.rejects(f.enrollment.local(f.projectId,'list'),/corrupt/);assert.equal(await fs.readFile(f.file,'utf8'),'corrupt');});

test('HTTPS ChirpPair codec to authenticated enrollment retains host binding, approval, expiry and revocation',async t=>{
 const {encodeInvitation,decodeInvitation}=await import('./https-chirp.mjs');const vm=await import('node:vm');
 const f=await fixture(t),d=await identity(),other=await identity();
 const get=route=>new Promise((resolve,reject)=>{https.get(f.origin+route,{ca:certificate},res=>{let text='';res.on('data',b=>text+=b);res.on('end',()=>resolve({text,headers:res.headers,status:res.statusCode}));}).on('error',reject);});
 const page=await get('/join');assert.match(page.headers['permissions-policy'],/microphone=\(self\)/);assert(!page.headers['content-security-policy'].includes('unsafe-eval'));assert.match(page.text,/chirp-listen/);
 const scripts={};for(const route of ['/onboarding/bootstrap.js','/onboarding/ggwave.js','/onboarding/acoustic-worker.js']){const asset=await get(route);assert.equal(asset.status,200);scripts[route]=asset.text;}
 const output=[],context=vm.createContext({URL,TextEncoder,TextDecoder,ArrayBuffer,Uint8Array,Int8Array,Float32Array,atob,setTimeout,clearTimeout,console:{log(){},error(){}},location:{href:f.origin+'/onboarding/acoustic-worker.js'},postMessage:value=>output.push(value)});
 context.self=context;context.importScripts=(...urls)=>{for(const url of urls)vm.runInContext(scripts[url],context);};vm.runInContext(scripts['/onboarding/acoustic-worker.js'],context);
 let id=0;async function call(type,values={}){await context.onmessage({data:{id:++id,type,...values}});const result=output.pop();assert(result);assert(!result.error,result.error);return result;}
 const invite=await f.enrollment.local(f.projectId,'invite'),token=new URL(invite.url).hash.slice(8),payload=await encodeInvitation(f.origin,token);
 assert(payload.length<=140);await assert.rejects(decodeInvitation('https://another.invalid',payload));
 for(const mode of ['near-ultrasonic','audible']){await call('init',{rate:48000});const encoded=await call('encode',{payload,mode});await call('init',{rate:48000});let decoded='';for(let offset=0;offset<encoded.waveform.byteLength;offset+=4096){const response=await call('decode',{samples:encoded.waveform.slice(offset,offset+4096)});if(response.payload)decoded=response.payload;}assert.equal(await decodeInvitation(f.origin,decoded),token);}
 const pending=await act(f,d,'claim',{invitation:await decodeInvitation(f.origin,payload),name:'Chirp browser'});assert.equal(pending.status,'pending');
 await assert.rejects(act(f,d,'complete'));await assert.rejects(act(f,other,'claim',{invitation:token,name:'Replay'}));
 await assert.rejects(f.enrollment.local(randomUUID(),'approve',{fingerprint:pending.fingerprint,verifiedFingerprint:pending.fingerprint}));
 await f.enrollment.local(f.projectId,'approve',{fingerprint:pending.fingerprint,verifiedFingerprint:pending.fingerprint});assert.equal((await act(f,d,'complete')).status,'accepted');
 await f.enrollment.local(f.projectId,'revoke',{fingerprint:pending.fingerprint});await assert.rejects(act(f,d,'reconnect'));
 const expired=await f.enrollment.local(f.projectId,'invite');f.advance(300001);await assert.rejects(act(f,other,'claim',{invitation:await decodeInvitation(f.origin,await encodeInvitation(f.origin,new URL(expired.url).hash.slice(8))),name:'Expired'}));
});
test('live session discovery and grants require enrolled identity and fresh signed proof',async t=>{
 const f=await fixture(t),d=await identity();let issued=0;
 const live=async(project,actor,action)=>{assert.equal(project,f.projectId);assert.match(actor,/^browser:[a-f0-9]{64}$/);issued++;return action==='live-status'?{running:true}:{url:'https://preview.example.test/_echo_open/'+ 'a'.repeat(43)};};
 const enrolled=createBrowserEnrollment(f.file,{...f.options,live});
 const actLocal=async(operation,payload={})=>{
  const c=await enrolled.challenge({operation,publicKey:d.publicKey,payload});
  const signature=await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},d.keys.privateKey,new TextEncoder().encode(c.message));
  return enrolled.prove({id:c.id,signature:Buffer.from(signature).toString('base64url')});
 };
 await assert.rejects(actLocal('live'));assert.equal(issued,0);
 const invite=await enrolled.local(f.projectId,'invite');
 const pending=await actLocal('claim',{invitation:new URL(invite.url).hash.slice(8),name:'Live viewer'});
 await assert.rejects(actLocal('live-status'));assert.equal(issued,0);
 await enrolled.local(f.projectId,'approve',{fingerprint:pending.fingerprint,verifiedFingerprint:pending.fingerprint});
 await actLocal('complete');assert.deepEqual(await actLocal('live-status'),{running:true});
 assert.match((await actLocal('live')).url,/^https:\/\/preview/);
 await enrolled.local(f.projectId,'revoke',{fingerprint:pending.fingerprint});
 await assert.rejects(actLocal('live'));assert.equal(issued,2);
});

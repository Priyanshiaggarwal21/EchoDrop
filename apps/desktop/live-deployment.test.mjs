import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {once} from 'node:events';
import {randomBytes,randomUUID,createCipheriv,createDecipheriv} from 'node:crypto';
import {createRequire} from 'node:module';
import {startFixture} from './live-vite-fixture.mjs';
import {createProjectRegistry} from './project-registry.mjs';
import {createCollaborationStore} from './collaboration-store.mjs';
import {createTestCredentials} from './test-credentials.mjs';
const {createBrowserEnrollmentController}=createRequire(import.meta.url)('./browser-enrollment-ipc.cjs');
async function port(){const s=net.createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}
test('saved encrypted deployment enables one action sharing after restart with real registry authorization',{timeout:30000},async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'echo-live-deployment-')),root=await fs.realpath(directory),folder=path.join(root,'project');
 await fs.mkdir(folder);await fs.mkdir(path.join(folder,'public'));await fs.writeFile(path.join(folder,'index.html'),'<p>Controller fixture</p>');
 // OS safeStorage is a test boundary; real AES-GCM exercises encrypted persistence.
 const secret=randomBytes(32),safeStorage={isEncryptionAvailable:()=>true,encryptString(s){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret,iv);const bytes=Buffer.concat([cipher.update(s,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),bytes]);},decryptString(b){const d=createDecipheriv('aes-256-gcm',secret,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString();}};
 const protection={seal:s=>safeStorage.encryptString(s).toString('base64'),open:s=>safeStorage.decryptString(Buffer.from(s,'base64'))};
 const registry=createProjectRegistry(path.join(root,'projects.json')),project=await registry.create({name:'Live project',type:'Personal Project',origin:'new',description:''},folder);
 const members=createCollaborationStore(path.join(root,'members.json'),()=>registry.list(),undefined,protection);await members.snapshot(project.id);
 const cert=await createTestCredentials('localhost',[{type:2,value:'localhost'},{type:7,ip:'127.0.0.1'}]);
 await fs.writeFile(path.join(root,'cert.pem'),cert.certificate);await fs.writeFile(path.join(root,'key.pem'),cert.key);
 const options={getStore:async()=>members,directory:()=>path.join(root,'secure'),safeStorage,parent:()=>null,dialog:{showOpenDialog:async(_p,q)=>({canceled:false,filePaths:[path.join(root,q.title.includes('certificate')?'cert.pem':'key.pem')]})},contentStore:async()=>{},getProjects:()=>registry.list()};
 const delayedProofs=new Set();let rejectProof=false;
 let controller=createBrowserEnrollmentController(options);const {vite,url}=await startFixture({configFile:false,root:folder,logLevel:'error',plugins:[{name:'public-watcher-delay-fixture',configureServer(server){server.middlewares.use((req,res,next)=>{if(req.url.startsWith('/echodrop-proof-')&&(rejectProof||!delayedProofs.has(req.url))){delayedProofs.add(req.url);res.end('<html>'+'.'.repeat(128)+'</html>');return;}next();});}}]});
 t.after(async()=>{await controller(project.id,'dev-stop');await controller(project.id,'stop').catch(()=>{});await vite.close();});
 const enrollmentOrigin='https://127.0.0.1:'+await port(),directOrigin='https://localhost:'+await port();
 await controller(project.id,'configure',{origin:enrollmentOrigin});
 await assert.rejects(controller(randomUUID(),'dev-configure',{directOrigin}));
 await controller(project.id,'dev-configure',{directOrigin,port:'8444'});
 const saved=await fs.readFile(path.join(root,'secure/live-deployment.json'),'utf8');assert.ok(!saved.includes(directOrigin));
 const started=await controller(project.id,'dev-start',{url});assert.equal(started.running,true);assert.deepEqual(started.routeKinds,['direct']);
 await assert.rejects(controller(project.id,'dev-configure',{directOrigin}),/Stop sharing/);await assert.rejects(controller(project.id,'dev-start',{url}),/Stop the active/);
 await controller(project.id,'dev-stop');await controller(project.id,'stop');
 controller=createBrowserEnrollmentController(options);assert.equal((await controller(project.id,'dev-status')).configured,true);
 const restarted=await controller(project.id,'dev-start',{url});assert.equal(restarted.running,true);assert.notEqual(restarted.sessionId,started.sessionId);
 assert.ok(delayedProofs.size>=2,'Both starts exercised the bounded proof retry.');
 await controller(project.id,'dev-stop');assert.equal((await controller(project.id,'dev-status')).running,false);
 rejectProof=true;await assert.rejects(controller(project.id,'dev-start',{url}),/No configured preview route/);
 assert.ok(!(await fs.readdir(path.join(folder,'public'))).some(n=>n.startsWith('echodrop-proof-')));rejectProof=false;
 const manual=await controller(project.id,'dev-start',{url,remote:true,origin:directOrigin,port:await port()});
 for(const result of [manual,await controller(project.id,'dev-status')]){
  assert.equal(result.running,false);
  assert.equal(result.join,undefined);
  assert.equal(result.origin,undefined);
  assert.match(result.relayError,/HTTPS is not verified/);
 }
 await controller(project.id,'dev-stop');
 await controller(project.id,'stop');await fs.writeFile(path.join(root,'secure/live-deployment.json'),'corrupted');
 controller=createBrowserEnrollmentController(options);
 assert.equal((await controller(project.id,'status')).configured,true,'Preview corruption must not break existing enrollment.');
 await assert.rejects(controller(project.id,'dev-start',{url}),/corrupt/);
 assert.equal(await fs.readFile(path.join(root,'secure/live-deployment.json'),'utf8'),'corrupted');
});

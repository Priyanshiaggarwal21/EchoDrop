import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {createProjectRegistry} from './project-registry.mjs';
import {createCollaborationStore} from './collaboration-store.mjs';
import {createProjectFileRecovery} from './project-file-recovery.mjs';
import {openPortablePackage,recoveryLimits} from './portable-recovery.mjs';
import {dnaCandidates,validDnaEvent} from '../../packages/core/project-dna.mjs';

const yes=async()=>true;
async function fixture(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'echo-portable-')),folder=path.join(root,'project'),vault=path.join(root,'vault'),backup=path.join(root,'backup'),keys=path.join(root,'separate-keys');
 for(const p of [folder,vault,backup,keys])await fs.mkdir(p);
 const registry=createProjectRegistry(path.join(root,'projects.json'));
 const project=await registry.create({name:'Original project',description:'Metadata to recover',type:'Personal Project',origin:'new'},folder);
 const values=new Map(),protection={seal(value){const id=randomUUID();values.set(id,value);return id;},open(id){if(!values.has(id))throw Error('Different OS identity');return values.get(id);}};
 const collaboration=createCollaborationStore(path.join(root,'members.json'),()=>registry.list(),undefined,protection);
 await collaboration.snapshot(project.id);let denied=false;
 const withOwner=(id,fn)=>collaboration.withGuardianAuthority(null,id,undefined,async a=>{if(denied||!a.local||!a.canPlan||a.role!=='owner')throw Error('Owner denied');const p=(await registry.list()).projects.find(p=>p.id===id);if(!p||p.archivedAt)throw Error('Active project required');return fn(a,p);});
 const make=extra=>createProjectFileRecovery(vault,{protection,withOwner,commitMetadata:(q,a)=>registry.restoreMetadata(q,a),metadataHistory:(id,a)=>registry.recoveryHistory(id,a),...extra});
 await fs.writeFile(path.join(folder,'a.txt'),'original selected content');await fs.writeFile(path.join(folder,'b.txt'),'second selected file');
 return {root,folder,vault,backup,keys,project,registry,collaboration,make,deny:()=>{denied=true;}};
}
async function exported(){const f=await fixture(),s=f.make(),snapshot=await s.create(f.project.id,['a.txt','b.txt'],yes),result=await s.exportPortable(f.project.id,snapshot.id,f.backup,f.keys,yes);return {f,s,snapshot,result};}

test('portable selected content crosses independent OS identities, preserves destination authority and restores metadata atomically',async()=>{
 const {f,result}=await exported(),destination=await fixture(),s=destination.make();
 await destination.registry.update(destination.project.id,{name:'Destination owner project',description:'Existing description'});
 let review;
 const imported=await s.importPortable(destination.project.id,result.snapshotFile,result.keyFile,async detail=>{review=detail;return true;});
 assert.equal(review.sourceProjectId,f.project.id);assert.equal(review.destinationProjectId,destination.project.id);assert.notEqual(f.project.id,destination.project.id);
 assert.equal(imported.portable.sourceProjectId,f.project.id);assert.equal(result.authorityTransferred,false);
 assert(!(await fs.readFile(result.snapshotFile,'utf8')).includes('original selected content'));
 await fs.writeFile(path.join(destination.folder,'a.txt'),'destination edit');
 const files=await s.preview(destination.project.id,imported.id);await destination.make().apply(destination.project.id,files.id,yes);
 assert.equal(await fs.readFile(path.join(destination.folder,'a.txt'),'utf8'),'original selected content');
 const metadata=await s.previewMetadata(destination.project.id,imported.id,['name','description']);
 await assert.rejects(s.applyMetadata(destination.project.id,metadata.id,async()=>false),/cancelled/);
 await destination.make().applyMetadata(destination.project.id,metadata.id,yes);
 const p=(await destination.registry.list()).projects[0];assert.equal(p.id,destination.project.id);assert.equal(p.localRoot,destination.folder);assert.equal(p.name,'Original project');
 assert.equal((await destination.make().applyMetadata(destination.project.id,metadata.id,yes)).replayed,true);
 const history=await destination.make().list(destination.project.id);assert.equal(history.metadataOperations[0].status,'completed');
 const events=dnaCandidates({fileRecovery:history}).events;for(const [index,event] of events.entries())validDnaEvent({...event,schemaVersion:1,id:randomUUID(),projectId:destination.project.id,sequence:index+1,observedAt:new Date().toISOString()});assert(events.some(e=>e.facts.action==='portable-import'));assert(events.some(e=>e.facts.action==='portable-metadata-restore'));
 assert(dnaCandidates({fileRecovery:await f.make().list(f.project.id)}).events.some(e=>e.facts.action==='portable-export'));
});

test('wrong key, modified ciphertext, mismatched scope and cancellation never install imported content',async()=>{
 const {result}=await exported(),other=await exported(),d=await fixture(),s=d.make();
 await assert.rejects(s.importPortable(d.project.id,result.snapshotFile,other.result.keyFile,yes),/mismatch/);
 await assert.rejects(s.importPortable(d.project.id,result.snapshotFile,result.keyFile,async()=>false),/cancelled/);
 assert.equal((await s.list(d.project.id)).snapshots.length,0);
 const envelope=JSON.parse(await fs.readFile(result.snapshotFile,'utf8'));envelope.ciphertext=(envelope.ciphertext[0]==='A'?'B':'A')+envelope.ciphertext.slice(1);const tampered=path.join(d.root,'tampered.edportable');await fs.writeFile(tampered,JSON.stringify(envelope));
 await assert.rejects(s.importPortable(d.project.id,tampered,result.keyFile,yes),/invalid/);
 await assert.rejects(s.importPortable(randomUUID(),result.snapshotFile,result.keyFile,yes));
 assert.equal(await fs.readFile(path.join(d.folder,'a.txt'),'utf8'),'original selected content');
});

test('owner revocation during import/export approval prevents durable acceptance',async()=>{
 const {f,s,snapshot,result}=await exported(),d=await fixture();
 await assert.rejects(d.make().importPortable(d.project.id,result.snapshotFile,result.keyFile,async()=>{d.deny();return true;}),/denied/);
 await assert.rejects(s.exportPortable(f.project.id,snapshot.id,f.backup,f.keys,async()=>{f.deny();return true;}),/denied/);
});

test('portable imported file restore survives interrupted application and rolls back after restart',async()=>{
 const {result}=await exported(),d=await fixture(),s=d.make(),snapshot=await s.importPortable(d.project.id,result.snapshotFile,result.keyFile,yes);
 await fs.writeFile(path.join(d.folder,'a.txt'),'before a');await fs.writeFile(path.join(d.folder,'b.txt'),'before b');
 const preview=await s.preview(d.project.id,snapshot.id);
 await assert.rejects(d.make({checkpoint:async()=>{throw Error('Power loss');}}).apply(d.project.id,preview.id,yes),/Power loss/);
 assert.equal((await d.make().list(d.project.id)).operations[0].status,'applying');
 await d.make().rollback(d.project.id,preview.id,yes);
 assert.equal(await fs.readFile(path.join(d.folder,'a.txt'),'utf8'),'before a');assert.equal(await fs.readFile(path.join(d.folder,'b.txt'),'utf8'),'before b');
});

test('configured file limits replace fixed twenty-file cap while unsafe and expired operations fail closed',async()=>{
 const d=await fixture(),s=d.make(),paths=Array.from({length:21},(_,i)=>`file-${i}.txt`);
 for(const file of paths)await fs.writeFile(path.join(d.folder,file),'small content');
 const snapshot=await s.create(d.project.id,paths,yes,{maxFiles:32,maxBytes:1024,maxFileBytes:128});assert.equal(snapshot.files.length,21);
 await assert.rejects(s.create(d.project.id,paths,yes,{maxFiles:20,maxBytes:1024,maxFileBytes:128}),/configured/);
 for(const value of [{maxFiles:257,maxBytes:1024,maxFileBytes:128},{maxFiles:32,maxBytes:1,maxFileBytes:2},{maxFiles:32,maxBytes:Infinity,maxFileBytes:1}])assert.throws(()=>recoveryLimits(value));
 await assert.rejects(s.exportPortable(d.project.id,snapshot.id,d.backup,d.backup,yes),/separate/);
 const preview=await s.previewMetadata(d.project.id,snapshot.id,['description']);
 await assert.rejects(d.make({now:()=>Date.now()+700000}).applyMetadata(d.project.id,preview.id,yes),/expired/);
 await assert.rejects(s.previewMetadata(d.project.id,snapshot.id,['localRoot']),/supported/);
 await d.registry.update(d.project.id,{description:'Concurrent metadata'});
 await assert.rejects(s.applyMetadata(d.project.id,preview.id,yes),/stale/);
});

test('portable package tampering, unknown versions and nonregular key files are rejected',async()=>{
 const {result,f}=await exported();const envelope=JSON.parse(await fs.readFile(result.snapshotFile,'utf8'));
 envelope.manifest.version=2;const unsupported=path.join(f.root,'unknown.edportable');await fs.writeFile(unsupported,JSON.stringify(envelope));
 await assert.rejects(openPortablePackage(unsupported,result.keyFile),/mismatch/);
 await assert.rejects(openPortablePackage(result.snapshotFile,f.keys));
});

test('native controller connects export, fresh-device import, file restore and metadata receipts without renderer paths or keys',async()=>{
 const {createRecoveryController}=await import('./recovery-ipc.cjs');
 function controller(f,picks){return createRecoveryController({getStore:async()=>f.collaboration,getProjects:()=>f.registry.list(),restoreProjectMetadata:(q,a)=>f.registry.restoreMetadata(q,a),recoveryHistory:(id,a)=>f.registry.recoveryHistory(id,a),directory:()=>path.join(f.vault,'controller'),safeStorage:{isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from(value),decryptString:bytes=>bytes.toString()},parent:()=>null,dialog:{showMessageBox:async(_parent,options)=>{assert.equal(options.defaultId,0);return {response:1};},showOpenDialog:async()=>({canceled:false,filePaths:picks.shift()})}});}
 const source=await fixture(),sourceController=controller(source,[[path.join(source.folder,'a.txt')],[source.backup],[source.keys]]),target={mode:'local',projectId:source.project.id};
 const snapshot=await sourceController.run(source.project.id,'recovery-files-create',{target});
 const exported=await sourceController.run(source.project.id,'recovery-files-export',{target,snapshotId:snapshot.id});
 assert.equal(exported.recoveryKey,undefined);assert.equal(exported.key,undefined);
 const dest=await fixture(),c=controller(dest,[[exported.snapshotFile],[exported.keyFile]]),destTarget={mode:'local',projectId:dest.project.id};
 const imported=await c.run(dest.project.id,'recovery-files-import',{target:destTarget});
 const preview=await c.run(dest.project.id,'recovery-files-preview',{target:destTarget,snapshotId:imported.id});
 await c.run(dest.project.id,'recovery-files-apply',{target:destTarget,operationId:preview.id});
 const metadata=await c.run(dest.project.id,'recovery-files-metadata-preview',{target:destTarget,snapshotId:imported.id,fields:['description']});
 await c.run(dest.project.id,'recovery-files-metadata-apply',{target:destTarget,operationId:metadata.id});
 assert.equal((await c.run(dest.project.id,'recovery-files-list',{target:destTarget})).metadataOperations[0].status,'completed');
 await assert.rejects(c.run(dest.project.id,'recovery-files-import',{target:destTarget,key:'renderer-injected-key'}),/only/);
 await assert.rejects(c.run(dest.project.id,'recovery-files-import',{target:{...destTarget,contextId:randomUUID()}}),/only/);
});

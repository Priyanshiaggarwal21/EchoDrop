import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {createCollaborationStore} from './collaboration-store.mjs';
import {validateCollaboration} from '../../packages/core/collaboration.mjs';
const {installCollaboration}=createRequire(import.meta.url)('./collaboration-ipc.cjs');

async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-team-first-'));
 t.after(async()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'collaboration.json'),first=randomUUID(),second=randomUUID();
 const getProjects=async()=>({readOnly:false,projects:[{id:first,name:'Project A'},{id:second,name:'Project B'}]});
 return {file,first,second,getProjects,store:createCollaborationStore(file,getProjects)};
}
test('team-first creation works without projects and never grants project membership',async t=>{
 const f=await fixture(t),requestId=randomUUID();
 const result=await f.store.createStandaloneTeam({displayName:'Core Developers',requestId});
 assert.equal(result.teams.length,1);assert.deepEqual(result.teams[0].projects,[]);
 const raw=validateCollaboration(JSON.parse(await fs.readFile(f.file,'utf8')));
 assert.equal(raw.scopes.length,0);assert.equal(raw.projectMembers.length,0);
 const same=await f.store.createStandaloneTeam({displayName:'Core Developers',requestId});
 assert.deepEqual(same,result);
 await assert.rejects(f.store.createStandaloneTeam({displayName:'Another name',requestId}),/conflicts/);
 const restarted=createCollaborationStore(f.file,f.getProjects);
 assert.deepEqual(await restarted.nativeTeamDirectory(),result);
 await f.store.snapshot(f.first);await f.store.execute(f.first,{action:'associate-team',teamId:result.teams[0].id});
 const associated=await f.store.nativeTeamDirectory();
 assert.deepEqual(associated.teams[0].projects.map(project=>project.id),[f.first]);
 assert.equal((await f.store.snapshot(f.second)).role,'owner');
 assert.equal((await f.store.snapshot(f.first)).teams.length,1);
});
test('team-first creation blocks invalid input, duplicate races and read-only state',async t=>{
 const f=await fixture(t),id=randomUUID();
 for(const request of [null,{}, {displayName:' ',requestId:randomUUID()}, {displayName:'T',requestId:'../../x'}, {displayName:'T',requestId:id,actorId:id}])
   await assert.rejects(f.store.createStandaloneTeam(request));
 await Promise.all(Array.from({length:3},()=>f.store.createStandaloneTeam({displayName:'T',requestId:id})));
 assert.equal((await f.store.nativeTeamDirectory()).teams.length,1);
 const readonly=createCollaborationStore(f.file,async()=>({readOnly:true,projects:[]}));
 await assert.rejects(readonly.createStandaloneTeam({displayName:'No',requestId:randomUUID()}),/recovery/);
});
test('native IPC enforces trusted renderer boundary for team-first actions',async t=>{
 const f=await fixture(t),handlers=new Map();
 installCollaboration({ipcMain:{handle:(name,handler)=>handlers.set(name,handler)},trusted:event=>{if(!event.local)throw Error('Untrusted');},registryFile:()=>f.file,getProjects:f.getProjects});
 const call=(event,action,projectId,command)=>handlers.get('workspace:collaboration')(event,action,projectId,command);
 const cmd={displayName:'Design Team',requestId:randomUUID()};
 await assert.rejects(call({local:false},'create-standalone-team',undefined,cmd),/Untrusted/);
 const result=await call({local:true},'create-standalone-team',undefined,cmd);
 assert.equal(result.teams.length,1);
 assert.deepEqual(await call({local:true},'teams'),result);
 await assert.rejects(call({local:true},'create-standalone-team',f.first,cmd),/Unsupported|project/);
});

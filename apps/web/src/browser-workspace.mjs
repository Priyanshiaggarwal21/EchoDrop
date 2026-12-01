import {validateProject,validateProjectInput,validateProjectPatch} from '../../../packages/core/projects.mjs';
import {cleanName,validateCollaboration,projectRole,contextAccess} from '../../../packages/core/collaboration.mjs';

const version=1;
const base=()=>({version:1,id:crypto.randomUUID(),status:'active',metadata:{},createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
function initial(){
 const actor={...base(),kind:'local',displayName:'Local owner'};
 return {version,projects:[],collaboration:{version:1,localPrincipalId:actor.id,principals:[actor],contexts:[],contextMembers:[],projectMembers:[],scopes:[],teams:[],teamMembers:[],associations:[]}};
}
function validate(s){
 if(s.version!==version||!Array.isArray(s.projects))throw Error('Unsupported workspace schema.');
 const c=validateCollaboration(s.collaboration),ids=new Set(c.scopes.map(r=>r.projectId));
 if(c.principals.length!==1||ids.size!==s.projects.length)throw Error('Invalid workspace identity or scopes.');
 for(const p of s.projects){validateProject(p);if(!ids.delete(p.id)||p.origin!=='new'||p.localRoot!==undefined)throw Error('Invalid local project scope.');}
 return s;
}
const request=r=>new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
const done=tx=>new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=()=>fail(tx.error??Error('Workspace transaction aborted.'));});
function open(){
 return new Promise((ok,fail)=>{
  if(!globalThis.isSecureContext||!globalThis.indexedDB||!crypto.subtle)throw Error('Open EchoDrop on HTTPS or localhost with IndexedDB enabled.');
  const r=indexedDB.open('echodrop-browser-workspace',version);let blocked=false;
  r.onblocked=()=>{blocked=true;fail(Error('Close other EchoDrop tabs and retry.'));};
  r.onerror=()=>fail(Error('Browser workspace unavailable or newer than this version. Check browser storage permissions and reopen with the latest app.'));
  r.onupgradeneeded=e=>{if(e.oldVersion!==0){r.transaction.abort();return;}const store=r.result.createObjectStore('workspace');store.add('new','format');};
  r.onsuccess=()=>{if(blocked){r.result.close();return;}r.result.onversionchange=()=>r.result.close();ok(r.result);};
 });
}
async function seal(key,state,revision){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(String(revision))},key,new TextEncoder().encode(JSON.stringify(validate(state))));
 return {iv,bytes,revision};
}
async function access(change,guard){
 const db=await open();
 try{
  for(let attempt=0;attempt<5;attempt++){
   const read=db.transaction('workspace'),store=read.objectStore('workspace');
   let [format,key,row]=await Promise.all(['format','key','state'].map(k=>request(store.get(k))));
   let state;
   if(format==='new'&&key===undefined&&row===undefined){
    key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);state=initial();
   }else{
    try{
     if(format!==1||!Number.isSafeInteger(row.revision)||row.revision<1||key.extractable!==false)throw Error();
     const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:new TextEncoder().encode(String(row.revision))},key,row.bytes);
     state=validate(JSON.parse(new TextDecoder().decode(bytes)));
    }catch{throw Error('Workspace data or its local key is missing, damaged or unsupported. Existing data was preserved. Reopen the original browser profile or restore a profile backup.');}
   }
   if(!change&&row)return state;
   const result=change?change(state):state;
   const next=await seal(key,state,(row?.revision??0)+1);
   const tx=db.transaction('workspace','readwrite'),finished=done(tx),target=tx.objectStore('workspace');
   try {
    const current=await request(target.get('state'));
    if(current?.revision!==row?.revision){await finished;continue;}
    guard?.();
    if(!row){target.add(key,'key');target.put(1,'format');}
    target.put(next,'state');
   } catch (error) {
    try { tx.abort(); } catch { /* Already aborted by IndexedDB. */ }
    await finished.catch(()=>{});
    throw error;
   }
   await finished;return result;
  }
  throw Error('Another tab is updating the workspace. Refresh and retry.');
 }catch(error){
  if(error?.name==='QuotaExceededError')throw Error('Browser storage quota exceeded. Free space and retry. Keep an encrypted backup outside this profile.');
  throw error;
 }finally{db.close();}
}
function owner(s,id,archived=false){
 const p=s.projects.find(p=>p.id===id),c=s.collaboration;
 if(!p||projectRole(c,id,c.localPrincipalId)!=='owner'||(!archived&&p.archivedAt))throw Error('Active project owner access required.');
 return p;
}
function touch(p,expected){
 if(expected!==p.updatedAt)throw Error('Project changed in another tab. Refresh before saving.');
 p.updatedAt=new Date(Math.max(Date.now(),Date.parse(expected)+1)).toISOString();
}
// Binary v1: authenticated format identifier, 16-byte KDF salt, 12-byte IV, ciphertext and GCM tag.
const encoder = new TextEncoder();
const backupHeader = encoder.encode('EchoDrop workspace backup v1\n');
const maxBackupBytes = 64 * 1024 * 1024;

export async function recoveryKey(secret, salt) {
 if (typeof secret !== 'string' || secret.length < 12 || secret.length > 1024)
  throw Error('Use a recovery passphrase of 12 to 1024 characters.');
 const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, ['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000}, material,
  {name:'AES-GCM',length:256}, false, ['encrypt','decrypt']);
}

export async function localBackupState(state) {
 validate(state);
 const common = ['version','id','status','metadata','createdAt','updatedAt'];
 const graph = state.collaboration;
 const supported = {
  principals:['kind','displayName'], scopes:['projectId'], projectMembers:['projectId','principalId','role'],
  contexts:['projectId','name','purpose'], contextMembers:['contextId','principalId','role']
 };
 function fields(record, keys) {
  if(Object.keys(record).some(key => !keys.includes(key))) throw Error('Unsupported fields in workspace backup.');
 }
 fields(state,['version','projects','collaboration','testingLab','apiContracts','environments','intentions','recoveredCheckpoints']);
 if(state.recoveredCheckpoints!==undefined){
  if(!Array.isArray(state.recoveredCheckpoints)||state.recoveredCheckpoints.length>1000)throw Error('Invalid recovered checkpoints.');
  const seen=new Set();for(const c of state.recoveredCheckpoints){fields(c,['project','approval']);owner(state,c.project,true);if(seen.has(c.project))throw Error('Duplicate protected checkpoint.');seen.add(c.project);await (await import('./browser-baselines.mjs')).verifyApproval(c.approval,c.approval.body[1]);}
 }
 if(state.intentions!==undefined)(await import('./browser-intentions.mjs')).validateIntentBackup(state);
 if(state.environments!==undefined)(await import('./browser-environment.mjs')).validateEnvironmentBackup(state);
 if(state.apiContracts!==undefined)(await import('./browser-contracts.mjs')).validateContractsBackup(state);
 if(state.testingLab!==undefined)await (await import('./browser-lab.mjs')).validateLabBackup(state);
 fields(graph,['version','localPrincipalId',...Object.keys(supported),'teams','teamMembers','associations']);
 if(graph.teams.length || graph.teamMembers.length || graph.associations.length) throw Error('Only single-browser workspaces can be restored.');
 for(const [collection, keys] of Object.entries(supported))
  for(const row of graph[collection]) fields(row,[...common,...keys]);
 for(const project of state.projects) fields(project,[...common,'name','description','type','origin','pinned','archivedAt']);
 return state;
}

async function exportBackup(secret,sink) {
 const {pairing, syncLinks, syncFiles, baselines, ...workspace} = await access();
 const saved=(baselines??[]).filter(b=>b.protectedId).map(b=>({project:b.project,approval:b.entries.find(a=>a.body[2]===b.protectedId)}));
 if(saved.length)workspace.recoveredCheckpoints=[...(workspace.recoveredCheckpoints??[]).filter(c=>!saved.some(b=>b.project===c.project)),...saved];
 const state = await localBackupState(workspace);
 if(syncFiles?.length||sink)return (await import('./browser-file-recovery.mjs')).writeRecovery(state,syncFiles??[],secret,sink);
 const salt = crypto.getRandomValues(new Uint8Array(16));
 const iv = crypto.getRandomValues(new Uint8Array(12));
 const data = encoder.encode(JSON.stringify(state));
 if(data.length + backupHeader.length + 44 > maxBackupBytes) throw Error('Workspace exceeds the 64 MiB backup limit.');
 const key = await recoveryKey(secret,salt);
 const bytes = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:backupHeader},key,data);
 return new Blob([backupHeader,salt,iv,bytes],{type:'application/octet-stream'});
}

async function importBackup(file, secret) {
 if(file instanceof Blob&&new TextDecoder().decode(await file.slice(0,28).arrayBuffer())==='EchoDrop workspace files v2\n')return (await import('./browser-file-recovery.mjs')).readRecovery(file,secret);
 const start = backupHeader.length;
 if(!(file instanceof Blob) || file.size <= start + 44 || file.size > maxBackupBytes) throw Error('Invalid backup size (maximum 64 MiB).');
 const data = new Uint8Array(await file.arrayBuffer());
 if(!backupHeader.every((byte,i)=>data[i]===byte)) throw Error('Unsupported EchoDrop backup format.');
 const key = await recoveryKey(secret,data.subarray(start,start+16));
 let plain;
 try {
  plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(start+16,start+28),additionalData:backupHeader},key,data.subarray(start+28));
 }catch{throw Error('Incorrect recovery passphrase or damaged backup.');}
 const restored = await localBackupState(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain)));
 if(restored.recoveredCheckpoints?.some(c=>c.approval.body[6].length))throw Error('Checkpoint file archive required.');
 await access(target => {
  if(target.projects.length) throw Error('Restore requires an empty workspace. Use a separate browser profile to keep existing projects.');
  Object.assign(target,restored);
 });
}

// Profile-only pairing keys, replay receipts and revocations never travel in workspace backups.
export async function pairingIdentity() {
 const db=await open();
 try {
  const read=()=>request(db.transaction('workspace').objectStore('workspace').get('pairing-key'));
  const existing=await read();
  if(existing)return existing;
  const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const tx=db.transaction('workspace','readwrite'), finished=done(tx), store=tx.objectStore('workspace');
  const winner=await request(store.get('pairing-key'));
  if(!winner)store.add(keys,'pairing-key');
  await finished;
  return winner??keys;
 } finally {db.close();}
}

export async function pairingPolicy(action, fingerprint, projectId, invitation) {
 if(action==='list')return (await access()).pairing?.peers??[];
 if(!/^[0-9a-f]{64}$/.test(fingerprint))throw Error('Invalid peer identity.');
 function check(s) {
  if(s.pairing?.peers.some(p=>p.id===fingerprint && p.revoked))throw Error('Peer revoked.');
  if(projectId){
   if(s.syncLinks?.some(l=>l.host&&l.local===projectId&&l.peer===fingerprint&&l.removed))throw Error('Project membership removed.');
   return owner(s,projectId).name;
  }
 }
 if(action==='check')return check(await access());
 return access(s=>{
  const policy=s.pairing??={peers:[],receipts:[]};
  if(action!=='revoke')check(s);
  if(action==='consume'){
   policy.receipts=policy.receipts.filter(r=>r.until>Date.now());
   if(!invitation || invitation.until<=Date.now() || policy.receipts.some(r=>r.id===invitation.id))throw Error('Expired or reused invitation.');
   if(policy.receipts.length>=128)throw Error('Too many live invitations. Wait before retrying.');
   policy.receipts.push(invitation);
  }else if(action==='confirm'||action==='revoke'){
   const peer=policy.peers.find(p=>p.id===fingerprint);
   if(!peer && policy.peers.length>=256)throw Error('Peer identity limit reached.');
   if(!peer)policy.peers.push({id:fingerprint,revoked:action==='revoke'});
   else if(action==='revoke')peer.revoked=true;
  }else throw Error('Unsupported pairing operation.');
 });
}

function addProject(s,details,id=crypto.randomUUID()){
 const p={...base(),...details,id,status:'Planned',pinned:false};s.projects.push(p);
 const c=s.collaboration;c.scopes.push({...base(),projectId:p.id});c.projectMembers.push({...base(),projectId:p.id,principalId:c.localPrincipalId,role:'owner'});return p;
}
function addContext(c,projectId,fields){
 const r={...base(),projectId,...fields};c.contexts.push(r);c.contextMembers.push({...base(),contextId:r.id,principalId:c.localPrincipalId,role:'owner'});return r;
}
function record(link,path,value,decision=null){
 if(link.mine.length>=4096)throw Error('Sync change history limit reached.');
 const event={id:crypto.randomUUID(),actor:link.actor,seq:link.mine.length+1,seen:link.remote.length,
  base:link.remote.at(-1)?.id??null,path,value,decision};
 link.mine.push(event);
}
function edits(s,id,recordId,before,fields){
 for(const link of s.syncLinks??[]){
  if(link.local!==id||link.removed||s.pairing?.peers.some(p=>p.id===link.peer&&p.revoked))continue;
  let prefix='';
  if(recordId){
   let wire=Object.keys(link.contexts).find(key=>link.contexts[key]===recordId);
   if(Array.isArray(link.grant?.contexts)&&!link.grant.contexts.includes(link.host?recordId:wire))continue;
   if(!wire){
    if(!link.host&&link.grant?.role==='viewer')continue; // Private new context on this replica.
    wire=link.host?recordId:crypto.randomUUID();link.contexts[wire]=recordId;record(link,wire,[fields.name,fields.purpose]);continue;
   }
   prefix=wire+'/';
  }
  if(!link.host&&link.grant?.role==='viewer')throw Error('This replica has read-only shared metadata.');
  for(const [key,value] of Object.entries(fields))if(before[key]!==value){
   if(link.conflicts[prefix+key])throw Error('Resolve the pending sync conflict before editing this field.');
   record(link,prefix+key,value);
  }
 }

}
export {access,owner,touch,addProject,addContext,record};
export const browserWorkspace={
 exportBackup, importBackup,
 list:async()=>{const s=await access();return {projects:s.projects,readOnly:false,warning:''};},
 create:(input,folder)=>access(s=>{
  const details=validateProjectInput(input);
  if(details.origin!=='new'||folder!==undefined)throw Error('Native folder registration requires the desktop app.');
  return addProject(s,details);
 }),
 update:(id,patch,expected)=>access(s=>{const p=owner(s,id);touch(p,expected);const fields=validateProjectPatch(patch);edits(s,id,null,p,fields);Object.assign(p,fields);return p;}),
 lifecycle:(id,action,expected)=>access(s=>{const p=owner(s,id,true);touch(p,expected);
  edits(s,id,null,{archived:!!p.archivedAt},{archived:action==='archive'});
  if(action==='archive'&&!p.archivedAt)p.archivedAt=p.updatedAt;else if(action==='restore'&&p.archivedAt)delete p.archivedAt;else throw Error('Invalid project lifecycle change.');return p;
 }),
 contexts:async id=>{const s=await access();owner(s,id);const c=s.collaboration;return c.contexts.filter(r=>r.projectId===id&&contextAccess(c,id,r.id,c.localPrincipalId).canRead);},
 saveContext:(projectId,name,purpose,id,expected)=>access(s=>{
  owner(s,projectId);const c=s.collaboration,fields={name:cleanName(name),purpose:cleanName(purpose,'Purpose',1000,false)};
  if(id){if(!contextAccess(c,projectId,id,c.localPrincipalId).canManage)throw Error('Context access denied.');const r=c.contexts.find(r=>r.id===id);touch(r,expected);edits(s,projectId,id,r,fields);Object.assign(r,fields);return r;}
  const r=addContext(c,projectId,fields);edits(s,projectId,r.id,{},fields);return r;
 }),
 selectFolder:async()=>{throw Error('Native folders require the desktop app.');},
 openFolder:async()=>{throw Error('Native folders require the desktop app.');}
};
export {open as openBrowserWorkspaceDatabase};

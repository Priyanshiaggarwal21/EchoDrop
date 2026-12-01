import fs from 'node:fs/promises';
import path from 'node:path';
import {writeAtomic,regularFile} from './secure-content-store.mjs';
import {validateTarget} from './delivery-queue.mjs';
import {isProjectId} from '../../packages/core/projects.mjs';
export function createLabOutbox(file,{protection,authorize,send}){
 let serial=Promise.resolve();const lock=fn=>{const p=serial.then(fn);serial=p.catch(()=>{});return p;};
 async function load(){try{if((await regularFile(file)).size>4*1024*1024)throw Error();const e=JSON.parse(await fs.readFile(file,'utf8')),d=JSON.parse(protection.open(e.sealed));if(e.version!==1||!Array.isArray(d)||d.length>100)throw Error();for(const r of d){validateTarget(r.target,r.projectId);if(!isProjectId(r.operation?.id)||!isProjectId(r.projectId)||!['pending','needs-review'].includes(r.status))throw Error();}return d;}catch(e){if(e.code==='ENOENT')return [];throw Error('Testing outbox corrupt; pending changes preserved.');}}
 async function save(d){await fs.mkdir(path.dirname(file),{recursive:true});if((await fs.lstat(path.dirname(file))).isSymbolicLink())throw Error('Unsafe outbox directory.');await writeAtomic(file,{version:1,sealed:protection.seal(JSON.stringify(d))});}
 const matches=(r,p,t)=>r.projectId===p&&JSON.stringify(r.target)===JSON.stringify(t);
 return {run:(projectId,target,action,operation)=>lock(async()=>{
  validateTarget(target,projectId);await authorize(projectId);let rows=await load();
  if(action==='pending')return rows.filter(r=>matches(r,projectId,target));
  if(action==='discard'){rows=rows.filter(r=>!(matches(r,projectId,target)&&r.operation.id===operation.id));await save(rows);return {discarded:true};}
  if(action==='submit'){if(!isProjectId(operation?.id)||JSON.stringify(operation).length>64000)throw Error('Invalid queued operation.');const prior=rows.find(r=>r.operation.id===operation.id);if(prior&&JSON.stringify(prior.operation)!==JSON.stringify(operation))throw Error('Outbox replay mismatch.');if(!prior){if(rows.length>=100)throw Error('Outbox capacity reached.');rows.push({projectId,target,operation,status:'pending'});await save(rows);}}
  if(!['submit','sync'].includes(action))throw Error('Invalid outbox action.');
  const selected=rows.filter(r=>matches(r,projectId,target));let reply;
  for(const r of selected){try{reply=await send(projectId,target,r.operation);rows=rows.filter(x=>x!==r);await save(rows);}catch{r.status='needs-review';await save(rows);throw Error('Change retained locally. Connection, authority or version may have changed. Refresh and inspect pending work; retry the exact operation or discard and explicitly recreate it against current authority.');}}
  return reply??null;
 })};
}

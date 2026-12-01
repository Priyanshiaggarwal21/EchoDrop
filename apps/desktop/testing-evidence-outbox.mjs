import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {regularFile,writeAtomic} from './secure-content-store.mjs';
import {validateTarget} from './delivery-queue.mjs';
import {isProjectId} from '../../packages/core/projects.mjs';
import {labText} from '../../packages/core/testing-lab.mjs';
// Matches the existing guest evidence digest: SHA-256 of UTF-8 JSON string encoding.
export const evidenceDigest=text=>createHash('sha256').update(JSON.stringify(text)).digest('hex');
const states=['local-only','queued','syncing','synced','conflict','failed'];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function createEvidenceOutbox(file,{protection,authorize,query,now=Date.now}){
 let serial=Promise.resolve(),recovered=false;
 const lock=fn=>{const p=serial.then(fn);serial=p.catch(()=>{});return p;};
 async function save(rows){const text=JSON.stringify(rows);if(Buffer.byteLength(text)>4*1024*1024)throw Error('Evidence outbox capacity reached.');await fs.mkdir(path.dirname(file),{recursive:true});if((await fs.lstat(path.dirname(file))).isSymbolicLink())throw Error('Unsafe evidence storage.');await writeAtomic(file,{version:1,sealed:protection.seal(text)});}
 async function load(){try{if((await regularFile(file)).size>8*1024*1024)throw Error();const e=JSON.parse(await fs.readFile(file,'utf8')),rows=JSON.parse(protection.open(e.sealed));if(e.version!==1||!Array.isArray(rows)||rows.length>100)throw Error();const ids=new Set();for(const r of rows){validateTarget(r.target,r.projectId);if(r.target.mode!=='remote'||!isProjectId(r.id)||ids.has(r.id)||!isProjectId(r.actorId)||!isProjectId(r.invitationId)||!isProjectId(r.runId)||r.version!==1||!states.includes(r.status)||r.sha256!==evidenceDigest(r.text)||labText(r.text,16000)!==r.text||labText(r.label,160)!==r.label||!Number.isFinite(r.createdAt)||r.status!=='local-only'&&!Number.isFinite(r.consentAt))throw Error();ids.add(r.id);}
  if(!recovered){for(const r of rows)if(r.status==='syncing'){r.status='queued';r.error='Interrupted delivery recovered. Retry checks the host receipt before sending.';}await save(rows);recovered=true;}return rows;
 }catch(e){if(e.code==='ENOENT'){recovered=true;return [];}throw Error('Protected evidence outbox corrupt or unavailable; originals preserved.');}}
 function response(reply,r){if(reply?.guestVersion!==1||reply.projectId!==r.target.projectId||reply.contextId!==r.target.contextId||reply.invitationId!==r.invitationId||reply.status!=='accepted'||typeof reply.revision!=='string'||!Number.isFinite(reply.expiresAt)||reply.expiresAt<=now()||!Array.isArray(reply.runs)||!reply.runs.some(x=>x.id===r.runId)||!Array.isArray(reply.evidence))throw Error('Current invitation or run access could not be validated.');return reply;}
 function receipt(reply,r){const e=reply.evidence.find(e=>e.id===r.id);if(!e)return false;if(typeof e.text!=='string'||e.text.length>16000||typeof e.label!=='string'||e.label.length>160||e.sha256!==evidenceDigest(e.text))throw Error('Invalid evidence receipt integrity.');if(e.runId!==r.runId||e.version!==r.version||e.label!==r.label||e.text!==r.text||e.sha256!==r.sha256||e.sha256!==evidenceDigest(e.text)){r.conflictingReceipt={id:e.id,version:e.version,runId:e.runId,label:e.label,text:e.text,sha256:e.sha256};r.status='conflict';r.error='Host has different evidence for this ID. Both copies retained; review and create a new evidence record.';return false;}return true;}
 return {run:(projectId,target,action,value={})=>lock(async()=>{
  validateTarget(target,projectId);if(target.mode!=='remote')throw Error('Offline evidence sync targets a pinned remote testing invitation.');const actorId=await authorize(projectId);if(!isProjectId(actorId))throw Error('Protected local identity required.');const rows=await load(),visible=()=>structuredClone(rows.filter(r=>r.projectId===projectId&&r.actorId===actorId&&same(r.target,target)));
  if(action==='list')return visible();
  if(action==='create'){if(rows.length>=100||!isProjectId(value.invitationId)||!isProjectId(value.runId))throw Error('Invitation/run IDs required; maximum 100 retained records.');const text=labText(value.text,16000),label=labText(value.label,160);if(!text||!label)throw Error('Provide reviewed text and a label.');rows.push({id:randomUUID(),version:1,projectId,target:structuredClone(target),actorId,invitationId:value.invitationId,runId:value.runId,label,text,sha256:evidenceDigest(text),status:'local-only',createdAt:now(),consentAt:null,lastSyncedAt:null,error:null});await save(rows);return visible();}
  const r=rows.find(r=>r.id===value.id&&r.projectId===projectId&&r.actorId===actorId&&same(r.target,target));if(!r)throw Error('Local evidence unavailable in this scope.');
  if(action==='queue'){if(value.reviewed!==true)throw Error('Review/redaction and explicit sharing consent required.');if(r.status!=='local-only')throw Error('Evidence already queued. Use retry or create a separate corrected copy.');r.consentAt=now();r.status='queued';r.error=null;await save(rows);return visible();}
  if(action!=='retry'||r.status==='local-only')throw Error('Queue reviewed evidence before synchronization.');if(r.status==='synced'||r.status==='conflict')return visible();
  r.status='syncing';r.error=null;await save(rows);
  try{
   if(await authorize(projectId)!==actorId)throw Error('Local identity changed.');const base={version:1,action:'testing-guest',projectId:target.projectId,...(target.contextId?{contextId:target.contextId}:{}),invitationId:r.invitationId};
   // No evidence payload leaves this host until a fresh authenticated read succeeds.
   let reply=response(await query(target,{...base,operation:{kind:'guest-read'}}),r);
   if(!receipt(reply,r)&&r.status!=='conflict'){
    reply=response(await query(target,{...base,operation:{id:randomUUID(),kind:'evidence',revision:reply.revision,value:{runId:r.runId,label:r.label,text:r.text,evidenceId:r.id,version:r.version,sha256:r.sha256}}}),r);
    if(!receipt(reply,r)&&r.status!=='conflict')throw Error('Host acknowledgment did not contain matching evidence.');
   }
   if(r.status!=='conflict'){r.status='synced';r.lastSyncedAt=now();r.error=null;}
  }catch{r.status='failed';r.error='Not confirmed synchronized. Check connection, current identity/invitation expiry or revocation, and run access; retry safely. Local evidence retained.';}
  await save(rows);return visible();
 })};
}

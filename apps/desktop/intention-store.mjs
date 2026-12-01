import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {intentId,intentFields,validIntent} from '../../packages/core/intentions.mjs';
import {regularFile,writeAtomic} from './secure-content-store.mjs';
const scopeKey=(p,c)=>`${p}:${c??''}`;
export function createIntentionStore(file,collaboration,now=Date.now){
 async function load(){
  try{const stat=await regularFile(file);if(stat.size>32*1024*1024)throw Error();const data=JSON.parse(await fs.readFile(file,'utf8'));if(data.version!==1||!intentId(data.epoch)||!Array.isArray(data.scopes)||data.scopes.length>1000)throw Error();const keys=new Set();let operations=0,records=0;
   for(const scope of data.scopes){if(!intentId(scope.projectId)||(scope.contextId!==undefined&&!intentId(scope.contextId))||!Number.isInteger(scope.revision)||scope.revision<0||!Array.isArray(scope.records)||scope.records.length>100||!Array.isArray(scope.operations)||keys.has(scopeKey(scope.projectId,scope.contextId)))throw Error();keys.add(scopeKey(scope.projectId,scope.contextId));const ids=new Set();for(const record of scope.records){validIntent(record);if(record.projectId!==scope.projectId||record.contextId!==scope.contextId||record.revision>scope.revision||ids.has(record.id))throw Error();ids.add(record.id);}const ops=new Set();for(const op of scope.operations){if(!intentId(op.id)||!intentId(op.actor)||!intentId(op.recordId)||!ids.has(op.recordId)||typeof op.hash!=='string'||!/^[a-f0-9]{64}$/.test(op.hash)||ops.has(op.id))throw Error();ops.add(op.id);}operations+=scope.operations.length;records+=scope.records.length;}
   if(operations>5000||records>1000)throw Error();return data;
  }catch(error){if(error.code==='ENOENT')return{version:1,epoch:randomUUID(),scopes:[]};throw Error('Intention registry is corrupt or unsupported. Original data preserved.');}
 }
 async function save(data){const folder=path.dirname(file);await fs.mkdir(folder,{recursive:true});if((await fs.lstat(folder)).isSymbolicLink())throw Error('Unsafe intention storage.');if(Buffer.byteLength(JSON.stringify(data))>32*1024*1024)throw Error('Intention registry capacity reached.');await writeAtomic(file,data);}
 return{migrationJournal:async projectId=>{
  const data=await load(),scopes=data.scopes.filter(s=>s.projectId===projectId);
  return {epoch:scopes.length?data.epoch:null,scopes};
 },departureSnapshot:async(auth,projectId)=>{
  if(!auth.local||auth.role!=='owner')throw Error('Locked owner authority required.');
  const d=await load();return d.scopes.filter(s=>s.projectId===projectId).flatMap(s=>s.records.map(r=>{
   const row={id:r.id,contextId:s.contextId??null,participants:[r.participantId,...(r.handoffs??[]).filter(h=>h.status==='pending').map(h=>h.toId)],state:r.status,version:r.version};
   if(['resolved','cancelled'].includes(r.status)){
    const kind=r.status==='resolved'?'resolve':'cancel';
    const receipt=s.operations.find(o=>o.actor===r.participantId&&o.recordId===r.id&&
     o.hash===createHash('sha256').update(JSON.stringify({id:o.id,recordId:r.id,kind,baseVersion:r.version-1})).digest('hex'));
    if(receipt) Object.assign(row,{resolution:'author-decision',receipt});
   }
   return row;
  }));
 },responsibilities:(fingerprint,q)=>collaboration.withContentAuthority(fingerprint,q.projectId,q.contextId,async auth=>{
  if(fingerprint!==null||!auth.canWrite)throw Error('Local authorized collection required.');
  const data=await load(),s=data.scopes.find(s=>s.projectId===q.projectId&&s.contextId===q.contextId);
  return {revision:s?.revision??0,items:(s?.records??[]).filter(r=>!['resolved','cancelled'].includes(r.status)).map(r=>({category:'intent-work',id:r.id,participants:[r.participantId,...(r.handoffs??[]).filter(h=>h.status==='pending').map(h=>h.toId)],state:r.status}))};
 }),handle:(fingerprint,request)=>{
  if(!request||request.version!==1||!['intent-sync','intent-mutate','intent-handoff'].includes(request.action)||Object.keys(request).some(key=>!['version','action','projectId','contextId','epoch','since','operation'].includes(key)))throw Error('Unsupported intention operation.');
  return collaboration.withContentAuthority(fingerprint,request.projectId,request.contextId,async auth=>{
   const data=await load();let scope=data.scopes.find(s=>s.projectId===request.projectId&&s.contextId===request.contextId),dirty=false;
   if(!scope){scope={projectId:request.projectId,...(request.contextId?{contextId:request.contextId}:{}),revision:0,records:[],operations:[]};data.scopes.push(scope);dirty=true;}
   const eligible=new Set([auth.principalId,...auth.recipients.map(p=>p.id)]),stamp=()=>new Date(now()).toISOString();
   const advance=record=>{record.revision=++scope.revision;record.version++;record.updatedAt=stamp();dirty=true;};
   for(const record of scope.records)if(record.status==='active'&&(!eligible.has(record.participantId)||Date.parse(record.expiresAt)<=now())){record.status=eligible.has(record.participantId)?'stale':'revoked';advance(record);}
   for(const record of scope.records)for(const h of record.handoffs??[])if(h.status==='pending'){
    const status=!auth.writers.includes(h.fromId)||!auth.writers.includes(h.toId)?'revoked':h.expiresAt<=now()?'expired':record.status!=='active'||record.version!==h.offeredVersion?'stale':null;
    if(status){h.status=status;h.decidedAt=now();advance(record);}
   }
   if(dirty)await save(data);
   if(request.action==='intent-sync'){
    if(!Number.isInteger(request.since)||request.since<0||(request.epoch!==undefined&&!intentId(request.epoch)))throw Error('Invalid intention cursor.');
    const reset=request.epoch!==data.epoch||request.since>scope.revision;
    const candidates=scope.records.filter(record=>reset||record.revision>request.since).sort((a,b)=>a.revision-b.revision),records=[];let bytes=0;
    for(const record of candidates){const size=Buffer.byteLength(JSON.stringify(record));if(records.length&&bytes+size>128*1024)break;records.push(record);bytes+=size;}
    const more=records.length<candidates.length;
    return{version:1,epoch:data.epoch,revision:more?records.at(-1).revision:scope.revision,reset,more,principalId:auth.principalId,canWrite:auth.canWrite,records};
   }
   if(!auth.canWrite)throw Error('Intention editing requires member access.');
   if(request.action==='intent-handoff'){
    const o=request.operation;if(!o||Object.keys(o).some(k=>!['id','recordId','baseVersion','kind','successorId'].includes(k))||!intentId(o.id)||!intentId(o.recordId)||!Number.isInteger(o.baseVersion)||!['offer','accept','decline','cancel'].includes(o.kind)||(o.kind==='offer'?!intentId(o.successorId):o.successorId!==undefined))throw Error('Invalid responsibility handoff.');
    const digest=createHash('sha256').update(JSON.stringify(o)).digest('hex'),prior=scope.operations.find(x=>x.id===o.id);
    if(prior){if(prior.actor!==auth.principalId||prior.hash!==digest)throw Error('Responsibility operation rebound.');return {accepted:true,id:o.recordId,replayed:true};}
    const record=scope.records.find(r=>r.id===o.recordId);if(!record||record.version!==o.baseVersion||record.status!=='active')throw Error('Responsibility revision unavailable or stale.');
    if(data.scopes.reduce((n,s)=>n+s.operations.length,0)>=5000)throw Error('Intention operation capacity reached.');
    record.handoffs??=[];const h=record.handoffs.at(-1);
    if(o.kind==='offer'){
     if(record.participantId!==auth.principalId||o.successorId===auth.principalId||!auth.writers.includes(o.successorId)||h?.status==='pending'||record.handoffs.length>=20)throw Error('Only the current author may offer work to an authorized contributor.');
     record.handoffs.push({id:o.id,fromId:auth.principalId,toId:o.successorId,status:'pending',offeredVersion:record.version+1,createdAt:now(),expiresAt:Math.min(now()+3600000,Date.parse(record.expiresAt))});
    }else{
     if(!h||h.status!=='pending'||h.offeredVersion!==record.version||h.expiresAt<=now()||!auth.writers.includes(h.fromId)||!auth.writers.includes(h.toId))throw Error('Responsibility offer expired, revoked or changed.');
     if(o.kind==='cancel'?auth.principalId!==h.fromId:auth.principalId!==h.toId)throw Error('Only the intended participant may decide.');
     h.status=o.kind==='accept'?'accepted':o.kind==='decline'?'declined':'cancelled';h.decidedAt=now();
     if(o.kind==='accept'){record.participantId=auth.principalId;record.displayName=auth.displayName;}
    }
    advance(record);validIntent(record);scope.operations.push({id:o.id,recordId:record.id,actor:auth.principalId,hash:digest});await save(data);return {accepted:true,id:record.id,replayed:false};
   }
   const op=request.operation;
   if(!op||!intentId(op.id)||!intentId(op.recordId)||!['create','revise','resolve','cancel','acknowledge','coordinate'].includes(op.kind)||!Number.isInteger(op.baseVersion)||op.baseVersion<0||Object.keys(op).some(k=>!['id','recordId','kind','baseVersion','fields','text'].includes(k)))throw Error('Invalid intention mutation.');
   const fields=['create','revise'].includes(op.kind)?intentFields(op.fields):undefined;
   if(['acknowledge','coordinate'].includes(op.kind)&&(typeof op.text!=='string'||op.text.length>400||(op.kind==='coordinate'&&!op.text.trim())))throw Error('Add a coordination message, up to 400 characters.');
   const normalized={id:op.id,recordId:op.recordId,kind:op.kind,baseVersion:op.baseVersion,...(fields?{fields}:{}),...(['acknowledge','coordinate'].includes(op.kind)?{text:op.text.trim()}:{})};
   const hash=createHash('sha256').update(JSON.stringify(normalized)).digest('hex');const prior=scope.operations.find(item=>item.id===op.id);
   if(prior){if(prior.actor!==auth.principalId||prior.hash!==hash)throw Error('Operation ID is already bound.');return{accepted:true,id:op.recordId};}
   let record=scope.records.find(item=>item.id===op.recordId);
   if(record&&!['acknowledge','coordinate'].includes(op.kind)&&record.participantId!==auth.principalId)throw Error('Only the intention author can change its work scope or lifecycle.');
   if((!record&&op.kind!=='create')||(record&&op.kind==='create')||(record&&record.version!==op.baseVersion)||(!record&&op.baseVersion!==0))return{conflict:true,current:record??null};
   if(data.scopes.reduce((n,s)=>n+s.operations.length,0)>=5000)throw Error('Intention operation capacity reached; archival is required.');
   if(!record){if(scope.records.length>=100||data.scopes.reduce((n,s)=>n+s.records.length,0)>=1000)throw Error('Intention capacity reached; archival is required.');record={schemaVersion:1,id:op.recordId,projectId:scope.projectId,...(scope.contextId?{contextId:scope.contextId}:{}),participantId:auth.principalId,displayName:auth.displayName,createdAt:stamp(),updatedAt:stamp(),expiresAt:stamp(),version:0,revision:0,status:'active',notes:[],...fields};scope.records.push(record);}
   if(fields){Object.assign(record,fields);record.status='active';record.expiresAt=new Date(now()+fields.hours*3600000).toISOString();}
   if(op.kind==='resolve')record.status='resolved';if(op.kind==='cancel')record.status='cancelled';
   if(['acknowledge','coordinate'].includes(op.kind)){if(record.status!=='active')throw Error('This intention is no longer active.');if(record.notes.length>=12)throw Error('Coordination note limit reached. Revise or resolve the intention.');record.notes.push({kind:op.kind,text:op.text.trim(),participantId:auth.principalId,displayName:auth.displayName,at:stamp()});}
   advance(record);scope.operations.push({id:op.id,recordId:record.id,actor:auth.principalId,hash});await save(data);return{accepted:true,id:record.id};
  });
 }};
}

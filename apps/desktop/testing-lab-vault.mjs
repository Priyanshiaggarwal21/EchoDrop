import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {regularFile,writeAtomic} from './secure-content-store.mjs';
import {isProjectId} from '../../packages/core/projects.mjs';
import {labText,redactLabText} from '../../packages/core/testing-lab.mjs';
const CHUNK=128*1024,MAX=128*1024*1024;
export function createLabVault(root,protection,{now=Date.now}={}){
 const candidates=new Map();let serial=Promise.resolve();const lock=fn=>{const p=serial.then(fn);serial=p.catch(()=>{});return p;};
 async function load(){try{const f=path.join(root,'index.json');if((await regularFile(f)).size>2*1024*1024)throw Error();const e=JSON.parse(await fs.readFile(f,'utf8'));if(e.version!==1)throw Error();const d=JSON.parse(protection.open(e.sealed));if(!Array.isArray(d)||d.length>500||new Set(d.map(r=>r.id)).size!==d.length||d.some(r=>!isProjectId(r.id)||!isProjectId(r.projectId)||!isProjectId(r.actorId)||!Number.isInteger(r.size)||r.size<0||r.size>MAX||!Number.isInteger(r.chunks)||r.chunks!==Math.ceil(r.size/CHUNK)||!/^[a-f0-9]{64}$/.test(r.sha256)||!Number.isFinite(r.expiresAt)))throw Error();return d;}catch(e){if(e.code==='ENOENT')return [];throw Error('Protected evidence index is corrupt; preserved.');}}
 async function save(rows){await fs.mkdir(root,{recursive:true});if((await fs.lstat(root)).isSymbolicLink())throw Error('Unsafe evidence directory.');await writeAtomic(path.join(root,'index.json'),{version:1,sealed:protection.seal(JSON.stringify(rows))});}
 const same=(r,q)=>r.projectId===q.projectId&&r.contextId===q.contextId;
 const visible=r=>Object.fromEntries(Object.entries(r).filter(([key])=>!['chunks'].includes(key)));
 const api={
  captureModule:async(bytes,manifest,scope,actorId)=>{
   if(bytes.length>4096||createHash('sha256').update(bytes).digest('hex')!==manifest.artifactSha256)throw Error('Generated module integrity mismatch.');
   const token=randomUUID();
   candidates.set(token,{token,scope,actorId,bytes,ext:'.wasm',text:false,manifest,expiresAt:now()+300000});
   try{return await api.commit(token,scope,actorId,{label:'module.wasm',days:7});}finally{api.discard(token);}
  },
  prepareText:(text,scope,actorId)=>{
   for(const [id,c]of candidates)if(c.expiresAt<now())candidates.delete(id);if(candidates.size>=3)throw Error('Close an earlier attachment preview first.');
   if(typeof text!=='string'||Buffer.byteLength(text)>1024*1024)throw Error('Text preview limit is 1 MiB.');
   const bytes=Buffer.from(redactLabText(text)),token=randomUUID();candidates.set(token,{token,scope,actorId,bytes,ext:'.log',text:true,expiresAt:now()+300000});
   return {token,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),type:'.log',text:bytes.toString('utf8'),preview:null,requiresExternalPreview:false};
  },
  captureText:async(text,scope,actorId,options)=>{
   const c=api.prepareText(text,scope,actorId);try{return await api.commit(c.token,scope,actorId,{...options,redactedText:c.text});}finally{api.discard(c.token);}
  },
  prepare:async(file,scope,actorId)=>{
   for(const [id,c]of candidates)if(c.expiresAt<now())candidates.delete(id);if(candidates.size>=3)throw Error('Close an earlier attachment preview first.');
   const stat=await regularFile(file);if(stat.size>MAX)throw Error('Attachment limit is 128 MiB.');const ext=path.extname(file).toLowerCase();const text=['.txt','.log','.json','.xml','.csv','.md'].includes(ext);if(text&&stat.size>1024*1024)throw Error('Text preview limit is 1 MiB; trim and redact logs first.');
   if(!text&&!['.wasm','.png','.jpg','.jpeg','.webp','.mp4','.webm','.zip','.exe','.msi','.apk','.aab','.ipa','.dmg','.appimage'].includes(ext))throw Error('Unsupported attachment type.');
   let bytes=await fs.readFile(file);if(text)bytes=Buffer.from(redactLabText(bytes.toString('utf8')));const token=randomUUID(),c={token,scope,actorId,bytes,ext,text,expiresAt:now()+300000};candidates.set(token,c);
   return {token,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),type:ext,text:text?bytes.toString('utf8'):null,preview:['.png','.jpg','.jpeg','.webp'].includes(ext)&&bytes.length<4*1024*1024?'data:image/'+(ext==='.jpg'?'jpeg':ext.slice(1))+';base64,'+bytes.toString('base64'):null,requiresExternalPreview:!text&&(!['.png','.jpg','.jpeg','.webp'].includes(ext)||bytes.length>=4*1024*1024)};
  },
  discard:token=>candidates.delete(token),
  commit:(token,scope,actorId,{label,days,redactedText}={})=>lock(async()=>{
   const c=candidates.get(token);if(!c||!same(c.scope,scope)||c.actorId!==actorId||c.expiresAt<now())throw Error('Attachment preview expired or changed scope.');if(!Number.isInteger(days)||days<1||days>365)throw Error('Retention must be 1-365 days.');
   const name=labText(label,160);if(!name)throw Error('Use a non-sensitive evidence label.');const bytes=c.text?Buffer.from(labText(redactedText,1024*1024)):c.bytes;const rows=await load();if(rows.length>=500)throw Error('Evidence capacity reached.');
   const id=randomUUID(),record={id,projectId:scope.projectId,...(scope.contextId?{contextId:scope.contextId}:{}),actorId,name,...(c.manifest?{buildManifest:c.manifest}:{}),type:c.ext,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),chunks:Math.ceil(bytes.length/CHUNK),createdAt:new Date(now()).toISOString(),expiresAt:now()+days*86400000,purged:false};
   await fs.mkdir(root,{recursive:true});if((await fs.lstat(root)).isSymbolicLink())throw Error('Unsafe vault.');
   for(let i=0;i<record.chunks;i++)await writeAtomic(path.join(root,id+'-'+i+'.json'),{version:1,sealed:protection.seal(bytes.subarray(i*CHUNK,(i+1)*CHUNK).toString('base64'))});rows.push(record);await save(rows);candidates.delete(token);return visible(record);
  }),
  list:(scope,actorId)=>lock(async()=>(await load()).filter(r=>same(r,scope)&&r.actorId===actorId).map(visible)),
  read:(id,scope,actorId,admin=false)=>lock(async()=>{
   const r=(await load()).find(r=>r.id===id&&same(r,scope)&&(r.actorId===actorId||admin));if(!r||r.purged||r.expiresAt<=now())throw Error('Evidence is unavailable or expired.');const chunks=[];for(let i=0;i<r.chunks;i++){const f=path.join(root,id+'-'+i+'.json');if((await regularFile(f)).size>1024*1024)throw Error('Unsafe evidence chunk.');const e=JSON.parse(await fs.readFile(f,'utf8'));if(e.version!==1)throw Error('Unsupported evidence chunk.');chunks.push(Buffer.from(protection.open(e.sealed),'base64'));}const bytes=Buffer.concat(chunks);if(bytes.length!==r.size||createHash('sha256').update(bytes).digest('hex')!==r.sha256)throw Error('Evidence integrity check failed.');return {record:visible(r),bytes};
  }),
  chunk:(id,scope,actorId,admin,index)=>lock(async()=>{
   if(!Number.isInteger(index)||index<0)throw Error('Invalid evidence chunk index.');const r=(await load()).find(r=>r.id===id&&same(r,scope)&&(r.actorId===actorId||admin));const offset=index*65536;if(!r||r.purged||r.expiresAt<=now()||offset>=r.size)throw Error('Evidence unavailable or chunk outside bounds.');const slot=Math.floor(offset/CHUNK),file=path.join(root,id+'-'+slot+'.json');if((await regularFile(file)).size>1024*1024)throw Error('Unsafe encrypted chunk.');const e=JSON.parse(await fs.readFile(file,'utf8'));if(e.version!==1)throw Error('Unsupported chunk.');const bytes=Buffer.from(protection.open(e.sealed),'base64');if(bytes.length!==Math.min(CHUNK,r.size-slot*CHUNK))throw Error('Evidence chunk integrity failed.');return {id,index,size:r.size,sha256:r.sha256,data:bytes.subarray(offset%CHUNK,Math.min(bytes.length,offset%CHUNK+65536)).toString('base64')};
  }),
  purge:(id,scope,actorId,admin=false)=>lock(async()=>{const rows=await load(),r=rows.find(r=>r.id===id&&same(r,scope)&&(r.actorId===actorId||admin));if(!r)throw Error('Evidence cleanup denied.');for(let i=0;i<r.chunks;i++)await fs.rm(path.join(root,r.id+'-'+i+'.json'),{force:true});r.purged=true;r.purgedAt=new Date(now()).toISOString();await save(rows);return visible(r);})
 };return api;
}

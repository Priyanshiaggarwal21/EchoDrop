import {CONTENT_CHUNK} from '../../../packages/transfer/secure-content.mjs';
import {sha256File} from '../../../packages/transfer/browser-sha256.js';
import {projectBytes,chunkReader} from './browser-omni.mjs';
import {filePath} from './browser-sync.mjs';
import {sha} from './browser-omni-store.mjs';
import {access,recoveryKey,localBackupState} from './browser-workspace.mjs';
export const header=new TextEncoder().encode('EchoDrop workspace files v2\n');
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
function catalog(state,rows){
 check(Array.isArray(rows)&&rows.length<=4096,'Invalid recovery catalog.');const paths=new Set(),directories=new Set();
 for(const r of rows){check(Object.keys(r).sort().join()==='head,path,project,verified'&&state.projects.some(p=>p.id===r.project)&&r.path===filePath(r.head)&&!paths.has(r.project+r.path)&&Array.isArray(r.verified)&&r.verified.length<=128,'Invalid recovery file.');
  const key=r.project+r.path;
  check(!directories.has(key),'File and directory paths conflict.');
  for(let pos=key.indexOf('/');pos>=0;pos=key.indexOf('/',pos+1)){const dir=key.slice(0,pos);check(!paths.has(dir),'File shadows a directory.');directories.add(dir);}
  paths.add(key);const hashes=new Set();for(const v of r.verified){check(filePath(v)===r.path&&!hashes.has(v.name+v.hash),'Invalid version history.');hashes.add(v.name+v.hash);}
  check(r.verified.some(v=>v.name===r.head.name&&v.hash===r.head.hash&&v.size===r.head.size),'Fetch pending file bytes before backup.');
 }
 for(const c of state.recoveredCheckpoints??[])for(const f of c.approval.body[6]){
  const row=rows.find(r=>r.project===c.project&&r.path===filePath(f));
  check(row?.verified.some(v=>v.name===f.name&&v.hash===f.hash&&v.size===f.size),'Protected version missing from recovery catalog.');
 }
}
function nonce(index){const iv=new Uint8Array(12);new DataView(iv.buffer).setBigUint64(4,BigInt(index));return iv;}
const algo=i=>({name:'AES-GCM',iv:nonce(i),additionalData:header});
export async function writeRecovery(workspace,rows,secret,sink){
 catalog(workspace,rows);
 const salt=crypto.getRandomValues(new Uint8Array(16)),key=await recoveryKey(secret,salt),parts=[];let size=0,index=0;
 async function write(bytes){size+=bytes.byteLength;check(sink||size<=64*1024*1024,'Choose streaming backup for archives over 64 MiB.');if(sink)await sink.write(bytes);else parts.push(bytes);}
 async function frame(data){const cipher=await crypto.subtle.encrypt(algo(index++),key,data);const n=new Uint8Array(4);new DataView(n.buffer).setUint32(0,cipher.byteLength);await write(n);await write(cipher);}
 const metadata=new TextEncoder().encode(JSON.stringify({workspace,rows}));check(metadata.length<=64*1024*1024,'Recovery metadata exceeds 64 MiB.');
 const chunks=new Map();
 await write(header);await write(salt);await frame(metadata);
 for(const row of rows)for(const v of row.verified){
  const source=await projectBytes(row.project,v,null,true);try{
   const reader=chunkReader(source,v,source.hashes);check(await sha256File(reader)===v.hash,'Recovery source integrity failed.');
   for(let i=0;i<v.size;i+=CONTENT_CHUNK){
    const hash=source.hashes[i/CONTENT_CHUNK],ref=chunks.get(hash);
    if(ref!==undefined){const pointer=new Uint8Array(5);pointer[0]=1;new DataView(pointer.buffer).setUint32(1,ref);await frame(pointer);}
    else{const bytes=new Uint8Array(await reader.slice(i).arrayBuffer()),literal=new Uint8Array(bytes.length+1);literal.set(bytes,1);if(chunks.size<65536)chunks.set(hash,index);await frame(literal);}
   }
  }finally{source.close();}
 }
 await frame(new Uint8Array());return new Blob(parts,{type:'application/octet-stream'});
}
export async function readRecovery(file,secret){
 check(!(await access()).projects.length,'Restore requires an empty workspace.');let pos=header.length,index=0;
 async function take(n){check(pos+n<=file.size,'Truncated recovery archive.');const data=await file.slice(pos,pos+n).arrayBuffer();pos+=n;return data;}
 const key=await recoveryKey(secret,new Uint8Array(await take(16)));
 async function frame(max){const n=new DataView(await take(4)).getUint32(0);check(n>=16&&n<=max+16,'Invalid recovery frame.');try{return await crypto.subtle.decrypt(algo(index++),key,await take(n));}catch{throw Error('Incorrect passphrase or damaged recovery archive.');}}
 const {workspace,rows}=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await frame(64*1024*1024)));await localBackupState(workspace);catalog(workspace,rows);
 const literals=new Map();
 for(const row of rows)for(const v of row.verified){
  const source=await projectBytes(row.project,v,crypto.randomUUID());try{
   const hashes=[];for(let offset=0;offset<v.size;offset+=CONTENT_CHUNK){
    const length=Math.min(CONTENT_CHUNK,v.size-offset),at=pos,seq=index;let decoded=new Uint8Array(await frame(Math.max(5,length+1)));
    if(decoded[0]===1&&decoded.length===5){const ref=new DataView(decoded.buffer).getUint32(1),loc=literals.get(ref);check(loc&&loc.length===length,'Invalid chunk reference.');decoded=new Uint8Array(await crypto.subtle.decrypt(algo(ref),key,await file.slice(loc.at+4,loc.at+4+length+17).arrayBuffer()));}
    else if(literals.size<65536)literals.set(seq,{at,length});
    check(decoded[0]===0,'Invalid recovery chunk type.');const bytes=decoded.subarray(1);check(bytes.byteLength===length,'Incomplete recovery chunk.');
    const hash=await sha(bytes),i=hashes.length;hashes.push(hash);if((await source.read(i))?.hash!==hash)await source.write(i,bytes,hash,async()=>{});
   }
   check(await sha256File(chunkReader(source,v,hashes))===v.hash,'Recovered file hash mismatch.');await source.finish(async()=>{},hashes);
  }finally{source.close();}
 }
 check(!(await frame(0)).byteLength&&pos===file.size,'Invalid end of recovery archive.');
 await access(s=>{check(!s.projects.length,'Restore requires an empty workspace.');Object.assign(s,workspace,{syncFiles:rows});});
}

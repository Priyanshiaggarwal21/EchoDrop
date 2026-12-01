import {openBrowserWorkspaceDatabase} from './browser-workspace.mjs';
import {CONTENT_CHUNK} from '../../../packages/transfer/secure-content.mjs';
const encoder=new TextEncoder();
export const sha=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
export const binding=values=>sha(encoder.encode(JSON.stringify(values)));
const request=r=>new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});

// The filename reservation and its session fence share the chunk write transaction.
export class IncomingFile {
 static async reserve(meta, namespace, session,readOnly=false){
  const db=await openBrowserWorkspaceDatabase();
  const incoming=new IncomingFile();
  Object.assign(incoming,{db,meta,session,slot:['omni-name',await binding([namespace,meta.name.normalize('NFC').toLowerCase()])]});
  try {
   incoming.key=await request(db.transaction('workspace').objectStore('workspace').get('key'));
   if(!incoming.key || incoming.key.extractable!==false)throw Error('Local workspace key unavailable.');
   if(readOnly){
    const row=await request(db.transaction('workspace').objectStore('workspace').get(incoming.slot));
    if(!row?.complete||row.id!==meta.id||row.hashes?.length!==Math.ceil(meta.size/CONTENT_CHUNK))throw Error('Verified file bytes unavailable.');
    incoming.hashes=row.hashes;return incoming;
   }
   await incoming.transaction((store,row)=>{
    if(row && row.id!==meta.id)throw Error('A different received file already has this name.');
    store.put({...row,id:meta.id,session},incoming.slot);
   },false);
   return incoming;
  }catch(error){db.close();throw error;}
 }
 transaction(operation,fenced=true){
  return new Promise((ok,fail)=>{
   const tx=this.db.transaction('workspace','readwrite'),store=tx.objectStore('workspace');
   let problem;
   tx.onabort=()=>fail(problem??tx.error??Error('Transfer storage write interrupted.'));
   tx.oncomplete=ok;
   const read=store.get(this.slot);
   read.onsuccess=()=>{
    try{
     const row=read.result;
     if(fenced&&(row?.id!==this.meta.id||row.session!==this.session))throw Error('Transfer superseded by another session.');
     operation(store,row);
    }catch(e){problem=e;tx.abort();}
   };
  });
 }
 chunkKey(i){return ['omni-chunk',this.meta.id,i];}
 aad(i,hash){return encoder.encode(JSON.stringify(this.chunkKey(i).concat(hash)));}
 async read(i){
  const row=await request(this.db.transaction('workspace').objectStore('workspace').get(this.chunkKey(i)));
  if(!row)return null;
  try{
   const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:this.aad(i,row.hash)},this.key,row.data);
   if(bytes.byteLength!==Math.min(CONTENT_CHUNK,this.meta.size-i*CONTENT_CHUNK)||await sha(bytes)!==row.hash)return null;
   return {bytes,hash:row.hash};
  }catch(error){if(error.name==='OperationError'||error.name==='TypeError')return null;throw error;}
 }
 async write(i,bytes,hash,guard){
  if(await sha(bytes)!==hash)throw Error('Received chunk SHA-256 mismatch.');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:this.aad(i,hash)},this.key,bytes);
  await guard();
  await this.transaction((store,row)=>{
   if(row.complete && row.hashes?.[i]!==hash)throw Error('Completed file overwrite blocked.');
   store.put({iv,data,hash},this.chunkKey(i));
  });
 }
 async finish(guard,hashes){
  await guard();
  await this.transaction((store,row)=>store.put({...row,complete:true,hashes},this.slot));
 }
 async discard(){
  await this.transaction((store,row)=>{
   if(row.complete)throw Error('Completed files are protected from cancellation.');
   store.delete(IDBKeyRange.bound(this.chunkKey(0),this.chunkKey(Number.MAX_SAFE_INTEGER)));
   store.delete(this.slot);
  });
 }
 close(){this.db.close();}
}

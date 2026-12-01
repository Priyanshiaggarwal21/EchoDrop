import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {CONTENT_CHUNK} from '../../packages/transfer/secure-content.mjs';
import {regularFile,writeAtomic} from './secure-content-store.mjs';
import {scanFile} from '../../packages/transfer/secret-scan.mjs';
import {digest} from './migration-standby.mjs';

const {requireSpace,transferPolicy}=createRequire(import.meta.url)('../../packages/transfer/limits.cjs');
export const payloadHash=bytes=>createHash('sha256').update(bytes).digest('hex');

// Scan bounded UTF-8 windows with overlap. Reject credential introducers even if
// arbitrary whitespace, punctuation or the actual secret falls in the next chunk.
export function streamingScanner(name){
 const decoder=new TextDecoder('utf-8',{fatal:true});let tail='';
 return async(bytes,last)=>{
  const text=tail+decoder.decode(bytes,{stream:!last});
  if(/password|api[_-]?key|client[_-]?secret|access[_-]?token|authorization|private[_-]?key|-----BEGIN|\bBearer\b/i.test(text)||name.toLowerCase().endsWith('.echoproject'))throw Error('Uninspectable or credential-like migration payload.');
  for(let i=0;i<text.length;i+=128*1024){
   const window=text.slice(Math.max(0,i-512),i+128*1024);
   if((await scanFile(new File([window],name))).needsConfirmation)throw Error('Secret-like or uninspectable migration content.');
  }
  tail=text.slice(-512);
 };
}
async function directory(folder){
 await fs.mkdir(folder,{recursive:true});const st=await fs.lstat(folder);
 if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unsafe staging directory.');
}
export async function receiveMigrationChunks(file,protection,pkg,fetchChunk){
 const key=digest(pkg.manifest),base=file+'.standby';
 await directory(base);
 const transaction=path.join(base,pkg.graph.offer.statement.id);
 await directory(transaction);
 const folder=path.join(transaction,key);await directory(folder);
 const snapshots=await fs.readdir(transaction);
 if(snapshots.length!==1||snapshots[0]!==key)throw Error('Interrupted migration belongs to a different manifest. Start a new transaction.');

 const policy=transferPolicy();let total=0;
 for(const {record,chunks} of pkg.parts.content){
  if(!chunks)continue;
  total+=record.size;
  if(record.size>policy.maxFileBytes||total>policy.quotaBytes)throw Error('Migration storage policy exceeded.');
  const whole=createHash('sha256'),scan=streamingScanner(record.name);
  for(const [index,expected] of chunks.entries()){
   const slot=path.join(folder,record.id+'-'+index+'.json');
   let exists=true;
   try{if((await regularFile(slot)).size>3*CONTENT_CHUNK)throw Error('Encrypted staging slot exceeds bounds.');}
   catch(e){if(e.code!=='ENOENT')throw e;exists=false;}
   const binding={manifest:key,id:record.id,index};
   let value;
   if(exists)value=JSON.parse(protection.open(JSON.parse(await fs.readFile(slot,'utf8')).sealed));
   else value=await fetchChunk(binding);
   if(value.manifest!==key||value.id!==record.id||value.index!==index||typeof value.data!=='string')throw Error('Migration chunk binding mismatch.');
   const bytes=Buffer.from(value.data,'base64');
   if(bytes.length!==Math.min(CONTENT_CHUNK,record.size-index*CONTENT_CHUNK)||bytes.toString('base64')!==value.data||payloadHash(bytes)!==expected)throw Error('Migration chunk failed integrity verification.');
   await scan(bytes,index===chunks.length-1);whole.update(bytes);
   if(!exists){
    const sealed=protection.seal(JSON.stringify({...binding,data:value.data}));
    await requireSpace(fs,folder,Buffer.byteLength(sealed)+1024,policy.reserveBytes);
    await writeAtomic(slot,{sealed});
   }
  }
  if(whole.digest('hex')!==record.sha256)throw Error('Incomplete staged file or whole-file digest mismatch.');
 }
}

import {sha256File} from '../../../packages/transfer/browser-sha256.js';
import {CONTENT_CHUNK,contentHash,safeContentName} from '../../../packages/transfer/secure-content.mjs';
import {pairingPolicy} from './browser-workspace.mjs';
import {checkLocalFile,commitLocalFile,fileAuthority,fileList,filePath} from './browser-sync.mjs';
import {IncomingFile,binding,sha} from './browser-omni-store.mjs';

const MAX=1024**3, HEADER=40, FRAME=16*1024;
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
function metadata(name,size,hash){
 safeContentName(name);
 check(!/[\u202a-\u202e\u2066-\u2069]/.test(name)&&new TextEncoder().encode(name).length<=240,'Unsupported filename.');
 check(Number.isSafeInteger(size)&&size>=0&&size<=MAX&&contentHash(hash),'Invalid file metadata (1 GiB maximum).');
}
export async function projectBytes(project,meta,session,readonly=false){
 const namespace=['EchoDrop project file v1',project,meta.hash];
 const id=await binding([...namespace,meta.name,meta.size]);
 return IncomingFile.reserve({...meta,id},namespace,session,readonly);
}
export function chunkReader(source,meta,hashes){
 return {size:meta.size,name:meta.name,slice:offset=>({arrayBuffer:async()=>{
  const i=offset/CONTENT_CHUNK,row=await source.read(i);check(row&&row.hash===hashes[i],'Verified file chunk missing or damaged.');return row.bytes;
 }})};
}
export async function importProjectFile(project,file,base,confirm=async()=>false,relative=file.webkitRelativePath||file.name){
 check(file instanceof File,'Select a project file.');const name=relative.normalize('NFC');filePath({name,size:file.size,hash:'0'.repeat(64)});
 const {scanFile}=await import('../../../packages/transfer/secret-scan.mjs');const scan=await scanFile(file);
 check(!scan.needsConfirmation||await confirm(scan)===true,'Secret-Safe review required.');
 await checkLocalFile(project,{name,size:file.size,hash:'0'.repeat(64)},base);
 const meta={name,size:file.size,hash:await sha256File(file)};
 const source=await projectBytes(project,meta,crypto.randomUUID());
 try{
  const hashes=[];
  for(let offset=0,i=0;offset<meta.size;offset+=CONTENT_CHUNK,i++){
   const bytes=await file.slice(offset,offset+CONTENT_CHUNK).arrayBuffer(),hash=await sha(bytes);
   if((await source.read(i))?.hash!==hash)await source.write(i,bytes,hash,async()=>{});
   hashes.push(hash);
  }
  check(await sha256File(chunkReader(source,meta,hashes))===meta.hash,'File changed during capture.');
  await source.finish(async()=>{},hashes);await commitLocalFile(project,meta,base);
 }finally{source.close();}
}
export class BrowserOmni {
 constructor(pair){this.pair=pair;this.phase='idle';this.bytes=0;}
 state(phase){this.phase=phase;this.pair.update(this.pair.phase);}
 async authorize(){
  const p=this.pair;p.live();check(p.approved,'Mutual approval required.');
  if(this.projectMeta)await fileAuthority(p,this.projectMeta,this.sending);
  else await pairingPolicy('check',p.peer.fingerprint,p.host?p.scope:null);p.live();
 }
 async identity(sending,name,size,hash){
  const p=this.pair,local=await sha(Uint8Array.from(p.pub.match(/../g),s=>parseInt(s,16)));
  const peer=p.peer.fingerprint;
  this.namespace=[p.scope,p.host?local:peer];
  return binding(['EchoDrop OmniDrop 1',...this.namespace,sending?local:peer,sending?peer:local,name,size,hash]);
 }
 reset(){
  check(['idle','complete'].includes(this.phase),'Finish or disconnect the current transfer first.');
  this.stored?.close();this.stored=null;this.projectMeta=null;this.incoming?.close();this.incoming=null;this.meta=null;this.file=null;this.buffer=null;this.part=null;
  this.bytes=0;this.index=0;this.nextOffset=0;this.digest=null;this.sentBytes=0;this.hashes=[];
 }
 wire(action,...args){
  const p=this.pair;p.live();check(p.approved,'Transfer approval expired.');
  p.send(['omni',[p.transcript,p.scope,this.meta.id,action,...args]]);
 }
 async offer(file){
  await this.authorize();check(file instanceof File,'Select a file to send.');
  metadata(file.name,file.size,'0'.repeat(64));this.reset();this.sending=true;this.file=file;this.state('hashing');
  try{
   const hash=await sha256File(file,{stopped:()=>this.pair.phase==='closed'});
   const id=await this.identity(true,file.name,file.size,hash);
   await this.authorize();this.meta={id,name:file.name,size:file.size,hash};this.state('offered');this.wire('offer',file.name,file.size,hash);
  }catch(e){this.pair.close(e.message);throw e;}
 }
 async offerProject(meta){
  const local=await fileAuthority(this.pair,meta,true);this.reset();this.projectMeta=meta;this.sending=true;this.state('checking');
  try{
   this.stored=await projectBytes(local,meta,null,true);this.file=chunkReader(this.stored,meta,this.stored.hashes);
   const id=await this.identity(true,meta.name,meta.size,meta.hash);this.meta={...meta,id};
   await this.authorize();this.state('offered');this.wire('project-file',meta.name,meta.size,meta.hash);
  }catch(e){this.pair.close(e.message);throw e;}
 }
 async consent(){
  check(this.phase==='incoming','No pending file offer.');this.state('checking');
  try{
   await this.authorize();
   this.incoming=this.projectMeta?await projectBytes(await fileAuthority(this.pair,this.projectMeta,false),this.projectMeta,this.pair.transcript):await IncomingFile.reserve(this.meta,this.namespace,this.pair.transcript);
   await this.authorize();await this.next();
  }catch(e){this.incoming?.close();this.pair.close(e.message);throw e;}
 }
 get count(){return Math.ceil(this.meta.size/CONTENT_CHUNK);}
 get length(){return Math.min(CONTENT_CHUNK,this.meta.size-this.index*CONTENT_CHUNK);}
 get frameSize(){
  const n=this.pair.pc.sctp?.maxMessageSize;
  check(typeof n==='number'&&(n===0||n>=1024),'Unsupported negotiated message size.');
  return Math.min(FRAME,n||FRAME);
 }
 async next(){
  this.bytes=Math.min(this.meta.size,this.index*CONTENT_CHUNK);
  if(this.index===this.count){
   this.state('verifying');
   const hash=await this.verify();
   check(hash===this.meta.hash,'Complete file SHA-256 mismatch. Cancel the partial file or retry with the original.');
   await this.incoming.finish(()=>this.authorize(),this.hashes);if(this.projectMeta){const p=await fileAuthority(this.pair,this.projectMeta,false,true);void import('./browser-baselines.mjs').then(m=>m.maintainProtected(p)).catch(()=>{});}this.wire('done',hash);this.state('complete');return;
  }
  this.state('checking');this.wire('inspect',this.index);
 }
 async verifiedChunk(index){
  const chunk=await this.incoming.read(index);
  check(chunk && chunk.hash===this.hashes[index],'Verified chunk missing or damaged. Reoffer the original file.');return chunk.bytes;
 }
 verify(){
  const reader={size:this.meta.size,slice:offset=>({arrayBuffer:()=>this.verifiedChunk(offset/CONTENT_CHUNK)})};
  return sha256File(reader,{stopped:()=>this.pair.phase==='closed'});
 }
 async control(value){
  check(Array.isArray(value)&&value.length>=4,'Invalid transfer frame.');
  const [session,scope,id,action,...args]=value;
  check(session===this.pair.transcript&&scope===this.pair.scope&&contentHash(id),'Transfer session or project mismatch.');
  if(action==='offer'||action==='project-file'){
   check(args.length===3,'Invalid file offer.');if(action==='project-file')filePath({name:args[0],size:args[1],hash:args[2]});else metadata(...args);this.reset();this.sending=false;
   const [name,size,hash]=args;
   check(await this.identity(false,name,size,hash)===id,'Transfer identity mismatch.');
   if(action==='project-file'){this.projectMeta={name,size,hash};await fileAuthority(this.pair,this.projectMeta,false);}
   this.meta={name,size,hash,id};this.state('incoming');
   const requested=this.pair.sync?.requestedFile;
   if(action==='project-file'&&requested?.name===name&&requested.hash===hash&&requested.size===size){
    this.pair.sync.requestedFile=null;await this.consent();
   }
   return;
  }
  check(id===this.meta?.id,'Wrong transfer ID.');
  if(action==='cancel'){
   if(this.incoming && this.phase!=='complete')await this.incoming.discard();
   this.wire('cancelled');this.state('cancelled');return;
  }
  if(action==='cancelled' && this.phase==='cancelling'){this.state('cancelled');return;}
  if(this.phase==='cancelling'||this.phase==='cancelled')return;
  if(this.sending){
   if(action==='inspect'){
    const i=args[0];
    check(args.length===1&&Number.isInteger(i)&&i===this.index&&i<this.count&&['offered','sending'].includes(this.phase),'Unexpected chunk request.');
    this.bytes=i*CONTENT_CHUNK;this.state('sending');
    this.part=await this.file.slice(i*CONTENT_CHUNK,i*CONTENT_CHUNK+CONTENT_CHUNK).arrayBuffer();
    const hash=await sha(this.part);await this.authorize();this.wire('descriptor',i,hash);
    this.index++;return;
   }
   if(action==='need'){
    const i=args[0];check(this.phase==='sending'&&this.part&&args.length===1&&i===this.index-1,'Invalid or duplicate chunk request.');
    await this.push(i,this.part);this.part=null;return;
   }
   if(action==='done'){
    check(['offered','sending'].includes(this.phase)&&this.index===this.count&&args.length===1&&args[0]===this.meta.hash,'Invalid completion receipt.');
    this.part=null;this.file=null;this.stored?.close();this.bytes=this.meta.size;this.state('complete');return;
   }
  }else if(action==='descriptor'){
   const [index,hash]=args;
   check(this.phase==='checking'&&args.length===2&&this.index===index&&contentHash(hash),'Invalid chunk descriptor.');
   this.hashes[index]=hash;const stored=await this.incoming.read(index);await this.authorize();
   if(stored?.hash===hash){this.index++;await this.next();return;}
   this.buffer=new Uint8Array(this.length);this.nextOffset=0;this.digest=hash;
   this.state('receiving');this.wire('need',index);return;
  }
  throw Error('Unexpected transfer command or missing consent.');
 }
 async push(index,part){
  const p=this.pair,ch=p.channel,max=this.frameSize-HEADER;
  const tag=Uint8Array.from(this.meta.id.match(/../g),s=>parseInt(s,16));
  for(let offset=0;offset<part.byteLength;){
   p.live();
   if(this.phase!=='sending')return;
   const deadline=Date.now()+12000;
   while(ch.bufferedAmount>128*1024){
    p.live();check(Date.now()<deadline,'DataChannel stalled. Reconnect to resume.');await wait(8);
   }
   await this.authorize();
   for(let batch=0;batch<8&&offset<part.byteLength;batch++){
    if(this.phase!=='sending')return;
    const size=Math.min(max,part.byteLength-offset),frame=new Uint8Array(size+HEADER);
    frame.set(tag);const view=new DataView(frame.buffer);view.setUint32(32,index);view.setUint32(36,offset);
    frame.set(new Uint8Array(part,offset,size),HEADER);ch.send(frame);offset+=size;this.sentBytes+=size;
   }
  }
 }
 async binary(packet){
  this.pair.live();
  if(this.phase==='cancelling'||this.phase==='cancelled')return;
  check(this.pair.approved&&this.phase==='receiving'&&this.buffer,'File data without receive consent.');
  const size=packet.byteLength-HEADER,view=new DataView(packet);
  check(size>0&&size<=this.frameSize-HEADER&&view.getUint32(32)===this.index&&view.getUint32(36)===this.nextOffset
   &&size<=this.buffer.length-this.nextOffset,'Duplicate, missing or oversized frame.');
  const tag=Array.from(new Uint8Array(packet,0,32),b=>b.toString(16).padStart(2,'0')).join('');
  check(tag===this.meta.id,'Wrong binary transfer binding.');
  this.buffer.set(new Uint8Array(packet,HEADER),this.nextOffset);this.nextOffset+=size;
  if(this.nextOffset===this.buffer.length){
   const bytes=this.buffer;this.buffer=null;
   await this.authorize();await this.incoming.write(this.index,bytes,this.digest,async()=>{await this.authorize();check(this.phase==='receiving','Transfer was cancelled.');});
   if(this.phase!=='receiving')return;
   this.index++;await this.next();
  }
 }
 pause(){this.pair.close('Transfer paused. Reconnect and reselect the original file to resume.');}
 async cancel(){
  await this.authorize();check(this.meta&&this.phase!=='complete','No partial transfer to cancel.');
  this.state('cancelling');
  if(this.incoming)await this.incoming.discard();
  this.wire('cancel');
 }
 close(){this.stored?.close();this.buffer=null;this.part=null;this.file=null;this.incoming?.close();}
 async previewFile(projectId){
  const {previewSizeLimit}=await import('./browser-preview.mjs');
  const source=this.incoming,meta=this.meta;
  const guard=async()=>{
   await this.authorize();
   check(this.phase==='complete'&&!this.sending&&source===this.incoming&&meta===this.meta&&projectId===this.pair.scope,'Verified file in the approved project required.');
  };
  await guard();check(meta.size<=previewSizeLimit(meta.name),'File exceeds preview size limit.');
  const chunks=[];
  for(let i=0;i<this.count;i++){await guard();chunks.push(await this.verifiedChunk(i));}
  const file=new File(chunks,meta.name);
  check(file.size===meta.size&&await sha(await file.arrayBuffer())===meta.hash,'Preview file integrity mismatch.');
  await guard();return file;
 }
 async save(){
  check(!this.sending&&this.phase==='complete','Verified received file required.');
  const source=this.incoming;
  return saveVerified(this.meta,this.hashes,i=>source.read(i),async()=>{
   await this.authorize();check(this.incoming===source,'File selection changed.');
  });
 }
}
export async function saveProjectFile(project,meta){
 const authorize=async()=>{const rows=await fileList(project);check(rows.some(r=>r.path===filePath(meta)&&r.verified.some(v=>v.hash===meta.hash&&v.size===meta.size&&v.name===meta.name)),'Verified project file unavailable.');};
 await authorize();
 // Open per read so cancellation or an abandoned download leaves no database handle.
 return saveVerified(meta,Array.from({length:Math.ceil(meta.size/CONTENT_CHUNK)}),async i=>{
  const source=await projectBytes(project,meta,null,true);
  try{const row=await source.read(i);check(row&&row.hash===source.hashes[i],'File chunk integrity mismatch.');return row;}finally{source.close();}
 },authorize);
}
async function saveVerified(meta,hashes,read,authorize){
 const verified=async i=>{await authorize();const row=await read(i);check(row&&(!hashes[i]||row.hash===hashes[i]),'Verified chunk missing or damaged.');return row.bytes;};
 const picker=globalThis.showSaveFilePicker;
 if(typeof picker==='function'){
  const handle=await picker({suggestedName:meta.name.split('/').at(-1)});await authorize();check((await handle.getFile()).size===0,'Choose a new empty file.');
  const dest=await handle.createWritable({mode:'exclusive'});
  try{
   check((await handle.getFile()).size===0,'Destination changed. Overwriting is blocked.');
   for(let i=0;i<hashes.length;i++)await dest.write(await verified(i));
   const digest=await sha256File({size:meta.size,slice:offset=>({arrayBuffer:()=>verified(offset/CONTENT_CHUNK)})});
   check(digest===meta.hash,'Stored file integrity verification failed.');await authorize();await dest.close();
  }catch(e){await dest.abort().catch(()=>{});throw e;}return;
 }
  const worker=navigator.serviceWorker?.controller;
  check(worker,'Open the installed offline workspace to download in this browser.');

  let index=0;
  const stream=new ReadableStream({
   pull:async controller=>{
    await authorize();
    if(index===hashes.length){controller.close();return;}
    controller.enqueue(new Uint8Array(await verified(index++)));
   }
  },{highWaterMark:0});
  const channel=new MessageChannel();
  const url=await new Promise((ok,fail)=>{
   const timer=setTimeout(()=>{channel.port1.close();fail(Error('Download worker unavailable. Reopen the workspace.'));},5000);
   channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();ok(e.data);};
   try{worker.postMessage({type:'omnidrop-download',stream,name:meta.name.split('/').at(-1),size:meta.size},[stream,channel.port2]);}
   catch(error){clearTimeout(timer);channel.port1.close();fail(error);}
  });
  const frame=document.createElement('iframe');
  frame.hidden=true;frame.referrerPolicy='origin';frame.src=url;document.body.appendChild(frame);
  setTimeout(()=>frame.remove(),60000);
 }

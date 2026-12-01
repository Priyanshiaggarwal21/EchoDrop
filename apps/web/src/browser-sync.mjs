import {addApproval,verifyApproval,ledger,maintainProtected} from './browser-baselines.mjs';
import {safeContentName,contentHash} from '../../../packages/transfer/secure-content.mjs';
import {access,owner,touch,addProject,addContext,record} from './browser-workspace.mjs';
import {isProjectId,validateProjectInput,validateProjectPatch} from '../../../packages/core/projects.mjs';
import {cleanName,contextAccess} from '../../../packages/core/collaboration.mjs';

const demand=(ok,message)=>{if(!ok)throw Error(message);};
const peerId=id=>typeof id==='string'&&/^[0-9a-f]{64}$/.test(id);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function filePath(meta){
 demand(meta&&Object.keys(meta).sort().join()==='hash,name,size'&&contentHash(meta.hash)&&Number.isSafeInteger(meta.size)&&meta.size>=0&&meta.size<=1024**3,'Invalid project file revision.');
 demand(typeof meta.name==='string'&&meta.name.length<=512,'Invalid project-relative path.');
 const parts=meta.name.split('/');demand(parts.length<=32&&parts.every(part=>part===part.normalize('NFC')&&!['.git','.ssh','.aws','.gnupg','node_modules'].includes(part.toLowerCase())),'Private or unsupported project directory.');
 for(const part of parts)safeContentName(part);
 demand(!/[\u202a-\u202e\u2066-\u2069]/.test(meta.name)&&new TextEncoder().encode(meta.name).length<=768,'Unsafe project filename.');
 return 'file/'+meta.name.normalize('NFC').toLowerCase();
}
function fileRow(s,p,path){return s.syncFiles?.find(r=>r.project===p&&r.path===path);}
function setFile(s,p,path,head){
 const row=fileRow(s,p,path);if(row){row.head=head;return;}
 s.syncFiles??=[];demand(!s.syncFiles.some(r=>r.project===p&&(r.path.startsWith(path+'/')||path.startsWith(r.path+'/'))),'File and directory paths conflict.');demand(s.syncFiles.length<4096,'Project file catalog capacity reached.');s.syncFiles.push({project:p,path,head,verified:[]});
}
export async function fileList(p){const s=await access();owner(s,p,true);return (s.syncFiles??[]).filter(r=>r.project===p);}
function retain(row,meta){
 if(!row.verified.some(v=>equal(v,meta))){demand(row.verified.length<128,'Retained file version limit reached.');row.verified.push(meta);}
}
function editableFile(s,p,path,base){
 owner(s,p);
 const projectLinks=(s.syncLinks??[]).filter(l=>l.local===p);
 demand(!projectLinks.some(l=>!l.host&&(!liveLink(s,l)||!l.grant?.files||l.grant.role!=='editor')),'Project file edit permission required.');
 const links=projectLinks.filter(l=>liveLink(s,l)),row=fileRow(s,p,path);
 demand((row?.head.hash??null)===base&&!links.some(l=>l.conflicts[path]),'File changed. Review the current version before replacing it.');
 return {row,links};
}
export async function checkLocalFile(p,meta,base){editableFile(await access(),p,filePath(meta),base);}
export function commitLocalFile(p,meta,base){
 const path=filePath(meta);return access(s=>{
  const {row,links}=editableFile(s,p,path,base);
  if(!equal(row?.head,meta))for(const l of links)if(l.grant?.files)record(l,path,meta);
  setFile(s,p,path,meta);retain(fileRow(s,p,path),meta);
 });
}
export function fileAuthority(pair,meta,sending,finished=false){
 const path=filePath(meta);
 return store(pair,finished,(s,l)=>{
  demand(l?.grant?.files&&pair.sync?.phase==='finished'&&pair.sync.dest===l.dest,'A current file-enabled sync round is required.');
  owner(s,l.local);demand((pair.host===sending||l.grant.role==='editor')&&!l.conflicts[path]&&equal(fileRow(s,l.local,path)?.head,meta),'File revision unavailable, unauthorized or conflicted.');
  if(finished)retain(fileRow(s,l.local,path),meta);
  return l.local;
 });
}
function fields(path,value){
 if(typeof path==='string'&&path.startsWith('baseline/')){demand(path==='baseline/'+value?.body?.[2]&&isProjectId(value.body[2]),'Invalid baseline revision.');return;}
 if(typeof path==='string'&&path.startsWith('file/')){demand(filePath(value)===path,'Invalid filename binding.');return;}
 if(path==='initial'){
  demand(Array.isArray(value)&&value.length===5,'Invalid initial project.');
  const [name,description,type,status,pinned]=value;
  validateProjectInput({name,description,type,origin:'new'});validateProjectPatch({status,pinned});return;
 }
 if(path==='archived'){demand(typeof value==='boolean','Invalid lifecycle.');return;}
 if(['name','description','status','pinned'].includes(path)){validateProjectPatch({[path]:value});return;}
 demand(typeof path==='string','Invalid change path.');
 const [wire,field,...extra]=path.split('/');
 demand(isProjectId(wire)&&!extra.length,'Unsupported change path.');
 if(field===undefined){
  demand(Array.isArray(value)&&value.length===2,'Invalid context.');cleanName(value[0]);cleanName(value[1],'Purpose',1000,false);
 }else if(field==='name')cleanName(value);
 else if(field==='purpose')cleanName(value,'Purpose',1000,false);
 else throw Error('Unsupported context field.');
}
function current(s,l,path){
 if(path.startsWith('file/'))return fileRow(s,l.local,path)?.head??null;
 const p=s.projects.find(p=>p.id===l.local);
 if(path==='archived')return !!p.archivedAt;
 if(!path.includes('/')&&!isProjectId(path))return p[path];
 const [wire,key]=path.split('/');
 const c=s.collaboration.contexts.find(c=>c.id===l.contexts[wire]&&c.projectId===l.local);
 if(!c){demand(!key,'Missing context dependency.');return null;}
 demand(contextAccess(s.collaboration,l.local,c.id,s.collaboration.localPrincipalId).canManage,'Local context management required.');
 return key?c[key]:[c.name,c.purpose];
}
function apply(s,l,path,value){
 if(path.startsWith('file/')){owner(s,l.local);setFile(s,l.local,path,value);return;}
 if(path==='initial'){
  demand(!s.projects.some(p=>p.id===l.local),'Destination identity already exists.');
  const [name,description,type,status,pinned]=value;
  Object.assign(addProject(s,{name,description,type,origin:'new'},l.local),{status,pinned});return;
 }
 const p=owner(s,l.local,path==='archived');
 if(path==='archived'){
  touch(p,p.updatedAt);if(value)p.archivedAt=p.updatedAt;else delete p.archivedAt;return;
 }
 if(isProjectId(path)){
  demand(!l.contexts[path],'Context creation replay.');
  l.contexts[path]=addContext(s.collaboration,p.id,{name:value[0],purpose:value[1]}).id;return;
 }
 const [wire,key]=path.split('/');
 if(key){
  current(s,l,path);
  const c=s.collaboration.contexts.find(c=>c.id===l.contexts[wire]);touch(c,c.updatedAt);c[key]=value;
 }else{touch(p,p.updatedAt);p[path]=value;}
}
function grantOf(input){
 if(input==null)return null;
 demand((Object.keys(input).sort().join()==='contexts,role'||['contexts,files,role','approvals,contexts,files,role','checkpoints,contexts,files,role'].includes(Object.keys(input).sort().join())&&input.files===true&&(input.checkpoints===undefined||input.checkpoints===true)&&(input.approvals===undefined||input.approvals===true&&input.role==='editor'))&&['viewer','editor'].includes(input.role),'Invalid member permission.');
 const c=input.contexts;
 demand(c==='all'||Array.isArray(c)&&c.length<=64&&c.every(isProjectId)&&new Set(c).size===c.length,'Invalid context grant.');
 return {role:input.role,...(input.checkpoints?{checkpoints:true}:{}),...(input.approvals?{approvals:true}:{}),...(input.files?{files:true}:{}),contexts:c==='all'?c:[...c].sort()};
}
function liveLink(s,l){return !l.removed&&!s.pairing?.peers.some(p=>p.id===l.peer&&p.revoked);}
function permitted(l,path){
 if(path.startsWith('baseline/'))return l.grant?.approvals===true||l.grant?.checkpoints===true;
 if(path.startsWith('file/'))return l.grant?.files===true;
 const wire=path.split('/')[0];
 return !isProjectId(wire)||!Array.isArray(l.grant?.contexts)||l.grant.contexts.includes(wire);
}
// The source re-signs accepted metadata for each separately approved replica.
// Keep the original authenticated revision as attribution; replicas cannot assert it.
function forward(s,from,path,value,origin){
 if(!from.host||!from.grant)return;
 for(const to of s.syncLinks){
  if(from===to||to.local!==from.local||!to.host||!to.grant||!liveLink(s,to))continue;
  if(!permitted(to,path)&&!isProjectId(path.split('/')[0]))continue;
  let target=path;const [wire,field]=path.split('/');
  if(isProjectId(wire)){
   const local=from.contexts[wire];demand(local,'Missing context binding.');
   if(Array.isArray(to.grant.contexts)&&!to.grant.contexts.includes(local))continue;
   let mapped=Object.keys(to.contexts).find(k=>to.contexts[k]===local);
   if(!mapped){demand(!field,'Missing relay context.');mapped=local;to.contexts[mapped]=local;}
   target=field?mapped+'/'+field:mapped;
  }
  record(to,target,value);if(origin)to.mine.at(-1).origin=origin;
 }
}
function ingest(s,l,e){
 demand(e&&typeof e==='object'&&Object.keys(e).filter(k=>k!=='origin').sort().join()==='actor,base,decision,id,path,seen,seq,value'&&isProjectId(e.id)&&e.actor===l.peer,'Invalid change identity.');
 demand(Number.isSafeInteger(e.seq)&&e.seq===l.remote.length+1&&e.seq<=4096&&![...l.mine,...l.remote].some(x=>x.id===e.id),'Stale, duplicate or missing change.');
 demand(Number.isSafeInteger(e.seen)&&e.seen>=(l.remote.at(-1)?.seen??0)&&e.seen<=l.mine.length&&e.base===(l.mine[e.seen-1]?.id??null),'Invalid causal checkpoint.');
 demand(e.decision===null||['local','remote'].includes(e.decision),'Invalid resolution.');
 fields(e.path,e.value);
 demand(permitted(l,e.path)&&(!l.host||l.grant?.role!=='viewer'),'Revision outside member permission.');
 if(Object.hasOwn(e,'origin'))demand(!l.host&&l.grant&&e.origin&&Object.keys(e.origin).sort().join()==='actor,id'&&peerId(e.origin.actor)&&isProjectId(e.origin.id),'Unauthorized revision attribution.');
 if(!l.host&&!l.remote.length)demand(e.path==='initial','Missing initial project revision.');
 if(e.path.startsWith('baseline/')){demand(!l.host||l.grant?.approvals,'Delegated approval required.');if(addApproval(s,l.local,e.value))forward(s,l,e.path,e.value,{actor:e.actor,id:e.id});}
 else if(e.path==='initial'){
  demand(l.local===l.dest&&e.seq===1,'Unauthorized initialization.');apply(s,l,e.path,e.value);
 }else{
  const p=owner(s,l.local,true),value=current(s,l,e.path);
  const concurrent=l.mine.slice(e.seen).some(x=>x.path===e.path||x.path==='archived'||e.path==='archived');
  const differs=!equal(value,e.value);
  if(isProjectId(e.path))demand(value===null,'Duplicate context identity.');
  if(differs&&(e.path==='archived'||concurrent||(p.archivedAt&&e.path!=='archived')||
     (l.conflicts[e.path] && !e.decision))){
   l.conflicts[e.path]=e;
  }else{
   if(differs){apply(s,l,e.path,e.value);forward(s,l,e.path,e.value,{actor:e.actor,id:e.id});}
   delete l.conflicts[e.path];
  }
 }
 l.remote.push(e);
}
function findLink(s,p){
 return (s.syncLinks??[]).find(l=>l.source===p.scope&&l.peer===p.peer.fingerprint&&l.host===p.host);
}
function guard(p){p.live();demand(p.approved,'Mutual approval required.');}
async function store(p,write,fn){
 const inspect=s=>{
  guard(p);demand(!s.pairing?.peers.some(x=>x.id===p.peer.fingerprint&&x.revoked),'Peer revoked.');
  if(p.host)owner(s,p.scope);
  const l=findLink(s,p);
  demand(!l?.removed,'Project membership removed.');
  if(l&&s.projects.some(x=>x.id===l.local))owner(s,l.local,true);
  return fn(s,l);
 };
 return write?access(inspect,()=>guard(p)):inspect(await access());
}
function bind(s,p,actor,dest,grant){
 demand(isProjectId(dest)&&dest!==p.scope&&peerId(actor),'Invalid replica identity.');
 const local=p.host?p.scope:dest;
 const related=(s.syncLinks??[]).filter(l=>l.local===local||l.source===p.scope);
 demand(!related.length||p.host&&grant&&related.every(l=>l.host&&l.local===local&&l.source===p.scope&&(l.grant||!liveLink(s,l))&&l.peer!==p.peer.fingerprint),'Existing binding requires source authority and multi-member consent.');
 demand(!s.syncLinks?.some(l=>l.dest===dest),'Replica identity conflict.');
 const journals=s.syncLinks??[];
 demand(8192*(journals.length+1)+encode(journals).length<=16*1024*1024,'Stored membership and journal admission budget reached.');
 if(!p.host)demand(!s.projects.some(x=>x.id===local),'Refusing to overwrite a local project.');
 const link={source:p.scope,dest,local,host:p.host,peer:p.peer.fingerprint,actor,grant,contexts:{},mine:[],remote:[],ack:0,conflicts:{}};
 (s.syncLinks??=[]).push(link);
 if(p.host){
  const project=owner(s,local);record(link,'initial',[project.name,project.description,project.type,project.status,project.pinned]);
  if(link.host&&(grant?.approvals||grant?.checkpoints))for(const a of ledger(s,local).entries)record(link,'baseline/'+a.body[2],a);
  if(grant?.files)for(const r of s.syncFiles??[])if(r.project===local)record(link,r.path,r.head);
  for(const c of s.collaboration.contexts.filter(c=>c.projectId===local)){
   if(!permitted(link,c.id))continue;
   demand(c.status==='active'&&contextAccess(s.collaboration,local,c.id,s.collaboration.localPrincipalId).canManage,'Unsupported context scope.');
   link.contexts[c.id]=c.id;record(link,c.id,[c.name,c.purpose]);
  }
 }
 return link;
}
export async function changes(local){
 const s=await access();owner(s,local,true);
 const links=(s.syncLinks??[]).filter(l=>l.local===local);
 if(!links.length)return null;
 const result={sent:0,received:0,total:0,history:[],conflicts:[],members:[]};
 for(const l of links){
  result.sent+=l.ack;result.received+=l.remote.length;result.total+=l.mine.length;
  result.history.push(...[...l.mine,...l.remote].map(e=>({...e,peer:l.peer})));
  result.conflicts.push(...Object.values(l.conflicts).map(e=>({id:e.id,peer:l.peer,path:e.path,local:current(s,l,e.path),remote:e.value,revision:l.peer+'/'+l.mine.length+'/'+l.remote.length})));
  if(l.host)result.members.push({peer:l.peer,grant:l.grant??null,removed:!liveLink(s,l)});
 }
 return result;
}
export async function resolve(local,id,revision,choice){
 demand(['local','remote'].includes(choice),'Invalid decision.');
 await access(s=>{
  owner(s,local,true);const l=s.syncLinks?.find(l=>l.local===local&&revision.startsWith(l.peer+'/'));
  const e=l&&Object.values(l.conflicts).find(e=>e.id===id);
  demand(e&&revision===l.peer+'/'+l.mine.length+'/'+l.remote.length,'Conflict changed. Reload before deciding.');
  demand(liveLink(s,l)||choice==='local','Peer revoked.');
  const value=choice==='local'?current(s,l,e.path):e.value;
  demand(value!==null,'Restore the project and accept the pending context to preserve both histories.');
  if(choice==='remote'){apply(s,l,e.path,value);forward(s,l,e.path,value,null);}
  // Creation is already represented by the remote actor; send ordinary field decisions.
  if(!l.host&&l.grant?.role==='viewer'){delete l.conflicts[e.path];return;}
  if(isProjectId(e.path)){
   record(l,e.path+'/name',value[0],choice);record(l,e.path+'/purpose',value[1],choice);
  }else record(l,e.path,value,choice);
  delete l.conflicts[e.path];
 });
}
export async function removeMember(local,peer){
 await access(s=>{owner(s,local,true);const l=s.syncLinks?.find(l=>l.local===local&&l.host&&l.peer===peer);
  demand(l&&!l.removed,'Active source membership required.');l.removed=true;});
 if(typeof BroadcastChannel==='function'){
  const channel=new BroadcastChannel('echodrop-peer-revocation');channel.postMessage({projectId:local,peer});channel.close();
 }
}
function upgrade(old,next){return !old?next?.role==='editor'&&next.contexts==='all':next?.files&&(!old.files||!old.approvals&&next.approvals||!old.checkpoints&&next.checkpoints&&!old.approvals)&&old.role===next.role&&equal(old.contexts,next.contexts);}
function agree(s,p,l,actor,dest,grant){
 if(!l)return bind(s,p,actor,dest,grant);
 demand(l.dest===dest&&l.actor===actor&&!l.removed,'Replica identity mismatch.');
 if(!equal(l.grant??null,grant)){
  demand(upgrade(l.grant,grant),'Existing binding permissions differ.');
  const previous=l.grant;l.grant=grant;
  if(l.host&&(grant.approvals||grant.checkpoints)&&!(previous?.approvals||previous?.checkpoints))for(const a of ledger(s,l.local).entries)record(l,'baseline/'+a.body[2],a);
  if(l.host&&grant.files&&!previous?.files)for(const r of s.syncFiles??[])if(r.project===l.local)record(l,r.path,r.head);
 }
 return l;
}
const algorithm={name:'ECDSA',hash:'SHA-256'};
const encode=value=>new TextEncoder().encode(JSON.stringify(value));
export class ProjectSync {
 constructor(pair){this.p=pair;this.phase='idle';this.rounds=new Set();}
 status(phase){this.phase=phase;this.p.update(this.p.phase);}
 async send(kind,payload){
  const p=this.p;
  const body=['EchoDrop/sync/1',p.transcript,p.scope,this.dest??null,this.round,kind,payload];
  const sig=await crypto.subtle.sign(algorithm,p.identity.privateKey,encode(body));await store(p,false,(s,l)=>{
   if(kind==='change'&&p.host){
    demand(l&&permitted(l,payload.path),'Revision outside member permission.');
    const wire=payload.path.split('/')[0];
    if(isProjectId(wire))demand(contextAccess(s.collaboration,l.local,l.contexts[wire],s.collaboration.localPrincipalId).canManage,'Context access revoked.');
   }
  });guard(p);
  const frame=['sync',[body,Array.from(new Uint8Array(sig))]];
  demand(encode(frame).length<=Math.min(24576,p.pc.sctp.maxMessageSize||24576),'Change exceeds negotiated limit.');
  p.send(frame);
 }
 async invite(requested){
  demand(this.p.host&&['idle','finished'].includes(this.phase),'Only the source owner can start a sync round.');
  this.round=crypto.randomUUID();const previous=this.phase;this.status('preparing');try{this.dest=await store(this.p,false,(s,l)=>{
   this.grant=grantOf(requested===undefined?l?.grant:requested);
   demand(!s.syncLinks?.some(x=>x.local===this.p.scope&&!x.host),'Replica cannot act as a source.');
   const others=(s.syncLinks??[]).filter(x=>x!==l&&x.local===this.p.scope&&liveLink(s,x));
   demand(others.every(x=>x.host&&x.grant&&this.grant),'Existing binding requires multi-member consent; a replica cannot reshare.');
   if(l&&this.grant&&!equal(this.grant,l.grant))demand(upgrade(l.grant,this.grant),'Existing binding permissions differ.');
   if(Array.isArray(this.grant?.contexts))for(const id of this.grant.contexts)demand(contextAccess(s.collaboration,this.p.scope,id,s.collaboration.localPrincipalId).canManage,'Context grant unavailable.');
   return l?.dest??null;
  });
  this.status('awaiting consent');await this.send('invite',this.grant);
  }catch(error){this.status(previous);throw error;}
 }
 async consent(){
  demand(!this.p.host&&this.phase==='invited','No pending sync invitation.');this.status('preparing');
  const actor=await this.actor();
  this.dest=await store(this.p,true,(s,l)=>{
   demand(!this.expected||l?.dest===this.expected,'Missing original replica.');if(l)demand(l.actor===actor,'Local identity changed.');
   return agree(s,this.p,l,actor,l?.dest??crypto.randomUUID(),this.grant).dest;
  });
  this.status('accepted');await this.send('accept',this.grant);
 }
 async actor(){
  const raw=await crypto.subtle.exportKey('raw',this.p.identity.publicKey);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('');
 }
 async requestFile(meta){
  demand(!this.requestedFile&&this.phase==='finished','Finish the current file request first.');
  await fileAuthority(this.p,meta,false);
  demand(!this.p.omni||['idle','complete'].includes(this.p.omni.phase),'Another transfer is active.');
  this.requestedFile=structuredClone(meta);this.fileNotice='';
  try{await this.send('request-file',meta);}catch(e){this.requestedFile=null;throw e;}
 }
 async begin(){
  this.requestedFile=null;this.fileNotice='';this.fileRequests=new Set();
  this.inDone=false;this.outDone=false;this.pending=null;this.started=false;this.status('synchronizing');
  const cursor=await store(this.p,false,(s,l)=>[l.remote.length,l.remote.at(-1)?.id??null]);
  await this.send('want',cursor);
 }
 async outgoing(seq,id){
  const next=await store(this.p,true,(s,l)=>{
   demand(Number.isSafeInteger(seq)&&seq>=l.ack&&seq<=l.mine.length&&(l.mine[seq-1]?.id??null)===id,'Stale or invalid acknowledgment.');
   l.ack=seq;const next=l.mine[seq];
   if(next&&s.projects.find(x=>x.id===l.local)?.archivedAt)demand(next.path==='archived','Restore the archived project before sharing metadata.');
   return next;
  });
  if(next){this.pending=next;await this.send('change',next);}
  else{this.pending=null;this.outDone=true;await this.send('end',null);this.finished();}
 }
 finished(){if(this.outDone&&this.inDone){this.status('finished');if(this.grant?.approvals||this.grant?.checkpoints)void maintainProtected(this.p.host?this.p.scope:this.dest).catch(()=>{});globalThis.dispatchEvent(new Event('echodrop-sync-change'));}}
 async control(packet){
  demand(Array.isArray(packet)&&packet.length===2,'Invalid sync envelope.');
  const [body,sig]=packet,p=this.p;
  demand(Array.isArray(body)&&body.length===7&&body[0]==='EchoDrop/sync/1'&&body[1]===p.transcript&&body[2]===p.scope&&Array.isArray(sig)&&sig.length===64&&sig.every(n=>Number.isInteger(n)&&n>=0&&n<=255),'Invalid sync binding.');
  demand(await crypto.subtle.verify(algorithm,p.peer.key,new Uint8Array(sig),encode(body)),'Invalid sync signature.');
  guard(p);const [,,,dest,round,kind,data]=body;
  if(kind==='invite'){
   demand(!p.host&&['idle','finished'].includes(this.phase)&&(dest===null||isProjectId(dest)),'Unexpected sync invitation.');
   demand(isProjectId(round)&&!this.rounds.has(round)&&this.rounds.size<128,'Repeated sync invitation.');
   this.rounds.add(round);this.round=round;this.expected=dest;this.grant=grantOf(data);this.status('invited');return;
  }
  demand(round===this.round,'Stale sync round.');
  if(kind==='accept'){
   demand(p.host&&this.phase==='awaiting consent'&&isProjectId(dest)&&(!this.dest||dest===this.dest),'Unexpected sync consent.');
   const actor=await this.actor();
   await store(p,true,(s,l)=>{demand(equal(data,this.grant),'Member grant consent mismatch.');agree(s,p,l,actor,dest,this.grant);});
   this.dest=dest;await this.send('ready',null);await this.begin();return;
  }
  demand(dest===this.dest&&isProjectId(dest),'Destination mismatch.');
  if(kind==='file-unavailable'){
   demand(this.phase==='finished'&&this.requestedFile&&equal(this.requestedFile,data),'Unexpected file response.');
   this.requestedFile=null;this.fileNotice='Peer has no available verified copy or is busy. Retry in a fresh sync round.';this.status(this.phase);return;
  }
  if(kind==='request-file'){
   demand(this.phase==='finished'&&this.fileRequests.size<128,'File request outside a completed sync round or budget.');
   const local=await fileAuthority(p,data,true),key=filePath(data)+'/'+data.hash;
   demand(!this.fileRequests.has(key),'Duplicate file request.');this.fileRequests.add(key);
   const rows=await fileList(local);
   if(!rows.some(r=>r.path===filePath(data)&&r.verified.some(v=>equal(v,data)))||p.omni&&!['idle','complete'].includes(p.omni.phase)){
    await this.send('file-unavailable',data);return;
   }
   await (await p.transfer()).offerProject(data);return;
  }
  if(kind==='ready'){demand(!p.host&&this.phase==='accepted','Unexpected sync start.');await this.begin();return;}
  demand(this.phase==='synchronizing','Sync consent required.');
  if(kind==='want'||kind==='ack'){
   demand(Array.isArray(data)&&data.length===2,'Invalid checkpoint.');
   if(kind==='want'){demand(!this.started,'Duplicate request.');this.started=true;}
   else demand(this.pending&&data[0]===this.pending.seq&&data[1]===this.pending.id,'Unexpected acknowledgment.');
   await this.outgoing(...data);return;
  }
  demand(!this.inDone,'Unexpected change after end.');
  if(kind==='end'){this.inDone=true;this.finished();return;}
  demand(kind==='change','Unknown sync operation.');
  if(data?.path?.startsWith('baseline/')){const actor=await verifyApproval(data.value,p.scope);demand(!p.host||actor===p.peer.fingerprint,'Approval signer differs from member.');}
  await store(p,true,(s,l)=>ingest(s,l,data));await this.send('ack',[data.seq,data.id]);
 }
}

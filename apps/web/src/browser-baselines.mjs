import {access,owner,pairingIdentity,record} from './browser-workspace.mjs';
import {filePath} from './browser-sync.mjs';
import {isProjectId} from '../../../packages/core/projects.mjs';
import {sha} from './browser-omni-store.mjs';
const enc=v=>new TextEncoder().encode(JSON.stringify(v)),algorithm={name:'ECDSA',hash:'SHA-256'};
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
export function ledger(s,p){return s.baselines?.find(b=>b.project===p)??{project:p,entries:[],heads:[],protectedId:null,opted:false};}
export async function verifyApproval(a,source){
 check(a&&Object.keys(a).sort().join()==='body,key,signature'&&Array.isArray(a.body)&&a.body.length===7&&enc(a).length<=16000,'Invalid baseline envelope.');
 const [tag,project,id,parents,name,description,files]=a.body;
 check(tag==='EchoDrop/baseline/1'&&project===source&&isProjectId(id)&&Array.isArray(parents)&&parents.every(isProjectId)&&new Set(parents).size===parents.length&&parents.length<=32&&typeof name==='string'&&name.length<=120&&typeof description==='string'&&description.length<=2000&&Array.isArray(files)&&files.length<=128&&new Set(files.map(filePath)).size===files.length,'Invalid signed baseline.');
 const bytes=(v,n)=>{check(Array.isArray(v)&&v.length===n&&v.every(x=>Number.isInteger(x)&&x>=0&&x<=255),'Invalid baseline signature.');return new Uint8Array(v);};
 const raw=bytes(a.key,65),key=await crypto.subtle.importKey('raw',raw,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 check(await crypto.subtle.verify(algorithm,key,bytes(a.signature,64),enc(a.body)),'Invalid baseline signature.');return sha(raw);
}
export function addApproval(s,p,a){
 const b=ledger(s,p),[, ,id,parents]=a.body,prior=b.entries.find(e=>e.body[2]===id);
 if(prior){check(JSON.stringify(prior)===JSON.stringify(a),'Rebound baseline identity.');return false;}
 check(b.entries.length<256&&parents.every(parent=>b.entries.some(e=>e.body[2]===parent)),'Missing baseline parent or approval history full.');
 b.entries.push(a);b.heads=b.heads.filter(h=>!parents.includes(h));b.heads.push(id);
 s.baselines??=[];if(!s.baselines.includes(b))s.baselines.push(b);return true;
}
export async function baselineView(p){const s=await access();owner(s,p,true);return {...ledger(s,p),recovered:s.recoveredCheckpoints?.find(c=>c.project===p)?.approval};}
function snapshot(s,p,parents,selection){
 const project=owner(s,p),b=ledger(s,p),up=s.syncLinks?.find(l=>l.local===p&&!l.host);
 check(!up||(up.grant?.approvals&&!up.removed&&!s.pairing?.peers.some(v=>v.id===up.peer&&v.revoked)),'Delegated approval unavailable.');
 check(JSON.stringify(parents)===JSON.stringify(b.heads),'Baseline changed. Review candidates again.');
 check(parents.length<2||selection,'Select a candidate to resolve competing approvals.');
 const candidate=b.entries.find(e=>e.body[2]===selection);
 check(!selection||parents.includes(selection)&&candidate,'Unavailable resolution candidate.');
 const rows=(s.syncFiles??[]).filter(r=>r.project===p);
 check(!rows.some(r=>!r.verified.some(v=>JSON.stringify(v)===JSON.stringify(r.head))),'Fetch all working file bytes before approval.');
 return [up?.source??p,...(candidate?candidate.body.slice(4):[project.name,project.description,rows.map(r=>r.head)])];
}
export async function approveBaseline(p,parents,selection){
 const s=await access(),snap=snapshot(s,p,parents,selection),identity=await pairingIdentity();
 const body=['EchoDrop/baseline/1',snap[0],crypto.randomUUID(),parents,...snap.slice(1)];
 const a={body,key:[...new Uint8Array(await crypto.subtle.exportKey('raw',identity.publicKey))],signature:[...new Uint8Array(await crypto.subtle.sign(algorithm,identity.privateKey,enc(body)))]};
 await verifyApproval(a,snap[0]);
 await access(state=>{check(JSON.stringify(snapshot(state,p,parents,selection))===JSON.stringify(snap),'Working state changed. Review again.');addApproval(state,p,a);
  for(const l of state.syncLinks??[])if(l.local===p&&(l.grant?.approvals||l.host&&l.grant?.checkpoints)&&!l.removed&&!state.pairing?.peers.some(v=>v.id===l.peer&&v.revoked))record(l,'baseline/'+body[2],a);
 });return maintainProtected(p);
}
export async function protectBaseline(p,id){
 const s=await access();owner(s,p);const b=ledger(s,p);
 if(id){check(b.heads.length===1&&b.heads[0]===id,'Resolve concurrent approvals first.');
  const a=b.entries.find(e=>e.body[2]===id);await verifyApproval(a,a.body[1]);
  const {projectBytes,chunkReader}=await import('./browser-omni.mjs'),{sha256File}=await import('../../../packages/transfer/browser-sha256.js');
  for(const v of a.body[6]){const source=await projectBytes(p,v,null,true);try{check(await sha256File(chunkReader(source,v,source.hashes))===v.hash,'Protected copy verification failed.');}finally{source.close();}}
 }
 await access(state=>{owner(state,p);const current=ledger(state,p);check(current.protectedId===b.protectedId&&(!id||current.heads.length===1&&current.heads[0]===id),'Checkpoint changed during verification.');current.protectedId=id;current.opted=!!id;});
 return baselineView(p);
}

export async function maintainProtected(p){
 const b=await baselineView(p);
 if(b.opted&&b.heads.length===1&&b.protectedId!==b.heads[0]){try{return await protectBaseline(p,b.heads[0]);}catch{return b;}}
 return b;
}

export async function readProtectedText(project,id,name){
 const view=await baselineView(project);
 const approved=view.protectedId===id?view.entries.find(a=>a.body[2]===id):view.recovered?.body[2]===id?view.recovered:null;
 const meta=approved?.body[6].find(f=>f.name===name);
 check(meta&&meta.size<=1024*1024,'Text preview supports protected files up to 1 MiB.');
 const {projectBytes,chunkReader}=await import('./browser-omni.mjs');
 const source=await projectBytes(project,meta,null,true);
 try{
  const reader=chunkReader(source,meta,source.hashes),bytes=new Uint8Array(meta.size);
  const {CONTENT_CHUNK}=await import('../../../packages/transfer/secure-content.mjs');
  for(let offset=0;offset<meta.size;offset+=CONTENT_CHUNK)bytes.set(new Uint8Array(await reader.slice(offset).arrayBuffer()),offset);
  check(await sha(bytes)===meta.hash,'Protected file integrity failed.');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);check(!text.includes('\0'),'Binary file cannot be displayed as text.');return text;
 }finally{source.close();}
}

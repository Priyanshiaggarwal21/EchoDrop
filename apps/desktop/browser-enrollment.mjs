import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,createPublicKey,randomBytes,randomUUID,verify} from 'node:crypto';
import {intentId} from '../../packages/core/intentions.mjs';
import {regularFile,writeAtomic} from './secure-content-store.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const token=()=>randomBytes(32).toString('base64url');
const states=['pending','approved','accepted','denied','expired','revoked'];
function publicIdentity(jwk){if(!jwk||jwk.kty!=='EC'||jwk.crv!=='P-256'||Object.keys(jwk).some(k=>!['kty','crv','x','y','ext','key_ops'].includes(k))||!/^[-_A-Za-z0-9]{43}$/.test(jwk.x)||!/^[-_A-Za-z0-9]{43}$/.test(jwk.y))throw Error('Invalid public device key.');const key=createPublicKey({key:jwk,format:'jwk'});return{key,fingerprint:hash(key.export({type:'spki',format:'der'}))};}
export function createBrowserEnrollment(file,{protection,authorize,origin,membership,access,content,live,projectLabel=async id=>id,now=Date.now}){
 let tail=Promise.resolve();const challenges=new Map();const serial=fn=>{const p=tail.then(fn);tail=p.catch(()=>{});return p;};
 async function load(){try{if((await regularFile(file)).size>4*1024*1024)throw Error();const e=JSON.parse(await fs.readFile(file,'utf8'));if(e.version!==1)throw Error();const d=JSON.parse(protection.open(e.sealed));if(d.version!==1||!Array.isArray(d.invites)||!Array.isArray(d.devices)||d.invites.length>500||d.devices.length>500)throw Error();const ids=new Set(),fps=new Set();for(const i of d.invites){if(!intentId(i.id)||ids.has(i.id)||!/^[a-f0-9]{64}$/.test(i.digest)||!Number.isSafeInteger(i.expiresAt)||typeof i.used!=='boolean'||!intentId(i.projectId))throw Error();ids.add(i.id);}for(const device of d.devices){if(fps.has(device.fingerprint)||publicIdentity(device.publicKey).fingerprint!==device.fingerprint||!states.includes(device.status)||!d.invites.some(i=>i.id===device.inviteId&&i.used)||typeof device.name!=='string'||device.name.length>80||!Number.isSafeInteger(device.updatedAt)||!(device.lastSeen===null||Number.isSafeInteger(device.lastSeen)))throw Error();for(const field of ['approvalRevision','observationRevision'])if(device[field]!==undefined&&device[field]!==null&&!/^[a-f0-9]{64}$/.test(device[field]))throw Error();fps.add(device.fingerprint);}return d;}catch(e){if(e.code==='ENOENT')return{version:1,invites:[],devices:[]};throw Error('Protected browser enrollment registry is corrupt or unavailable. Original preserved.');}}
 async function save(d){await fs.mkdir(path.dirname(file),{recursive:true});if((await fs.lstat(path.dirname(file))).isSymbolicLink())throw Error('Unsafe enrollment storage.');await writeAtomic(file,{version:1,sealed:protection.seal(JSON.stringify(d))});}
 const expiry=(d)=>{let changed=false;for(const x of d.devices){const i=d.invites.find(i=>i.id===x.inviteId);if(['pending','approved'].includes(x.status)&&i.expiresAt<=now()){x.status='expired';changed=true;}}return changed;};
 const view=x=>({requestId:x.inviteId,fingerprint:x.fingerprint,name:x.name,status:x.status,updatedAt:x.updatedAt,lastSeen:x.lastSeen,projectId:x.projectId,projectName:x.projectName});
 return{
 // Key-possession observations only; no membership, native certificate or file inventory.
 // Hold this lock through the caller's authority transaction to serialize revocation.
 withInventoryEvidence:(scope,operation)=>serial(async()=>{
  const d=await load(),before=JSON.stringify(d);expiry(d);if(JSON.stringify(d)!==before)await save(d);
  return operation(scope.contextId?[]:d.devices.filter(x=>d.invites.some(i=>i.id===x.inviteId&&i.projectId===scope.projectId)).map(x=>({kind:'browser',id:x.inviteId,fingerprint:x.fingerprint,status:x.status,updatedAt:x.updatedAt,lastSeen:x.lastSeen,authorityRevision:x.observationRevision??null})));
 }),
 local:(projectId,action,value={})=>serial(async()=>{const revision=await authorize(projectId);const d=await load();const expired=expiry(d);
  if(action==='invite'){if(d.invites.length>=500)throw Error('Invitation capacity reached.');const secret=token(),id=randomUUID(),expiresAt=now()+300000;d.invites.push({id,projectId,projectName:await projectLabel(projectId),digest:hash(secret),expiresAt,used:false});await save(d);return{url:origin()+'/join#invite='+secret,expiresAt};}
  if(action!=='list'){const device=d.devices.find(x=>x.fingerprint===value.fingerprint&&d.invites.some(i=>i.id===x.inviteId&&i.projectId===projectId));if(!device)throw Error('Device not found in this scope.');if(action==='approve'){if(typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision))throw Error('Current enrollment authority binding required.');if(!['pending','approved'].includes(device.status)||(value.requestId!==undefined&&value.requestId!==device.inviteId)||value.verifiedFingerprint!==device.fingerprint)throw Error('Compare the complete browser fingerprint before approval.');device.status='approved';device.approvalRevision=revision??null;}else if(action==='deny'){if(!['pending','approved'].includes(device.status))throw Error('Request already terminal.');device.status='denied';}else if(action==='revoke'){await membership?.(projectId,device,'revoke');device.status='revoked';}else throw Error('Invalid host enrollment action.');device.updatedAt=now();}
  if(action!=='list'||expired)await save(d);return d.devices.filter(x=>d.invites.some(i=>i.id===x.inviteId&&i.projectId===projectId)).map(view);
 }),
 challenge:body=>serial(async()=>{if(!body||Object.keys(body).some(k=>!['operation','publicKey','payload'].includes(k))||!['resume','claim','status','complete','decline','reconnect','live-status','live','content','sign-out'].includes(body.operation)||!body.payload||typeof body.payload!=='object'||Array.isArray(body.payload)||(body.operation!=='content'&&Object.keys(body.payload).some(k=>!(body.operation==='live'?['sessionId','routeId']:body.operation==='complete'?['requestId']:['invitation','name']).includes(k))))throw Error('Invalid enrollment challenge request.');if(body.operation==='live'&&Object.keys(body.payload).length&&(!intentId(body.payload.sessionId)||!['direct','relay'].includes(body.payload.routeId)))throw Error('Invalid live route selection.');publicIdentity(body.publicKey);for(const [id,c] of challenges)if(c.expiresAt<=now())challenges.delete(id);if(challenges.size>=128)throw Error('Enrollment busy. Retry in one minute.');const id=token(),message=JSON.stringify(['EchoDrop browser enrollment v1',origin(),id,hash(JSON.stringify(body))]);challenges.set(id,{message,body,expiresAt:now()+60000});return{id,message};}),
 prove:(request,onContent=()=>{})=>serial(async()=>{if(!request||Object.keys(request).some(k=>!['id','signature'].includes(k)))throw Error('Invalid proof.');const challenge=challenges.get(request.id);challenges.delete(request.id);if(!challenge||challenge.expiresAt<=now())throw Error('Challenge expired or already used.');const {body,message}=challenge,{key,fingerprint}=publicIdentity(body.publicKey);if(typeof request.signature!=='string'||!/^[-_A-Za-z0-9]{86}$/.test(request.signature)||!verify('sha256',Buffer.from(message),{key,dsaEncoding:'ieee-p1363'},Buffer.from(request.signature,'base64url')))throw Error('Device key possession could not be verified.');const d=await load();expiry(d);let device=d.devices.find(x=>x.fingerprint===fingerprint);
  // Only a fresh signature from this key can inspect or resume its enrollment.
  if(device?.status!=='revoked'&&['approved','expired'].includes(device?.status)&&access&&['resume','complete'].includes(body.operation)){
   // Membership may have committed before enrollment.json was saved.
   await authorize(device.projectId);
   if(await access(device.projectId,device,'accepted-request')==='active'){
    device.status='accepted';
    await save(d);
    if(body.operation==='complete')return view(device);
   }
  }
  if(body.operation==='resume'){
   if(!device)return {fingerprint,status:'new'};
   await authorize(device.projectId);
   if(device.status==='accepted'){
    if(!access)throw Error('Browser permission check unavailable.');
    const state=await access(device.projectId,device);
    if(state!=='active')return {...view(device),status:state==='expired'?'expired':'revoked'};
   }
   return view(device);
  }
  if(body.operation==='claim'){
   const renewable=device&&(device.status==='expired'||(device.status==='accepted'&&access&&await access(device.projectId,device)==='expired'));
   if(device&&!renewable)throw Error('Identity already registered or terminal. Use status/reconnect; revoked keys cannot re-enroll.');const secret=body.payload.invitation;if(typeof secret!=='string'||!/^[-_A-Za-z0-9]{43}$/.test(secret))throw Error('Invitation unavailable.');const invite=d.invites.find(i=>i.digest===hash(secret));if(!invite||invite.used||invite.expiresAt<=now())throw Error('Invitation unavailable.');if(device&&device.projectId!==invite.projectId)throw Error('Invitation unavailable.');await authorize(invite.projectId);if(!device&&d.devices.length>=500)throw Error('Device capacity reached.');const name=body.payload.name;if(typeof name!=='string'||!name.trim()||name.length>80||/[\x00-\x1f]/.test(name))throw Error('Enter a device name up to 80 characters.');if(device)d.devices.splice(d.devices.indexOf(device),1);invite.used=true;device={fingerprint,publicKey:body.publicKey,inviteId:invite.id,projectId:invite.projectId,projectName:invite.projectName??invite.projectId,name:name.trim(),status:'pending',updatedAt:now(),lastSeen:null};d.devices.push(device);
  }else{
   if(!device)throw Error('Unknown device.');const revision=await authorize(d.invites.find(i=>i.id===device.inviteId).projectId);
   if(['complete','reconnect'].includes(body.operation)&&(typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision)))throw Error('Current enrollment authority binding required.');
   if(body.operation==='complete'){if(device.status!=='approved'||(body.payload.requestId!==undefined&&body.payload.requestId!==device.inviteId)||(device.approvalRevision??null)!==(revision??null))throw Error('Host approval is required and must not have expired.');await membership?.(d.invites.find(i=>i.id===device.inviteId).projectId,device,'accept');device.status='accepted';device.lastSeen=now();device.observationRevision=revision??null;}
   else if(body.operation==='reconnect'){if(device.status!=='accepted')throw Error('Device is not approved or has been revoked.');if(content)await content('browser:'+fingerprint,{version:1,action:'content-info',projectId:d.invites.find(i=>i.id===device.inviteId).projectId});device.lastSeen=now();device.observationRevision=revision??null;}
   else if(body.operation==='sign-out'){await membership?.(device.projectId,device,'revoke');device.status='revoked';}
   else if(body.operation==='decline'){if(!['pending','approved'].includes(device.status))throw Error('Request already terminal.');device.status='denied';}
   if(['live','live-status'].includes(body.operation)){const projectId=d.invites.find(i=>i.id===device.inviteId)?.projectId;if(device.status!=='accepted'||!projectId||!live)throw Error('Approved project access required.');return live(projectId,'browser:'+fingerprint,body.operation,body.payload);}
   if(body.operation==='content'){const projectId=d.invites.find(i=>i.id===device.inviteId).projectId;if(device.status!=='accepted'||!content||body.payload.projectId!==projectId||body.payload.contextId!==undefined)throw Error('Approved project access required.');onContent(body.payload.action);return content('browser:'+fingerprint,body.payload);}
   device.updatedAt=now();
  }
  await save(d);return view(device);
 })};
}

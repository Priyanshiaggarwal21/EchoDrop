import {isProjectId} from '../../../packages/core/projects.mjs';
import {pairingIdentity,pairingPolicy} from './browser-workspace.mjs';

const encoder=new TextEncoder();
const lifetime=5*60_000;
const protocol='EchoDrop/browser-pair/1';
const signature={name:'ECDSA',hash:'SHA-256'};
const bytes=value=>encoder.encode(JSON.stringify(value));
const hex=value=>Array.from(new Uint8Array(value),b=>b.toString(16).padStart(2,'0')).join('');
const unhex=value=>Uint8Array.from(value.match(/../g),pair=>parseInt(pair,16));
const digest=async value=>hex(await crypto.subtle.digest('SHA-256',value));
const sign=async(key,value)=>hex(await crypto.subtle.sign(signature,key,bytes(value)));
function requireThat(condition,message){if(!condition)throw Error(message);}
function fresh(expiry){
 requireThat(Number.isSafeInteger(expiry)&&expiry>Date.now()&&expiry<=Date.now()+lifetime,'Invitation expired or clock mismatch.');
}

function directSdp(sdp){
 requireThat(typeof sdp==='string' && sdp.length<48_000,'Invalid signaling description.');
 const lines=sdp.split(/\r?\n/),media=lines.filter(l=>l.startsWith('m='));
 const candidates=lines.filter(l=>l.startsWith('a=candidate:'));
 requireThat(media.length===1 && /^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel$/.test(media[0])
  && lines.some(l=>/^a=fingerprint:sha-256 (?:[\da-f]{2}:){31}[\da-f]{2}$/i.test(l))
  && candidates.length>0 && candidates.length<=64,'Direct DataChannel candidates and DTLS fingerprint required.');
 for(const candidate of candidates){
  const parts=candidate.split(' ');
  requireThat(parts[6]==='typ' && parts[7]==='host' && /^(?:[0-9.]+|[a-f\d:]+|[a-z\d-]+\.local)$/i.test(parts[4]),'Unsupported ICE candidate.');
 }
}

async function parseSignal(text,kind){
 requireThat(typeof text==='string'&&text.length<=65536,'Signaling package too large.');
 const envelope=JSON.parse(text);
 requireThat(Array.isArray(envelope)&&envelope.length===2,'Invalid signaling package.');
 const [body,sig]=envelope;
 requireThat(Array.isArray(body)&&body.length===8,'Invalid signaling fields.');
 const [tag,type,id,scope,expiry,reference,pub,sdp]=body;
 requireThat(tag===protocol&&type===kind&&isProjectId(id)&&isProjectId(scope),'Invalid pairing invitation.');
 fresh(expiry); directSdp(sdp);
 requireThat(typeof pub==='string'&&/^04[0-9a-f]{128}$/.test(pub)&&typeof sig==='string'&&/^[0-9a-f]{128}$/.test(sig)
  &&(kind==='offer'?reference==='':typeof reference==='string'&&/^[0-9a-f]{64}$/.test(reference)),'Invalid identity or signature.');
 const key=await crypto.subtle.importKey('raw',unhex(pub),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 requireThat(await crypto.subtle.verify(signature,key,unhex(sig),bytes(body)),'Invalid signaling signature.');
 return {id,scope,expiry,reference,pub,key,sdp,fingerprint:await digest(unhex(pub)),hash:await digest(bytes(body))};
}

// Each connection can buffer WebRTC frames and a verified OmniDrop chunk.
// Use conservative defaults on browsers that withhold hardware hints.
export function sessionCapacity(){
 const memory=navigator.deviceMemory||2,cores=navigator.hardwareConcurrency||2;
 return Math.max(2,Math.min(24,Math.floor(memory*2),cores*2));
}
const activeSessions=new Set(),releasingSlots=new Set();
async function reserveSession(pair){
 const limit=sessionCapacity();requireThat(activeSessions.size<limit,'Active session budget reached. Disconnect an idle peer.');
 activeSessions.add(pair);
 if(!navigator.locks?.request)return;
 await Promise.allSettled([...releasingSlots]);pair.live();
 let release;const held=new Promise(done=>{release=done;});pair.releaseSlot=release;
 for(let i=0;i<limit;i++){
  pair.live();
  const acquired=await new Promise((ok,fail)=>{
   pair.slotRequest=navigator.locks.request('echodrop-webrtc-slot-'+i,{ifAvailable:true},lock=>{ok(!!lock);if(lock)return held;});
   pair.slotRequest.catch(fail);
  });
  if(acquired)return;
 }
 throw Error('Active session budget reached across browser tabs.');
}

export class BrowserPair {
 constructor(update=()=>{}){
  requireThat(globalThis.isSecureContext && globalThis.RTCPeerConnection && crypto.subtle,'Pairing needs WebRTC and WebCrypto on HTTPS or localhost.');
  this.update=update; this.phase='idle'; this.timers=[];
 }
 status(phase){this.phase=phase;this.update(phase);}
 live(){
  requireThat(this.phase!=='closed','Pairing ended.');
  fresh(this.expiry);
 }
 close(reason='Disconnected'){
  if(this.phase==='closed')return;
  this.phase='closed'; this.reason=reason;activeSessions.delete(this);this.releaseSlot?.();
  const slot=this.slotRequest;
  if(slot){releasingSlots.add(slot);slot.then(()=>releasingSlots.delete(slot),()=>releasingSlots.delete(slot));}
  clearTimeout(this.disconnectTimer);
  for(const timer of this.timers)clearTimeout(timer);
  this.omni?.close();this.revocations?.close(); this.stopGather?.(); this.channel?.close(); this.pc?.close();
  this.code=''; this.approved=false; this.update('closed');
 }
 async initialize(host,id,scope,expiry){
  requireThat(this.phase==='idle','Start a new invitation.'); this.status('preparing');
  Object.assign(this,{host,id,scope,expiry,nonce:crypto.randomUUID()});
  this.timers.push(setTimeout(()=>this.close('Session expired.'),expiry-Date.now()));
  await reserveSession(this);this.live();this.identity=await pairingIdentity(); this.live();
  this.pub=hex(await crypto.subtle.exportKey('raw',this.identity.publicKey));
  if(typeof BroadcastChannel==='function'){
   this.revocations=new BroadcastChannel('echodrop-peer-revocation');
   this.revocations.onmessage=e=>{if(this.peer?.fingerprint===e.data)this.close('Peer revoked.');
    else if(this.host&&this.scope===e.data?.projectId&&this.peer?.fingerprint===e.data.peer)this.close('Project membership removed.');};
  }
  this.pc=new RTCPeerConnection({iceServers:[]});
  this.pc.onconnectionstatechange=()=>{
   clearTimeout(this.disconnectTimer);
   if(this.pc.connectionState==='disconnected')this.disconnectTimer=setTimeout(()=>{if(this.pc.connectionState==='disconnected')this.close('Direct connection lost. Reconnect to resume.');},8000);
   if(['failed','closed'].includes(this.pc.connectionState))this.close('Direct connection lost.');
  };
  this.pc.ondatachannel=()=>this.close('Unexpected channel.');
  const ch=this.channel=this.pc.createDataChannel('EchoDrop pairing v1',{negotiated:true,id:0,ordered:true});
  ch.binaryType='arraybuffer';
  ch.onclose=()=>this.close(); ch.onerror=()=>this.close('DataChannel failed.');
  ch.onopen=()=>{try{this.send(['challenge',this.nonce]);}catch{this.close('Challenge failed.');}};
  let queue=Promise.resolve(), controls=0, packets=0, queuedBytes=0;
  ch.onmessage=e=>{
   const data=e.data,binary=data instanceof ArrayBuffer;
   if(binary){
    queuedBytes+=data.byteLength;
    if(!this.approved||!this.omni||data.byteLength>16384||queuedBytes>2*1024*1024||++packets>1200){
     this.close('Invalid or excessive file data.');return;
    }
   }else if(typeof data!=='string'||(data.length>2048&&(!this.approved||data.length>24576||!data.startsWith('["sync",')))||++controls>8){this.close('Invalid peer message.');return;}
   queue=queue.then(()=>binary?this.omni.binary(data):this.receive(JSON.parse(data)))
    .catch(error=>this.close(error.message)).finally(()=>{
     if(binary){queuedBytes-=data.byteLength;packets--;}else controls--;
    });
  };
 }
 async localSignal(kind,reference){
  const pc=this.pc;
  await pc.setLocalDescription(kind==='offer'?await pc.createOffer():await pc.createAnswer());
  this.live();
  if(pc.iceGatheringState!=='complete')await new Promise((ok,fail)=>{
   const stop=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',onState);this.stopGather=null;};
   const onState=()=>{if(pc.iceGatheringState==='complete'){stop();ok();}};
   this.stopGather=()=>{stop();fail(Error('ICE gathering cancelled.'));};
   const timer=setTimeout(()=>{stop();fail(Error('Direct candidate gathering timed out.'));},12000);
   pc.addEventListener('icegatheringstatechange',onState);onState();
  });
  this.live();const sdp=pc.localDescription.sdp;directSdp(sdp);
  const body=[protocol,kind,this.id,this.scope,this.expiry,reference,this.pub,sdp];
  const sig=await sign(this.identity.privateKey,body);
  this.live();return {text:JSON.stringify([body,sig]),hash:await digest(bytes(body))};
 }
 async offer(projectId){
  try{
   await this.initialize(true,crypto.randomUUID(),projectId,Date.now()+lifetime);
   await pairingPolicy('check',await digest(unhex(this.pub)),projectId);
   const offer=await this.localSignal('offer','');this.offerHash=offer.hash;
   this.status('waiting for answer');return offer.text;
  }catch(e){this.close(e.message);throw e;}
 }
 async answer(text){
  try{
   const peer=await parseSignal(text,'offer');
   await this.initialize(false,peer.id,peer.scope,peer.expiry);
   requireThat(peer.pub!==this.pub,'Cannot pair this profile with itself.');
   await pairingPolicy('consume',peer.fingerprint,null,{id:peer.id,until:peer.expiry});
   this.live();this.peer=peer;this.offerHash=peer.hash;
   await this.pc.setRemoteDescription({type:'offer',sdp:peer.sdp});
   const answer=await this.localSignal('answer',peer.hash);
   await this.bind(answer.hash);return answer.text;
  }catch(e){this.close(e.message);throw e;}
 }
 async accept(text){
  requireThat(this.phase==='waiting for answer','Unexpected or reused answer.');
  this.status('checking answer');
  try{
   const peer=await parseSignal(text,'answer');
   requireThat(peer.reference===this.offerHash&&peer.id===this.id&&peer.scope===this.scope&&peer.expiry===this.expiry&&peer.pub!==this.pub,'Answer identity or invitation mismatch.');
   await pairingPolicy('check',peer.fingerprint,this.scope);
   this.live();this.peer=peer;await this.bind(peer.hash);
   await this.pc.setRemoteDescription({type:'answer',sdp:peer.sdp});
  }catch(e){this.close(e.message);throw e;}
 }
 async bind(answerHash){
  this.transcript=await digest(bytes([protocol,this.offerHash,answerHash]));
  this.live();this.status('connecting');
  this.timers.push(setTimeout(()=>{if(!this.verified)this.close('Direct negotiation timed out. Start a fresh invitation.');},60_000));
 }
 send(frame){this.live();requireThat(this.channel.readyState==='open','Channel is closed.');this.channel.send(JSON.stringify(frame));}
 proof(host,challenge){return [protocol,'proof',this.transcript,host?'owner':'guest',challenge];}
 async receive(frame){
  this.live();requireThat(Array.isArray(frame)&&frame.length===2,'Invalid peer frame.');
  const [kind,value]=frame;
  await pairingPolicy('check',this.peer.fingerprint,this.host?this.scope:null);this.live();
  if(kind==='challenge'){
   requireThat(!this.challenged&&isProjectId(value),'Repeated or invalid challenge.');this.challenged=true;
   this.send(['proof',await sign(this.identity.privateKey,this.proof(this.host,value))]);return;
  }
  if(kind==='proof'){
   requireThat(!this.verified&&this.challenged&&typeof value==='string'&&/^[0-9a-f]{128}$/.test(value),'Invalid challenge response.');
   requireThat(await crypto.subtle.verify(signature,this.peer.key,unhex(value),bytes(this.proof(!this.host,this.nonce))),'Peer identity mismatch.');
   this.live();this.verified=true;this.code=this.transcript.slice(0,16).toUpperCase();this.status('compare codes');return;
  }
  requireThat(this.verified,'Peer identity has not been verified.');
  if(kind==='approve'){
   requireThat(value===this.scope&&!this.remoteApproved,'Invalid peer approval.');this.remoteApproved=true;this.progress();return;
  }
  requireThat(this.approved,'Project access denied before mutual approval.');
  if(kind==='sync'){await (await this.synchronization()).control(value);return;}
  if(kind==='omni'){await (await this.transfer()).control(value);return;}
  if(kind==='project'&&this.host&&value===this.scope){
   const name=await pairingPolicy('check',this.peer.fingerprint,this.scope);
   this.send(['label',name]);return;
  }
  if(kind==='label'&&!this.host&&this.requested&&typeof value==='string'&&value.length<=120){
   this.label=value;this.requested=false;this.update(this.phase);return;
  }
  throw Error('Unauthorized project request.');
 }
 progress(){
  this.approved=Boolean(this.remoteApproved&&this.localApproved);
  this.status(this.approved?'approved':this.localApproved?'waiting for peer approval':'compare codes');
 }
 async confirm(code){
  this.live();requireThat(this.verified&&!this.localApproved&&!this.confirming,'Unexpected identity confirmation.');
  if(typeof code!=='string'||code.trim().toUpperCase()!==this.code){this.close('Verification codes differ.');throw Error(this.reason);}
  this.confirming=true;
  try{
   await pairingPolicy('confirm',this.peer.fingerprint,this.host?this.scope:null);
   this.send(['approve',this.scope]);this.localApproved=true;this.progress();
  }catch(e){this.close(e.message);throw e;}
 }
 async synchronization(){
  this.live();requireThat(this.approved,'Mutual approval required.');
  const {ProjectSync}=await import('./browser-sync.mjs');
  this.live();return this.sync??=new ProjectSync(this);
 }
 async transfer(){
  this.live();requireThat(this.approved,'Mutual approval required.');
  const {BrowserOmni}=await import('./browser-omni.mjs');
  this.live();return this.omni??=new BrowserOmni(this);
 }
 requestProject(){
  requireThat(this.approved&&!this.host&&!this.requested,'Project access denied.');
  this.requested=true;this.send(['project',this.scope]);
 }
}

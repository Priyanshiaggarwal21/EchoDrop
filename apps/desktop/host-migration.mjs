import {captureApplication,inspectApplication,verifyApplicationReceipt} from './migration-application.mjs';
import {exportGraph,validateGraph,validateStandby} from './migration-standby.mjs';
import {validateMigrationInstallation,createMigrationStatePackage,prepareMigrationInstallation} from './migration-state.mjs';
import {createHash,sign,verify,randomUUID} from 'node:crypto';
import {readCertificate,openIdentity,activePeer} from './remote-identity.mjs';
import {guardianAuthority,guardianSourceRevision} from './guardian-authority.mjs';
import {isProjectId, } from '../../packages/core/projects.mjs';
export const MIGRATION_POLICY='prepare-only/no-authority-change/v1';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join()!==keys.sort().join())throw Error('Invalid migration fields.');};
const message=(kind,value)=>Buffer.from(JSON.stringify(['EchoDrop host transition v1',kind,value]));
function signed(kind,value,key){return sign('sha256',message(kind,value),key).toString('base64');}
function check(kind,value,signature,certificate,live=true){if(typeof signature!=='string'||signature.length>2048||Buffer.from(signature,'base64').toString('base64')!==signature||!verify('sha256',message(kind,value),readCertificate(certificate,live).cert.publicKey,Buffer.from(signature,'base64')))throw Error('Invalid migration signature.');}
export function validateOffer(offer,now=Date.now(),live=true){
 exact(offer,['statement','oldCertificate','newCertificate','signature']);const s=offer.statement;
 exact(s,['version','policy','id','projectId','epoch','oldFingerprint','newFingerprint','successorId','authorityRevision','createdAt','expiresAt']);
 if(s.version!==1||s.policy!==MIGRATION_POLICY||!['id','projectId','successorId'].every(k=>isProjectId(s[k]))||!Number.isSafeInteger(s.epoch)||s.epoch<1||!/^[a-f0-9]{64}$/.test(s.authorityRevision)||!Number.isSafeInteger(s.createdAt)||!Number.isSafeInteger(s.expiresAt)||s.expiresAt<=s.createdAt||s.expiresAt-s.createdAt>3600000||live&&(s.createdAt>now||s.expiresAt<=now))throw Error('Migration expired or invalid.');
 if(readCertificate(offer.oldCertificate,live).fingerprint!==s.oldFingerprint||readCertificate(offer.newCertificate,live).fingerprint!==s.newFingerprint||s.oldFingerprint===s.newFingerprint)throw Error('Migration certificate pin mismatch.');check('proposal',s,offer.signature,offer.oldCertificate,live);return s;
}
export function acceptanceFor(offer){return {transactionId:offer.statement.id,projectId:offer.statement.projectId,epoch:offer.statement.epoch,offerDigest:hash(offer),newFingerprint:offer.statement.newFingerprint};}
function validatePeerDecision(r,live=false,now=Date.now()){
 exact(r,['offer','peerCertificate','decision','signature']);const offer=validateOffer(r.offer,now,live),d=r.decision;
 exact(d,['transactionId','projectId','localProjectId','epoch','offerDigest','peerFingerprint','newFingerprint','decision','at']);
 if(!isProjectId(d.localProjectId)||d.transactionId!==offer.id||d.projectId!==offer.projectId||d.epoch!==offer.epoch||d.offerDigest!==hash(r.offer)||d.newFingerprint!==offer.newFingerprint||!['preauthorize','reject'].includes(d.decision)||!Number.isSafeInteger(d.at)||d.at<offer.createdAt||d.at>=offer.expiresAt||[offer.oldFingerprint,offer.newFingerprint].includes(d.peerFingerprint)||live&&d.at>now||d.peerFingerprint!==readCertificate(r.peerCertificate,live).fingerprint)throw Error('Peer decision scope or pin mismatch.');check('peer-decision',d,r.signature,r.peerCertificate,live);return d;
}
export function validateMigrationState(data){
 for(const key of ['hostMigrationPeerDecisions','hostMigrationPeerReceipts'])if(data[key]!==undefined){if(!Array.isArray(data[key])||data[key].length>500)throw Error('Invalid peer decision journal.');const ids=new Set();for(const r of data[key]){const d=validatePeerDecision(r);const key=d.transactionId+':'+d.peerFingerprint;if(ids.has(key))throw Error('Duplicate peer decision.');ids.add(key);}}

 if(data.hostMigrationAcceptances!==undefined){if(!Array.isArray(data.hostMigrationAcceptances)||data.hostMigrationAcceptances.length>100)throw Error('Invalid successor journal.');const ids=new Set();for(const r of data.hostMigrationAcceptances){exact(r,['localProjectId','offer','proof','acceptedAt',...(r.installation?['installation']:[]),...(r.standby?['standby']:[]),...(r.application?['application']:[])]);verifyApplicationReceipt(r);validateStandby(r);validateMigrationInstallation(r);const s=validateOffer(r.offer,Date.now(),false);if(!isProjectId(r.localProjectId)||!Number.isSafeInteger(r.acceptedAt)||ids.has(s.id)||JSON.stringify(r.proof.acceptance)!==JSON.stringify(acceptanceFor(r.offer))||r.proof.authorityTransferred!==false)throw Error('Invalid successor receipt.');check('acceptance',r.proof.acceptance,r.proof.signature,r.offer.newCertificate,false);ids.add(s.id);}}
 if(data.migrationPinAcks!==undefined){
  if(!Array.isArray(data.migrationPinAcks)||data.migrationPinAcks.length>500)throw Error('Invalid migration pin journal.');
  const ids=new Set();for(const a of data.migrationPinAcks){
   const decision=data.hostMigrationPeerDecisions?.find(d=>d.decision.transactionId===a.statement.transactionId);
   if(!decision||ids.has(a.statement.transactionId))throw Error('Unknown or duplicate migration pin receipt.');
   verifyPinAck(a,decision,false);ids.add(a.statement.transactionId);
  }
 }
 if(data.migrationHostPinAcks!==undefined){
  if(!Array.isArray(data.migrationHostPinAcks)||data.migrationHostPinAcks.length>500)throw Error('Invalid host pin acknowledgement journal.');
  const seen=new Set();for(const ack of data.migrationHostPinAcks){
   const b=ack.statement,key=b.transactionId+':'+b.peerFingerprint;
   const record=data.hostMigrationPeerReceipts?.find(e=>e.decision.transactionId===b.transactionId&&e.decision.peerFingerprint===b.peerFingerprint);
   if(!record||seen.has(key))throw Error('Unbound or duplicate host pin acknowledgement.');
   verifyPinAck(ack,record,false);seen.add(key);
  }
 }
 if(data.migrationAborts!==undefined){
  if(!Array.isArray(data.migrationAborts)||data.migrationAborts.length>600)throw Error('Invalid participant cancellation journal.');
  const ids=new Set();for(const a of data.migrationAborts){
   exact(a,['statement','signature']);const b=a.statement;
   exact(b,['id','projectId','epoch','offerDigest','at']);
   const e=[...(data.hostMigrationAcceptances??[]),...(data.hostMigrationPeerDecisions??[])].find(e=>e.offer.statement.id===b.id);
   if(!e||ids.has(b.id)||b.projectId!==(e.localProjectId??e.decision.localProjectId)||b.epoch!==e.offer.statement.epoch||b.offerDigest!==hash(e.offer)||!Number.isSafeInteger(b.at))throw Error('Unbound participant cancellation.');
   check('participant-abort',b,a.signature,e.peerCertificate??e.offer.newCertificate,false);ids.add(b.id);
  }
 }
 if(data.hostMigrations===undefined)return;
 const m=data.hostMigrations;exact(m,['version','records']);if(m.version!==1||!Array.isArray(m.records)||m.records.length>100)throw Error('Invalid migration journal.');
 const ids=new Set(),epochs=new Map();for(const r of m.records){exact(r,['offer','status','acceptance','history',...(r.contentFences?['contentFences']:[]),...(r.authorityFences?['authorityFences']:[]),...(r.standbyProof?['standbyProof']:[])]);const s=validateOffer(r.offer,Date.now(),false);
 if(r.standbyProof)verifyStandbyProof(r.standbyProof,r.offer,false);
 // Archived signatures remain inspectable after expiry; live actions revalidate certificates and time.
 if(!s||!isProjectId(s.id)||!isProjectId(s.projectId)||!Number.isSafeInteger(s.epoch)||s.epoch<1||ids.has(s.id)||s.epoch<=(epochs.get(s.projectId)??0)||!['proposed','prepared','cancelled','rejected','expired','invalidated'].includes(r.status)||!Array.isArray(r.history)||!r.history.length||r.history.length>8||r.history.at(-1).status!==r.status)throw Error('Invalid migration state.');
 for(const h of r.history){exact(h,['status','at','actorId']);if(!Number.isSafeInteger(h.at)||!isProjectId(h.actorId))throw Error('Invalid migration audit.');}
 if(r.acceptance){exact(r.acceptance,['acceptance','signature','authorityTransferred']);if(r.acceptance.authorityTransferred!==false||JSON.stringify(r.acceptance.acceptance)!==JSON.stringify(acceptanceFor(r.offer)))throw Error('Unbound acceptance.');check('acceptance',r.acceptance.acceptance,r.acceptance.signature,r.offer.newCertificate,false);}else if(r.status==='prepared')throw Error('Missing successor acceptance.');
 for(const field of ['contentFences','authorityFences'])if(r[field]!==undefined){if(!Array.isArray(r[field])||r[field].length>20)throw Error('Invalid content fence history.');let state='released';for(const [i,f] of r[field].entries()){
  exact(f,['statement','signature']);const b=f.statement;exact(b,['transactionId','projectId','epoch','sequence','oldFingerprint','state','at']);
  if(b.transactionId!==s.id||b.projectId!==s.projectId||b.epoch!==s.epoch||b.sequence!==i+1||b.oldFingerprint!==s.oldFingerprint||!['paused','released'].includes(b.state)||b.state===state||!Number.isSafeInteger(b.at)||b.at<s.createdAt||i&&b.at<r[field][i-1].statement.at)throw Error('Invalid content fence binding.');
  check(field==='contentFences'?'content-fence':'authority-fence',b,f.signature,r.offer.oldCertificate,false);state=b.state;
 }}
 ids.add(s.id);epochs.set(s.projectId,s.epoch);
 }
}
export function migrationOperation(data,projects,protection,fp,projectId,action,value={},now=Date.now()){
 const auth=guardianAuthority(data,projects,fp,projectId,undefined);if(auth.role!=='owner')throw Error('Current project owner required.');
 const identity=openIdentity(data,protection),revision=guardianSourceRevision(auth);
 validateMigrationState(data);data.hostMigrations??={version:1,records:[]};const rows=data.hostMigrations.records;
 const transition=(r,status)=>{r.status=status;r.history.push({status,at:now,actorId:auth.principalId});};
 for(const r of rows.filter(r=>r.offer.statement.projectId===projectId&&['proposed','prepared'].includes(r.status))){if(r.offer.statement.expiresAt<=now)transition(r,'expired');else if(r.offer.statement.authorityRevision!==revision||r.offer.statement.oldFingerprint!==identity.fingerprint)transition(r,'invalidated');}
 const peerReadiness=()=>rows.filter(r=>r.offer.statement.projectId===projectId).map(r=>{
  const s=r.offer.statement,receipts=(data.hostMigrationPeerReceipts??[]).filter(x=>x.decision.transactionId===s.id);
  const peers=(data.remotePeers??[]).filter(p=>p.fingerprint!==s.newFingerprint&&(auth.members.some(m=>m.id===p.principalId)||receipts.some(x=>x.decision.peerFingerprint===p.fingerprint)));
  return {transactionId:s.id,epoch:s.epoch,authorityTransferred:false,peers:peers.map(p=>{
   const receipt=receipts.find(x=>x.decision.peerFingerprint===p.fingerprint);let eligible=false;try{activePeer(data,p.fingerprint);eligible=auth.members.some(m=>m.id===p.principalId&&m.status==='active'&&m.usable);}catch{}
   return {fingerprint:p.fingerprint,state:!eligible?'revoked':r.status!=='prepared'?'inactive':!receipt?'pending':receipt.decision.decision==='reject'?'rejected':data.migrationHostPinAcks?.some(a=>a.statement.transactionId===s.id&&a.statement.peerFingerprint===p.fingerprint)?'acknowledged':'preauthorized',pinChanged:false};
  })};
 });
 const view=()=>({applicationProofs:(data.hostMigrationAcceptances??[]).filter(e=>e.localProjectId===projectId&&e.application).map(e=>({receipt:e.application.receipt,signature:e.application.signature})),participantCancellations:(data.migrationAborts??[]).filter(a=>a.statement.projectId===projectId).map(a=>a.statement.id),authorityFence:authorityFence(data,projectId),standbyProofs:(data.hostMigrationAcceptances??[]).filter(e=>e.localProjectId===projectId&&e.standby).map(e=>({receipt:e.standby.receipt,signature:e.standby.signature})),standbys:(data.hostMigrationAcceptances??[]).filter(e=>e.localProjectId===projectId&&e.standby).map(e=>e.standby.receipt),pinReceipts:(data.migrationPinAcks??[]).filter(a=>(data.hostMigrationPeerDecisions??[]).some(e=>e.decision.localProjectId===projectId&&e.decision.transactionId===a.statement.transactionId)),candidatePins:(data.hostMigrationPeerDecisions??[]).filter(e=>e.decision.localProjectId===projectId&&e.decision.decision==='preauthorize').map(e=>({transactionId:e.decision.transactionId,fingerprint:e.decision.newFingerprint,state:participantAborted(data,e.offer.statement.id)?'cancelled':(data.migrationPinAcks??[]).some(a=>a.statement.transactionId===e.decision.transactionId)?'acknowledged':'pending',activeHost:false})),contentFence:contentWriteFence(data,projectId),installations:(data.hostMigrationAcceptances??[]).filter(r=>r.localProjectId===projectId&&r.installation).map(r=>({transactionId:r.offer.statement.id,sourceProjectId:r.offer.statement.projectId,destinationProjectId:projectId,epoch:r.offer.statement.epoch,status:r.installation.receipt?'metadata-installed':'prepared',expiresAt:r.offer.statement.expiresAt,authorityTransferred:false,scope:'display-metadata-only'})),peerReadiness:peerReadiness(),policy:MIGRATION_POLICY,records:structuredClone(rows.filter(r=>r.offer.statement.projectId===projectId)),cutoverAvailable:false,blockers:['successor-project-state-installation-unverified','peer-pin-reauthorization-not-committed','cross-host-write-fencing-unavailable','rollback-resistant-epoch-anchor-unavailable'],authorityTransferred:false,peerDecisions:structuredClone((data.hostMigrationPeerReceipts??[]).filter(r=>r.decision.projectId===projectId)),peerCoverage:'Only signed receipts are observed; absent/offline peers remain pending.'});
 if(action==='list'){exact(value,[]);return view();}
 if(fp!==null)throw Error('Migration management requires explicit local owner authorization.');
 if(['pause-content','release-content','pause-authority','release-authority'].includes(action)){
  const field=action.endsWith('authority')?'authorityFences':'contentFences';
  exact(value,field==='authorityFences'?['id','epoch','baseSequence']:['id','epoch']);const r=rows.find(r=>r.offer.statement.projectId===projectId&&r.offer.statement.id===value.id),latest=rows.filter(r=>r.offer.statement.projectId===projectId).at(-1);
  if(!r||r!==latest||value.epoch!==r.offer.statement.epoch||r.offer.statement.oldFingerprint!==identity.fingerprint)throw Error('Current migration transaction and epoch required.');
  if(field==='authorityFences'&&value.baseSequence!==(r[field]?.length??0))throw Error('Stale fence sequence.');
  const desired=action.startsWith('pause-')?'paused':'released',prior=r[field]?.at(-1)?.statement;
  if(prior?.state===desired)throw Error('Content fence replay rejected.');
  if(desired==='paused'){if(r.status!=='prepared')throw Error('Current accepted preparation required to pause content.');validateOffer(r.offer,now);activePeer(data,r.offer.statement.newFingerprint);}
  else if(prior?.state!=='paused')throw Error('No paused content authority to release.');
  r[field]??=[];if(r[field].length>=20)throw Error('Content fence journal capacity reached.');
  const statement={transactionId:value.id,projectId,epoch:value.epoch,sequence:r[field].length+1,oldFingerprint:identity.fingerprint,state:desired,at:now};
  r[field].push({statement,signature:signed(field==='contentFences'?'content-fence':'authority-fence',statement,identity.key)});return view();
 }
 if(action==='peer-preauthorize'||action==='peer-reject'){
  exact(value,['offer','acceptance']);const offer=validateOffer(value.offer,now);activePeer(data,offer.oldFingerprint);
  if(identity.fingerprint===offer.oldFingerprint||identity.fingerprint===offer.newFingerprint)throw Error('Peer decision requires an independent participant installation.');
  exact(value.acceptance,['acceptance','signature','authorityTransferred']);if(value.acceptance.authorityTransferred!==false||JSON.stringify(value.acceptance.acceptance)!==JSON.stringify(acceptanceFor(value.offer)))throw Error('Successor acceptance mismatch.');check('acceptance',value.acceptance.acceptance,value.acceptance.signature,value.offer.newCertificate);
  data.hostMigrationPeerDecisions??=[];const rows=data.hostMigrationPeerDecisions,old=rows.find(r=>r.decision.transactionId===offer.id);
  const decision=action==='peer-preauthorize'?'preauthorize':'reject';if(old){if(old.decision.localProjectId!==projectId||old.decision.decision!==decision||old.decision.offerDigest!==hash(value.offer))throw Error('Peer decision already bound.');return structuredClone(old);}
  if(rows.length>=500||rows.some(r=>r.decision.projectId===offer.projectId&&r.offer.statement.oldFingerprint===offer.oldFingerprint&&r.decision.epoch>=offer.epoch))throw Error('Stale or conflicting peer epoch.');
  const d={transactionId:offer.id,projectId:offer.projectId,localProjectId:projectId,epoch:offer.epoch,offerDigest:hash(value.offer),peerFingerprint:identity.fingerprint,newFingerprint:offer.newFingerprint,decision,at:now};
  const record={offer:structuredClone(value.offer),peerCertificate:identity.certificate,decision:d,signature:signed('peer-decision',d,identity.key)};rows.push(record);return structuredClone(record);
 }
 if(action==='cancel-participation'){
  exact(value,['id','epoch']);const entry=[...(data.hostMigrationAcceptances??[]),...(data.hostMigrationPeerDecisions??[])].find(e=>e.offer.statement.id===value.id&&(e.localProjectId??e.decision.localProjectId)===projectId);
  if(!entry||entry.offer.statement.epoch!==value.epoch)throw Error('Unknown participant transaction.');
  if(participantAborted(data,value.id))return view();
  const statement={id:value.id,projectId,epoch:value.epoch,offerDigest:hash(entry.offer),at:now};
  (data.migrationAborts??=[]).push({statement,signature:signed('participant-abort',statement,identity.key)});return view();
 }
 if(action==='record-standby'){
  exact(value,['proof']);const proof=value.proof,id=proof?.receipt?.transactionId;
  const r=rows.find(r=>r.offer.statement.id===id&&r.offer.statement.projectId===projectId);
  if(!r)throw Error('Unknown standby transaction.');
  currentSource(data,projects,r.offer,r.offer.statement.newFingerprint);verifyStandbyProof(proof,r.offer,true);
  if(r.standbyProof&&hash(r.standbyProof)!==hash(proof))throw Error('Standby receipt rebound.');
  r.standbyProof=structuredClone(proof);return view();
 }
 if(action==='record-pin-ack'){
  exact(value,['ack']);const ack=value.ack,record=data.hostMigrationPeerReceipts?.find(e=>e.decision.transactionId===ack?.statement?.transactionId&&e.decision.peerFingerprint===ack.statement.peerFingerprint&&e.decision.projectId===projectId);
  if(!record)throw Error('Current scoped preauthorization required.');
  currentSource(data,projects,record.offer,record.decision.peerFingerprint);verifyPinAck(ack,record,true);
  const saved=data.migrationHostPinAcks??=[];
  if(saved.length>=500||saved.some(a=>a.statement.transactionId===ack.statement.transactionId&&a.statement.peerFingerprint===ack.statement.peerFingerprint))throw Error('Peer acknowledgement replay or capacity reached.');
  saved.push(structuredClone(ack));return view();
 }
 if(action==='record-peer'){
  exact(value,['receipt']);const d=validatePeerDecision(value.receipt,true,now),r=rows.find(r=>r.offer.statement.id===d.transactionId&&r.offer.statement.projectId===projectId);
  if(!r||r.status!=='prepared'||hash(r.offer)!==d.offerDigest)throw Error('Prepared current migration required.');
  const peer=activePeer(data,d.peerFingerprint);if(!auth.members.some(m=>m.id===peer.principalId&&m.status==='active'&&m.usable))throw Error('Current project participant required.');
  data.hostMigrationPeerReceipts??=[];const prior=data.hostMigrationPeerReceipts.find(r=>r.decision.transactionId===d.transactionId&&r.decision.peerFingerprint===d.peerFingerprint);
  if(prior){if(hash(prior)!==hash(value.receipt))throw Error('Peer receipt rebound.');return view();}if(data.hostMigrationPeerReceipts.length>=500)throw Error('Peer receipt capacity reached.');data.hostMigrationPeerReceipts.push(structuredClone(value.receipt));return view();
 }
 if(action==='export-state'){
  exact(value,['id']);const record=rows.find(r=>r.offer.statement.id===value.id&&r.offer.statement.projectId===projectId&&r.status==='prepared');if(!record)throw Error('Current prepared migration required.');
  return createMigrationStatePackage(record,projects.find(p=>p.id===projectId),identity);
 }
 if(action==='prepare-state-install'){
  assertAuthorityAvailable(data,projectId);
  exact(value,['package']);const offer=validateOffer(value.package?.offer,now);activePeer(data,offer.oldFingerprint);
  if(offer.newFingerprint!==identity.fingerprint)throw Error('Only the accepted successor can install state.');
  const entry=(data.hostMigrationAcceptances??[]).find(r=>r.offer.statement.id===offer.id&&r.localProjectId===projectId);
  if(!entry||participantAborted(data,offer.id)||(data.hostMigrationAcceptances??[]).some(r=>r.offer.statement.projectId===offer.projectId&&r.offer.statement.oldFingerprint===offer.oldFingerprint&&r.offer.statement.epoch>offer.epoch))throw Error('Current successor epoch acceptance required.');
  return {...structuredClone(prepareMigrationInstallation(entry,value.package,projects.find(p=>p.id===projectId),auth,now)),authorityTransferred:false,scope:'display-metadata-only'};
 }
 if(action==='sign-acceptance'){
  assertAuthorityAvailable(data,projectId);
  exact(value,['offer']);const s=validateOffer(value.offer,now);activePeer(data,s.oldFingerprint);
  if(s.newFingerprint!==identity.fingerprint)throw Error('This installation is not the proposed successor.');
  data.hostMigrationAcceptances??=[];if(!Array.isArray(data.hostMigrationAcceptances)||data.hostMigrationAcceptances.length>=100)throw Error('Successor acceptance journal unavailable or full.');
  const prior=data.hostMigrationAcceptances.filter(r=>r.offer.statement.projectId===s.projectId&&r.offer.statement.oldFingerprint===s.oldFingerprint);
  const same=prior.find(r=>r.offer.statement.id===s.id);if(same){if(hash(same.offer)!==hash(value.offer)||same.localProjectId!==projectId)throw Error('Acceptance ID rebound.');return structuredClone(same.proof);}
  if(data.hostMigrationAcceptances.some(e=>e.localProjectId===projectId&&e.offer.statement.expiresAt>now&&!participantAborted(data,e.offer.statement.id)&&
   (e.offer.statement.oldFingerprint!==s.oldFingerprint||e.offer.statement.projectId!==s.projectId)))throw Error('Another source transaction occupies the destination; cancel it first.');
  if(prior.some(r=>r.offer.statement.epoch>=s.epoch))throw Error('Stale or conflicting migration epoch.');
  const acceptance=acceptanceFor(value.offer),proof={acceptance,signature:signed('acceptance',acceptance,identity.key),authorityTransferred:false};data.hostMigrationAcceptances.push({localProjectId:projectId,offer:structuredClone(value.offer),proof,acceptedAt:now});return proof;
 }
 if(action==='propose'){
  exact(value,['id','successorFingerprint']);if(!isProjectId(value.id)||rows.some(r=>r.offer.statement.id===value.id))throw Error('Migration ID already used or invalid.');
  if(authorityFence(data,projectId)||contentWriteFence(data,projectId)||rows.length>=100||rows.some(r=>r.offer.statement.projectId===projectId&&['proposed','prepared'].includes(r.status)))throw Error('A migration is already active or journal capacity reached.');
  const peer=activePeer(data,value.successorFingerprint),successor=auth.members.find(m=>m.id===peer.principalId&&m.status==='active'&&m.usable&&['owner','admin'].includes(m.role));if(!successor)throw Error('Successor requires current authenticated administrative project access.');
  const epoch=Math.max(0,...rows.filter(r=>r.offer.statement.projectId===projectId).map(r=>r.offer.statement.epoch))+1;
  const statement={version:1,policy:MIGRATION_POLICY,id:value.id,projectId,epoch,oldFingerprint:identity.fingerprint,newFingerprint:peer.fingerprint,successorId:successor.id,authorityRevision:revision,createdAt:now,expiresAt:now+3600000};
  const offer={statement,oldCertificate:identity.certificate,newCertificate:peer.certificate,signature:signed('proposal',statement,identity.key)};
  rows.push({offer,status:'proposed',acceptance:null,history:[{status:'proposed',at:now,actorId:auth.principalId}]});return view();
 }
 if(!['accept','cancel','reject'].includes(action))throw Error('Host cutover is unsupported; authority has not transferred.');
 exact(value,action==='accept'?['id','proof']:['id']);const r=rows.find(r=>r.offer.statement.projectId===projectId&&r.offer.statement.id===value.id);if(!r||!['proposed','prepared'].includes(r.status))throw Error('Migration is terminal or unavailable.');
 validateOffer(r.offer,now);activePeer(data,r.offer.statement.newFingerprint);
 if(action==='accept'){
  if(r.status!=='proposed')throw Error('Acceptance replay rejected.');exact(value.proof,['acceptance','signature','authorityTransferred']);if(value.proof.authorityTransferred!==false||JSON.stringify(value.proof.acceptance)!==JSON.stringify(acceptanceFor(r.offer)))throw Error('Acceptance binding mismatch.');
  check('acceptance',value.proof.acceptance,value.proof.signature,r.offer.newCertificate);r.acceptance=structuredClone(value.proof);transition(r,'prepared');
 }else transition(r,action==='cancel'?'cancelled':'rejected');
 return view();
}

export {signed as signMigrationValue,check as verifyMigrationValue};

// A local write stop is not a rollback-resistant epoch anchor or cross-host cutover.
// Expiry/cancellation never silently resumes writes; only an explicit signed release does.
export function contentWriteFence(data,projectId){
 const r=(data.hostMigrations?.records??[]).filter(r=>r.offer.statement.projectId===projectId&&r.contentFences?.at(-1)?.statement.state==='paused').at(-1);
 return r?{...r.contentFences.at(-1).statement,scope:'content-transfers-only',rollbackResistant:false,authorityTransferred:false}:null;
}

export function authorityFence(data,projectId){
 const row=data.hostMigrations?.records.find(r=>r.offer.statement.projectId===projectId&&r.authorityFences?.at(-1)?.statement.state==='paused');
 return row?{...row.authorityFences.at(-1).statement,scope:'local-collaboration-services',rollbackResistant:false}:null;
}
export function assertAuthorityAvailable(data,projectId){
 if(authorityFence(data,projectId))throw Error('Project authority paused for migration.');
}
function verifyPinAck(ack,record,live){
 exact(ack,['statement','successorSignature','peerSignature']);
 const b=ack.statement,d=record.decision;
 exact(b,['transactionId','projectId','epoch','offerDigest','newFingerprint','peerFingerprint','nonce']);
 if(d.decision!=='preauthorize'||!isProjectId(b.nonce)||['transactionId','projectId','epoch','offerDigest','newFingerprint','peerFingerprint'].some(k=>b[k]!==d[k]))throw Error('Verification pin receipt mismatch.');
 check('pin-probe',b,ack.successorSignature,record.offer.newCertificate,live);
 check('pin-ack',b,ack.peerSignature,record.peerCertificate,live);
}
function currentSource(data,projects,offer,fp){
 const s=validateOffer(offer),r=data.hostMigrations?.records.find(r=>r.offer.statement.id===s.id);
 const a=guardianAuthority(data,projects,null,s.projectId,undefined);
 if(!r||r.status!=='prepared'||hash(r.offer)!==hash(offer)||s.authorityRevision!==guardianSourceRevision(a)||!authorityFence(data,s.projectId)||a.role!=='owner')throw Error('Current fenced source required.');
 activePeer(data,fp);activePeer(data,s.newFingerprint);
 if(fp!==s.newFingerprint&&!data.hostMigrationPeerReceipts?.some(e=>e.decision.transactionId===s.id&&e.decision.peerFingerprint===fp&&e.decision.decision==='preauthorize'))throw Error('Peer preauthorization unavailable.');
 return s;
}
export function verifyPinTicket(ticket,offer,peerFingerprint,nonce){
 exact(ticket,['body','signature']);
 const expiresAt=ticket.body?.expiresAt;
 const expected={offerDigest:hash(offer),peerFingerprint,nonce,expiresAt};
 if(hash(ticket.body)!==hash(expected)||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now()||expiresAt>offer.statement.expiresAt)throw Error('Pin probe authorization expired or mismatched.');
 check('pin-ticket',ticket.body,ticket.signature,offer.oldCertificate);
}
export function migrationWire(data,projects,protection,fp,q,stores){
 exact(q,['version','action','offer','nonce',...(q.action==='migration-fetch-page'?['page']:q.action==='migration-pin-probe'?['ticket']:q.action==='migration-fetch-chunk'?['slot','signature']:[])]);if(q.version!==1||!isProjectId(q.nonce))throw Error('Invalid migration challenge.');
 const identity=openIdentity(data,protection),s=validateOffer(q.offer);activePeer(data,fp);
 if(q.action==='migration-pin-probe'){
  verifyPinTicket(q.ticket,q.offer,fp,q.nonce);
  const entry=data.hostMigrationAcceptances?.find(e=>e.standby&&hash(e.offer)===hash(q.offer));
  if(!entry||identity.fingerprint!==s.newFingerprint)throw Error('Staged successor required.');
  currentEpoch(data,entry);activePeer(data,s.oldFingerprint);
  const statement={transactionId:s.id,projectId:s.projectId,epoch:s.epoch,offerDigest:hash(q.offer),newFingerprint:s.newFingerprint,peerFingerprint:fp,nonce:q.nonce};
  return {statement,successorSignature:signed('pin-probe',statement,identity.key)};
 }
 currentSource(data,projects,q.offer,fp);
 if(identity.fingerprint!==s.oldFingerprint)throw Error('Source identity changed.');
 if(q.action==='migration-fetch-chunk'&&fp===s.newFingerprint){
  exact(q.slot,['manifest','id','index','sha','recordDigest']);
  const {manifest,id,index,sha,recordDigest}=q.slot;
  check('application-slot',[hash(q.offer),authorityFence(data,s.projectId).sequence,manifest,id,recordDigest,index,sha],q.signature,identity.certificate);
  return stores.content.migrationChunk(s.projectId,s.successorId,id,index,sha,recordDigest).then(data=>({manifest,id,index,data}));
 }
 if(['migration-fetch-application','migration-fetch-page'].includes(q.action)&&fp===s.newFingerprint)return captureApplication(data,projects.find(p=>p.id===s.projectId),q.offer,identity,authorityFence(data,s.projectId),stores,q.nonce,q.page);
 if(q.action==='migration-fetch-graph'&&fp===s.newFingerprint)return exportGraph(data,projects.find(p=>p.id===s.projectId),q.offer,identity);
 if(q.action==='migration-check-pin'){
  const body={offerDigest:hash(q.offer),peerFingerprint:fp,nonce:q.nonce,expiresAt:Math.min(s.expiresAt,Date.now()+30000)};
  return {body,signature:signed('pin-ticket',body,identity.key)};
 }
 throw Error('Migration request denied.');
}
function participantAborted(data,id){return data.migrationAborts?.some(a=>a.statement.id===id);}
function currentEpoch(data,entry){
 if(participantAborted(data,entry.offer.statement.id))throw Error('Migration participation cancelled.');
 const s=entry.offer.statement;
 if(data.hostMigrationAcceptances.some(e=>e.offer.statement.oldFingerprint===s.oldFingerprint&&e.offer.statement.projectId===s.projectId&&e.offer.statement.epoch>s.epoch))throw Error('Successor epoch superseded.');
}
export function migrationTarget(data,projects,protection,projectId,id,kind){
 const auth=guardianAuthority(data,projects,null,projectId,undefined);
 if(auth.role!=='owner'||!auth.canPlan)throw Error('Local owner required.');
 const graph=kind==='stage-graph'||kind==='stage-application';
 if(!graph&&kind!=='verify-pin')throw Error('Unsupported migration verification.');
 const entry=graph?data.hostMigrationAcceptances?.find(e=>e.localProjectId===projectId&&e.offer.statement.id===id):
 data.hostMigrationPeerDecisions?.find(e=>e.decision.localProjectId===projectId&&e.decision.transactionId===id&&e.decision.decision==='preauthorize');
 if(!entry||participantAborted(data,id))throw Error('Active local acceptance or preauthorization required.');
 if(kind==='stage-application'&&!entry.standby)throw Error('Install the signed standby graph first.');
 const s=validateOffer(entry.offer);activePeer(data,s.oldFingerprint);
 assertAuthorityAvailable(data,projectId);
 if(graph)currentEpoch(data,entry);
 else if(data.hostMigrationPeerDecisions.some(e=>e.offer.statement.oldFingerprint===s.oldFingerprint&&e.decision.projectId===s.projectId&&e.decision.epoch>s.epoch)||data.migrationPinAcks?.some(a=>a.statement.transactionId===id)||data.remotePeers?.some(p=>p.fingerprint===s.newFingerprint&&p.status!=='active'))throw Error('Pin revoked, superseded or already acknowledged.');
 if(openIdentity(data,protection).fingerprint!==(graph?s.newFingerprint:entry.decision.peerFingerprint))throw Error('Local identity changed.');
 return entry;
}
export async function finishVerification(data,projects,protection,projectId,id,kind,reply,nonce){
 const entry=migrationTarget(data,projects,protection,projectId,id,kind),s=entry.offer.statement,identity=openIdentity(data,protection);
 if(kind==='stage-application'){
  await inspectApplication(reply,entry,nonce);validateOffer(entry.offer);
  const manifestDigest=hash(reply.manifest);
  if(entry.application){
   if(entry.application.receipt.manifestDigest!==manifestDigest)throw Error('Application snapshot rebound. Start a fresh transaction.');
   const saved=JSON.parse(protection.open(entry.application.sealed));await inspectApplication(saved,entry,saved.nonce);
   return {receipt:entry.application.receipt,signature:entry.application.signature};
  }
  const sealed=protection.seal(JSON.stringify(reply));
  const receipt={transactionId:id,projectId:s.projectId,destinationId:projectId,epoch:s.epoch,successorFingerprint:s.newFingerprint,manifestDigest,sealedDigest:hash(sealed)};
  const signature=signed('application-receipt',receipt,identity.key);entry.application={sealed,receipt,signature};
  return {receipt,signature};
 }
 if(kind==='stage-graph'){
  validateGraph(reply,true);if(hash(reply.offer)!==hash(entry.offer))throw Error('Staged transaction mismatch.');
  const receipt={transactionId:id,projectId:s.projectId,destinationId:projectId,epoch:s.epoch,packageDigest:hash(reply),successorFingerprint:s.newFingerprint};
  // ECDSA signatures need not repeat, so compare the signed contents on retry.
  if(entry.standby){if(hash(entry.standby.package.graph)!==hash(reply.graph)||hash(entry.standby.package.project)!==hash(reply.project))throw Error('Staged graph changed.');return {receipt:entry.standby.receipt,signature:entry.standby.signature};}
  entry.standby={package:reply,receipt,signature:signed('standby-receipt',receipt,identity.key)};
  return {receipt,signature:entry.standby.signature};
 }
 if(reply.statement?.nonce!==nonce)throw Error('Pin challenge replay.');
 const ack={...reply,peerSignature:signed('pin-ack',reply.statement,identity.key)};
 verifyPinAck(ack,entry,true);(data.migrationPinAcks??=[]).push(ack);return ack;
}

function verifyStandbyProof(proof,offer,live){
 exact(proof,['receipt','signature']);const r=proof.receipt,s=offer.statement;
 exact(r,['transactionId','projectId','destinationId','epoch','packageDigest','successorFingerprint']);
 if(r.transactionId!==s.id||r.projectId!==s.projectId||!isProjectId(r.destinationId)||r.epoch!==s.epoch||r.successorFingerprint!==s.newFingerprint||!/^[a-f0-9]{64}$/.test(r.packageDigest))throw Error('Standby receipt scope mismatch.');
 check('standby-receipt',r,proof.signature,offer.newCertificate,live);
}

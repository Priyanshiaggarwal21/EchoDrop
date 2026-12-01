import {createHash} from 'node:crypto';
import {digest,exportGraph,validateGraph} from './migration-standby.mjs';
import {signMigrationValue,verifyMigrationValue} from './host-migration.mjs';
import {streamingScanner} from './migration-chunks.mjs';
import {scanFile} from '../../packages/transfer/secret-scan.mjs';
import {CONTENT_CHUNK,validateContentMeta} from '../../packages/transfer/secure-content.mjs';
import {isProjectId} from '../../packages/core/projects.mjs';
import {validIntent} from '../../packages/core/intentions.mjs';
import {validContract} from '../../packages/core/contracts.mjs';
import {validEnvironment} from '../../packages/core/environments.mjs';

import {labRecord} from '../../packages/core/testing-lab.mjs';

import {validPulse} from '../../packages/core/pulse.mjs';

const validators={intentions:validIntent,contracts:validContract,environments:validEnvironment};
const names=['content','testing',...Object.keys(validators),'browserGrants','nativePins','invitations'];
const exact=(value,keys)=>{if(!value||Object.keys(value).sort().join()!==[...keys].sort().join())throw Error('Unsupported application snapshot fields.');};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const graphDigest=p=>digest([p.graph,p.project]);

async function scan(bytes,name){
 if(bytes.length>CONTENT_CHUNK){
  const inspect=streamingScanner(name);for(let at=0;at<bytes.length;at+=CONTENT_CHUNK)await inspect(bytes.subarray(at,at+CONTENT_CHUNK),at+CONTENT_CHUNK>=bytes.length);return;
 }
 if((await scanFile(new File([bytes],name))).needsConfirmation||
 /(?:password|api[_-]?key|client[_-]?secret|access[_-]?token|authorization|private[_-]?key)["']?\s*[:=]\s*["']?[^\s,}]+|-----BEGIN [^-]*PRIVATE KEY|\bBearer\s+\S+/i.test(bytes.toString('utf8')))
  throw Error('Secret-like or uninspectable migration component.');
}
async function verifyComponents(parts,graphPackage,version){
 exact(parts,version===2?[...names,'pulse']:names);
 const {graph,offer}=graphPackage,s=offer.statement,project=s.projectId;
 const people=new Set(graph.principals.map(p=>p.id)),contexts=new Set(graph.contexts.map(c=>c.id));
 const person=id=>{if(!people.has(id))throw Error('Unknown component principal.');};
 const scope=r=>{if(r.projectId!==project||r.contextId!==undefined&&!contexts.has(r.contextId))throw Error('Component outside staged scope.');};
 const ids=rows=>{if(!Array.isArray(rows)||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!isProjectId(r.id)))throw Error('Invalid or duplicate component IDs.');};
 for(const [kind,validate] of Object.entries(validators)){
  const journal=parts[kind];exact(journal,['epoch','scopes']);
  if(!Array.isArray(journal.scopes)||(journal.scopes.length?!isProjectId(journal.epoch):journal.epoch!==null)||new Set(journal.scopes.map(x=>x.contextId)).size!==journal.scopes.length)throw Error('Invalid journal generation.');
  for(const group of journal.scopes){
   exact(group,['projectId',...(group.contextId?['contextId']:[]),'revision','records','operations']);scope(group);ids(group.records);ids(group.operations);
   if(!Number.isSafeInteger(group.revision)||group.revision<0)throw Error('Invalid journal revision.');
   for(const r of group.records){
    validate(structuredClone(r));scope(r);person(r.participantId);
    if(r.contextId!==group.contextId||r.revision>group.revision)throw Error('Mixed journal revisions.');
    for(const n of [...r.notes??[],...r.reviews??[]])person(n.participantId);
    for(const h of r.history??[])person(h.actorId);
    for(const h of r.handoffs??[]){person(h.fromId);person(h.toId);}
    if(kind==='contracts')for(const h of r.history)if(h.fields.intentionId&&!parts.intentions.scopes.find(x=>x.contextId===group.contextId)?.records.some(i=>i.id===h.fields.intentionId))throw Error('Missing linked intention.');
   }
   for(const op of group.operations){
    exact(op,['id','actor','recordId','hash']);person(op.actor);
    if(!group.records.some(r=>r.id===op.recordId)||!/^[a-f0-9]{64}$/.test(op.hash))throw Error('Unbound operation receipt.');
   }
  }
  await scan(Buffer.from(JSON.stringify(journal)),kind+'.json');
 }
 if(version===2){
  const journal=parts.pulse;exact(journal,['epoch','scopes']);
  if(!Array.isArray(journal.scopes)||(journal.scopes.length?!isProjectId(journal.epoch):journal.epoch!==null)||new Set(journal.scopes.map(g=>g.contextId)).size!==journal.scopes.length)throw Error('Invalid Pulse journal generation.');
  for(const group of journal.scopes){
   scope(group);ids(group.records);ids(group.operations);
   if(!Number.isSafeInteger(group.revision)||group.revision<0)throw Error('Invalid Pulse revision.');
   const sources={};
   for(const [source,kind] of [['intent','intentions'],['contract','contracts'],['environment','environments']])sources[source]=parts[kind].scopes.find(g=>g.contextId===group.contextId)?.records??[];
   sources.testing=parts.testing.find(g=>g.contextId===group.contextId)?.records??[];
   sources.content=parts.content.map(x=>x.record).filter(r=>r.contextId===group.contextId);
   for(const r of group.records){
    validPulse(r);scope(r);person(r.participantId);r.owners.forEach(person);
    for(const e of r.events)if(e.actor)person(e.actor);
    if(r.contextId!==group.contextId||r.revision>group.revision||!r.refs.every(id=>Object.hasOwn(sources,r.source)&&sources[r.source].some(v=>v.id===id)))throw Error('Pulse history has an unstaged dependency.');
   }
   for(const op of group.operations){person(op.actor);if(!group.records.some(r=>r.id===op.recordId)||!/^[a-f0-9]{64}$/.test(op.hash))throw Error('Invalid Pulse operation binding.');}
  }
  await scan(Buffer.from(JSON.stringify(journal)),'pulse.json');
 }
 const testingScopes=new Set();
 for(const group of parts.testing){
  scope(group);ids(group.records);ids(group.operations);
  if(testingScopes.has(group.contextId)||group.revision!==group.audit.length)throw Error('Mixed testing journal revisions.');
  testingScopes.add(group.contextId);
  for(const r of group.records){
   labRecord(r);scope(r);person(r.authorId);
   if(r.contextId!==group.contextId||!['case','suite'].includes(r.kind))throw Error('Unsupported testing scope.');
   for(const h of r.history){
    person(h.actorId);if(h.fields.assignee)person(h.fields.assignee);
    if(h.fields.buildId||(h.fields.caseIds??[]).some(id=>!group.records.some(c=>c.kind==='case'&&c.id===id)))throw Error('Missing testing dependency.');
   }
  }
  let previous='';
  for(const [i,event] of group.audit.entries()){
   const {hash,...body}=event;person(body.actorId);
   if(body.sequence!==i+1||body.previous!==previous||digest(body)!==hash||!group.records.some(r=>r.id===body.recordId))throw Error('Invalid testing audit chain.');
   previous=hash;
  }
  for(const op of group.operations)if(!group.audit.some(e=>e.actorId===op.actor&&e.operationId===op.id))throw Error('Unbound testing operation.');
 }
 await scan(Buffer.from(JSON.stringify(parts.testing)),'testing.json');
 ids(parts.content.map(x=>x.record));
 for(const item of parts.content){
  exact(item,['record',item.chunks?'chunks':'data']);const r=item.record;
  validateContentMeta(r);scope(r);person(r.senderId);person(r.recipientId);
  if(![r.senderId,r.recipientId].includes(s.successorId))throw Error('Private transfer outside successor access.');
  if(item.chunks){
   if(r.status!=='active'||r.purged!==false||!r.size||!Array.isArray(item.chunks)||item.chunks.length!==Math.ceil(r.size/CONTENT_CHUNK)||item.chunks.some(h=>typeof h!=='string'||!/^[0-9a-f]{64}$/.test(h)))throw Error('Incomplete migration chunk manifest.');
   continue;
  }
  if(r.status==='cancelled'&&r.purged===true&&item.data===null)continue;
  if(r.status!=='active'||r.purged!==false||typeof item.data!=='string')throw Error('Incomplete transfer.');
  const bytes=Buffer.from(item.data,'base64');
  if(bytes.toString('base64')!==item.data||bytes.length!==r.size||hash(bytes)!==r.sha256)throw Error('Staged payload digest mismatch.');
  await scan(bytes,r.name);
 }
 for(const g of parts.browserGrants){
  exact(g,['fingerprint','projectId','principalId','status','expiresAt']);scope(g);person(g.principalId);
  if(!/^[a-f0-9]{64}$/.test(g.fingerprint)||!Number.isSafeInteger(g.expiresAt)||!['active','revoked'].includes(g.status))throw Error('Invalid grant evidence.');
 }
 const pins=new Map();
 for(const p of parts.nativePins){
  exact(p,['principalId','fingerprint','status','updatedAt']);person(p.principalId);
  if(!/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(p.fingerprint)||pins.has(p.fingerprint)||!['active','revoked'].includes(p.status)||!Number.isFinite(Date.parse(p.updatedAt)))throw Error('Invalid historical pin evidence.');
  pins.set(p.fingerprint,p);
 }
 ids(parts.invitations);
 for(const i of parts.invitations){scope(i);person(i.issuerId);person(i.recipientId);if(i.targetFingerprint&&pins.get(i.targetFingerprint)?.principalId!==i.recipientId)throw Error('Unbound invitation device.');}
 await scan(Buffer.from(JSON.stringify([graphPackage.project,graphPackage.graph,parts.content.map(x=>x.record),parts.invitations])), 'metadata.json');
}

export async function captureApplication(data,project,offer,identity,fence,stores,nonce,page){
 if(!stores)throw Error('Application stores unavailable.');
 const graph=exportGraph(data,project,offer,identity),id=project.id;
 const parts={content:await stores.content.migrationContent(id,offer.statement.successorId)};
 for(const kind of Object.keys(validators))parts[kind]=await stores[kind].migrationJournal(id);
 parts.testing=await stores.testing.migrationJournal(id);
 if(stores.pulse)parts.pulse=await stores.pulse.migrationJournal(id);
 parts.browserGrants=(data.browserGrants??[]).filter(g=>g.projectId===id);
 const principals=new Set(graph.graph.principals.map(p=>p.id));
 parts.nativePins=(data.remotePeers??[]).filter(p=>principals.has(p.principalId)).map(({principalId,fingerprint,status,updatedAt})=>({principalId,fingerprint,status,updatedAt}));
 parts.invitations=(data.invitationDrafts??[]).filter(i=>i.projectId===id).map(i=>Object.fromEntries(Object.entries(i).filter(([k])=>['id','projectId','contextId','issuerId','recipientId','role','status','createdAt','updatedAt','expiresAt','accessExpiresAt','targetFingerprint'].includes(k))));
 if(parts.content.some(item=>item.data)&&Buffer.byteLength(JSON.stringify({graph,parts}))>1800000)parts.content=await stores.content.migrationContent(id,offer.statement.successorId,true);
 const version=parts.pulse?2:1,components=version===2?[...names,'pulse']:names;
 const manifest={version,offerDigest:digest(offer),graphDigest:graphDigest(graph),fenceSequence:fence.sequence,components:Object.fromEntries(components.map(k=>[k,digest(parts[k])])),deviceAuthority:'blocked-unverified',coverage:'host-scoped-components'};
 await verifyComponents(parts,graph,version);
 const pkg={graph,parts,manifest,nonce,signature:signMigrationValue('application-manifest',[manifest,nonce],identity.key)};
 const streamed=parts.content.filter(item=>item.chunks);
 if(streamed.length){
  const key=digest(manifest);
  pkg.tickets=streamed.map(({record,chunks})=>chunks.map((sha,index)=>signMigrationValue('application-slot',[manifest.offerDigest,fence.sequence,key,record.id,digest(record),index,sha],identity.key)));
 }
 // Only deterministic component data is paged. Graph signatures and slot tickets
 // are generated for the current challenge and stay in the authenticated header.
 const serialized=Buffer.from(JSON.stringify(parts));
 if(serialized.length>4*CONTENT_CHUNK)throw Error('Journal snapshot exceeds protected registry staging capacity.');
 if(page||Buffer.byteLength(JSON.stringify(pkg))>1900000){
  const hashes=[];for(let offset=0;offset<serialized.length;offset+=CONTENT_CHUNK)hashes.push(hash(serialized.subarray(offset,offset+CONTENT_CHUNK)));
  const pages={size:serialized.length,hashes,manifest:digest(manifest)};
  if(page){
   if(page.manifest!==pages.manifest||!Number.isInteger(page.index)||page.index<0||page.index>=hashes.length)throw Error('Stale application metadata page.');
   return {...page,data:serialized.subarray(page.index*CONTENT_CHUNK,(page.index+1)*CONTENT_CHUNK).toString('base64')};
  }
  delete pkg.parts;Object.assign(pkg,{pages,pageSignature:signMigrationValue('application-pages',[nonce,pages],identity.key)});
  if(Buffer.byteLength(JSON.stringify(pkg))>1900000)throw Error('Graph and chunk ticket index exceed frame capacity.');
 }
 return pkg;
}
export async function inspectApplication(pkg,entry,nonce){
 exact(pkg,['graph','parts','manifest','nonce','signature',...(pkg.tickets?['tickets']:[])]);const s=validateGraph(pkg.graph,true),m=pkg.manifest;
 if(!isProjectId(pkg.nonce)||pkg.nonce!==nonce)throw Error('Application challenge replay.');
 verifyMigrationValue('application-manifest',[m,nonce],pkg.signature,entry.offer.oldCertificate);
 exact(m,['version','offerDigest','graphDigest','fenceSequence','components','deviceAuthority','coverage']);const components=m.version===2?[...names,'pulse']:names;exact(m.components,components);
 if(![1,2].includes(m.version)||m.coverage!=='host-scoped-components'||m.deviceAuthority!=='blocked-unverified'||digest(pkg.graph.offer)!==digest(entry.offer)||m.offerDigest!==digest(entry.offer)||m.graphDigest!==graphDigest(pkg.graph)||m.graphDigest!==graphDigest(entry.standby.package)||!Number.isSafeInteger(m.fenceSequence)||m.fenceSequence<1||components.some(k=>m.components[k]!==digest(pkg.parts[k])))throw Error('Incomplete or changed application manifest.');
 await verifyComponents(pkg.parts,pkg.graph,m.version);
 const streams=pkg.parts.content.filter(i=>i.chunks);
 if(streams.length&&(!Array.isArray(pkg.tickets)||pkg.tickets.length!==streams.length||streams.some((r,i)=>!Array.isArray(pkg.tickets[i])||pkg.tickets[i].length!==r.chunks.length)))throw Error('Missing chunk tickets.');
 return s;
}
export function verifyApplicationReceipt(entry){
 const a=entry.application;if(!a)return;
 exact(a,['sealed','receipt','signature']);const r=a.receipt,s=entry.offer.statement;
 exact(r,['transactionId','projectId','destinationId','epoch','successorFingerprint','manifestDigest','sealedDigest']);
 if(!entry.standby||r.transactionId!==s.id||r.projectId!==s.projectId||r.epoch!==s.epoch||r.successorFingerprint!==s.newFingerprint||r.destinationId!==entry.localProjectId||r.sealedDigest!==digest(a.sealed)||!/^[a-f0-9]{64}$/.test(r.manifestDigest))throw Error('Application receipt binding mismatch.');
 verifyMigrationValue('application-receipt',r,a.signature,entry.offer.newCertificate,false);
}

export async function receiveApplicationPages(pkg,offer,nonce,read){
 if(!pkg.pages)return pkg;
 const {pages,pageSignature,...header}=pkg;
 exact(pages,['size','hashes','manifest']);
 verifyMigrationValue('application-pages',[nonce,pages],pageSignature,offer.oldCertificate);
 if(header.nonce!==nonce||pages.manifest!==digest(header.manifest)||!Number.isSafeInteger(pages.size)||pages.size<=0||pages.size>4*CONTENT_CHUNK||!Array.isArray(pages.hashes)||pages.hashes.length!==Math.ceil(pages.size/CONTENT_CHUNK))throw Error('Incomplete application metadata index.');
 const bytes=Buffer.alloc(pages.size);
 for(const [index,expected] of pages.hashes.entries()){
  const r=await read({index,manifest:pages.manifest});
  const chunk=Buffer.from(r.data,'base64');
  if(r.index!==index||r.manifest!==pages.manifest||chunk.toString('base64')!==r.data||chunk.length!==Math.min(CONTENT_CHUNK,pages.size-index*CONTENT_CHUNK)||hash(chunk)!==expected)throw Error('Application metadata page integrity failure.');
  chunk.copy(bytes,index*CONTENT_CHUNK);
 }
 return {...header,parts:JSON.parse(bytes.toString('utf8'))};
}

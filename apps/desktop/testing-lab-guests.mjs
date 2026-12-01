import {createHash,randomUUID} from 'node:crypto';
import {isProjectId} from '../../packages/core/projects.mjs';
import {labText,labRun} from '../../packages/core/testing-lab.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fail=()=>{throw Error('Testing invitation unavailable or no longer authorized.');};
const keys=(x,allowed)=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!allowed.includes(k)))throw Error('Invalid testing invitation fields.');};
const text=(v,n=4000)=>labText(v??'',n);
export function validateTestingGuests(s){
 if(s.guestInvitations===undefined)return;
 if(!Array.isArray(s.guestInvitations)||s.guestInvitations.length>100)fail();const ids=new Set();
 for(const g of s.guestInvitations){
  if(!isProjectId(g.id)||ids.has(g.id)||!isProjectId(g.principalId)||!isProjectId(g.ownerId)||!/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(g.fingerprint)||!Number.isFinite(g.expiresAt)||!Number.isFinite(g.createdAt)||g.expiresAt<=g.createdAt||!['offered','accepted','revoked'].includes(g.status)||!/^[a-f0-9]{64}$/.test(g.ownerRevision)||!Number.isInteger(g.version)||g.version<1||!Array.isArray(g.bindings)||!g.bindings.length||g.bindings.some(b=>!isProjectId(b.id)||!Number.isInteger(b.version)||b.version<1)||!Array.isArray(g.cases)||!g.cases.length||g.cases.length>100||!Array.isArray(g.evidence)||g.evidence.length>100||!Array.isArray(g.messages)||g.messages.length>100||!Array.isArray(g.receipts)||g.receipts.length>500)fail();
  for(const c of g.cases){if(!isProjectId(c.id)||!Array.isArray(c.steps)||!c.steps.length)fail();text(c.title,240);text(c.expected);for(const step of c.steps)text(step);}
  for(const e of g.evidence)if(!isProjectId(e.id)||!isProjectId(e.runId)||e.sha256!==hash(e.text)||typeof e.text!=='string'||e.text.length>16000)fail();
  for(const r of g.receipts)if(!isProjectId(r.id)||!/^[a-f0-9]{64}$/.test(r.hash))fail();ids.add(g.id);
 }
}
function binding(s,g){return g.bindings.every(b=>s.records.some(r=>r.id===b.id&&r.version===b.version&&r.status==='active'));}
const revision=g=>hash([g.id,g.version,g.ownerRevision]);
function guestView(s,g,now,owner=false){
 const accepted=owner||g.status==='accepted';
 return {guestVersion:1,projectId:s.projectId,contextId:s.contextId,invitationId:g.id,revision:revision(g),status:now>=g.expiresAt?'expired':g.status,expiresAt:g.expiresAt,build:g.build,suite:g.suite,room:g.room,bug:g.bug,
  cases:accepted?g.cases:[],runs:accepted?s.runs.filter(r=>r.guestInvitationId===g.id&&r.actorId===g.principalId).map(r=>({id:r.id,version:r.version,state:r.state,steps:r.steps,caseResults:r.caseResults,startedAt:r.startedAt,finishedAt:r.finishedAt})):[],
  evidence:accepted?g.evidence:[],messages:accepted?g.messages:[],verified:accepted&&g.verified===true,limits:'Manual execution and reviewed text evidence only. No files, source access, native execution or other project tools.'};
}
// Runs under both the Testing Lab transaction and collaboration identity lock.
export function testingGuestOperation(s,a,q,now,{audit,change}){
 keys(q,['version','action','projectId','contextId','invitationId','operation']);keys(q.operation,['id','kind','revision','value']);
 const op=q.operation,v=op.value??{};keys(v,op.kind==='create'?['principalId','buildId','suiteId','roomId','bugId','expiresAt']:op.kind==='step'?['runId','version','caseId','stepIndex','state','actual']:op.kind==='finish'?['runId','version','cancel']:op.kind==='evidence'?['runId','label','text','evidenceId','version','sha256']:op.kind==='verify'?['runId']:op.kind==='message'?['text']:[]);
 s.guestInvitations??=[];
 if(op.kind==='owner-list'){if(!a.canInvite)fail();return {changed:false,reply:{guestVersion:1,projectId:s.projectId,contextId:s.contextId,ownerRevision:a.ownerRevision,peers:a.peers,invitations:s.guestInvitations.map(g=>({...guestView(s,g,now,true),principalId:g.principalId,invalidated:g.ownerRevision!==a.ownerRevision||!binding(s,g)}))}};}
 if(!['guest-read','create','revoke','accept','start','step','finish','evidence','verify','message'].includes(op.kind))fail();
 if(op.kind==='create'){
  if(!a.canInvite||op.revision!==a.ownerRevision||!isProjectId(op.id)||!isProjectId(q.invitationId))fail();
  const peer=a.peers.find(p=>p.id===v.principalId);if(!peer||!Number.isFinite(v.expiresAt)||v.expiresAt<=now+60000||v.expiresAt>now+30*86400000)fail();
  const prior=s.guestInvitations.find(g=>g.id===q.invitationId);if(prior){if(prior.createHash!==hash(op)||prior.ownerId!==a.principalId)fail();return {changed:false,reply:guestView(s,prior,now)};}
  if(s.guestInvitations.length>=100)throw Error('Testing invitation capacity reached.');
  const get=(id,kind)=>{const r=s.records.find(r=>r.id===id&&r.kind===kind&&r.status==='active');if(!r)fail();return r;};
  const build=get(v.buildId,'build'),suite=get(v.suiteId,'suite'),room=v.roomId?get(v.roomId,'room'):null;
  if(room&&(room.fields.buildId!==build.id||!room.fields.scenarioIds.includes(suite.id)||room.endsAt<=now))fail();
  const cases=suite.fields.caseIds.map(id=>get(id,'case'));if(!cases.length||cases.length>100||cases.some(c=>!c.fields.steps.length))fail();
  const bug=v.bugId?s.records.find(r=>r.id===v.bugId&&r.kind==='bug'&&r.status==='retest-requested'&&r.fixBuildId===build.id&&r.fixBuildVersion===build.version&&r.fixerId!==peer.id):null;if(v.bugId&&!bug)fail();
  const g={id:q.invitationId,createHash:hash(op),principalId:peer.id,fingerprint:peer.fingerprint,ownerId:a.principalId,ownerRevision:a.ownerRevision,version:1,status:'offered',createdAt:now,expiresAt:v.expiresAt,
   bindings:[build,suite,...cases,...(room?[room]:[])].map(r=>({id:r.id,version:r.version})),build:{id:build.id,title:build.fields.title,version:build.version,platform:build.fields.platform},suite:{id:suite.id,title:suite.fields.title,version:suite.version},room:room?{id:room.id,title:room.fields.title,objective:room.fields.objective,endsAt:room.endsAt}:null,
   bug:bug?{id:bug.id,title:bug.fields.title,expected:bug.fields.expected,actual:bug.fields.actual,steps:bug.fields.steps,fixerId:bug.fixerId,fixSubmittedAt:bug.fixSubmittedAt}:null,
   cases:cases.map(c=>({id:c.id,version:c.version,title:c.fields.title,preconditions:c.fields.preconditions,steps:c.fields.steps,expected:c.fields.expected})),evidence:[],messages:[],receipts:[]};
  s.guestInvitations.push(g);audit(s,a,op.id,'guest-invited',g.id);return {changed:true,reply:guestView(s,g,now)};
 }
 const g=s.guestInvitations.find(g=>g.id===q.invitationId);if(!g)fail();
 if(op.kind==='revoke'){
  if(!a.canInvite||op.revision!==a.ownerRevision||!isProjectId(op.id))fail();if(g.status==='revoked')return {changed:false,reply:guestView(s,g,now)};
  g.status='revoked';g.version++;audit(s,a,op.id,'guest-revoked',g.id);return {changed:true,reply:guestView(s,g,now)};
 }
 if(a.canInvite||a.principalId!==g.principalId||a.fingerprint!==g.fingerprint||g.status==='revoked'||now>=g.expiresAt||g.ownerId!==a.ownerId||g.ownerRevision!==a.ownerRevision||!binding(s,g)||g.room&&now>=g.room.endsAt)fail();
 if(op.kind==='guest-read')return {changed:false,reply:guestView(s,g,now)};
 if(!isProjectId(op.id)||g.receipts.length>=500)fail();const prior=g.receipts.find(r=>r.id===op.id);if(prior){if(prior.hash!==hash(op))fail();return {changed:false,reply:guestView(s,g,now)};}
 if(op.revision!==revision(g)||op.kind!=='accept'&&g.status!=='accepted')fail();
 const ownRun=()=>{const r=s.runs.find(r=>r.id===v.runId&&r.guestInvitationId===g.id&&r.actorId===a.principalId);if(!r)fail();return r;};
 if(op.kind==='accept'){if(g.status!=='offered')fail();g.status='accepted';g.acceptedAt=now;}
 else if(op.kind==='start'){
  if(s.runs.length>=300||s.runs.some(r=>r.guestInvitationId===g.id&&r.state==='running'))throw Error('Finish the current run first.');
  s.runs.push({id:randomUUID(),guestInvitationId:g.id,buildId:g.build.id,buildVersion:g.build.version,scenarioId:g.suite.id,suiteId:g.suite.id,suiteVersion:g.suite.version,authorityRevision:hash(['testing-guest',g.id,a.ownerRevision]),bugId:g.bug?.id??null,actorId:a.principalId,version:1,state:'running',startedAt:new Date(now).toISOString(),finishedAt:null,environment:'Invited manual observation; device unverified',provenance:{method:'manual',authenticatedSource:a.fingerprint,guestInvitationId:g.id,deviceClaim:'unverified observation'},caseSnapshots:structuredClone(g.cases),steps:[],caseResults:[]});
 }else if(op.kind==='step'){
  const r=ownRun(),c=r.caseSnapshots.find(c=>c.id===v.caseId);if(r.state!=='running'||r.version!==v.version||!c||!Number.isInteger(v.stepIndex)||v.stepIndex<0||v.stepIndex>=c.steps.length||!['passed','failed','blocked','skipped'].includes(v.state)||r.steps.some(x=>x.caseId===c.id&&x.stepIndex===v.stepIndex))fail();
  r.steps.push({caseId:c.id,stepIndex:v.stepIndex,state:v.state,actual:text(v.actual,2000),actorId:a.principalId,at:new Date(now).toISOString()});r.version++;
 }else if(op.kind==='finish'){
  const r=ownRun();if(r.state!=='running'||r.version!==v.version||v.cancel!==undefined&&typeof v.cancel!=='boolean')fail();
  if(v.cancel)r.state='cancelled';else{if(r.caseSnapshots.some(c=>r.steps.filter(x=>x.caseId===c.id).length!==c.steps.length))fail();r.caseResults=r.caseSnapshots.map(c=>({caseId:c.id,state:['failed','blocked','skipped'].find(state=>r.steps.some(x=>x.caseId===c.id&&x.state===state))??'passed'}));r.state=['failed','blocked','skipped'].find(state=>r.caseResults.some(c=>c.state===state))??'passed';}r.finishedAt=new Date(now).toISOString();r.version++;labRun(r);
 }else if(op.kind==='evidence'){
  const r=ownRun(),body=text(v.text,16000),label=text(v.label,160);if(!body||!label)fail();
   const stable=v.evidenceId!==undefined;if(stable&&(!isProjectId(v.evidenceId)||v.version!==1||v.sha256!==hash(body)))throw Error('Evidence integrity failed.');
   if(!stable&&(v.version!==undefined||v.sha256!==undefined))fail();
   const prior=stable?g.evidence.find(e=>e.id===v.evidenceId):null;
   if(prior){if(prior.runId!==r.id||prior.label!==label||prior.text!==body||prior.sha256!==v.sha256||prior.version!==v.version)throw Error('Evidence conflict; existing revision preserved.');}
   else{if(g.evidence.length>=100)fail();g.evidence.push({id:stable?v.evidenceId:randomUUID(),version:1,runId:r.id,label,text:body,sha256:hash(body),at:new Date(now).toISOString()});}
 }else if(op.kind==='message'){
  if(!g.room||g.messages.length>=100)fail();g.messages.push({text:text(v.text,2000),at:new Date(now).toISOString(),actorId:a.principalId});
 }else if(op.kind==='verify'){
  const r=ownRun(),bug=s.records.find(b=>b.id===g.bug?.id&&b.kind==='bug');if(!bug||bug.status!=='retest-requested'||bug.fixerId===a.principalId||r.state!=='passed'||r.bugId!==bug.id||r.buildId!==bug.fixBuildId||r.buildVersion!==bug.fixBuildVersion||Date.parse(r.startedAt)<Date.parse(bug.fixSubmittedAt))fail();
  bug.status='verified';bug.verifiedRunId=r.id;change(bug,a,'guest-independent-verification');g.verified=true;
 }
 g.version++;g.receipts.push({id:op.id,hash:hash(op)});audit(s,a,op.id,'guest-'+op.kind,g.id);return {changed:true,reply:guestView(s,g,now)};
}

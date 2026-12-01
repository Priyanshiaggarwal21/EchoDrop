import {reportOrigin,reviewedReport,compareReport} from './testing-lab-provenance.mjs';
import {testingResponsibilities} from './guardian-responsibilities.mjs';
import {validateTestingGuests,testingGuestOperation} from './testing-lab-guests.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {isProjectId} from '../../packages/core/projects.mjs';
import {applyManualResult,labFields,labRecord,labRun,labText,labReadiness,labMissions,labSelectTests,labCoverageExchange,RUN_STATES} from '../../packages/core/testing-lab.mjs';
import {regularFile,writeAtomic} from './secure-content-store.mjs';
export const labHash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const same=(a,b)=>a.projectId===b.projectId&&a.contextId===b.contextId;
const stamp=n=>new Date(n).toISOString();
export function createTestingLabStore(file,collaboration,{protection,now=Date.now}={}){
 let serial=Promise.resolve();const session=randomUUID();
 const transact=fn=>{const p=serial.then(fn);serial=p.catch(()=>{});return p;};
 async function load(){try{if((await regularFile(file)).size>32*1024*1024)throw Error();const envelope=JSON.parse(await fs.readFile(file,'utf8'));if(envelope.version!==1)throw Error();const d=JSON.parse(protection.open(envelope.sealed));if(d.version!==1||!Array.isArray(d.scopes)||d.scopes.length>100)throw Error();const keys=new Set();for(const s of d.scopes){validateTestingGuests(s);s.missions??=[];s.releaseHistory??=[];s.exchangeRequests??=[];s.participantProfiles??=[];if(!isProjectId(s.projectId)||s.contextId!==undefined&&!isProjectId(s.contextId)||keys.has(JSON.stringify([s.projectId,s.contextId]))||!Array.isArray(s.records)||s.records.length>300||!Array.isArray(s.runs)||s.runs.length>300||!Array.isArray(s.operations)||s.operations.length>5000||!Array.isArray(s.audit)||s.audit.length>5000||!Array.isArray(s.artifacts)||!Array.isArray(s.decisions)||!Array.isArray(s.missions)||s.missions.length>100||!Array.isArray(s.releaseHistory)||s.releaseHistory.length>100||!Array.isArray(s.exchangeRequests)||s.exchangeRequests.length>200||!Array.isArray(s.participantProfiles)||s.participantProfiles.length>100)throw Error();keys.add(JSON.stringify([s.projectId,s.contextId]));const ids=new Set();for(const r of s.records){labRecord(r);if(!same(r,s)||ids.has(r.id))throw Error();ids.add(r.id);for(const [i,h]of r.history.entries())if(h.version!==i+1||!isProjectId(h.actorId)||!Number.isFinite(Date.parse(h.at)))throw Error();}for(const r of s.runs){labRun(r);if(!isProjectId(r.id)||ids.has(r.id)||!RUN_STATES.includes(r.state)||!Array.isArray(r.caseSnapshots)||!Array.isArray(r.caseResults)||!['manual','local-runner','imported-runner'].includes(r.provenance?.method)||!isProjectId(r.actorId)||!Number.isInteger(r.version))throw Error();ids.add(r.id);}for(const p of s.participantProfiles)if(!isProjectId(p.participantId)||!Number.isFinite(Date.parse(p.updatedAt))||typeof p.skills!=='object'||Array.isArray(p.skills))throw Error();for(const x of s.exchangeRequests)if(!isProjectId(x.id)||!isProjectId(x.requesterId)||!isProjectId(x.participantId)||!isProjectId(x.missionId)||!isProjectId(x.buildId)||!['pending','accepted','declined','cancelled','revoked','completed','retest-requested','approved','changes-requested'].includes(x.status)||!Number.isFinite(x.expiresAt)||!Array.isArray(x.permissions)||!Array.isArray(x.coverage))throw Error();let previous='';for(const [i,a]of s.audit.entries()){const {hash,...body}=a;if(a.sequence!==i+1||a.previous!==previous||hash!==labHash(body))throw Error();previous=hash;}for(const op of s.operations)if(!isProjectId(op.id)||!isProjectId(op.actor)||!s.audit.some(a=>a.operationId===op.id))throw Error();}return d;}catch(e){if(e.code==='ENOENT')return {version:1,scopes:[]};throw Error('Testing Lab storage is corrupt or unsupported; preserved for recovery.');}}
 async function save(d){if(d.scopes.length>100)throw Error('Testing Lab scope capacity reached.');const text=JSON.stringify(d);if(Buffer.byteLength(text)>16*1024*1024)throw Error('Testing Lab capacity reached; export history before continuing.');await fs.mkdir(path.dirname(file),{recursive:true});if((await fs.lstat(path.dirname(file))).isSymbolicLink())throw Error('Unsafe Testing Lab storage.');await writeAtomic(file,{version:1,sealed:protection.seal(text)});}
 function scopeOf(d,q){let s=d.scopes.find(s=>same(s,q));if(!s){s={projectId:q.projectId,...(q.contextId?{contextId:q.contextId}:{}),records:[],runs:[],operations:[],audit:[],artifacts:[],decisions:[],missions:[],releaseHistory:[],exchangeRequests:[],participantProfiles:[],revision:0};d.scopes.push(s);}return s;}
 function audit(s,a,op,kind,recordId,detail={}){if(s.audit.length>=5000)throw Error('Testing Lab audit capacity reached.');const body={sequence:s.audit.length+1,previous:s.audit.at(-1)?.hash??'',at:stamp(now()),actorId:a.principalId,operationId:op,kind,recordId,...detail};s.audit.push({...body,hash:labHash(body)});s.revision++;}
 function change(r,a,kind){if(r.history.length>=100)throw Error('Record history capacity reached.');r.version++;r.updatedAt=stamp(now());r.history.push({version:r.version,at:r.updatedAt,actorId:a.principalId,action:kind,fields:structuredClone(r.fields),status:r.status,...(r.handoffs?{handoffs:structuredClone(r.handoffs)}:{}),...(r.fixBuildId?{fixBuildId:r.fixBuildId,fixerId:r.fixerId}:{}),...(r.verifiedRunId?{verifiedRunId:r.verifiedRunId}:{})});}
 const get=(s,id,kind)=>{const r=s.records.find(r=>r.id===id&&(!kind||r.kind===kind)&&r.status!=='archived');if(!r)throw Error('Linked record is unavailable in this scope.');return r;};
 function validateRetest(s,bugId,buildId,principalId){if(!bugId)return null;const bug=get(s,bugId,'bug');if(bug.status!=='retest-requested'||bug.fixBuildId!==buildId||bug.fixerId===principalId)throw Error('Retest requires an independent tester and the submitted fix build.');return bug;}
 function automatedSuite(s,id){if(!id)return {suiteId:null,suiteVersion:null,caseSnapshots:[]};const suite=get(s,id,'suite'),cases=suite.fields.caseIds.map(id=>get(s,id,'case'));if(!cases.length||new Set(cases.map(c=>c.fields.title)).size!==cases.length)throw Error('Automated suite requires uniquely named cases.');return {suiteId:id,suiteVersion:suite.version,caseSnapshots:cases.map(c=>({id:c.id,version:c.version,title:c.fields.title,steps:c.fields.steps,expected:c.fields.expected}))};}
 function mapResults(run,results){if(!run.caseSnapshots.length)return results;return run.caseSnapshots.map(c=>{const matching=results.filter(r=>r.title===c.title);return {caseId:c.id,title:c.title,state:matching.length===1?matching[0].state:'blocked'};});}
 function validateLinks(s,fields,a){for(const [key,value]of Object.entries(fields)){if(key==='assignee'&&value&&!a.members.some(m=>m.id===value&&m.status==='active'&&m.usable))throw Error('Assignee requires current scope access.');if(key.endsWith('Id')&&value){if(key==='runId'){if(!s.runs.some(r=>r.id===value))throw Error('Run not in scope.');}else get(s,value,key==='buildId'?'build':key==='duplicateId'?'bug':key==='roomId'?'room':undefined);}if(key.endsWith('Ids'))for(const id of value){if(['evidenceIds','artifactIds'].includes(key)){if(!s.artifacts.some(e=>e.id===id&&e.shared&&!e.purged))throw Error('Share reviewed evidence into this scope first.');}else get(s,id,key==='caseIds'?'case':key==='suiteIds'?'suite':undefined);}}}
 function view(s,a){const activeMembers=a.members.filter(m=>m.status==='active'&&m.usable).map(m=>{const p=s.participantProfiles.find(p=>p.participantId===m.id);return {...m,testingProfile:p?{device:p.devices[0]??null,environment:p.skills.environment??null,language:p.languages[0]??null}:m.testingProfile??null};});return {version:1,projectId:s.projectId,...(s.contextId?{contextId:s.contextId}:{}),revision:s.revision,authorityRevision:a.authorityRevision,principalId:a.principalId,canWrite:a.canContribute,canAdmin:a.canPlan,members:activeMembers.map(m=>({id:m.id,role:m.role,testingProfile:m.testingProfile??null})),records:s.records,runs:s.runs,artifacts:s.artifacts,basis:labHash({records:s.records,runs:s.runs,artifacts:s.artifacts}),readiness:s.records.filter(r=>r.kind==='build'&&r.status==='active').map(b=>labReadiness(s.records,s.runs,b.id,now(),a.authorityRevision,s.artifacts)),decisions:s.decisions.map(d=>({...d,current:s.records.some(r=>r.id===d.buildId&&r.kind==='build'&&r.status==='active')&&d.basis===labHash({records:s.records,runs:s.runs,artifacts:s.artifacts})&&d.authorityRevision===a.authorityRevision&&labHash(d.assessment)===labHash(labReadiness(s.records,s.runs,d.buildId,now(),a.authorityRevision,s.artifacts))})),releaseHistory:s.releaseHistory.slice(-100),audit:s.audit.slice(-100),missions:labMissions(s.records,s.runs,now(),a.authorityRevision,s.artifacts),missionHistory:s.missions.slice(-100),changeTargeted:labSelectTests(s.records,s.runs),coverageExchange:labCoverageExchange(s.records,activeMembers),participantProfiles:s.participantProfiles.filter(p=>activeMembers.some(m=>m.id===p.participantId)),exchangeRequests:s.exchangeRequests.filter(x=>activeMembers.some(m=>m.id===x.participantId||m.id===x.requesterId||m.id===a.principalId)&&(x.expiresAt>now()||a.canPlan||[x.requesterId,x.participantId,x.reviewerId].includes(a.principalId))),checkedAt:stamp(now()),liveDelivery:'polling; host and connection required'};}
 async function handle(fp,q,internal){
  if(q?.action==='testing-guest'){
   if(q.version!==1||!isProjectId(q.projectId)||q.contextId!==undefined&&!isProjectId(q.contextId)||q.invitationId!==undefined&&!isProjectId(q.invitationId)||Buffer.byteLength(JSON.stringify(q))>64000)throw Error('Invalid guest request.');
   return transact(()=>collaboration.withTestingGuestIdentity(fp,q.projectId,q.contextId,async a=>{
    const d=await load(),s=scopeOf(d,q),mutating=!['guest-read','owner-list'].includes(q.operation?.kind),receipt=mutating?s.operations.find(r=>r.id===q.operation?.id):null;
    if(receipt&&(receipt.actor!==a.principalId||receipt.hash!==labHash(q)))throw Error('Operation replay mismatch.');
    if(mutating&&s.operations.length>=5000)throw Error('Testing Lab operation capacity reached.');
    const result=testingGuestOperation(s,a,q,now(),{audit,change});
    if(result.changed){s.operations.push({id:q.operation.id,actor:a.principalId,hash:labHash(q)});validateTestingGuests(s);await save(d);}return result.reply;
   }));
  }
  if(!q||q.version!==1||!['testing-read','testing-mutate'].includes(q.action)||!isProjectId(q.projectId)||q.contextId!==undefined&&!isProjectId(q.contextId)||Object.keys(q).some(k=>!['version','action','projectId','contextId','operation'].includes(k)))throw Error('Invalid Testing Lab request.');
  return transact(()=>collaboration.withGuardianAuthority(fp,q.projectId,q.contextId,async a=>{
   const d=await load(),s=scopeOf(d,q);
   // A process restart never turns an interrupted execution into a pass.
   for(const run of s.runs)if(run.state==='running'&&run.provenance.method==='local-runner'&&run.session!==session){run.state='interrupted';run.version++;run.finishedAt=stamp(now());audit(s,a,randomUUID(),'run-interrupted',run.id);await save(d);}
   for(const record of s.records)if(record.kind==='world'&&record.runtime?.state==='running'&&record.runtime.session!==session){record.runtime.state='interrupted';change(record,a,'world-interrupted');audit(s,a,randomUUID(),'world-interrupted',record.id);await save(d);}
   for(const r of s.records)for(const h of r.handoffs??[])if(h.status==='pending'){
    const eligible=id=>a.members.some(m=>m.id===id&&m.status==='active'&&m.usable&&m.role!=='guest');
    const state=![h.fromId,h.toId,h.requesterId].every(eligible)?'revoked':now()>=h.expiresAt?'expired':h.authorityRevision!==a.authorityRevision||r.version!==h.offeredVersion||r.fields.assignee!==h.fromId||!['assigned','reopened'].includes(r.status)||r.fixerId?'stale':null;
    if(state){h.status=state;h.decidedAt=now();change(r,a,'handoff-'+state);audit(s,a,randomUUID(),'handoff-'+state,r.id);await save(d);}
   }
   if(q.action==='testing-read')return view(s,a);
   if(!a.canContribute)throw Error('Testing Lab changes require current contributor access.');
   const op=q.operation;if(!op||!isProjectId(op.id)||!isProjectId(op.recordId)||(op.baseVersion!==undefined&&(!Number.isInteger(op.baseVersion)||op.baseVersion<0))||typeof op.kind!=='string'||Object.keys(op).some(k=>!['id','kind','recordId','baseVersion','authorityRevision','fields','value'].includes(k)))throw Error('Invalid testing operation.');
   const hash=labHash(op),prior=s.operations.find(o=>o.id===op.id);if(prior){if(prior.hash!==hash||prior.actor!==a.principalId)throw Error('Operation replay mismatch.');return {...view(s,a),replayed:true};}
   if(op.authorityRevision!==a.authorityRevision)throw Error('Authority changed. Refresh and explicitly reauthorize this work.');
   if(s.operations.length>=5000||s.records.length>300||s.runs.length>300)throw Error('Testing Lab scope capacity reached.');
   let r=s.records.find(r=>r.id===op.recordId),run=s.runs.find(r=>r.id===op.recordId),value=op.value??{};
   const version=()=>{if(!r||r.version!==op.baseVersion)throw Error('Version conflict. Refresh; original changes were not overwritten.');};
   const actor=()=>{if(r.authorId!==a.principalId&&!a.canPlan)throw Error('Only the author or scope administrator can revise this asset.');};
   if(op.kind==='peer-report'){
    if(!fp||internal||!a.canContribute)throw Error('Authenticated contributing peer required.');
    if(s.runs.length>=300||s.runs.some(run=>run.id===op.recordId)||s.records.some(record=>record.id===op.recordId)||s.decisions.some(d=>d.id===op.recordId))throw Error('Report identity unavailable.');
    const build=get(s,value.buildId,'build');
    if(build.version!==value.buildVersion||build.status!=='active')throw Error('Report build revision is stale.');
    if(typeof value.text!=='string'||Buffer.byteLength(value.text)>32768)throw Error('Peer report exceeds 32 KiB.');
    const parsed=(await import('./testing-lab-runners.mjs')).parseLabResult(value.framework,value.text);
    if(parsed.reportSha256!==value.reportSha256)throw Error('Peer report integrity mismatch.');
    const suite=automatedSuite(s,value.suiteId);
    if((suite.suiteVersion??null)!==(value.suiteVersion??null))throw Error('Peer report suite revision is stale.');
    const origin=reportOrigin(s.runs,{buildId:build.id,buildVersion:build.version,suiteId:value.suiteId,suiteVersion:suite.suiteVersion,caseSnapshots:suite.caseSnapshots,framework:value.framework,authorityRevision:a.authorityRevision,digest:parsed.reportSha256});
    const linked=origin;
    const at=stamp(now());
    const imported={id:op.recordId,buildId:build.id,buildVersion:build.version,...suite,version:1,state:origin?.state??parsed.state,actorId:a.principalId,authorityRevision:a.authorityRevision,startedAt:at,finishedAt:at,environment:'imported '+value.framework,bugId:null,runnerResults:parsed.tests,caseResults:[],runnerEvidence:{reportSha256:parsed.reportSha256},provenance:{method:'imported-runner',framework:value.framework,submission:'pinned-peer',submitterFingerprint:fp,verification:linked?'matches-host-report':'unverified',originRunId:linked?.id??null,executorId:linked?.actorId??null,retestBugId:linked?.bugId??null}};
    imported.caseResults=mapResults(imported,parsed.tests);
    if(imported.state==='passed'&&imported.caseResults.some(result=>result.state!=='passed'))imported.state='blocked';
    labRun(imported);s.runs.push(imported);
   }else if(op.kind==='profile-update'){
    const skills=value.skills,devices=value.devices,systems=value.operatingSystems,languages=value.languages,capabilities=value.capabilities;
    if(!skills||typeof skills!=='object'||Array.isArray(skills)||![devices,systems,languages,capabilities].every(x=>Array.isArray(x)&&x.length<=20&&x.every(v=>typeof v==='string'&&v.length<=120)))throw Error('Provide bounded, non-sensitive participant capabilities.');
    const profile={participantId:a.principalId,skills:structuredClone(skills),devices:[...devices],operatingSystems:[...systems],languages:[...languages],capabilities:[...capabilities],updatedAt:stamp(now())};
    s.participantProfiles=s.participantProfiles.filter(p=>p.participantId!==a.principalId);s.participantProfiles.push(profile);
   }else if(op.kind==='exchange-request'){
    if(!a.canPlan||q.contextId||s.exchangeRequests.length>=200)throw Error('Testing requests require project administration.');
    const participant=a.members.find(m=>m.id===value.participantId&&m.status==='active'&&m.usable);const mission=get(s,value.missionId,'mission'),build=get(s,value.buildId,'build');
    if(!participant||participant.id===a.principalId||mission.fields.buildId!==build.id||!Array.isArray(value.coverage)||value.coverage.length<1||value.coverage.length>20||!Array.isArray(value.permissions)||value.permissions.some(p=>!['case-read','build-read','submit-result','submit-evidence'].includes(p))||!Number.isFinite(value.expiresAt)||value.expiresAt<=now()||value.expiresAt>now()+30*86400000)throw Error('Invalid scoped testing request.');
    s.exchangeRequests.push({id:op.recordId,projectId:s.projectId,requesterId:a.principalId,participantId:participant.id,missionId:mission.id,missionVersion:mission.version,buildId:build.id,buildVersion:build.version,coverage:value.coverage.map(x=>labText(x,160)),permissions:[...new Set(value.permissions)],expiresAt:value.expiresAt,status:'pending',createdAt:stamp(now()),updatedAt:stamp(now()),history:[{status:'pending',at:stamp(now()),actorId:a.principalId}]});
   }else if(op.kind==='exchange-action'){
    const x=s.exchangeRequests.find(x=>x.id===op.recordId);if(!x||!['accept','decline','cancel','revoke','complete','retest-request'].includes(value.action))throw Error('Testing request unavailable.');
    const owner=a.principalId===x.requesterId, participant=a.principalId===x.participantId;if(!owner&&!participant)throw Error('Testing request is outside this participant scope.');
    if(x.expiresAt<=now()&&!['cancel','revoke'].includes(value.action))throw Error('Testing request expired.');
    const allowed={accept:['pending'],decline:['pending'],cancel:['pending','accepted','approved','retest-requested','changes-requested'],revoke:['pending','accepted','approved','retest-requested','changes-requested'],complete:['accepted','approved'],['retest-request']:['accepted','approved']}[value.action];
    if(!allowed?.includes(x.status)||value.action==='accept'&&!participant||['cancel','revoke'].includes(value.action)&&!owner||['complete','retest-request'].includes(value.action)&&!participant)throw Error('Invalid testing request transition.');
    if(value.action==='complete'&&(!x.result?.review||x.result.review.decision!=='approve'||x.status==='retest-requested'&&!x.retestRunId))throw Error('Completion requires independent approval and any requested retest.');
    x.status={accept:'accepted',decline:'declined',cancel:'cancelled',revoke:'revoked',complete:'completed','retest-request':'retest-requested'}[value.action];x.updatedAt=stamp(now());x.history.push({status:x.status,at:x.updatedAt,actorId:a.principalId});
   }else if(op.kind==='exchange-review'){
    const x=s.exchangeRequests.find(x=>x.id===value.requestId);if(!x||x.expiresAt<=now()||['revoked','cancelled','declined','completed'].includes(x.status)||value.action!=='assign'&&!x.result)throw Error('Testing result is unavailable for review.');
    const owner=a.principalId===x.requesterId, participant=a.principalId===x.participantId;
    if(value.action==='assign'){if(!owner||x.reviewerId)throw Error('Only the requester can assign one reviewer.');const reviewer=a.members.find(m=>m.id===value.reviewerId&&m.status==='active'&&m.usable&&m.id!==x.participantId&&m.id!==x.requesterId);if(!reviewer)throw Error('Reviewer must be an active independent project member.');x.reviewerId=reviewer.id;x.reviewerAssignedAt=stamp(now());x.history.push({status:x.status,action:'reviewer-assigned',at:x.reviewerAssignedAt,actorId:a.principalId});}
    else {if(!x.reviewerId||a.principalId!==x.reviewerId||participant||owner||!['approve','request-changes','reject','request-retest'].includes(value.action))throw Error('Independent reviewer authorization required.');if(value.action==='approve'&&x.status==='retest-requested'){const retest=s.runs.find(r=>r.id===value.retestRunId&&r.actorId===x.participantId&&r.buildId===x.buildId&&r.buildVersion===x.buildVersion&&r.state==='passed'&&r.provenance.method!=='imported-runner'&&r.authorityRevision===a.authorityRevision&&Date.parse(r.startedAt)>Date.parse(x.result.review.at)&&x.retestRunId===r.id);if(!retest)throw Error('Approved retest must be a passing run for the requested build.');x.retestRunId=retest.id;}if(value.action==='approve'&&x.status!=='retest-requested'&&x.result.review?.decision==='approve')throw Error('Review already approved.');if(value.action==='approve'&&x.status==='retest-requested'&&!x.retestRunId)throw Error('Retest is required before approval.');const decision={decision:value.action==='request-changes'?'changes-requested':value.action==='request-retest'?'retest-requested':value.action,reason:labText(value.reason??'',2000),reviewerId:a.principalId,at:stamp(now()),...(value.retestRunId?{retestRunId:value.retestRunId}:{})};x.result.review=decision;x.status=decision.decision==='approve'?'approved':decision.decision;x.updatedAt=decision.at;x.history.push({status:x.status,action:decision.decision,at:decision.at,actorId:a.principalId});}
   }else if(op.kind==='exchange-link-run'){
    const x=s.exchangeRequests.find(x=>x.id===value.requestId&&x.participantId===a.principalId&&['accepted','retest-requested'].includes(x.status));if(!x||x.expiresAt<=now())throw Error('Testing request is unavailable.');const run=s.runs.find(r=>r.id===value.runId&&r.actorId===a.principalId&&r.buildId===x.buildId&&r.buildVersion===x.buildVersion);if(!run||run.provenance.method==='imported-runner'||run.authorityRevision!==a.authorityRevision||x.status==='retest-requested'&&Date.parse(run.startedAt)<=Date.parse(x.result?.review?.at)||!['passed','failed','blocked','interrupted'].includes(run.state))throw Error('Run does not match the requested build or actor.');if(x.status==='retest-requested'&&x.result?.review?.decision!=='retest-requested')throw Error('Only a reviewed retest request can be linked.');x.retestRunId=run.id;x.updatedAt=stamp(now());x.history.push({status:x.status,action:'run-linked',runId:run.id,at:x.updatedAt,actorId:a.principalId});
   }else if(op.kind==='exchange-submit'){
    const x=s.exchangeRequests.find(x=>x.id===value.requestId&&x.participantId===a.principalId&&x.status==='accepted');if(!x||x.expiresAt<=now()||x.buildVersion!==get(s,x.buildId,'build').version)throw Error('Testing request is stale or unavailable.');
    if(!Array.isArray(value.results)||value.results.length>20)throw Error('Invalid structured result submission.');
    if(value.runId&&!s.runs.some(r=>r.id===value.runId&&r.actorId===a.principalId&&r.buildId===x.buildId&&r.buildVersion===x.buildVersion))throw Error('Submitted run is not the authorized requested build.');
    x.result={runId:value.runId??null,results:value.results.map(r=>({caseId:labText(r.caseId,80),state:labText(r.state,20),observation:labText(r.observation??'',1000)})),device:labText(value.device??'',160),submittedAt:stamp(now()),review:null};x.updatedAt=stamp(now());x.history.push({status:'result-submitted',at:x.updatedAt,actorId:a.principalId});
   }else if(op.kind==='asset-import'){
    const asset=value.asset;if(!asset||asset.format!=='echodrop-test-exchange-1'||!['case','suite','capsule','pack','rehearsal'].includes(asset.kind))throw Error('Unsupported exchange asset.');const entries=asset.kind==='suite'?[...(asset.cases??[]).map(c=>({kind:'case',fields:c.fields,sourceId:c.id})),{kind:'suite',fields:asset.fields}]:[{kind:asset.kind,fields:asset.fields}];if(entries.length>101||s.records.length+entries.length>300)throw Error('Exchange capacity exceeded.');const map=new Map();
    for(const item of entries){const fields=labFields(item.kind,item.fields);for(const k of Object.keys(fields)){if(k.endsWith('Id')||k==='assignee')fields[k]='';if(['artifactIds','evidenceIds','scenarioIds'].includes(k))fields[k]=[];}if(item.kind==='suite'){if(fields.caseIds.some(id=>!map.has(id)))throw Error('Suite export is missing its cases.');fields.caseIds=fields.caseIds.map(id=>map.get(id));}const id=randomUUID();if(item.sourceId)map.set(item.sourceId,id);r={id,projectId:q.projectId,...(q.contextId?{contextId:q.contextId}:{}),kind:item.kind,fields,authorId:a.principalId,status:'active',version:0,history:[],origin:{method:'explicit-exchange-import',sourceAuthenticity:'unverified exported metadata'},createdAt:stamp(now())};s.records.push(r);change(r,a,'imported');}
   }else if(op.kind==='create'){
    if(s.records.length>=300||!isProjectId(op.recordId)||r||run||s.decisions.some(d=>d.id===op.recordId)||op.baseVersion!==0)throw Error('Invalid new record identity.');const kind=value.kind,fields=labFields(kind,op.fields);if(kind==='criteria'&&!a.canPlan)throw Error('Release criteria require scope administration.');validateLinks(s,fields,a);
    r={id:op.recordId,projectId:q.projectId,...(q.contextId?{contextId:q.contextId}:{}),kind,fields,authorId:a.principalId,status:kind==='bug'?'reported':'active',version:0,history:[],createdAt:stamp(now()),updatedAt:stamp(now())};if(kind==='room'){r.participants=[];r.activity=[];r.controllerId=a.principalId;r.endsAt=now()+fields.durationSeconds*1000;}s.records.push(r);change(r,a,'created');
   }else if(['revise','archive','duplicate'].includes(op.kind)){
    version();actor();if(r.kind==='criteria'&&!a.canPlan)throw Error('Release criteria require administration.');
    if(op.kind==='duplicate'){const id=value.id;if(s.records.length>=300||!isProjectId(id)||s.records.some(r=>r.id===id)||s.runs.some(r=>r.id===id)||s.decisions.some(d=>d.id===id)||!['case','suite','capsule','pack','rehearsal'].includes(r.kind))throw Error('Invalid duplicate.');r={...structuredClone(r),id,authorId:a.principalId,status:'active',version:0,history:[],origin:{id:r.id,version:r.version},createdAt:stamp(now())};s.records.push(r);}
    else if(op.kind==='archive')r.status='archived';else {if(r.kind==='bug'&&!['reported','triaged','assigned','reopened'].includes(r.status))throw Error('Reopen this bug before changing its reproduction evidence.');r.fields=labFields(r.kind,op.fields);validateLinks(s,r.fields,a);}change(r,a,op.kind);
   }else if(op.kind==='mission-outcome'){
    version();if(r.kind!=='mission'||r.status!=='active'||!['passed','failed','blocked','skipped'].includes(value.outcome))throw Error('Invalid mission outcome.');
    if(!a.members.some(m=>m.id===a.principalId&&m.status==='active'&&m.usable))throw Error('Mission participant is unavailable.');
    s.missions.push({id:randomUUID(),missionId:r.id,buildId:r.fields.buildId||null,actorId:a.principalId,outcome:value.outcome,notes:labText(value.notes??'',2000),runId:value.runId??null,at:stamp(now())});
    r.fields={...r.fields,status:'completed'};change(r,a,'mission-outcome');
   }else if(op.kind==='bug-handoff'){
    version();if(r.kind!=='bug'||!['assigned','reopened'].includes(r.status)||r.fixerId)throw Error('Only unsubmitted assigned bug work supports this handoff; fixes and retest responsibilities remain separate.');
    const action=value.action;if(Object.keys(value).some(k=>!['action','successorId'].includes(k))||!['offer','accept','decline','cancel'].includes(action)||action!=='offer'&&value.successorId!==undefined)throw Error('Invalid bug handoff action.');
    const eligible=id=>a.members.some(m=>m.id===id&&m.status==='active'&&m.usable&&m.role!=='guest');
    r.handoffs??=[];const pending=r.handoffs.find(h=>h.status==='pending');
    if(action==='offer'){
     if(!a.canPlan&&a.principalId!==r.fields.assignee)throw Error('Current assignee or administrator authorization required.');
     if(pending||r.handoffs.length>=30||!eligible(r.fields.assignee)||!eligible(value.successorId)||value.successorId===r.fields.assignee)throw Error('Choose a different authorized successor and settle any existing offer first.');
     r.handoffs.push({id:op.id,fromId:r.fields.assignee,toId:value.successorId,requesterId:a.principalId,authorityRevision:a.authorityRevision,offeredVersion:r.version+1,createdAt:now(),expiresAt:now()+3600000,status:'pending'});
    }else{
     if(!pending||pending.offeredVersion!==r.version||pending.authorityRevision!==a.authorityRevision||pending.expiresAt<=now())throw Error('Current unexpired bug handoff required.');
     if(action==='cancel'){if(!a.canPlan&&a.principalId!==pending.requesterId&&a.principalId!==pending.fromId)throw Error('Only the requester, assignee or administrator may cancel.');}
     else if(a.principalId!==pending.toId)throw Error('Explicit successor decision required.');
     pending.status={accept:'accepted',decline:'declined',cancel:'cancelled'}[action];pending.decidedAt=now();pending.decidedBy=a.principalId;
     if(action==='accept')r.fields.assignee=pending.toId;
    }
    change(r,a,'handoff-'+action);
   }else if(op.kind==='bug-action'){
    version();if(r.kind!=='bug'||r.status==='archived')throw Error('Bug unavailable.');const action=value.action;
    if(action==='comment'){r.comments??=[];if(r.comments.length>=100)throw Error('Comment limit reached.');r.comments.push({actorId:a.principalId,at:stamp(now()),text:labText(value.text,2000)});}
    else if(action==='triage'&&['reported','reopened'].includes(r.status))r.status='triaged';
    else if(action==='assign'&&['triaged','assigned','reopened'].includes(r.status)){if(!a.members.some(m=>m.id===value.assignee&&m.status==='active'&&m.usable))throw Error('Assignee unavailable.');r.fields.assignee=value.assignee;r.status='assigned';}
    else if(action==='submit-fix'&&['assigned','reopened'].includes(r.status)){if(r.fields.assignee!==a.principalId)throw Error('Only the assigned developer can submit the fix.');get(s,value.buildId,'build');if(value.buildId===r.fields.buildId)throw Error('Link a new build for the fix.');r.fixBuildId=value.buildId;r.fixBuildVersion=get(s,value.buildId,'build').version;r.fixerId=a.principalId;r.fixSubmittedAt=stamp(now());r.status='fix-submitted';}
    else if(action==='request-retest'&&r.status==='fix-submitted'){r.status='retest-requested';r.retestRequestId=op.id;}
    else if(action==='verify'&&r.status==='retest-requested'){const evidence=s.runs.find(x=>x.id===value.runId);
     const result=evidence?.provenance.method==='imported-runner'?s.runs.find(x=>x.id===evidence.provenance.originRunId&&x.provenance.method==='local-runner'&&x.runnerEvidence?.reportSha256===evidence.runnerEvidence?.reportSha256):evidence;
     if(result?.bugId!==r.id||result.retestRequestId!==(r.retestRequestId??null)||result.authorityRevision!==a.authorityRevision||a.principalId===r.fixerId||!result||result.actorId!==a.principalId||result.state!=='passed'||result.buildId!==r.fixBuildId||result.buildVersion!==r.fixBuildVersion||get(s,r.fixBuildId,'build').version!==r.fixBuildVersion||Date.parse(result.startedAt)<Date.parse(r.fixSubmittedAt))throw Error('Verification requires a passing retest by an independent authorized tester on the fixed build.');r.status='verified';r.verifiedRunId=result.id;}
    else if(action==='reopen'&&!['reported','archived'].includes(r.status)){r.status='reopened';r.regressions=(r.regressions??0)+1;}
    else throw Error('Invalid bug lifecycle transition.');change(r,a,action);
   }else if(op.kind==='run-start'){
    get(s,value.buildId,'build');if(s.runs.length>=300||!isProjectId(op.recordId)||run||r||s.decisions.some(d=>d.id===op.recordId))throw Error('Invalid run identity.');const scenario=get(s,value.scenarioId);if(!['case','suite','capsule','pack','rehearsal'].includes(scenario.kind))throw Error('Choose an executable scenario.');
    const cases=scenario.kind==='suite'?scenario.fields.caseIds.map(id=>get(s,id,'case')):[scenario];if(!cases.length||cases.some(c=>!c.fields.steps?.length))throw Error('Add test steps before execution.');
    const bug=validateRetest(s,value.bugId,value.buildId,a.principalId);
    if(scenario.kind==='rehearsal'&&value.confirmNonProduction!==true)throw Error('Confirm a non-production target you control.');
    run={id:op.recordId,buildId:value.buildId,buildVersion:get(s,value.buildId,'build').version,scenarioId:scenario.id,suiteId:scenario.kind==='suite'?scenario.id:null,suiteVersion:scenario.kind==='suite'?scenario.version:null,authorityRevision:a.authorityRevision,bugId:value.bugId??null,retestRequestId:bug?.retestRequestId??null,actorId:a.principalId,version:1,state:'running',startedAt:stamp(now()),finishedAt:null,environment:labText(value.environment,240),provenance:{method:'manual',deviceClaim:'unverified observation',actorId:a.principalId,authenticatedSource:fp??'local protected identity'},caseSnapshots:cases.map(c=>({id:c.id,version:c.version,title:c.fields.title,steps:c.fields.steps,expected:c.fields.expected??''})),caseResults:[],steps:[],session};if(!run.environment)throw Error('Describe the observed environment.');s.runs.push(run);
   }else if(['run-step','run-finish'].includes(op.kind)){
    if(!run||run.version!==op.baseVersion||run.actorId!==a.principalId||run.provenance.method!=='manual'||run.state!=='running')throw Error('Run changed or is not yours to execute.');
    applyManualResult(run,op.kind,value,a.principalId,stamp(now()));
   }else if(op.kind==='room-action'){
    version();if(r.kind!=='room'||r.status!=='active'||now()>r.endsAt)throw Error('Session ended; its history remains available.');const action=value.action;r.participants=r.participants.filter(p=>a.members.some(m=>m.id===p.id&&m.status==='active'&&m.usable));
    if(action==='join'){if(r.fields.roomType==='pair-testing'&&r.participants.filter(p=>p.joined).length>=2&&!r.participants.some(p=>p.id===a.principalId&&p.joined))throw Error('Pair session already has two participants.');if(!['tester','developer','reviewer'].includes(value.role))throw Error('Invalid session role.');r.participants=r.participants.filter(p=>p.id!==a.principalId);r.participants.push({id:a.principalId,role:value.role,joined:true,lastSeen:now()});}
    else {const member=r.participants.find(p=>p.id===a.principalId&&p.joined);if(!member&&r.authorId!==a.principalId)throw Error('Join this session first.');if(action==='leave'){if(member)member.joined=false;}else if(action==='handoff'){if(r.controllerId!==a.principalId||!r.participants.some(p=>p.id===value.participantId&&p.joined))throw Error('Only the current controller can hand off to a joined member.');r.controllerId=value.participantId;}else if(action==='progress'){if(member)member.lastSeen=now();if(r.controllerId===a.principalId)r.sharedProgress=labText(value.text,2000);}else if(action==='assign-scenario'){if(r.authorId!==a.principalId&&r.controllerId!==a.principalId)throw Error('Only the host or controller can assign scenarios.');const participant=r.participants.find(p=>p.id===value.participantId&&p.joined);if(!participant||!r.fields.scenarioIds.includes(value.scenarioId))throw Error('Choose a joined tester and a scenario linked to this room.');participant.scenarioId=value.scenarioId;}else if(action==='report'){if(!value.title||!value.description)throw Error('Actionable report title and description are required.');const report={id:randomUUID(),projectId:s.projectId,...(s.contextId?{contextId:s.contextId}:{}),kind:'bug',fields:labFields('bug',{title:value.title,description:value.description,steps:value.steps??[],expected:value.expected??'',actual:value.actual??'',severity:value.severity??'major',priority:value.priority??'normal',assignee:'',buildId:r.fields.buildId,runId:value.runId??'',roomId:r.id,device:value.device??'',evidenceIds:[]}),authorId:a.principalId,status:'reported',version:0,history:[],createdAt:stamp(now()),updatedAt:stamp(now())};validateLinks(s,report.fields,a);s.records.push(report);change(report,a,'reported');}else if(action==='close'){if(r.authorId!==a.principalId&&!a.canPlan)throw Error('Only session host or administrator can close.');r.status='closed';}else throw Error('Unsupported room action.');}
    if(r.activity.length>=200)throw Error('Session activity capacity reached.');r.activity.push({actorId:a.principalId,at:stamp(now()),action,text:labText(value.text??'',2000)});change(r,a,action);
   }else if(op.kind==='release-decision'){
    if(r||run||s.decisions.some(d=>d.id===op.recordId))throw Error('Release decision identity already exists.');if(!a.canPlan||q.contextId)throw Error('Release decisions require project-level administration.');const assessment=labReadiness(s.records,s.runs,value.buildId,now(),a.authorityRevision,s.artifacts),basis=labHash({records:s.records,runs:s.runs,artifacts:s.artifacts});if(value.basis!==basis)throw Error('Release evidence changed; evaluate again.');const reason=labText(value.reason,2000);if(!reason||!['approve','override'].includes(value.action)||assessment.state==='BLOCKED'&&value.action!=='override')throw Error('Blocked evidence requires an explicit reasoned override.');s.decisions.push({id:op.recordId??randomUUID(),buildId:value.buildId,at:stamp(now()),actorId:a.principalId,authorityRevision:a.authorityRevision,basis,action:value.action,reason,assessment});
   }else if(op.kind==='release-history'){
    if(!a.canPlan||q.contextId||!['rollout','rollback'].includes(value.action))throw Error('Release history requires project administration and an explicit safe action.');
    const decision=s.decisions.find(d=>d.id===value.decisionId&&d.current!==false);if(!decision||decision.basis!==labHash({records:s.records,runs:s.runs,artifacts:s.artifacts})||decision.authorityRevision!==a.authorityRevision)throw Error('Release decision is stale; reassess current evidence.');
    s.releaseHistory.push({id:op.recordId,decisionId:decision.id,buildId:decision.buildId,action:value.action,reason:labText(value.reason,2000),actorId:a.principalId,authorityRevision:a.authorityRevision,at:stamp(now()),deploymentAvailable:false});
   }else if(internal&&op.kind==='world-event'){
    r=get(s,op.recordId,'world');r.runtime={state:value.state,session,at:stamp(now()),provenance:'local loopback fixture; no code execution or container isolation'};change(r,a,'world-'+value.state);
   }else if(internal&&op.kind==='artifact-add'){
    if(!isProjectId(value.id)||s.artifacts.some(x=>x.id===value.id))throw Error('Invalid artifact identity.');s.artifacts.push(value);
   }else if(internal&&op.kind==='artifact-purge'){
    const artifact=s.artifacts.find(x=>x.id===value.id);if(!artifact||artifact.actorId!==a.principalId&&!a.canPlan)throw Error('Artifact cleanup denied.');artifact.purged=true;artifact.purgedAt=stamp(now());
   }else if(internal&&['runner-start','runner-result','import-result'].includes(op.kind)){
    if(op.kind!=='runner-result'&&(s.runs.length>=300||run||r||s.decisions.some(d=>d.id===op.recordId)))throw Error('Execution identity already exists or capacity reached.');
    if(op.kind==='runner-start'){get(s,value.buildId,'build');const bug=validateRetest(s,value.bugId,value.buildId,a.principalId);if(value.provenance?.sourceArtifacts?.method==='approved-wat-build'){
     const [blob]=value.provenance.sourceArtifacts.artifacts,build=get(s,value.buildId,'build');
     if(!build.fields.artifactIds.includes(blob.id)||!s.artifacts.some(a=>a.id===blob.id&&a.shared&&!a.purged&&a.expiresAt>now()&&a.sha256===blob.sha256))throw Error('Registered artifact is unavailable.');
    }if(value.approvedVersions?.some(v=>!s.records.some(r=>r.id===v.id&&r.version===v.version&&(r.status==='active'||r.id===bug?.id&&r.status==='retest-requested'))))throw Error('Approved build or suite changed before launch.');run={...value,id:op.recordId,buildVersion:get(s,value.buildId,'build').version,authorityRevision:a.authorityRevision,actorId:a.principalId,bugId:bug?.id??null,retestRequestId:bug?.retestRequestId??null,version:1,state:'running',startedAt:stamp(now()),finishedAt:null,caseResults:[],session,...automatedSuite(s,value.suiteId)};reviewedReport(s.runs,value.reportId,{...run,framework:run.provenance.framework});if(s.runs.some(x=>x.id===run.id))throw Error('Run exists.');s.runs.push(run);}
    else if(op.kind==='import-result'){
     const build=get(s,value.buildId,'build'),suite=value.suiteId?get(s,value.suiteId,'suite'):null;
     if(build.version!==value.approvedBuildVersion||(suite?.version??null)!==value.approvedSuiteVersion)throw Error('Reviewed build or suite changed during import.');
     const origin=reportOrigin(s.runs,{buildId:build.id,buildVersion:build.version,suiteId:suite?.id,suiteVersion:suite?.version,caseSnapshots:automatedSuite(s,suite?.id).caseSnapshots,framework:value.provenance.framework,authorityRevision:a.authorityRevision,digest:value.runnerEvidence?.reportSha256});
     if((origin?.id??null)!==value.approvedOriginId)throw Error('Report execution identity changed during approval.');
     Object.assign(value,{...value,bugId:null,provenance:{...value.provenance,verification:origin?'matches-host-report':'unverified',originRunId:origin?.id??null,executorId:origin?.actorId??null,retestBugId:origin?.bugId??null},state:origin?.state??value.state});
     const imported={...value,id:op.recordId,buildVersion:get(s,value.buildId,'build').version,authorityRevision:a.authorityRevision,actorId:a.principalId,version:1,session,...automatedSuite(s,value.suiteId)};imported.runnerResults=value.caseResults;imported.caseResults=mapResults(imported,value.caseResults);if(imported.state==='passed'&&imported.caseResults.some(r=>r.state!=='passed'))imported.state='blocked';s.runs.push(imported);}
    else {
     if(!run||run.state!=='running'||run.actorId!==a.principalId||run.provenance.method!=='local-runner')throw Error('Run unavailable.');
     if(!['passed','failed','blocked','skipped','cancelled'].includes(value.state)||!Array.isArray(value.caseResults)||value.caseResults.length>500)throw Error('Invalid runner result.');
     const results=mapResults(run,value.caseResults),build=s.records.find(r=>r.id===run.buildId&&r.status==='active');
     const stale=run.authorityRevision!==a.authorityRevision||!build||build.version!==run.buildVersion||run.caseSnapshots.some(c=>!s.records.some(r=>r.id===c.id&&r.status==='active'&&r.version===c.version))||run.suiteId&&!s.records.some(r=>r.id===run.suiteId&&r.status==='active'&&r.version===run.suiteVersion);
     const state=stale?'blocked':value.state==='passed'&&(!results.length||results.some(r=>r.state!=='passed'))?'blocked':value.state;
     Object.assign(run,{state,runnerEvidence:{...value.runnerEvidence,...(stale?{reason:'Authority, build or suite changed during execution; reauthorization and a new run are required.'}:{})},runnerResults:value.caseResults,caseResults:results,version:run.version+1,finishedAt:stamp(now())});if(run.reportId){const claim=s.runs.find(r=>r.id===run.reportId);run.runnerEvidence.peerReportComparison=stale?'stale':compareReport(claim,run);}labRun(run);
    }
   }else throw Error('Unsupported Testing Lab operation.');
   audit(s,a,op.id,op.kind,op.recordId??null);s.operations.push({id:op.id,actor:a.principalId,hash});await save(d);return view(s,a);
  }));
 }
 // Read-only authority-checked projection under the same serialization as Testing Lab writes.
 const responsibilities=(fp,q)=>transact(()=>collaboration.withGuardianAuthority(fp,q.projectId,q.contextId,async a=>{
  if(!a.canPlan)throw Error('Responsibility inventory requires current scope administrator authority.');
  const d=await load(),s=d.scopes.find(s=>same(s,q));
  return testingResponsibilities(s??{projectId:q.projectId,contextId:q.contextId,revision:0,records:[],runs:[]});
 }));
 return {migrationJournal:async projectId=>{
  const d=await load();return d.scopes.filter(s=>s.projectId===projectId).map(s=>{
   // Vault data, guest capabilities and runner outcomes require their own snapshot.
   if(['runs','artifacts','decisions','releaseHistory','missions','guestInvitations','exchangeRequests','participantProfiles'].some(k=>s[k]?.length)||
    s.records.some(r=>!['case','suite'].includes(r.kind)||r.origin||r.fields.buildId||r.fields.artifactIds?.length))throw Error('Testing dependencies require additional verified state.');
   return {projectId,...(s.contextId?{contextId:s.contextId}:{}),revision:s.revision,records:s.records,operations:s.operations,audit:s.audit};
  });
 },departureSnapshot:async(auth,projectId)=>{
  if(!auth.local||auth.role!=='owner')throw Error('Locked owner authority required.');
  const d=await load();return d.scopes.filter(s=>s.projectId===projectId).flatMap(s=>{
   const items=testingResponsibilities(s).items;
   for(const r of s.records){
    if(r.kind==='bug'&&r.status!=='archived')continue;
    const row={id:r.id,contextId:s.contextId??null,participants:[r.authorId,r.fields.assignee,r.fixerId].filter(Boolean),state:r.status,version:r.version};
    const last=r.history.at(-1);
    const archived=r.status==='archived'&&last?.action==='archive';
    const closed=r.kind==='room'&&r.status==='closed'&&last?.action==='close';
    if(archived||closed){
     const kind=archived?'archive':'room-action';
     const audit=s.audit.findLast(a=>a.recordId===r.id&&a.kind===kind&&a.actorId===last.actorId);
     const receipt=audit&&s.operations.find(o=>o.id===audit.operationId&&o.actor===audit.actorId);
     if(receipt)Object.assign(row,{resolution:archived?'authorized-archive':'authorized-room-close',receipt,auditHash:audit.hash});
    }
    items.push(row);
   }
   // Bind even create/finish cycles between approval and commit to the sealed audit.
   if(s.audit.length)items.push({participants:[],contextId:s.contextId??null,auditHead:s.audit.at(-1).hash});
   return items;
  });
 },handle:(fp,q)=>handle(fp,q,false),internal:q=>handle(null,q,true),responsibilities};
}

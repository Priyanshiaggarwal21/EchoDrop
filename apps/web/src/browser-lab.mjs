import {access,owner} from './browser-workspace.mjs';
import {contextAccess} from '../../../packages/core/collaboration.mjs';
import {isProjectId} from '../../../packages/core/projects.mjs';
import {labFields,labRecord,labRun,labText,applyManualResult} from '../../../packages/core/testing-lab.mjs';

const requireThat=(ok,message)=>{if(!ok)throw Error(message);};
const uuid=()=>crypto.randomUUID();
const encoder=new TextEncoder();
const same=(a,b)=>a.projectId===b.projectId&&a.contextId===b.contextId;
const states=['passed','failed','blocked'];
const validDate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
function scope(state,projectId,contextId,write){
 owner(state,projectId,!write);
 const c=state.collaboration,actor=c.localPrincipalId;
 if(contextId!==undefined){
  requireThat(isProjectId(contextId),'Invalid context.');
  const rights=contextAccess(c,projectId,contextId,actor);
  requireThat(write?rights.canManage:rights.canRead,'Testing Lab context access denied.');
 }
 const target={projectId,...(contextId?{contextId}:{})};
 const lab=state.testingLab?.find(row=>same(row,target))??{...target,version:1,revision:0,records:[],runs:[],artifacts:[]};
 return {lab,actor};
}
function record(lab,id,kind){
 const r=lab.records.find(r=>r.id===id&&r.kind===kind);
 requireThat(r,'Referenced '+kind+' is unavailable in this scope.');return r;
}
function runById(lab,id){
 const run=lab.runs.find(r=>r.id===id);
 requireThat(run,'Run unavailable in this scope.');return run;
}
function revision(r,actor,action,at){
 requireThat(r.history.length<100,'Defect history limit reached.');
 r.version++;r.updatedAt=at;r.history.push({version:r.version,actorId:actor,action,at,fields:structuredClone(r.fields),status:r.status,
  ...(r.fixBuildId?{fixBuildId:r.fixBuildId,fixerId:r.fixerId}:{})});
}
function create(lab,actor,kind,input,at){
 requireThat(lab.records.length<300,'Testing Lab record limit reached.');
 const fields=labFields(kind,input);
 const r={id:uuid(),projectId:lab.projectId,...(lab.contextId?{contextId:lab.contextId}:{}),kind,fields,authorId:actor,
  status:kind==='bug'?'reported':'active',createdAt:at,version:0,history:[]};
 revision(r,actor,'created',at);lab.records.push(r);return r;
}
function snapshot(c){return {id:c.id,version:c.version,title:c.fields.title,steps:c.fields.steps,expected:c.fields.expected};}
function checkLab(lab,actor){
 requireThat(lab.version===1&&Number.isSafeInteger(lab.revision)&&lab.revision>=0&&isProjectId(lab.projectId)&&
  Array.isArray(lab.records)&&lab.records.length<=300&&Array.isArray(lab.runs)&&lab.runs.length<=300&&Array.isArray(lab.artifacts)&&lab.artifacts.length<=500,'Invalid browser Testing Lab journal.');
 const ids=new Set();
 for(const r of [...lab.records,...lab.runs,...lab.artifacts]){
  requireThat(isProjectId(r.id)&&!ids.has(r.id)&&same(lab,r),'Invalid or duplicate scoped Lab identity.');ids.add(r.id);
 }
 for(const r of lab.records){
  labRecord(r);requireThat(r.authorId===actor&&['case','suite','build','bug'].includes(r.kind)&&r.history.every((h,i)=>h.version===i+1&&validDate(h.at)&&h.actorId===actor),'Invalid record provenance.');
  requireThat(!r.handoffs&&!r.verifiedRunId&&(!r.fields.assignee||r.fields.assignee===actor)&&!r.fields.evidenceIds?.length&&!r.fields.artifactIds?.length&&!r.fields.duplicateId&&!r.fields.roomId,'Unsupported browser Lab reference.');
  if(r.kind==='case')requireThat(r.fields.testType==='manual'&&r.fields.steps.length&&r.fields.steps.every(Boolean)&&r.fields.expected&&!r.fields.buildId,'Manual steps required.');
  if(r.kind==='suite'){requireThat(r.fields.caseIds.length&&new Set(r.fields.caseIds).size===r.fields.caseIds.length,'Invalid suite membership.');r.fields.caseIds.forEach(id=>record(lab,id,'case'));}
  if(r.kind==='bug'){
   const run=runById(lab,r.fields.runId);
   requireThat(['failed','blocked'].includes(run.state)&&run.buildId===r.fields.buildId&&['reported','triaged','assigned','fix-submitted','retest-requested','reopened'].includes(r.status),'Invalid defect provenance or status.');
   if(['fix-submitted','retest-requested','reopened'].includes(r.status))requireThat(r.fixBuildId&&r.fields.assignee===actor&&validDate(r.fixSubmittedAt),'Missing assigned fix provenance.');
   if(r.fixBuildId)requireThat(record(lab,r.fixBuildId,'build').version===r.fixBuildVersion&&r.fixerId===actor&&r.fixBuildId!==run.buildId,'Invalid fix build.');
  }else requireThat(r.status==='active'&&r.version===1,'Invalid manual asset version.');
 }
 for(const run of lab.runs){
  labRun(run);requireThat(run.actorId===actor&&run.provenance.method==='manual'&&run.provenance.actorId===actor&&run.bugId===null&&record(lab,run.buildId,'build').version===run.buildVersion,'Invalid manual provenance.');
  const cases=run.suiteId?record(lab,run.suiteId,'suite').fields.caseIds:[run.scenarioId];
  requireThat(run.scenarioId===(run.suiteId??cases[0])&&JSON.stringify(cases.map(id=>snapshot(record(lab,id,'case'))))===JSON.stringify(run.caseSnapshots),'Invalid case snapshot.');
  for(const step of run.steps)requireThat(states.includes(step.state)&&validDate(step.at)&&step.actual,'Missing manual observation.');
  requireThat(run.version===1+run.steps.length+(run.state==='running'?0:1)&&
   (run.state!=='running'||run.finishedAt===null)&&validDate(run.startedAt)&&labText(run.environment,240),'Invalid manual session history.');
  if(run.localRecheckOf){
   const bug=record(lab,run.localRecheckOf,'bug');
   requireThat(bug.history.some(h=>h.status==='retest-requested'&&h.fixBuildId===run.buildId)&&runById(lab,bug.fields.runId).scenarioId===run.scenarioId,'Invalid recheck linkage.');
  }
  if(['running','cancelled'].includes(run.state))requireThat(!run.caseResults.length,'Unfinished run contains final results.');
  else{
   const copy={...run};applyManualResult(copy,'run-finish',{},actor,run.finishedAt);
   requireThat(copy.state===run.state&&JSON.stringify(copy.caseResults)===JSON.stringify(run.caseResults),'Run result contradicts observed steps.');
  }
 }
 const evidenceSteps=new Set();
 for(const a of lab.artifacts){
  const stepKey=JSON.stringify([a.runId,a.caseId,a.stepIndex]);requireThat(!evidenceSteps.has(stepKey),'Duplicate step evidence.');evidenceSteps.add(stepKey);
  const run=runById(lab,a.runId);
  requireThat(a.actorId===actor&&a.shared===false&&a.type==='text/plain'&&validDate(a.createdAt)&&labText(a.text,8192)===a.text&&a.size===encoder.encode(a.text).length&&a.size>0&&a.size<=8192&&
   run.steps.some(s=>s.caseId===a.caseId&&s.stepIndex===a.stepIndex)&&/^[a-f0-9]{64}$/.test(a.sha256),'Invalid scoped text evidence.');
 }
}
async function verify(lab,actor){
 checkLab(lab,actor);
 for(const a of lab.artifacts)requireThat(await digest(encoder.encode(a.text))===a.sha256,'Evidence digest mismatch. Stored data was preserved.');
}
export async function validateLabBackup(state){
 requireThat(Array.isArray(state.testingLab)&&state.testingLab.length<=100,'Invalid Testing Lab collection.');
 const seen=new Set();
 for(const row of state.testingLab){
  const key=JSON.stringify([row.projectId,row.contextId]);
  requireThat(!seen.has(key),'Duplicate Lab scope.');seen.add(key);
  const {actor}=scope(state,row.projectId,row.contextId,false);await verify(row,actor);
 }
}
export async function labView(projectId,contextId){
 const {lab,actor}=scope(await access(),projectId,contextId,false);await verify(lab,actor);return lab;
}
export async function labAction(projectId,contextId,expected,action,v){
 const previous=await labView(projectId,contextId);
 requireThat(previous.revision===expected,'Lab changed. Reload before saving.');
 let evidence;
 if(action==='step'&&v.evidence!==undefined&&v.evidence!==''){
  const text=labText(v.evidence,8192),bytes=encoder.encode(text);
  requireThat(bytes.length>0&&bytes.length<=8192,'Evidence must be 1–8192 bytes of reviewed text.');
  evidence={text,size:bytes.length,sha256:await digest(bytes)};
 }
 return access(state=>{
  const {lab,actor}=scope(state,projectId,contextId,true);
  requireThat(lab.revision===expected,'Lab changed. Reload before saving.');
  const at=new Date().toISOString();
  switch(action){
   case 'build':create(lab,actor,'build',{title:v.title,version:v.version},at);break;
   case 'case':create(lab,actor,'case',{title:v.title,steps:v.steps,expected:v.expected,preconditions:v.preconditions},at);break;
   case 'suite':create(lab,actor,'suite',{title:v.title,caseIds:v.caseIds},at);break;
   case 'start':{
    requireThat(lab.runs.length<300,'Run limit reached.');
    const build=record(lab,v.buildId,'build'),scenario=lab.records.find(r=>r.id===v.scenarioId&&['case','suite'].includes(r.kind));
    requireThat(scenario,'Choose a case or suite in this scope.');
    const suite=scenario.kind==='suite',environment=labText(v.environment,240);
    requireThat(environment,'Describe the environment you actually tested.');
    if(v.recheck){const bug=record(lab,v.recheck,'bug');requireThat(bug.status==='retest-requested'&&bug.fixBuildId===build.id&&runById(lab,bug.fields.runId).scenarioId===scenario.id,'Select the submitted fix build and original scenario.');}
    lab.runs.push({id:uuid(),projectId,...(contextId?{contextId}:{}),buildId:build.id,buildVersion:build.version,scenarioId:scenario.id,
     suiteId:suite?scenario.id:null,suiteVersion:suite?scenario.version:null,actorId:actor,bugId:null,...(v.recheck?{localRecheckOf:v.recheck}:{}),
     version:1,state:'running',startedAt:at,finishedAt:null,environment,provenance:{method:'manual',actorId:actor,deviceClaim:'unverified observation',authenticatedSource:'local browser profile'},
     caseSnapshots:(suite?scenario.fields.caseIds.map(id=>record(lab,id,'case')):[scenario]).map(snapshot),caseResults:[],steps:[]});break;
   }
   case 'step':case 'finish':case 'cancel':{
    const run=runById(lab,v.runId);requireThat(run.state==='running'&&run.actorId===actor,'Run is closed or unavailable.');
    if(action==='step')requireThat(states.includes(v.state)&&labText(v.actual,2000),'Select an observed result and describe it.');
    applyManualResult(run,action==='step'?'run-step':'run-finish',action==='step'?v:{state:action==='cancel'?'cancelled':undefined},actor,at);
    if(evidence)lab.artifacts.push({id:uuid(),projectId,...(contextId?{contextId}:{}),actorId:actor,createdAt:at,shared:false,type:'text/plain',runId:run.id,caseId:v.caseId,stepIndex:v.stepIndex,...evidence});
    break;
   }
   case 'report':{
    const run=runById(lab,v.runId);requireThat(['failed','blocked'].includes(run.state)&&labText(v.description,6000),'Choose a failed or blocked run and describe the defect.');
    create(lab,actor,'bug',{title:v.title,description:v.description,runId:run.id,buildId:run.buildId,device:run.environment,severity:v.severity},at);break;
   }
   case 'triage':case 'assign':case 'fix':case 'request-retest':case 'reopen':{
    const r=record(lab,v.id,'bug');
    if(action==='triage'&&r.status==='reported')r.status='triaged';
    else if(action==='assign'&&r.status==='triaged'){r.fields.assignee=actor;r.status='assigned';}
    else if(action==='fix'&&['assigned','reopened'].includes(r.status)&&r.fields.assignee===actor){
     const build=record(lab,v.buildId,'build');requireThat(build.id!==r.fields.buildId,'Use a separate fixed build.');
     Object.assign(r,{fixBuildId:build.id,fixBuildVersion:build.version,fixerId:actor,fixSubmittedAt:at,status:'fix-submitted'});
    }else if(action==='request-retest'&&r.status==='fix-submitted')r.status='retest-requested';
    else if(action==='reopen'&&r.status==='retest-requested')r.status='reopened';
    else throw Error('Invalid defect transition.');revision(r,actor,action,at);break;
   }
   default:throw Error('Unsupported browser Testing Lab action.');
  }
  lab.revision++;checkLab(lab,actor);
  state.testingLab??=[];if(!state.testingLab.includes(lab))state.testingLab.push(lab);
  requireThat(state.testingLab.length<=100&&encoder.encode(JSON.stringify(state.testingLab)).length<=16*1024*1024,'Testing Lab storage capacity reached.');
  return lab;
 });
}

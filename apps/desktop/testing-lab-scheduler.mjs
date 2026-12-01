import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {isProjectId} from '../../packages/core/projects.mjs';
import {regularFile,writeAtomic} from './secure-content-store.mjs';
import {validateTarget} from './delivery-queue.mjs';
const MAX_HISTORY=1000,GRACE=60000,APPROVAL_WINDOW=300000;
const same=(a,b)=>a.projectId===b.projectId&&a.contextId===b.contextId&&a.mode===b.mode;
export function scheduleZone(zone){if(typeof zone!=='string'||zone.length>100)throw Error('Choose an IANA time zone.');try{return new Intl.DateTimeFormat('en',{timeZone:zone}).resolvedOptions().timeZone;}catch{throw Error('Unsupported time zone.');}}
export function nextOccurrence(at,minutes,after){if(!minutes)return null;return at+(Math.floor(Math.max(0,after-at)/(minutes*60000))+1)*minutes*60000;}
export function scheduleBindings(view,value){
 if(!view.canWrite)throw Error('Current contributor access required.');
 const get=(id,kind)=>{const r=view.records.find(r=>r.id===id&&r.kind===kind&&r.status==='active');if(!r)throw Error('Select an active build and optional suite.');return r;};
 const build=get(value.buildId,'build'),suite=value.suiteId?get(value.suiteId,'suite'):null,cases=suite?suite.fields.caseIds.map(id=>get(id,'case')):[];
 if(suite&&(!cases.length||new Set(cases.map(c=>c.fields.title)).size!==cases.length))throw Error('Scheduled suites require uniquely named cases.');
 return [build,...(suite?[suite]:[]),...cases].map(r=>({id:r.id,version:r.version}));
}
function authorized(s,view){return view.canWrite&&view.authorityRevision===s.authorityRevision&&s.bindings.every(b=>view.records.some(r=>r.id===b.id&&r.version===b.version&&r.status==='active'));}
function definition(v,now){
 if(!v||Object.keys(v).some(k=>!['id','version','at','intervalMinutes','timeZone','framework','buildId','suiteId','timeoutMs','keepOutput'].includes(k)))throw Error('Invalid schedule fields.');
 if(!Number.isSafeInteger(v.at)||v.at<now+10000||v.at>now+30*86400000||!Number.isInteger(v.intervalMinutes??0)||(v.intervalMinutes!==undefined&&v.intervalMinutes!==0&&(v.intervalMinutes<5||v.intervalMinutes>10080)))throw Error('Schedule within 30 days; recurrence is once or every 5–10080 elapsed minutes.');
 if(!['playwright','vitest','jest','pytest'].includes(v.framework)||!isProjectId(v.buildId)||v.suiteId!==undefined&&!isProjectId(v.suiteId)||!Number.isInteger(v.timeoutMs??120000)||(v.timeoutMs??120000)<1000||(v.timeoutMs??120000)>300000||v.keepOutput!==undefined&&typeof v.keepOutput!=='boolean')throw Error('Invalid scheduled execution settings.');
 return {at:v.at,nextAt:v.at,intervalMinutes:v.intervalMinutes??0,timeZone:scheduleZone(v.timeZone??'UTC'),value:{framework:v.framework,buildId:v.buildId,...(v.suiteId?{suiteId:v.suiteId}:{}),timeoutMs:v.timeoutMs??120000,keepOutput:v.keepOutput===true}};
}
function validate(rows){
 if(!Array.isArray(rows)||rows.length>100)throw Error();const ids=new Set();
 for(const s of rows){validateTarget(s.target,s.projectId);if(s.target.mode!=='local'||!isProjectId(s.id)||ids.has(s.id)||!Number.isInteger(s.version)||s.version<1||!['enabled','paused','needs-reauthorization','cancelled','completed','blocked'].includes(s.status)||!Number.isSafeInteger(s.at)||s.nextAt!==null&&!Number.isSafeInteger(s.nextAt)||!Number.isInteger(s.intervalMinutes)||s.intervalMinutes!==0&&(s.intervalMinutes<5||s.intervalMinutes>10080)||!Array.isArray(s.history)||s.history.length>MAX_HISTORY||!Array.isArray(s.bindings)||s.bindings.some(b=>!isProjectId(b.id)||!Number.isInteger(b.version))||!/^[a-f0-9]{64}$/.test(s.authorityRevision)||!isProjectId(s.value?.buildId)||!['playwright','vitest','jest','pytest'].includes(s.value.framework)||!Number.isInteger(s.value.timeoutMs)||s.value.timeoutMs<1000||s.value.timeoutMs>300000||typeof s.value.keepOutput!=='boolean')throw Error();scheduleZone(s.timeZone);ids.add(s.id);
  const occurrences=new Set();for(const h of s.history){if(typeof h.id!=='string'||occurrences.has(h.id)||!Number.isSafeInteger(h.at)||!['prompting','dispatched','passed','failed','blocked','skipped','cancelled','interrupted','missed'].includes(h.state)||h.runId!==undefined&&!isProjectId(h.runId))throw Error();occurrences.add(h.id);}
 }
}
export function createLabScheduler(file,{protection,read,execute,isBusy=()=>false,confirm,now=Date.now}){
 let rows=null,serial=Promise.resolve(),work=false,closed=false,fault=null;const approvals=new Map();
 const lock=fn=>{const p=serial.then(fn);serial=p.catch(()=>{});return p;};
 async function save(next){validate(next);try{if(Buffer.byteLength(JSON.stringify(next))>8*1024*1024)throw Error('Schedule capacity reached.');await fs.mkdir(path.dirname(file),{recursive:true});if((await fs.lstat(path.dirname(file))).isSymbolicLink())throw Error();await writeAtomic(file,{version:2,sealed:protection.seal(JSON.stringify(next))});rows=next;}catch{fault='Schedule storage write failed. Restart and recover storage before execution.';throw Error(fault);}}
 function append(s,h){if(s.history.length>=MAX_HISTORY){s.status='blocked';s.reason='History capacity reached; create a new schedule after reviewing/exporting history.';return false;}s.history.push(h);return true;}
 function missed(s,at,reason){if(s.nextAt===null||s.nextAt>at)return;const first=s.nextAt,count=s.intervalMinutes?Math.floor((at-first)/(s.intervalMinutes*60000))+1:1;if(!append(s,{id:randomUUID(),at:first,state:'missed',count,lastAt:first+(count-1)*s.intervalMinutes*60000,reason}))return;s.nextAt=nextOccurrence(first,s.intervalMinutes,at);s.lastMissedAt=at;if(s.nextAt===null&&s.status==='enabled')s.status='completed';}
 async function load(){
  if(fault)throw Error(fault);if(rows)return;
  let envelope;try{if((await regularFile(file)).size>16*1024*1024)throw Error();envelope=JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT'){rows=[];return;}throw Error('Protected schedule store unavailable; preserved.');}
  try{
   let saved=JSON.parse(protection.open(envelope.sealed));
   if(envelope.version===1){if(!Array.isArray(saved))throw Error();saved=saved.map(s=>({...s,version:1,intervalMinutes:0,timeZone:'UTC',nextAt:s.at,value:{...s.value,timeoutMs:120000,keepOutput:false},bindings:[],status:s.status==='cancelled'?'cancelled':'needs-reauthorization',reason:'Legacy schedule: edit to bind approved build/suite versions.',history:[]}));}
   else if(envelope.version!==2)throw Error();validate(saved);if(envelope.version===1)for(const s of saved)if(s.status==='needs-reauthorization')missed(s,now(),'Legacy overdue occurrence skipped; edit required.');
   for(const s of saved){for(const h of s.history)if(h.state==='prompting'){h.state='interrupted';h.reason='Host restarted during approval/dispatch; occurrence will not be replayed.';}
    if(s.status==='enabled'){s.status='needs-reauthorization';s.reason='Host restarted. Resume explicitly; overdue occurrences are skipped.';missed(s,now(),'Host offline/restarted; no catch-up execution.');}
   }await save(saved);
  }catch{throw Error('Protected schedule store is corrupt or unsupported; automatic execution blocked.');}
 }
 function find(list,p,t,id){const s=list.find(s=>s.id===id&&s.projectId===p&&same(s.target,t));if(!s)throw Error('Schedule unavailable in this scope.');return s;}
 function abort(id){for(const [key,c]of approvals)if(key.startsWith(id+':'))c.abort();}
 async function run(projectId,target,action,value={}){
  if(closed)throw Error('Scheduler closed.');validateTarget(target,projectId);if(target.mode!=='local')throw Error('Schedules require the hosting desktop.');const view=await read(target);if(!view.canWrite)throw Error('Contributor access required.');
  if(action==='schedule-list')return lock(async()=>{await load();const next=structuredClone(rows);let changed=false;for(const s of next.filter(s=>s.projectId===projectId&&same(s.target,target)))for(const h of s.history)if(h.state==='dispatched'&&h.runId){const r=view.runs.find(r=>r.id===h.runId);if(r&&r.state!=='running'){h.state=r.state;h.finishedAt=r.finishedAt;changed=true;}}if(changed)await save(next);return structuredClone(rows.filter(s=>s.projectId===projectId&&same(s.target,target)));});
  if(!['schedule-add','schedule-edit','schedule-pause','schedule-resume','schedule-cancel'].includes(action))throw Error('Unsupported schedule action.');
  let planned,bindings;
  if(['schedule-add','schedule-edit'].includes(action)){planned=definition(value,now());bindings=scheduleBindings(view,planned.value);}
  // Do not hold persistence locks while a human reads a native dialog.
  if(['schedule-add','schedule-edit','schedule-resume'].includes(action)&&!await confirm('Authorize scheduled execution prompts?', 'EchoDrop must remain open and online on this host. Every occurrence still requires native execution approval. Recurrence uses elapsed minutes anchored in UTC; displayed local time can shift at daylight-saving changes. Missed occurrences are skipped, never caught up. Restart requires explicit Resume.'))throw Error('Schedule authorization declined.');
  const current=await read(target);if(!current.canWrite||current.authorityRevision!==view.authorityRevision)throw Error('Authority changed during schedule approval.');
  return lock(async()=>{
   await load();const next=structuredClone(rows);let s;
   if(action==='schedule-add'){if(next.length>=100)throw Error('Schedule capacity reached.');s={id:randomUUID(),projectId,target:structuredClone(target),version:1,...planned,bindings,authorityRevision:current.authorityRevision,status:'enabled',history:[],reason:null};if(!authorized(s,current))throw Error('Build or suite changed during approval.');next.push(s);}
   else{s=find(next,projectId,target,value.id);if(value.version!==undefined&&value.version!==s.version)throw Error('Schedule changed. Refresh before editing.');if(s.status==='cancelled')throw Error('Cancelled schedules cannot be resumed or edited.');
    if(action==='schedule-edit'){Object.assign(s,planned,{bindings,authorityRevision:current.authorityRevision,status:'enabled',reason:null});if(!authorized(s,current))throw Error('Build or suite changed during approval.');}
    else if(action==='schedule-resume'){if(!s.bindings.length||!authorized(s,current))throw Error('Stored authority/build/suite changed. Edit and reapprove the schedule.');if(s.history.length>=MAX_HISTORY)throw Error('History capacity reached.');missed(s,now(),'Paused/offline occurrence skipped on resume.');if(s.nextAt===null){s.status='completed';s.reason='One-time occurrence was missed. Edit its start time to schedule again.';}else{s.status='enabled';s.reason=null;}}
    else{s.status=action==='schedule-cancel'?'cancelled':'paused';s.reason=action==='schedule-cancel'?'Cancelled by user.':'Paused by user.';}
    s.version++;for(const h of s.history)if(h.state==='prompting'){h.state='cancelled';h.reason='Schedule changed while awaiting approval.';}
   }
   await save(next);if(action!=='schedule-add')abort(s.id);return structuredClone(rows.filter(x=>x.projectId===projectId&&same(x.target,target)));
  });
 }
 async function tick(){
  if(closed||work||isBusy())return;work=true;let claim;
  try{
   claim=await lock(async()=>{await load();const next=structuredClone(rows),s=next.find(s=>s.status==='enabled'&&s.nextAt!==null&&s.nextAt<=now());if(!s)return null;
    if(now()-s.nextAt>GRACE){missed(s,now(),'Host busy/asleep or occurrence overdue; skipped.');await save(next);return null;}
    const at=s.nextAt,id=s.id+':'+s.version+':'+at,h={id,at,state:'prompting',definitionVersion:s.version,framework:s.value.framework,buildId:s.value.buildId,suiteId:s.value.suiteId??null,bindings:structuredClone(s.bindings),authorityRevision:s.authorityRevision};
    if(!append(s,h)){await save(next);return null;}s.nextAt=nextOccurrence(at,s.intervalMinutes,now());await save(next);return {schedule:structuredClone(s),id,at};
   });if(!claim)return;
   const {schedule:s,id,at}=claim,c=new AbortController();approvals.set(id,c);
   const guard=()=>!closed&&!fault&&!c.signal.aborted&&now()<=at+APPROVAL_WINDOW&&rows.some(x=>x.id===s.id&&x.version===s.version&&x.status==='enabled'&&x.history.some(h=>h.id===id&&h.state==='prompting'));
   let outcome;
   try{const current=await read(s.target);if(!authorized(s,current)||!guard())throw Error();const started=await execute(s,guard,c.signal);outcome={state:'dispatched',runId:started.runId};}
   catch{outcome={state:c.signal.aborted?'cancelled':'blocked',reason:'Execution declined, prerequisite changed, approval expired or runner unavailable. Edit/resume after review.'};}
   await lock(async()=>{await load();const next=structuredClone(rows),stored=next.find(x=>x.id===s.id),h=stored?.history.find(h=>h.id===id);if(h&&(h.state==='prompting'||outcome.runId)){Object.assign(h,outcome);if(stored.version===s.version&&stored.status==='enabled'){if(outcome.state==='blocked'){stored.status='blocked';stored.reason=outcome.reason;}else if(stored.nextAt===null)stored.status='completed';}await save(next);}});
  }catch{/* Stored faults surface on list; no retry of claimed occurrences. */}finally{if(claim)approvals.delete(claim.id);work=false;}
 }
 return {run,tick,close:()=>{closed=true;for(const c of approvals.values())c.abort();},get fault(){return fault;}};
}

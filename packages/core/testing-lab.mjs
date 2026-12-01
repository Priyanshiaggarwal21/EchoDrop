import {validateTestingHandoffs} from './testing-handoff.mjs';
import {isProjectId} from './projects.mjs';
export const LAB_VERSION=1;
export const LAB_KINDS=['case','suite','capsule','pack','rehearsal','build','bug','room','world','criteria','mission','observation'];
export const RUN_STATES=['running','passed','failed','blocked','skipped','cancelled','interrupted'];
export const LAB_FIELDS={
 case:{title:'',preconditions:'',steps:[],expected:'',priority:'normal',tags:[],assignee:'',testType:'manual',buildId:''},
 suite:{title:'',description:'',caseIds:[],assignee:''},
 capsule:{title:'',preconditions:'',steps:[],expected:'',buildId:'',environment:'',deviceRequirements:'',evidenceIds:[],reproduction:''},
 pack:{title:'',description:'',conditions:'',steps:[],expected:'',tags:[]},
 rehearsal:{title:'',preconditions:'',steps:[],expected:'',target:'non-production only',durationSeconds:60,cleanup:'',adapter:'guided-manual'},
 build:{title:'',version:'',platform:'web',source:'',requirements:'',artifactIds:[]},
 bug:{title:'',description:'',steps:[],expected:'',actual:'',severity:'major',priority:'normal',assignee:'',buildId:'',runId:'',roomId:'',device:'',evidenceIds:[],duplicateId:''},
 room:{title:'',objective:'',buildId:'',scenarioIds:[],durationSeconds:3600,roomType:'bug-bash'},
 world:{title:'',description:'',configuration:'',memoryMB:512,durationSeconds:300,adapter:'http-fixture'},
 criteria:{title:'Release policy',suiteIds:[],environments:[],maxAgeHours:168,blockingSeverity:'major',allowManual:true,requireArtifact:true}
 ,mission:{title:'',description:'',kind:'adaptive',buildId:'',caseIds:[],riskSignals:[],assignee:'',status:'open'}
 ,observation:{title:'',description:'',category:'accessibility',severity:'minor',buildId:'',roomId:'',device:'',network:'',language:'',lowResource:false,evidenceIds:[]}
};
export const LAB_PACKS=[
 {title:'India Pack',conditions:'Guided manual: use a test device/network you control; no production targets.',steps:['Interrupt a test transfer and reconnect','Use a deliberately slow test connection','Enter Hindi: नमस्ते दुनिया and Hinglish: kal retry karna','Switch input language and paste regional-language text','Resume after a device restart; check retained progress'],expected:'No data loss; readable text; explicit recovery and retry states'},
 {title:'Network Stress',conditions:'Guided manual on a non-production test network',steps:['Reduce network bandwidth using your test environment controls','Interrupt connectivity during an operation','Restore connectivity and inspect duplicate handling'],expected:'Bounded retries, integrity and recovery'},
 {title:'Low-End Devices',conditions:'Actual low-memory test hardware required; no simulated hardware claim',steps:['Record the real test device and available memory','Run the critical journey under representative load','Inspect responsiveness and recovery'],expected:'No unexplained data loss or crash'},
 {title:'Offline/Online Transitions',conditions:'Use a disposable test workspace',steps:['Disconnect the test device','Create local work','Reconnect and review conflicts'],expected:'No silent overwrite or unauthorized synchronization'},
 {title:'Localization and Input Conditions',conditions:'Use supported system keyboards on your test device',steps:['Enter Hindi, Tamil and mixed Latin text','Test RTL text and emoji','Use keyboard-only navigation','Test composition and copy/paste'],expected:'Correct input, readable layout and accessible focus'}
];
export function labText(v,max=4000){if(typeof v!=='string'||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v))throw Error('Invalid or oversized Testing Lab text.');if(/-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|secret|token|authorization|api[_-]?key)\s*[:=]\s*[^\s[<]{4,}|Bearer\s+[A-Za-z0-9._-]{8,}/i.test(v))throw Error('Possible credential detected. Redact it before storing or sharing.');return v.trim();}
export function redactLabText(v){return String(v).replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,'[REDACTED KEY]').replace(/((?:password|secret|token|authorization|api[_-]?key)\s*[:=]\s*)[^\s,;]+/gi,'$1[REDACTED]').replace(/Bearer\s+[A-Za-z0-9._-]+/gi,'Bearer [REDACTED]');}
export function labFields(kind,input){
 const template=LAB_FIELDS[kind];if(!template||!input||Array.isArray(input)||Object.keys(input).some(k=>!Object.hasOwn(template,k)))throw Error('Unsupported Testing Lab fields.');const out={};
 for(const [k,def]of Object.entries(template)){const v=input[k]??def;if(Array.isArray(def)){if(!Array.isArray(v)||v.length>100)throw Error('List capacity exceeded.');out[k]=v.map(x=>labText(x,k==='steps'?1500:200));if(k.endsWith('Ids')&&out[k].some(x=>!isProjectId(x)))throw Error('Invalid linked record.');}else if(typeof def==='boolean'){if(typeof v!=='boolean')throw Error('Invalid boolean field.');out[k]=v;}else if(typeof def==='number'){if(!Number.isInteger(v)||v<1||v>86400)throw Error('Invalid bounded limit.');out[k]=v;}else{out[k]=labText(v,k==='title'?160:6000);if((k.endsWith('Id')||k==='assignee')&&v&&!isProjectId(v))throw Error('Invalid record or participant reference.');}}
 if(!out.title)throw Error('A title is required.');
 for(const [k,values]of Object.entries({priority:['low','normal','high','critical'],severity:['minor','major','critical'],platform:['web','desktop','mobile'],testType:['manual','automated'],roomType:['bug-bash','pair-testing','session'],blockingSeverity:['minor','major','critical'],kind:['adaptive','change-targeted','first-time','coverage'],status:['open','in-progress','completed','cancelled'],category:['accessibility','device','network','low-resource','localization']}))if(k in out&&!values.includes(out[k]))throw Error('Invalid '+k);
 if(kind==='rehearsal'&&(out.adapter!=='guided-manual'||out.durationSeconds>3600))throw Error('Only guided, time-bounded rehearsals are supported.');
 if(kind==='world'&&out.adapter!=='http-fixture')throw Error('Only the loopback HTTP fixture adapter is supported; no container/VM isolation.');
 if(kind==='criteria'){if(typeof input.allowManual!=='boolean'&&input.allowManual!==undefined)throw Error('Invalid release policy.');out.allowManual=input.allowManual??true;}
 return out;
}
export function labRecord(r){validateTestingHandoffs(r);if(!r||!isProjectId(r.id)||!isProjectId(r.projectId)||(r.contextId!==undefined&&!isProjectId(r.contextId))||!LAB_KINDS.includes(r.kind)||!Number.isInteger(r.version)||r.version<1||!Array.isArray(r.history)||r.history.length!==r.version||!isProjectId(r.authorId))throw Error('Invalid Testing Lab record.');labFields(r.kind,r.fields);if(JSON.stringify(r.history.at(-1)?.fields)!==JSON.stringify(r.fields)||r.history.at(-1)?.status!==r.status)throw Error('Testing Lab history does not match current version.');return r;}
export function labReadiness(records,runs,buildId,now=Date.now(),authorityRevision,artifacts=[]){
 const build=records.find(r=>r.id===buildId&&r.kind==='build'&&r.status==='active');if(!build)throw Error('Choose an active build in this scope.');
 const policy=records.filter(r=>r.kind==='criteria'&&r.status==='active').at(-1),risks=[];
 if(!policy)risks.push({code:'policy-missing',detail:'No release criteria configured.'});
 if(policy?.fields.requireArtifact!==false){
  const bound=new Set(),exercised=new Set();
  for(const run of runs){
   const binding=run.provenance.sourceArtifacts;
   if(run.provenance.method!=='local-runner'||run.buildId!==buildId||run.buildVersion!==build.version||authorityRevision&&run.authorityRevision!==authorityRevision||!binding||binding.commit!==build.fields.source?.trim())continue;
   for(const blob of binding.artifacts??[]){
    const live=artifacts.some(a=>a.id===blob.id&&a.shared&&!a.purged&&a.expiresAt>now&&a.sha256===blob.sha256);
    if(!live)continue;
    if(binding.method==='git-commit-blobs'){bound.add(blob.id);continue;}
    if(binding.method!=='approved-wat-build'||binding.manifest?.artifactSha256!==blob.sha256||binding.manifest.commit!==binding.commit)continue;
    bound.add(blob.id);
    const observation=run.runnerEvidence?.artifactExecution;
    if(run.state==='passed'&&observation?.state==='passed'&&observation.sha256===blob.sha256&&observation.actual===observation.expected&&now-Date.parse(run.finishedAt)<(policy?.fields.maxAgeHours??168)*3600000)exercised.add(blob.id);
   }
  }
  if(!build.fields.artifactIds.length||build.fields.artifactIds.some(id=>!bound.has(id)))risks.push({code:'build-artifact-unverified',detail:'Missing current Git byte binding or approved generated-artifact provenance.'});
  if(!build.fields.artifactIds.length||build.fields.artifactIds.some(id=>!exercised.has(id)))risks.push({code:'artifact-execution-unverified',detail:'Each required artifact needs a passing execution of its registered bytes on a supported target.'});
 }
 const completed=runs.filter(r=>r.provenance.method!=='imported-runner'&&r.buildId===buildId&&r.buildVersion===build.version&&r.state==='passed'&&(!authorityRevision||r.authorityRevision===authorityRevision)&&now-Date.parse(r.finishedAt)<(policy?.fields.maxAgeHours??168)*3600000&&(policy?.fields.allowManual!==false||r.provenance.method!=='manual'));
 if(!completed.length)risks.push({code:'untested-build',detail:'No current qualifying passed run for this build.'});
 for(const id of policy?.fields.suiteIds??[])if(!completed.some(r=>r.suiteId===id&&r.suiteVersion===records.find(x=>x.id===id)?.version&&JSON.stringify(r.caseSnapshots.map(c=>c.id))===JSON.stringify(records.find(x=>x.id===id)?.fields.caseIds)&&r.caseResults.length===r.caseSnapshots.length&&r.caseResults.every(c=>c.state==='passed')&&r.caseSnapshots.every(c=>records.find(x=>x.id===c.id)?.version===c.version)))risks.push({code:'suite-incomplete',detail:'Required suite lacks current complete passing evidence: '+id});
 for(const environment of policy?.fields.environments??[])if(!completed.some(r=>r.environment===environment))risks.push({code:'coverage-missing',detail:'Required environment lacks qualifying evidence: '+environment});
 const threshold=['minor','major','critical'].indexOf(policy?.fields.blockingSeverity??'major');
 for(const bug of records.filter(r=>r.kind==='bug'&&r.status!=='archived'&&(r.fields.buildId===buildId||r.fixBuildId===buildId))){if(bug.status!=='verified'&&['minor','major','critical'].indexOf(bug.fields.severity)>=threshold)risks.push({code:'blocking-bug',detail:bug.id+' is '+bug.status});if(['fix-submitted','retest-requested'].includes(bug.status))risks.push({code:'unverified-fix',detail:bug.id});}
 for(const run of runs.filter(r=>r.buildId===buildId&&['failed','blocked','interrupted','running'].includes(r.state)))if(!completed.some(p=>p.suiteId===run.suiteId&&p.scenarioId===run.scenarioId&&p.environment===run.environment&&(!run.runnerEvidence?.artifactExecution||['sha256','input','expected'].every(k=>p.runnerEvidence?.artifactExecution?.[k]===run.runnerEvidence.artifactExecution[k]))&&Date.parse(p.startedAt)>Date.parse(run.startedAt)))risks.push({code:'run-unresolved',detail:run.id+' is '+run.state});
 return {buildId,policyId:policy?.id??null,state:risks.length?'BLOCKED':'READY_FOR_REVIEW',risks,coverage:completed.map(r=>({runId:r.id,environment:r.environment,provenance:r.provenance})),completeness:'UNKNOWN',deploymentAvailable:false};
}
export function labMissions(records,runs,now=Date.now(),authorityRevision,artifacts=[]){
 const missions=[];for(const b of records.filter(r=>r.kind==='build'&&r.status==='active')){const readiness=labReadiness(records,runs,b.id,now,authorityRevision,artifacts);for(const risk of readiness.risks)missions.push({id:`${b.id}:${risk.code}`,buildId:b.id,kind:risk.code==='untested-build'?'change-targeted':'adaptive',title:risk.detail,...risk});}
 for(const r of records.filter(r=>r.kind==='mission'&&r.status==='active'))missions.push({id:r.id,buildId:r.fields.buildId||null,kind:r.fields.kind,code:r.fields.kind,detail:r.fields.description||r.fields.title,title:r.fields.title,description:r.fields.description,status:r.fields.status,caseIds:r.fields.caseIds});
 return missions;
}

export function labSelectTests(records,runs,changes=[]){
 const changed=new Set(changes.filter(c=>c&&isProjectId(c.id)).map(c=>c.id));
 const cases=records.filter(r=>r.kind==='case'&&r.status==='active');
 const selected=cases.filter(c=>changed.has(c.id)||cases.some(x=>x.id===c.id&&x.fields.tags?.some(t=>changes.some(ch=>ch?.tag===t))));
 const stale=cases.filter(c=>!runs.some(run=>run.state==='passed'&&run.caseSnapshots?.some(s=>s.id===c.id&&s.version===c.version)));
 return [...new Map([...selected,...stale].map(r=>[r.id,{id:r.id,version:r.version,title:r.fields.title,reason:selected.includes(r)?'changed-or-risk':'missing-current-coverage'}])).values()];
}

export function labCoverageExchange(records,members,need={}){
 const wanted=need.device||need.environment||need.language;
 return members.filter(m=>(m.status===undefined||m.status==='active')&&(m.usable===undefined||m.usable)&&(m.testingProfile||m.device||m.environment||m.language)&&(!wanted||[m.testingProfile?.device??m.device,m.testingProfile?.environment??m.environment,m.testingProfile?.language??m.language].includes(wanted))).map(m=>({participantId:m.id,role:m.role,device:m.testingProfile?.device??m.device??null,environment:m.testingProfile?.environment??m.environment??null,language:m.testingProfile?.language??m.language??null}));
}

export function labRun(r){
 if(!r||!isProjectId(r.id)||!isProjectId(r.buildId)||!isProjectId(r.actorId)||!Number.isInteger(r.buildVersion)||r.buildVersion<1||!Number.isInteger(r.version)||r.version<1||!RUN_STATES.includes(r.state)||!['manual','local-runner','imported-runner'].includes(r.provenance?.method)||!Array.isArray(r.caseSnapshots)||!Array.isArray(r.caseResults)||r.caseSnapshots.length>100||r.caseResults.length>500||!Number.isFinite(Date.parse(r.startedAt))||!['running'].includes(r.state)&&!Number.isFinite(Date.parse(r.finishedAt)))throw Error('Invalid Testing Lab run evidence.');
 if(r.caseResults.some(c=>!['passed','failed','blocked','skipped'].includes(c.state)))throw Error('Invalid case result.');
 if(r.state==='passed'&&(!r.caseResults.length||r.caseResults.some(c=>c.state!=='passed')))throw Error('Unproven passing run.');
 if(r.provenance.method==='manual'){
  if(!Array.isArray(r.steps)||!r.caseSnapshots.length)throw Error('Missing manual run snapshot.');const keys=new Set();for(const step of r.steps){const c=r.caseSnapshots.find(c=>c.id===step.caseId),key=step.caseId+':'+step.stepIndex;if(!c||!Number.isInteger(step.stepIndex)||step.stepIndex<0||step.stepIndex>=c.steps.length||keys.has(key)||!['passed','failed','blocked','skipped'].includes(step.state)||step.actorId!==r.actorId)throw Error('Invalid immutable manual step.');keys.add(key);labText(step.actual,2000);}
  if(r.state==='passed'&&(r.caseSnapshots.some(c=>r.steps.filter(s=>s.caseId===c.id&&s.state==='passed').length!==c.steps.length)||r.caseResults.length!==r.caseSnapshots.length))throw Error('Incomplete passing manual run.');
 }
 return r;
}
export function validateLabView(v,target){
 if(!v||v.version!==1||v.projectId!==target.projectId||v.contextId!==target.contextId||!isProjectId(v.principalId)||typeof v.canWrite!=='boolean'||typeof v.canAdmin!=='boolean'||!/^[a-f0-9]{64}$/.test(v.authorityRevision)||!Array.isArray(v.records)||!Array.isArray(v.runs)||!Array.isArray(v.artifacts)||!Array.isArray(v.audit)||!Array.isArray(v.decisions)||!Array.isArray(v.readiness)||!Array.isArray(v.missions)||v.records.length>300||v.runs.length>300)throw Error('Invalid scoped Testing Lab reply.');
 for(const r of v.records){labRecord(r);if(r.projectId!==target.projectId||r.contextId!==target.contextId)throw Error('Testing record scope mismatch.');}for(const r of v.runs)labRun(r);return v;
}

export function applyManualResult(run, kind, value, actorId, at) {
  if (kind === 'run-step') {
    const test = run.caseSnapshots.find(c => c.id === value.caseId);
    if (!test || !Number.isInteger(value.stepIndex) || value.stepIndex < 0 || value.stepIndex >= test.steps.length ||
        !['passed','failed','blocked','skipped'].includes(value.state)) throw Error('Invalid step result.');
    if (run.steps.some(s => s.caseId === test.id && s.stepIndex === value.stepIndex))
      throw Error('Step already recorded; start a new run to retest.');
    run.steps.push({caseId:test.id, stepIndex:value.stepIndex, state:value.state, actual:labText(value.actual ?? '',2000), at, actorId});
  } else if (kind === 'run-finish') {
    if (value.state === 'cancelled') run.state = 'cancelled';
    else {
      const outcome = results => ['failed','blocked','skipped'].find(state => results.some(r => r.state === state)) ?? 'passed';
      run.caseResults = run.caseSnapshots.map(test => {
        const results = run.steps.filter(s => s.caseId === test.id);
        if (results.length !== test.steps.length) throw Error('Record every step, including blocked/skipped steps.');
        return {caseId:test.id, state:outcome(results)};
      });
      run.state = outcome(run.caseResults);
    }
    run.finishedAt = at;
  } else throw Error('Unsupported manual run operation.');
  run.version++;
}

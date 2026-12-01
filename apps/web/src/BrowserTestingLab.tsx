import React,{useEffect,useState} from 'react';
import {labAction,labView,type LabView,type ManualRun} from './browser-lab.mjs';

type Values=Record<string,unknown>;
type Apply=(action:string,values:Values)=>Promise<boolean>;
const field=(data:FormData,key:string)=>String(data.get(key)??'');
const outcomes=['passed','failed','blocked'];
function ManualSession({run,view,apply}:{run:ManualRun;view:LabView;apply:Apply}){
 const pending=run.caseSnapshots.flatMap(c=>c.steps.map((instruction,index)=>({c,index,instruction})))
  .find(({c,index})=>!run.steps.some(s=>s.caseId===c.id&&s.stepIndex===index));
 const name=(id:string)=>view.records.find(r=>r.id===id)?.fields.title;
 return <article><h4>{name(run.scenarioId)} · {run.state}</h4>
  <p>{name(run.buildId)} · {run.environment} · Started {run.startedAt}{run.finishedAt && ' · Finished '+run.finishedAt}{run.localRecheckOf && ' · Fixer’s manual recheck'}</p>
  {run.state==='running' && <>
   {pending ? <form key={pending.c.id+pending.index} onSubmit={async e=>{
    e.preventDefault();const data=new FormData(e.currentTarget);
    await apply('step',{runId:run.id,caseId:pending.c.id,stepIndex:pending.index,state:field(data,'state'),actual:field(data,'actual'),evidence:field(data,'evidence')});
   }}>
    <h5>{pending.c.title} · Step {pending.index+1}</h5><p>{view.records.find(r=>r.id===pending.c.id)?.fields.preconditions}</p><p>{pending.instruction}</p>
    <p>Expected: {pending.c.expected}</p>
    <label>Observed outcome<select name="state" required defaultValue=""><option value="">Choose result</option>{outcomes.map(x=><option key={x}>{x}</option>)}</select></label>
    <label>What happened?<textarea required name="actual" maxLength={2000}/></label>
    <label>Reviewed text evidence (optional, up to 8 KiB)<textarea name="evidence" maxLength={8192}/></label>
    <button>Record observation</button>
   </form> : <button onClick={()=>void apply('finish',{runId:run.id})}>Finish run</button>}
   <button onClick={()=>void apply('cancel',{runId:run.id})}>Cancel run and retain observations</button>
  </>}
  <details><summary>Recorded observations ({run.steps.length})</summary>{run.steps.map(s=><section key={s.caseId+s.stepIndex}>
   <p>{run.caseSnapshots.find(c=>c.id===s.caseId)?.steps[s.stepIndex]} · {s.state} · {s.at}</p><p>{s.actual}</p>
   {view.artifacts.filter(a=>a.runId===run.id&&a.caseId===s.caseId&&a.stepIndex===s.stepIndex).map(a=><details key={a.id}><summary>Text evidence · SHA-256 {a.sha256}</summary><pre>{a.text}</pre></details>)}
  </section>)}</details>
 </article>;
}
function LabScope({projectId,contextId}:{projectId:string;contextId:string|undefined}){
 const [view,setView]=useState<LabView|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [kind,setKind]=useState('case');
 const reload=()=>labView(projectId,contextId).then(data=>{setView(data);setError('');},e=>{setView(null);setError(e.message);});
 useEffect(()=>{void reload();},[projectId,contextId]);
 const apply:Apply=async(action,values)=>{
  if(!view||busy)return false;
  setBusy(true);
  try{setView(await labAction(projectId,contextId,view.revision,action,values));setError('');return true;}
  catch(e){setError((e as Error).message);return false;}finally{setBusy(false);}
 };
 const options=(kinds:string[])=>view?.records.filter(r=>kinds.includes(r.kind)).map(r=><option value={r.id} key={r.id}>{r.fields.title} {r.fields.version}</option>);
 return <section>{error&&<p role="alert">{error} <button onClick={()=>void reload()}>Reload Lab</button></p>}
 {view&&<fieldset disabled={busy}><legend>Manual testing</legend>
  <form onSubmit={async e=>{
   e.preventDefault();const form=e.currentTarget,data=new FormData(form);
   const values:Values={title:field(data,'title')};
   if(kind==='case')Object.assign(values,{steps:field(data,'steps').split(/\r?\n/).filter(x=>x.trim()),expected:field(data,'expected'),preconditions:field(data,'preconditions')});
   if(kind==='suite')values.caseIds=data.getAll('cases');
   if(kind==='build')values.version=field(data,'version');
   if(await apply(kind,values))form.reset();
  }}>
   <label>Create<select value={kind} onChange={e=>setKind(e.target.value)}><option value="case">Test case</option><option value="suite">Suite</option><option value="build">Test build</option></select></label>
   <label>Title<input required name="title" maxLength={160}/></label>
   {kind==='case'&&<><label>Preconditions<input name="preconditions"/></label><label>Steps, one per line<textarea required name="steps"/></label><label>Expected result<textarea required name="expected"/></label></>}
   {kind==='build'&&<label>Build version<input name="version" required/></label>}
   {kind==='suite'&&<label>Included cases<select multiple required name="cases">{options(['case'])}</select></label>}
   <button>Create {kind}</button>
  </form>
  <details><summary>Cases and suites</summary>{view.records.filter(r=>r.kind==='case'||r.kind==='suite').map(r=><section key={r.id}><h4>{r.fields.title}</h4>
    {r.kind==='suite'?<ol>{r.fields.caseIds.map(id=><li key={id}>{view.records.find(c=>c.id===id)?.fields.title}</li>)}</ol>:
    <><p>{r.fields.preconditions}</p><ol>{r.fields.steps.map((s,i)=><li key={i}>{s}</li>)}</ol><p>Expected: {r.fields.expected}</p></>}
   </section>)}</details>
  <form onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);void apply('start',{buildId:field(data,'build'),scenarioId:field(data,'scenario'),environment:field(data,'environment'),recheck:field(data,'recheck')});}}>
   <h4>Start a manual session</h4>
   <label>Build<select required name="build">{options(['build'])}</select></label><label>Case or suite<select required name="scenario">{options(['case','suite'])}</select></label>
   <label>Observed environment<input required maxLength={240} name="environment"/></label>
   <label>Fix recheck<select name="recheck"><option value="">Ordinary run</option>{view.records.filter(r=>r.status==='retest-requested').map(r=><option key={r.id} value={r.id}>{r.fields.title}</option>)}</select></label>
   <button>Start session</button>
  </form>
  {[...view.runs].reverse().map(r=><ManualSession key={r.id} run={r} view={view} apply={apply}/>)}
  <form onSubmit={async e=>{e.preventDefault();const f=e.currentTarget,d=new FormData(f);if(await apply('report',{runId:field(d,'run'),title:field(d,'title'),description:field(d,'description'),severity:field(d,'severity')}))f.reset();}}>
   <h4>Report defect</h4><label>Failed or blocked run<select required name="run">{view.runs.filter(r=>['failed','blocked'].includes(r.state)).map(r=><option key={r.id} value={r.id}>{r.startedAt} · {r.state}</option>)}</select></label>
   <label>Defect title<input required name="title" maxLength={160}/></label><label>Description<textarea required name="description"/></label>
   <label>Severity<select name="severity" defaultValue="major">{['minor','major','critical'].map(x=><option key={x}>{x}</option>)}</select></label><button>Report defect</button>
  </form>
  {view.records.filter(r=>r.kind==='bug').map(r=><article key={r.id}><h4>{r.fields.title} · {r.status}</h4><p>{r.fields.description}</p>
   {r.status==='reported'&&<button onClick={()=>void apply('triage',{id:r.id})}>Triage</button>}
   {r.status==='triaged'&&<button onClick={()=>void apply('assign',{id:r.id})}>Assign to me</button>}
   {['assigned','reopened'].includes(r.status)&&<form onSubmit={e=>{e.preventDefault();void apply('fix',{id:r.id,buildId:field(new FormData(e.currentTarget),'fixed')});}}>
    <label>Fixed build<select name="fixed" required>{view.records.filter(b=>b.kind==='build'&&b.id!==r.fields.buildId).map(b=><option key={b.id} value={b.id}>{b.fields.title} {b.fields.version}</option>)}</select></label><button>Submit fix</button></form>}
   {r.status==='fix-submitted'&&<button onClick={()=>void apply('request-retest',{id:r.id})}>Request retest</button>}
   {r.status==='retest-requested'&&<><p>The fixer can record a local recheck. Verification requires an independent tester.</p><button onClick={()=>void apply('reopen',{id:r.id})}>Reopen defect</button></>}
   <details><summary>Defect history</summary>{r.history.map((h,i)=><p key={i}>{h.at} · {h.action} · {h.status}</p>)}</details>
  </article>)}
 </fieldset>}</section>;
}
export function BrowserTestingLab({projectId,contexts}:{projectId:string;contexts:{id:string;name:string}[]}){
 const [open,setOpen]=useState(false),[context,setContext]=useState('');
 return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Testing Lab</summary>
  {open&&<><p>Record tests you perform manually in this browser workspace. Native automated runners require the desktop app.</p>
   <label>Testing scope<select value={context} onChange={e=>setContext(e.target.value)}><option value="">Project</option>{contexts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
   <LabScope key={projectId+context} projectId={projectId} contextId={context||undefined}/></>}
 </details>;
}

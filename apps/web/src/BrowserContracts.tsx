import React,{useState,useEffect,useRef} from 'react';
import {contractView,importContract,compareLocal,reviewRequest,executeRequest,reasons,type ContractScope,type RequestReview} from './browser-contracts.mjs';
import {compareContracts} from '../../../packages/core/contract-compatibility.mjs';
import {ContractReport} from './ContractHandshake';

type Scope={projectId:string;contextId:string|undefined};
export function BrowserContracts({projectId,contextId,scopeName}:Scope & {scopeName:string}){
 const [open,setOpen]=useState(false);
 return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Contracts and API Handshake</summary>
  {open&&<ContractPanel projectId={projectId} contextId={contextId} scopeName={scopeName}/>}
 </details>;
}
function ContractPanel({projectId,contextId,scopeName}:Scope & {scopeName:string}){
 const [view,setView]=useState<ContractScope|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [source,setSource]=useState(''),[side,setSide]=useState('expected'),[selected,setSelected]=useState(''),[operation,setOperation]=useState('');
 const [intent,setIntent]=useState('');
 const [plan,setPlan]=useState<RequestReview|null>(null),[comparison,setComparison]=useState('');
 const abort=useRef(new AbortController());
 useEffect(()=>{const controller=abort.current;contractView(projectId,contextId).then(setView,e=>setError(e.message));return ()=>controller.abort();},[projectId,contextId]);
 async function act(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 const record=view?.records.find(r=>r.id===selected),comp=view?.comparisons.find(c=>c.id===comparison);
 const left=view?.records.find(r=>r.id===comp?.left),right=view?.records.find(r=>r.id===comp?.right);
 const options=(side?:string)=>view?.records.filter(r=>!side||r.fields.side===side).map(r=><option key={r.id} value={r.id}>{r.fields.document.info.title} · {r.fields.document.info.version} · {r.fields.side}</option>);
 const operations=record?Object.entries(record.fields.document.paths).flatMap(([path,item])=>['get','head','options','post','put','patch','delete'].filter(m=>Object.hasOwn(item as object,m)).map(m=>m+' '+path)):[];
 return <section><p>Scope: {scopeName}. Import OpenAPI 3.0.3 JSON up to 32 KiB. Local references and bounded schemas use EchoDrop’s contract validator. Inline request and response examples are checked against supported schema constraints; external examples are not fetched.</p>
 {error&&<p role="alert">{error}</p>}
 <fieldset disabled={busy||!view}><legend>Contracts</legend>
 <form onSubmit={e=>{e.preventDefault();void act(async()=>{const next=await importContract(projectId,contextId,side,source,intent.trim()||undefined);setIntent('');setView(next);setSelected(next.records.at(-1)!.id);setOperation('');setSource('');setPlan(null);});}}>
  <label>Declaration<select value={side} onChange={e=>setSide(e.target.value)}><option value="expected">Expected</option><option value="implemented">Implemented</option></select></label>
  <label>Linked work intent ID (optional)<input value={intent} onChange={e=>setIntent(e.target.value)} maxLength={36}/></label>
  <label>Load JSON<input type="file" accept=".json,application/json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void act(async()=>{if(file.size>32768)throw Error('Maximum size is 32 KiB.');setSource(await file.text());});}}/></label>
  <label>OpenAPI JSON<textarea required value={source} maxLength={32768} onChange={e=>setSource(e.target.value)} /></label><button>Validate and import</button>
 </form>
 <form onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);void act(async()=>{const next=await compareLocal(projectId,contextId,String(d.get('expected')),String(d.get('implemented')));setView(next);setComparison(next.comparisons.at(-1)!.id);});}}>
  <label>Expected specification<select required name="expected">{options('expected')}</select></label><label>Implemented specification<select required name="implemented">{options('implemented')}</select></label><button>Compare contracts</button>
 </form>
 {view?.comparisons.map(c=><button key={c.id} onClick={()=>setComparison(c.id)}>{c.at} · {c.status}</button>)}
 {left&&right&&<ContractReport value={compareContracts(left.fields.document,right.fields.document)}/>}
 </fieldset>
 <fieldset disabled={busy||!view}><legend>Browser API Handshake</legend>
 <p>Run a local diagnostic against one selected origin. Credentials and fixture values are used only for this request. Independent contract approval remains a separate workflow.</p>
 <label>Specification<select value={selected} onChange={e=>{setSelected(e.target.value);setOperation('');setPlan(null);}}><option value="">Select a contract</option>{options()}</select></label>
 {record?.fields.intentionId&&<p>Linked work intent: {record.fields.intentionId}</p>}
 {record&&<details><summary>Validated specification</summary><pre>{JSON.stringify(record.fields.document,null,2)}</pre></details>}
 <label>Operation<select value={operation} onChange={e=>{setOperation(e.target.value);setPlan(null);}}><option value="">Select an operation</option>{operations.map(op=><option key={op}>{op}</option>)}</select></label>
 <form key={selected+operation} onChange={()=>setPlan(null)} onSubmit={e=>{e.preventDefault();const f=e.currentTarget,d=new FormData(f),i=operation.indexOf(' ');void act(async()=>{
  setPlan(null);const value=(key:string)=>String(d.get(key)??'');
  const pending=await reviewRequest(projectId,contextId,{contractId:selected,method:operation.slice(0,i),route:operation.slice(i+1),origin:value('origin'),fixture:value('fixture'),scheme:value('scheme'),credential:value('credential')});
  (f.elements.namedItem('credential') as HTMLInputElement).value='';setPlan(pending);
 });}}>
 <label>Exact target origin<input name="origin" required placeholder="http://127.0.0.1:3000" onChange={e=>{const f=e.currentTarget.form;if(f)(f.elements.namedItem('credential') as HTMLInputElement).value='';}}/></label>
 <label>Fixture JSON<textarea name="fixture" defaultValue="{}" maxLength={65536}/></label><p>Use parameters such as <code>{'{"parameters":{"query:limit":10}}'}</code> or supply a JSON body using the body field.</p>
 <label>Declared credential scheme (optional)<input name="scheme" autoComplete="off"/></label><label>One-time credential<input name="credential" type="password" autoComplete="new-password"/></label>
 <button disabled={!operation}>Review request</button></form>
 {plan&&<section><p>{plan.method} {plan.url}{plan.hasCredential?' · includes the selected credential':''}</p>
 {!['GET','HEAD','OPTIONS'].includes(plan.method)&&<p>This request may change or delete server data.</p>}
 <button onClick={()=>void act(async()=>{setPlan(null);setView(await executeRequest(projectId,contextId,plan,true,abort.current.signal));})}>Confirm and send once</button><button onClick={()=>setPlan(null)}>Discard request</button></section>}
 {view?.reports.slice().reverse().map(r=><p key={r.id}>{r.at} · {r.method.toUpperCase()} {r.origin}{r.route} · {r.state}{r.status?' · HTTP '+r.status:''} · {reasons[r.reason]}</p>)}
 </fieldset></section>;
}

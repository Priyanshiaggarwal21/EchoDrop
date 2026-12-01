import React,{useEffect,useRef,useState} from 'react';
import type {Intention} from '../../../packages/core/intentions.mjs';
import {intentAction,intentView,type IntentView,type Operation} from './browser-intentions.mjs';

type Scope={projectId:string;contextId:string|undefined;scopeName:string};
export function BrowserIntentGuard(props:Scope){
 const [open,setOpen]=useState(false);
 return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Intent Guard</summary>{open&&<IntentPanel {...props}/>}</details>;
}
function IntentPanel({projectId,contextId,scopeName}:Scope){
 const [view,setView]=useState<IntentView|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [editing,setEditing]=useState<Intention|null>(null),[formKey,setFormKey]=useState(0);
 const locked=useRef(false),draft=useRef(crypto.randomUUID());
 const refresh=async()=>{try{setView(await intentView(projectId,contextId));setError('');}catch(e){setView(null);setError((e as Error).message);}};
 useEffect(()=>{void refresh();},[projectId,contextId]);
 useEffect(()=>{
  const expiry=Math.min(...(view?.records.filter(r=>r.status==='active').map(r=>Date.parse(r.expiresAt))??[]));
  if(Number.isFinite(expiry)){const timer=setTimeout(()=>void refresh(),Math.max(0,Math.min(expiry-Date.now()+1,2147483647)));return()=>clearTimeout(timer);}
 },[view]);
 async function submit(op:Operation){
  if(locked.current)return false;locked.current=true;setBusy(true);
  try{setView(await intentAction(projectId,contextId,op));setError('');return true;}
  catch(e){await refresh();setError((e as Error).message);return false;}
  finally{locked.current=false;setBusy(false);}
 }
 function decide(r:Intention,kind:'resolve'|'cancel'|'coordinate',text?:string){
  return submit({id:crypto.randomUUID(),recordId:r.id,baseVersion:r.version,kind,...(text===undefined?{}:{text})});
 }
 return <section><p>Work intents in {scopeName} are local author declarations. Resolution records the author's decision. Project files remain advisory scope references.</p>
 {error&&<p role="alert">{error}</p>}<button disabled={busy} onClick={()=>void refresh()}>Refresh intent history</button>
 <fieldset disabled={busy||!view}><legend>{editing?'Revise or renew work intent':'Declare intended work'}</legend>
 <form key={(editing?.id??'new')+formKey} onSubmit={async e=>{e.preventDefault();const data=new FormData(e.currentTarget);
 const value=(k:string)=>String(data.get(k)??'');const lines=(k:string)=>value(k).split(/\r?\n/).filter(x=>x.trim());
 const id=editing?.id??draft.current;
 if(await submit({id:editing?crypto.randomUUID():draft.current,recordId:id,baseVersion:editing?.version??0,kind:editing?'revise':'create',
 fields:{description:value('description'),paths:lines('paths'),modules:lines('modules'),hours:Number(value('hours'))}})){
 draft.current=crypto.randomUUID();setEditing(null);setFormKey(x=>x+1);}
 }}>
 <label>Purpose<textarea name="description" required maxLength={1000} defaultValue={editing?.description}/></label>
 <label>Project paths (one per line)<textarea name="paths" defaultValue={editing?.paths.join('\n')}/></label>
 <label>Modules (one per line)<textarea name="modules" defaultValue={editing?.modules.join('\n')}/></label>
 <label>Expires after hours<input name="hours" type="number" min={1} max={720} required defaultValue={editing?.hours??24}/></label>
 <button>{editing?'Save revised intent':'Declare intent'}</button>{editing&&<button type="button" onClick={()=>setEditing(null)}>Discard revision</button>}</form></fieldset>
 {view?.records.map(r=><article key={r.id}><strong>{r.description}</strong><p>{r.displayName} · {r.status} · v{r.version} · expires {r.expiresAt}</p>
 <p>{[...r.paths,...r.modules].join(', ')}</p><p>Intent ID <code>{r.id}</code></p>
 <details><summary>Intent history</summary>{view.history.filter(e=>e.op.recordId===r.id).map(e=><p key={e.op.id}>{e.at} · {e.actor??'Expiry'} · {e.op.kind} · v{e.op.baseVersion+1}
 {e.op.fields&&<span> · {e.op.fields.description} · {[...e.op.fields.paths,...e.op.fields.modules].join(', ')} · {e.op.fields.hours} hours</span>}{e.op.text&&<span> · {e.op.text}</span>}</p>)}</details>
 <button disabled={busy} onClick={()=>{setEditing(r);setFormKey(x=>x+1);}}>Revise / renew</button>
 {r.status==='active'&&<><button disabled={busy} onClick={()=>void decide(r,'resolve')}>Resolve my intent</button><button disabled={busy} onClick={()=>void decide(r,'cancel')}>Cancel my intent</button>
 <form onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;if(await decide(r,'coordinate',String(new FormData(form).get('note'))))form.reset();}}><label>Author coordination note<input name="note" required maxLength={400}/></label><button disabled={busy}>Record note</button></form></>}
 </article>)}</section>;
}

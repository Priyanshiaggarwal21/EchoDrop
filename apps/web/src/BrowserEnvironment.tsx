import React,{useEffect,useState} from 'react';
import {comparison,environmentView,exportReport,guidance,prepareEnvironment,saveComparison,saveSnapshot,type Journal,type Snapshot} from './browser-environment.mjs';

type Scope={projectId:string;contextId:string|undefined;scopeName:string};
export function BrowserEnvironment(props:Scope){
 const [open,setOpen]=useState(false);
 return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Environment Rescue and Build Guidance</summary>{open&&<EnvironmentPanel {...props}/>}</details>;
}

function EnvironmentPanel({projectId,contextId,scopeName}:Scope){
 const [data,setData]=useState<Journal|null>(null),[preview,setPreview]=useState<Snapshot|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;environmentView(projectId,contextId).then(j=>{if(active)setData(j);},e=>{if(active)setError(e.message);});return()=>{active=false;};},[projectId,contextId]);
 async function work(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Environment evidence unavailable.');}finally{setBusy(false);}}
 const options=data?.records.map((r,i)=><option key={r.id} value={r.id}>Capture {i+1} · {r.at}</option>);
 return <section><p>Scope: {scopeName}. Select package.json, a lockfile, .nvmrc, .node-version, .env.example or a UTF-8 .log. Limits are 256 KiB per text file and 8 MiB per lockfile. Lockfiles are fingerprinted.</p>
 {error&&<p role="alert">{error}</p>}
 <fieldset disabled={busy||!data}><legend>Local environment capture</legend>
 <form onChange={()=>setPreview(null)} onSubmit={e=>{e.preventDefault();const form=e.currentTarget;
 const files=Array.from((form.elements.namedItem('files') as HTMLInputElement).files??[]);
 const fields=new FormData(form);void work(async()=>{setPreview(null);setPreview(await prepareEnvironment(files,{platform:String(fields.get('platform')),arch:String(fields.get('arch')),node:String(fields.get('node'))},true));});}}>
 <label>Selected configuration and log files<input name="files" type="file" multiple/></label>
 <label>Reported operating system<select name="platform"><option value="">Unknown</option>{['win32','linux','darwin','freebsd','openbsd','aix','sunos'].map(p=><option key={p}>{p}</option>)}</select></label>
 <label>Reported architecture<select name="arch"><option value="">Unknown</option>{['x64','arm64','ia32','arm','ppc64','s390x','riscv64','loong64'].map(p=><option key={p}>{p}</option>)}</select></label>
 <label>Reported Node version<input name="node" placeholder="22.14.0" maxLength={20}/></label>
 <button>Read selected inputs and review</button></form>
 {preview&&<section><p>Review the dependency names and other evidence before saving locally. Script names are allowlisted. Commands, raw environment values outside the allowlist and log lines are discarded.</p><pre>{JSON.stringify(preview,null,2)}</pre>
 <button onClick={()=>void work(async()=>{setData(await saveSnapshot(projectId,contextId,preview,true));setPreview(null);})}>Save reviewed snapshot</button><button onClick={()=>setPreview(null)}>Discard</button></section>}</fieldset>
 {data?.records.map((r,i)=><details key={r.id}><summary>Capture {i+1} · {r.at}</summary><pre>{JSON.stringify(r.snapshot,null,2)}</pre><h5>Build guidance</h5>{guidance(r.snapshot).map(g=><p key={g}>{g}</p>)}<p>Installed dependencies and build outcomes are unverified. OS, architecture and runtime entries are user-reported.</p></details>)}
 {data&&data.records.length>=2&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void work(async()=>{const a=String(f.get('left')),b=String(f.get('right'));if(a===b)throw Error('Choose two distinct snapshots.');setData(await saveComparison(projectId,contextId,a,b));});}}>
 <label>Reference snapshot<select required name="left">{options}</select></label><label>Investigated snapshot<select required name="right" defaultValue={data.records.at(-1)?.id}>{options}</select></label><button disabled={busy}>Compare snapshots</button></form>}
 {data?.comparisons.map((c,i)=><details key={i}><summary>Comparison {i+1} · {c.at}</summary><p>Capture {data.records.findIndex(r=>r.id===c.left)+1} compared with capture {data.records.findIndex(r=>r.id===c.right)+1}.</p>
 {comparison(data,c).length===0?'No differences in comparable evidence.':comparison(data,c).map((x,n)=><p key={n}><strong>{x.field}</strong> · {x.expected} → {x.observed}. {x.guidance}</p>)}</details>)}
 {!!data?.records.length&&<button disabled={busy} onClick={()=>void work(async()=>{const report=await exportReport(projectId,contextId);const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='echodrop-environment-report.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);})}>Export redacted scope report</button>}</section>;
}

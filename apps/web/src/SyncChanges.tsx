import {approveBaseline,baselineView,protectBaseline,readProtectedText,type Baseline} from './browser-baselines.mjs';
import React,{useState} from 'react';
import {changes,fileList,removeMember,resolve,type SyncReport} from './browser-sync.mjs';

export function SyncChanges({projectId,refresh}:{projectId:string;refresh:()=>void}){
 const [report,setReport]=useState<SyncReport|null>(null);
 const [error,setError]=useState(''),[excerpt,setExcerpt]=useState('');
 function readFiles(approval:Baseline['recovered']){
  return approval?.body[6].filter(f=>f.size<=1024*1024).map(f=><button key={f.name} onClick={()=>void readProtectedText(projectId,approval.body[2],f.name).then(setExcerpt,e=>setError(e.message))}>Read {f.name}</button>);
 }
 const [files,setFiles]=useState<Awaited<ReturnType<typeof fileList>>>([]),[selection,setSelection]=useState<File[]>([]),[saving,setSaving]=useState(false);
 const [baseline,setBaseline]=useState<Baseline|null>(null);
 async function load(){
  try{setBaseline(await baselineView(projectId));setFiles(await fileList(projectId));setReport(await changes(projectId));setError('');}catch(e){setError((e as Error).message);}
 }
 async function decide(id:string,revision:string,choice:'local'|'remote'){
  try{await resolve(projectId,id,revision,choice);await load();}catch(e){setError((e as Error).message);}
 }
 return <details onToggle={e=>{if(e.currentTarget.open)void load();}}>
  <summary>Changes and conflicts</summary>
  <button onClick={()=>{void load();refresh();}}>Reload synchronized project</button>
  {error && <p role="alert">{error}</p>}
  <fieldset disabled={saving}><legend>Shared project files</legend>
   <p>Choose files or a folder. Review replacements before publishing to file-enabled members.</p>
   <input type="file" multiple aria-label="Choose project files" onChange={e=>setSelection(Array.from(e.target.files??[]))}/>
   <label>Choose folder<input type="file" multiple ref={input=>input?.setAttribute('webkitdirectory','')} onChange={e=>setSelection(Array.from(e.target.files??[]))}/></label>
   {selection.length>0&&<button onClick={async()=>{setSaving(true);try{
    const {importProjectFile}=await import('./browser-omni.mjs');
    for(const file of selection){const path=file.webkitRelativePath||file.name;const row=files.find(r=>r.path==='file/'+path.normalize('NFC').toLowerCase());
     if(row&&!window.confirm('Publish a replacement revision for '+path+'?'))continue;
     await importProjectFile(projectId,file,row?.head.hash??null,async scan=>window.confirm('Secret-Safe review for '+path+' '+JSON.stringify(scan)),path);
    }setSelection([]);await load();}catch(e){await load();setError((e as Error).message);}finally{setSaving(false);}}}>Review and publish {selection.length} selected files</button>}
   {files.map(r=><details key={r.path}><summary>{r.head.name} · {r.verified.some(v=>v.hash===r.head.hash)?'verified locally':'awaiting verified bytes'}</summary>
    {r.verified.map(v=><button key={v.name+v.hash} onClick={async()=>{try{const {saveProjectFile}=await import('./browser-omni.mjs');await saveProjectFile(projectId,v);}catch(e){setError((e as Error).message);}}}>Save {v.name} · {v.hash.slice(0,12)}</button>)}</details>)}
  </fieldset>
  {baseline&&<fieldset disabled={saving}><legend>Protected file checkpoint</legend>
   {baseline.recovered&&<details><summary>Recovered signed checkpoint (read only)</summary><pre>{JSON.stringify(baseline.recovered.body.slice(4),null,2)}</pre>{readFiles(baseline.recovered)}</details>}
   {baseline.heads.length<2&&<button onClick={()=>void approveBaseline(projectId,baseline.heads).then(setBaseline,e=>setError(e.message))}>Approve current working versions</button>}
   {baseline.heads.map(id=><details key={id}><summary>Approval {id}</summary><pre>{JSON.stringify(baseline.entries.find(e=>e.body[2]===id)?.body.slice(4),null,2)}</pre>
    {baseline.heads.length>1&&<button onClick={()=>void approveBaseline(projectId,baseline.heads,id).then(setBaseline,e=>setError(e.message))}>Resolve with this candidate</button>}</details>)}
   {baseline.heads.length===1&&<button onClick={()=>void protectBaseline(projectId,baseline.heads[0]!).then(setBaseline,e=>setError(e.message))}>Verify and retain latest on this device</button>}
   {baseline.protectedId&&<details><summary>Read protected checkpoint {baseline.protectedId}</summary><pre>{JSON.stringify(baseline.entries.find(e=>e.body[2]===baseline.protectedId)?.body.slice(4),null,2)}</pre><button onClick={()=>void protectBaseline(projectId,null).then(setBaseline,e=>setError(e.message))}>Stop retaining checkpoint</button>{readFiles(baseline.entries.find(e=>e.body[2]===baseline.protectedId))}</details>}
   {excerpt&&<pre>{excerpt}</pre>}
  </fieldset>}
  {report ? <>
   <p>{report.sent} of {report.total} local revisions acknowledged Â· {report.received} remote revisions Â· {report.conflicts.length} conflicts</p>
   {report.members.map(m=><p key={m.peer}>Member {m.peer} · {m.removed?'removed':m.grant?.role??'two-person sync'} {m.grant&&(' · contexts: '+(m.grant.contexts==='all'?'all':m.grant.contexts.join(', ')||'none'))}
    {!m.removed&&<button onClick={async()=>{try{await removeMember(projectId,m.peer);await load();}catch(e){setError((e as Error).message);}}}>Remove from this project</button>}</p>)}
   {report.conflicts.map(c=><section key={c.id}><h4>{c.path} · {c.peer.slice(0,12)}</h4><p>Local: {JSON.stringify(c.local)}</p><p>Remote: {JSON.stringify(c.remote)}</p>
    <button onClick={()=>void decide(c.id,c.revision,'local')}>Keep Local</button>
    <button onClick={()=>void decide(c.id,c.revision,'remote')}>Accept Remote</button></section>)}
   <details><summary>Change history</summary><ul>{report.history.map(e=><li key={e.peer+e.id}><details><summary>{e.path} Â· {(e.origin?.actor??e.actor).slice(0,12)} #{e.seq} {e.decision}</summary><p>{JSON.stringify(e.value)}</p><p>Based on peer revision {e.seen}</p></details></li>)}</ul></details>
  </> : <p>No synchronization history for this project.</p>}
 </details>;
}

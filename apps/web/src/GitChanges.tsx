import React,{useState} from 'react';
export function GitChanges({projectId}:{projectId:string}){
 const [data,setData]=useState<Record<string,string>>({}),[busy,setBusy]=useState(false);
 const [ref,setRef]=useState(''),[name,setName]=useState('');
 async function act(action:string){setBusy(true);try{setData(await window.echoDesktop!.git(projectId,action,action==='branch'?{ref,name}:undefined));}catch(e){setData({status:(e as Error).message});}finally{setBusy(false);}}
 return <details className="git-changes"><summary>Git changes</summary><div className="git-change-actions"><button className="button secondary" disabled={busy} onClick={()=>void act('status')}>Inspect local changes</button>
 <button className="button secondary" disabled={busy} onClick={()=>void act('export')}>Export committed history for OmniDrop</button><button className="button secondary" disabled={busy} onClick={()=>void act('import')}>Verify received bundle</button></div>
 <label>Verified incoming ref<input value={ref} onChange={e=>setRef(e.target.value)}/></label><label>New branch name<input value={name} onChange={e=>setName(e.target.value)}/></label><button className="button secondary" disabled={busy||!ref||!name} onClick={()=>void act('branch')}>Create local branch without switching</button>
 {Object.entries(data).map(([k,v])=><section key={k}><strong>{k}</strong><pre>{v}</pre></section>)}</details>;
}

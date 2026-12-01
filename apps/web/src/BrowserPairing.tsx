import React,{useEffect,useRef,useState} from 'react';
import { BrowserLivePreview } from './BrowserLivePreview';
import { BrowserPair,sessionCapacity } from './browser-pair.mjs';
import { browserWorkspace,pairingPolicy } from './browser-workspace.mjs';

export function BrowserPairing({projectId}:{projectId:string|undefined}){
  const [panels,setPanels]=useState([0]);
  const nextId=useRef(1);
  function add(){const id=nextId.current++;setPanels(ids=>ids.length<sessionCapacity()?[...ids,id]:ids);}
  return <>{panels.map(id=><PairingSession key={id} projectId={projectId} add={add} canAdd={panels.length<sessionCapacity()}
    remove={id===0?undefined:()=>setPanels(ids=>ids.filter(value=>value!==id))}/>)}</>;
}
function PairingSession({projectId,add,canAdd,remove}:{projectId:string|undefined;add:()=>void;canAdd:boolean;remove:(()=>void)|undefined}){
  const selected=useRef<HTMLInputElement>(null);
  const session=useRef<BrowserPair|null>(null);
  const [,render]=useState(0);
  const [input,setInput]=useState('');
  const [output,setOutput]=useState('');
  const [code,setCode]=useState('');
  const [error,setError]=useState('');
  const [peers,setPeers]=useState<{id:string;revoked:boolean}[]>([]);
  const [busy,setBusy]=useState(false);
  const [role,setRole]=useState<'viewer'|'editor'>('editor'),[all,setAll]=useState(false),[allowed,setAllowed]=useState<string[]>([]);
  const [contexts,setContexts]=useState<{id:string;name:string}[]>([]);
  useEffect(()=>{let current=true;setAllowed([]);setAll(false);setContexts([]);if(projectId)browserWorkspace.contexts(projectId).then(items=>{if(current)setContexts(items);},e=>{if(current)setError(e.message);});return()=>{current=false;};},[projectId]);
  const [delegate,setDelegate]=useState(true),[includeFiles,setIncludeFiles]=useState(false),[files,setFiles]=useState<{name:string;size:number;hash:string}[]>([]);
  const [missing,setMissing]=useState<{name:string;size:number;hash:string}[]>([]);
  const pair=session.current;
  const active=pair && pair.phase!=='closed';
  const refresh=()=>pairingPolicy('list').then(setPeers).catch(e=>setError(e.message));
  useEffect(()=>()=>{const old=session.current;session.current=null;old?.close();},[]);
  async function start(owner:boolean){
    if(busy || active)return;
    setBusy(true);setError('');setCode('');setOutput('');
    let next:BrowserPair|undefined;
    try{
      next=new BrowserPair(()=>{
        if(session.current===next){
          render(n=>n+1);
          if(next?.phase==='closed'){setOutput('');setInput('');setCode('');}
        }
      });
      session.current=next;
      const text=owner?await next.offer(projectId!):await next.answer(input);
      if(session.current===next && next.phase!=='closed'){setOutput(text);setInput('');}
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function act(action:()=>Promise<void>|void){
    setBusy(true);setError('');
    try{await action();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <details onToggle={e=>{if(e.currentTarget.open)void refresh();}}><summary>{active&&pair.peer?'Browser peer '+pair.peer.fingerprint.slice(0,12):'Pair with another browser'}</summary>
    <p>Open a project to invite a peer. Exchange the invitation and answer privately while both browsers are on a reachable local network.</p>
    {(!active || pair.phase==='waiting for answer') && <label>{active?'Paste answer':'Paste invitation'}<textarea maxLength={65536} value={input} onChange={e=>setInput(e.target.value)}/></label>}
    {!active && <><button disabled={busy||!projectId} onClick={()=>void start(true)}>Create invitation</button>
      <button disabled={busy||!input} onClick={()=>void start(false)}>Create answer</button></>}
    {output && <label>{pair?.host?'Invitation to copy':'Answer to copy'}<textarea readOnly value={output} onFocus={e=>e.target.select()}/></label>}
    {pair?.phase==='waiting for answer' && <button disabled={busy||!input} onClick={()=>void act(async()=>{await pair.accept(input);setInput('');setOutput('');})}>Connect with answer</button>}
    {pair && <p role="status">{pair.phase==='closed'?pair.reason:pair.phase}</p>}
    {active && pair.code && !pair.localApproved && <>
      <p>Compare this session code with the intended person in person or by a trusted separate channel. Enter the code they read to you.</p>
      <p><strong>{pair.code}</strong></p><label>Peerâ€™s session code<input value={code} onChange={e=>setCode(e.target.value)} maxLength={40}/></label>
      <button disabled={busy||!code} onClick={()=>void act(async()=>{await pair.confirm(code);setOutput('');await refresh();})}>{pair.host?'Confirm peer and allow project name access':'Confirm project owner'}</button>
    </>}
    {pair?.phase==='approved' && !pair.host && <button onClick={()=>void act(()=>pair.requestProject())}>Request project name</button>}
    {pair?.phase==='approved' && <fieldset><legend>Project sync</legend>
      <p>Source project {pair.scope}. The source owner distributes accepted metadata to authorized members. Each member keeps a separate local replica.</p>
      {pair.host && (!pair.sync || ['idle','finished'].includes(pair.sync.phase)) && <>
       <label><input type="checkbox" checked={includeFiles} onChange={e=>setIncludeFiles(e.target.checked)}/> Share explicitly added project files</label>
       {includeFiles&&role==='editor'&&<label><input type="checkbox" checked={delegate} onChange={e=>setDelegate(e.target.checked)}/> Delegate baseline approval</label>}
       <label>Member access<select value={role} onChange={e=>setRole(e.target.value as 'editor'|'viewer')}><option value="viewer">Read shared metadata</option><option value="editor">Edit shared metadata</option></select></label>
       <label><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/> All current and future contexts</label>
       {!all&&contexts.map(c=><label key={c.id}><input type="checkbox" checked={allowed.includes(c.id)} onChange={e=>setAllowed(e.target.checked?[...allowed,c.id]:allowed.filter(id=>id!==c.id))}/>{c.name}</label>)}
       <button disabled={busy} onClick={()=>void act(async()=>{await (await pair.synchronization()).invite({role,...(delegate&&includeFiles&&role==='editor'?{approvals:true as const}:includeFiles?{checkpoints:true as const}:{}),...(includeFiles?{files:true as const}:{}),contexts:all?'all':allowed});})}>Invite member with selected access</button>
       <button disabled={busy} onClick={()=>void act(async()=>{await (await pair.synchronization()).invite();})}>Sync existing access or start two-person sync</button>
      </>}
      {pair.sync?.phase==='invited' && <><p>{pair.sync.grant?.approvals?'Includes delegated baseline approval. ':pair.sync.grant?.checkpoints?'Includes read-only checkpoints. ':''}{pair.sync.grant?.files?'Includes project file names, hashes and consent-based transfers. ':''}{pair.sync.grant?'Member access: '+pair.sync.grant.role+(pair.sync.grant.files?' including project files':' metadata only')+' · shared contexts: '+(pair.sync.grant.contexts==='all'?'all current and future':pair.sync.grant.contexts.join(', ')||'none'):'Two-person sharing of project details and all contexts.'}</p><button disabled={busy} onClick={()=>void act(()=>pair.sync!.consent())}>Accept sync with a separate local replica</button></>}
      {pair.sync?.phase==='finished'&&pair.sync.grant?.files&&<><button disabled={busy} onClick={()=>void act(async()=>{
       const {fileList}=await import('./browser-sync.mjs');const local=pair.host?pair.scope:pair.sync!.dest!;
       const rows=await fileList(local);setMissing(rows.filter(r=>!r.verified.some(v=>v.hash===r.head.hash)).map(r=>r.head));
       setFiles(rows.filter(r=>r.verified.some(v=>v.hash===r.head.hash)).map(r=>r.head));
      })}>List project file revisions</button>{pair.sync.fileNotice&&<p>{pair.sync.fileNotice}</p>}{missing.map(f=><button key={f.name+f.hash} disabled={busy} onClick={()=>void act(async()=>{await pair.sync!.requestFile(f);})}>Fetch verified revision of {f.name}</button>)}{files.map(f=><button key={f.hash+f.name} disabled={busy} onClick={()=>void act(async()=>{await (await pair.transfer()).offerProject(f);})}>Offer synced file {f.name}</button>)}</>}
      {pair.sync && <p role="status">{pair.sync.phase}</p>}
    </fieldset>}
    {pair?.phase==='approved' && <fieldset><legend>OmniDrop</legend>
      {(!pair.omni || ['idle','complete'].includes(pair.omni.phase)) && <>
        <input type="file" aria-label="File to send" ref={selected}/>
        <button disabled={busy} onClick={()=>void act(async()=>{
          const file=selected.current?.files?.[0];if(!file)throw Error('Select a file first.');
          await (await pair.transfer()).offer(file);
        })}>Offer selected file</button></>}
      {pair.omni && <><p role="status">{pair.omni.phase} {pair.omni.meta?.name} {pair.omni.bytes} / {pair.omni.meta?.size ?? 0} bytes</p>
        {pair.omni.phase==='incoming' && <button disabled={busy} onClick={()=>void act(()=>pair.omni!.consent())}>Accept verified transfer / resume</button>}
        {pair.omni.phase==='complete' && !pair.omni.sending && <BrowserLivePreview key={pair.omni.meta?.id} projectId={pair.scope} received={pair.omni}/>}
        {pair.omni.phase==='complete' && !pair.omni.sending && <button disabled={busy} onClick={()=>void act(()=>pair.omni!.save())}>Save verified file</button>}
        {!['idle','complete','cancelled','cancelling'].includes(pair.omni.phase) && <>
          <button onClick={()=>pair.omni!.pause()}>Pause and disconnect</button>
          {pair.omni.meta && <button disabled={busy} onClick={()=>void act(()=>pair.omni!.cancel())}>Cancel transfer</button>}
        </>}
      </>}
    </fieldset>}
    {active && pair.label && <p>Paired project: {pair.label}</p>}
    {pair?.host&&pair.phase==='approved'&&canAdd&&<button onClick={add}>Connect another project member</button>}
    {!active&&remove&&<button onClick={remove}>Close this pairing panel</button>}
    {active && <button onClick={()=>pair.close('Pairing cancelled.')}>Disconnect / cancel</button>}
    {peers.filter(p=>!p.revoked).map(p=><p key={p.id}>Peer {p.id} <button onClick={()=>void act(async()=>{
      await pairingPolicy('revoke',p.id);if(pair?.peer?.fingerprint===p.id)pair.close('Peer revoked.');
      if(typeof BroadcastChannel==='function'){const bc=new BroadcastChannel('echodrop-peer-revocation');bc.postMessage(p.id);bc.close();}
      await refresh();
    })}>Revoke peer</button></p>)}
    {active && pair.peer && <p>Current peer {pair.peer.fingerprint}</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}


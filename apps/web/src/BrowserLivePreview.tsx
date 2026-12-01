import React,{useEffect,useRef,useState} from 'react';
import {authorizePreview,renderPreview,selectPreviewFiles,type PreviewEntries} from './browser-preview.mjs';
import {JoinLiveProject} from './DevShare';
import type {Project} from './LivePreview';

type Received={meta?:{id?:string;name:string;size:number};previewFile:(project:string)=>Promise<File>;authorize:()=>Promise<void>};
type FileHandle={name:string;getFile:()=>Promise<File>};
type PickerWindow=Window & {showOpenFilePicker?:(options:{multiple:boolean})=>Promise<FileHandle[]>};

export function BrowserLivePreview({projectId,contextId,received}:{projectId:string;contextId?:string|undefined;received?:Received}){
 const [entries,setEntries]=useState<PreviewEntries>(new Map());
 const [entry,setEntry]=useState(''),[documentHtml,setDocumentHtml]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
 const [release,setRelease]=useState('');
 useEffect(()=>{
  if(received||!['https:','http:'].includes(location.protocol))return;
  const controller=new AbortController(),directory=new URL('./downloads/',document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src??document.baseURI);
  if(directory.pathname.includes('/assets/'))directory.pathname=directory.pathname.replace(/\/assets\/downloads\/$/,'/downloads/');
  void fetch(new URL('windows-x64.json',directory),{credentials:'omit',redirect:'error',signal:controller.signal}).then(async r=>{
   if(!r.ok)return;const data=await r.json();
   if(typeof data.sha256==='string'&&/^[a-f0-9]{64}$/.test(data.sha256)&&data.file==='EchoDrop-Windows-x64-'+data.sha256.slice(0,16)+'.zip')setRelease(new URL(data.file,directory).href);
  }).catch(()=>{});return ()=>controller.abort();
 },[received]);
 const generation=useRef(0);
 const last=useRef(0);
 const guard=()=>received?received.authorize():authorizePreview(projectId,contextId);
 function stop(message='Preview stopped.'){
  generation.current++;setDocumentHtml('');setBusy(false);setStatus(message);
 }
 useEffect(()=>()=>{generation.current++;},[]);
 useEffect(()=>{
  if(!documentHtml)return;
  let active=true;
  const check=()=>guard().catch(()=>{if(active)stop('Preview access ended.');});
  const timer=setInterval(check,2000);window.addEventListener('focus',check);
  return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',check);};
 },[documentHtml,projectId,contextId,received]);
 function select(files:File[],handles?:FileHandle[]){
  stop('');setEntries(new Map());setEntry('');
  try{
   const map=selectPreviewFiles(files);
   if(handles)for(const handle of handles)if(map.has(handle.name))map.set(handle.name,()=>handle.getFile());
   setEntries(map);setEntry([...map.keys()].find(path=>/(^|\/)index\.html?$/i.test(path))??map.keys().next().value??'');
  }catch(error){setStatus((error as Error).message);}
 }
 async function liveFiles(){
  try{
   const handles=await (window as PickerWindow).showOpenFilePicker!({multiple:true});
   if(handles.length>256)throw Error('Select at most 256 files.');
   select(await Promise.all(handles.map(h=>h.getFile())),handles);
  }catch(error){if((error as Error).name!=='AbortError')stop((error as Error).message);}
 }
 async function preview(){
  const ticket=++generation.current;setBusy(true);setDocumentHtml('');setStatus('Reading selected files…');
  const current=async()=>{await guard();if(ticket!==generation.current)throw Error('Preview stopped.');};
  try{
   const name=received?.meta?.name??entry;
   const source=received?new Map([[name,()=>received.previewFile(projectId)]]):entries;
   const project:Project={name,directory:'',entry:name};
   const result=await renderPreview(source,project.entry,current);
   if(ticket===generation.current){last.current++;setDocumentHtml(result.html);setStatus(['Preview ready.',...result.warnings].join(' '));}
  }catch(error){if(ticket===generation.current)setStatus((error as Error).message);}
  finally{if(ticket===generation.current)setBusy(false);}
 }
 return <details onToggle={e=>{if(!e.currentTarget.open)stop();}}><summary>{received?'LivePreview received file':'LivePreview'}</summary><p>Hosting a running localhost app requires EchoDrop Desktop. Enrolled viewers can open the live app from their project's secure browser join page.</p><a href="echodrop://open">Open installed Desktop</a> {release&&<a download href={release}>Download Windows x64 portable ZIP</a>}
  {!received&&<JoinLiveProject/>}
  <p>Static HTML, CSS, PNG and JPEG. Select the assets used by your page. Scripts, navigation and external resources are disabled.</p>
  {!received && <>
   <label>Preview files<input type="file" multiple accept=".html,.htm,.css,.png,.jpg,.jpeg" onChange={e=>select(Array.from(e.target.files??[]))}/></label>
   <label>Preview folder<input type="file" multiple ref={el=>el?.setAttribute('webkitdirectory','')} onChange={e=>select(Array.from(e.target.files??[]))}/></label>
   {(window as PickerWindow).showOpenFilePicker && <button type="button" onClick={()=>void liveFiles()}>Choose files to reread on refresh</button>}
   <label>Preview entry<select value={entry} onChange={e=>{stop('');setEntry(e.target.value);}}>{Array.from(entries.keys(),path=><option key={path}>{path}</option>)}</select></label>
  </>}
  <button type="button" disabled={busy||(!entry&&!received)} onClick={()=>void preview()}>{documentHtml?'Refresh preview':'Start preview'}</button>
  {(documentHtml||busy)&&<button type="button" onClick={()=>stop()}>Stop preview</button>}
  {status&&<p role="status">{status}</p>}
  {documentHtml&&<iframe key={last.current} sandbox="" referrerPolicy="no-referrer" title="Static file preview" width="100%" height="400" srcDoc={documentHtml}/>}
 </details>;
}

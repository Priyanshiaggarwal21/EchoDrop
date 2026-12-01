import React,{useState} from 'react';
import type {FileRecoveryHistory} from '../../desktop/project-file-recovery.mjs';
import type {MetadataPreview,PortableRecoveryAction,PortableExportResult} from '../../desktop/portable-recovery.mjs';
import type {SecureContentBridge} from './ProjectTransfers';

export function PortableRecovery({projectId,target,api,history,refresh,onMetadataRestored}:{projectId:string;target:unknown;api:SecureContentBridge;history:FileRecoveryHistory|null;refresh:()=>Promise<void>;onMetadataRestored:()=>Promise<void>}){
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[fields,setFields]=useState<string[]>([]),[preview,setPreview]=useState<MetadataPreview|null>(null);
 async function run(action:PortableRecoveryAction,payload:object={}){
  if(busy)return;setBusy(true);setNotice('');
  try{const result=await api.run(projectId,`recovery-files-${action}`,{target,...payload});
   if(action==='metadata-preview')setPreview(result as MetadataPreview);
   else if(action==='export'){const exported=result as PortableExportResult;setNotice(`Encrypted backup verified: ${exported.snapshotFile}. Recovery key saved separately: ${exported.keyFile}. Keep the key private; host authority was not exported.`);}
   else if(action==='import')setNotice('Content staged under this project’s current owner. Preview files below before restoring. Review and authorize missing parent-directory creation in the file preview. Metadata is restored separately.');
   else {setPreview(null);setNotice('Metadata restore receipt confirmed.');await onMetadataRestored();}
   await refresh();
  }catch(error){setNotice(String(error)+' Refresh history after an interrupted reply.');}finally{setBusy(false);}
 }
 return <section aria-label="Portable encrypted recovery"><h5>Portable encrypted recovery</h5><p>Export a selected-file snapshot with supported metadata. Keep its new recovery key separately. On another installation, create or select a destination project you own, then import and review. This restores a content copy; project identity, memberships, private identity keys and host authority are never transferred.</p>
  <button disabled={busy} onClick={()=>void run('import')}>Choose portable backup & recovery key</button>
  <fieldset disabled={busy}><legend>Metadata fields to review for restoration</legend>{['name','description','status','pinned'].map(field=><label key={field}><input type="checkbox" checked={fields.includes(field)} onChange={e=>setFields(current=>e.target.checked?[...current,field]:current.filter(x=>x!==field))}/>{field} </label>)}</fieldset>
  {history?.snapshots.map(snapshot=><article key={snapshot.id}><p>Snapshot {snapshot.id}{snapshot.portable&&<> · imported from project {snapshot.portable.sourceProjectId}</>}</p><button disabled={busy||!snapshot.hasMetadata} onClick={()=>void run('export',{snapshotId:snapshot.id})}>Export encrypted portable copy</button><button disabled={busy||!snapshot.hasMetadata||!fields.length} onClick={()=>void run('metadata-preview',{snapshotId:snapshot.id,fields})}>Preview selected metadata</button></article>)}
  {preview&&<div><p>Metadata preview expires {new Date(preview.expiresAt).toLocaleString()}. This is a separate atomic operation from file restoration.</p><pre>{JSON.stringify(preview.differences,null,2)}</pre><button disabled={busy} onClick={()=>void run('metadata-apply',{operationId:preview.id})}>Review native confirmation & restore metadata</button></div>}
  <p role="status">{notice}</p>{history?.metadataOperations?.map(operation=><p key={operation.id}>Metadata operation {operation.id}: {operation.status}{operation.currentMatches===false?' · project changed after restore':''}</p>)}
 </section>;
}

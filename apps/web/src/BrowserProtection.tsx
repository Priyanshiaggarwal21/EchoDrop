/// <reference types="vite/client" />
import React, { useEffect, useRef, useState } from 'react';
import { browserWorkspace } from './browser-workspace.mjs';

export function BrowserProtection({refresh, empty, available}: {refresh:()=>void; empty:boolean; available:boolean}) {
  const [offline, setOffline] = useState('Preparing offline startup…');
  const [storage, setStorage] = useState('Browser storage may be evicted.');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const passphrase = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (navigator.storage?.persisted) navigator.storage.persisted().then(granted => {
      if (granted) setStorage('Persistent browser storage granted.');
    }).catch(() => setStorage('Browser storage permission could not be checked.'));
    if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) {
      setOffline('Offline startup requires a production build on HTTPS or localhost.');
      return;
    }
    const manifest = document.createElement('link');
    manifest.rel = 'manifest'; manifest.href = './workspace.webmanifest'; document.head.appendChild(manifest);
    let mounted = true;
    const report = (text:string) => { if (mounted) setOffline(text); };
    navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(registration => {
      const status = () => {
        if (registration.waiting) report('Offline update ready. Close all workspace tabs to apply it.');
        else if (registration.active?.state === 'activated') report('Ready for offline startup.');
      };
      const watch = () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'redundant') report(registration.active ? 'Update failed. Previous offline version retained.' : 'Offline installation failed. Reopen online to retry.');
          else status();
        });
      };
      registration.addEventListener('updatefound',watch); watch(); status();
      navigator.serviceWorker.ready.then(status);
    }).catch(() => report('Offline installation unavailable. Check site permissions and reopen online.'));
    return () => { mounted = false; manifest.remove(); };
  }, []);

  async function protect() {
    try {
      setStorage(await navigator.storage.persist() ? 'Persistent browser storage granted.' : 'Persistence denied. Browser storage may be evicted.');
    } catch { setStorage('Persistence unavailable. Browser storage may be evicted.'); }
  }

  async function backup(restore:boolean,stream=false) {
    const secret = passphrase.current?.value ?? '';
    setBusy(true); setNotice('');
    try {
      if (restore) {
        const selected = file.current?.files?.[0];
        if (!selected) throw Error('Choose an encrypted workspace backup.');
        await browserWorkspace.importBackup(selected,secret); refresh(); setNotice('Workspace restored.');
        if (file.current) file.current.value='';
      } else if(stream){
        const picker=(window as Window & {showSaveFilePicker?:(o:unknown)=>Promise<FileSystemFileHandle>}).showSaveFilePicker;
        if(!picker)throw Error('Streaming backup requires a supported file picker.');
        const handle=await picker({suggestedName:'EchoDrop-workspace.edbackup'});if((await handle.getFile()).size)throw Error('Choose a new empty backup file.');
        const writer=await handle.createWritable({mode:'exclusive'} as FileSystemCreateWritableOptions);try{if((await handle.getFile()).size)throw Error('Backup destination changed. Choose an empty file.');await browserWorkspace.exportBackup(secret,writer);await writer.close();}catch(e){await writer.abort().catch(()=>{});throw e;}setNotice('Encrypted workspace and verified file versions saved.');
      } else {
        const blob = await browserWorkspace.exportBackup(secret);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a'); link.href=url; link.download='EchoDrop-workspace.edbackup'; link.click();
        window.setTimeout(()=>URL.revokeObjectURL(url),60000);
        setNotice('Encrypted download requested. Keep the file and recovery passphrase separately.');
      }
      if (passphrase.current) passphrase.current.value='';
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Backup operation failed.'); }
    finally { setBusy(false); }
  }

  return <details><summary>Offline access and backups</summary>
    <p role="status">{offline}</p><p>{storage} Clearing site data removes local projects. Recovery requires an encrypted backup and its passphrase.</p>
    {typeof navigator.storage?.persist === 'function' && <button type="button" onClick={()=>void protect()}>Request persistent storage</button>}
    {'showSaveFilePicker' in window&&<button disabled={busy||!available} onClick={()=>void backup(false,true)}>Save streaming encrypted backup</button>}
    <fieldset disabled={busy || !available}><label>Recovery passphrase (12 characters minimum)<input ref={passphrase} type="password" autoComplete="off" maxLength={1024}/></label>
      <button type="button" onClick={()=>void backup(false)}>Export encrypted backup</button>
      <label>Backup file<input ref={file} type="file" accept=".edbackup" disabled={!empty}/></label>
      <button type="button" disabled={!empty} onClick={()=>void backup(true)}>Restore into empty workspace</button>
    </fieldset>
    {notice && <p role="status">{notice}</p>}
  </details>;
}

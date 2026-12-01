import React,{useState} from 'react';
import {BrowserEnrollment} from './BrowserEnrollment';
import {NearbyNetwork} from './NearbyNetwork';
export function JoinLiveProject(){
 const [address,setAddress]=useState(''),[error,setError]=useState('');
 function open(){
  try{
   const url=new URL(address);
   if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/join'||url.search||url.hash)throw Error("Enter the host's HTTPS /join address without an invitation secret.");
   if(window.echoDesktop)void window.echoDesktop.openLiveJoin(url.href).catch(e=>setError(e.message));
   else window.open(url.href,'_blank','noopener,noreferrer');
   setError('');
  }catch(e){setError((e as Error).message);}
 }
 return <details><summary>View a teammate's live app</summary><label>Project enrollment address<input type="url" value={address} onChange={e=>setAddress(e.target.value)} placeholder="https://host.example.com:8443/join"/></label><button onClick={open}>Open secure project join</button>{error&&<p role="alert">{error}</p>}</details>;
}
export function DevShare({projectId}:{projectId:string}){
 const [enrollmentRevision,setEnrollmentRevision]=useState(0);
 const [url,setUrl]=useState('localhost:5173'),[directOrigin,setDirectOrigin]=useState(''),[relayOrigin,setRelayOrigin]=useState(''),[port,setPort]=useState('8444'),[tunnelId,setTunnelId]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 async function act(action:string){
  setBusy(true);
  try{
   const value=await window.echoDesktop!.remoteCollaboration.run(projectId,'browser-dev-'+action,action==='configure'?{directOrigin,relayOrigin,port,tunnelId}:{url}) as {running:boolean;configured?:boolean;configurationError?:string;join?:string;origin?:string;relayError?:string;failures?:string[];connector?:{running:boolean;publicVerified:boolean}};
   if(action==='start'||action==='stop')setEnrollmentRevision(n=>n+1);
   setNotice(action==='configure'?'Deployment saved securely. Reload existing enrollment pages once after this setup change, then reconnect with the saved identity. Enter your development URL and Share Live.':value.running?'Sharing with enrolled project members'+(value.join?' through '+value.join:'')+'. '+(value.connector?'Relay process '+(value.connector.running?'running; each viewer verifies reachability.':'unavailable. '):'')+(value.relayError||'')+' '+(value.failures||[]).join(' '):(value.relayError||value.configurationError||'Sharing stopped.'));
  }catch(e){setNotice((e as Error).message);}finally{setBusy(false);}
 }
 if(!window.echoDesktop)return <p>Desktop required to host Live Dev Preview. Browser members can open an authorized shared app.</p>;
 return <><JoinLiveProject/><details><summary>Live Dev Preview</summary><fieldset disabled={busy}>
 <label>Running development URL<input value={url} onChange={e=>setUrl(e.target.value)}/></label>
 <button onClick={()=>void act('start')}>Share Live</button><button onClick={()=>void act('stop')}>Stop Sharing</button><button onClick={()=>void act('status')}>Check live session</button>
 <p>Already enrolled project members discover this share automatically. Each viewer tries the trusted direct route first, then the configured relay. No repeat member approval is needed.</p>
 <NearbyNetwork key={projectId} projectId={projectId} revision={enrollmentRevision}/>
 <details><summary>One-time trusted deployment setup</summary>
 <p>Configure enrollment HTTPS and a certificate covering separate preview hostnames first. Saved settings are OS-encrypted. Leave an unavailable route blank; remote access requires a production named tunnel.</p>
 <label>Direct isolated HTTPS origin<input value={directOrigin} placeholder="https://preview.lan:8444" onChange={e=>setDirectOrigin(e.target.value)}/></label>
 <label>Production relay HTTPS origin<input value={relayOrigin} placeholder="https://preview.example.com" onChange={e=>setRelayOrigin(e.target.value)}/></label>
 <label>Loopback connector port<input value={port} onChange={e=>setPort(e.target.value)}/></label>
 <label>Existing named tunnel UUID<input value={tunnelId} onChange={e=>setTunnelId(e.target.value)}/></label>
 <button onClick={()=>void act('configure')}>Save deployment</button>
 </details>
 <p>Across different Wi-Fi networks or mobile data, a configured named relay and reachable enrollment hostname are required. Keep the enrollment tab open for automatic route recovery. Switching routes reloads the app; unsaved in-page state may be lost. Browser background throttling may delay recovery.</p>
 </fieldset><p role="status">{notice}</p><BrowserEnrollment refreshRevision={enrollmentRevision} key={projectId} projectId={projectId} bridge={window.echoDesktop.remoteCollaboration}/></details></>;
}

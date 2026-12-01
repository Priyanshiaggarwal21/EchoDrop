import React,{useEffect,useState} from 'react';
type Status={wifiRunning:boolean;ssid?:string;passphrase?:string;interfaces:{name:string;address:string;netmask:string}[];dns?:{address:string;names:string[]}|null;capability?:{apiAvailable:boolean;error?:string};message?:string};
export function NearbyNetwork({projectId,revision=0}:{projectId:string;revision?:number}){
 const [state,setState]=useState<Status>(),[address,setAddress]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 async function run(action:string){
  setBusy(true);
  try{
   const result=await window.echoDesktop!.remoteCollaboration.run(projectId,'browser-dev-nearby-'+action,{address}) as Status;
   setState(result);if(result.passphrase)setPassword(result.passphrase);if(!result.wifiRunning)setPassword('');
   setNotice(result.message||result.capability?.error||(action==='probe'&&result.capability?.apiAvailable?'Windows Wi-Fi Direct API is available. Radio readiness is checked when starting.':action==='start'?'Private nearby Wi-Fi started. Refresh addresses, then select its local interface.':action==='stop'?'Nearby network stopped; saved LAN configuration retained.':''));
  }catch(error){setNotice((error as Error).message);}finally{setBusy(false);}
 }
 useEffect(()=>{if(revision>0)void run('status');},[revision]);
 return <details><summary>Nearby / offline network</summary><fieldset disabled={busy}>
  <p>Use an existing hotspot or create private Wi-Fi Direct Wi-Fi. Joining the network does not grant project access. Saved HTTPS names and browser enrollment remain in use.</p>
  <button onClick={()=>void run('probe')}>Check Wi-Fi support</button>
  <button onClick={()=>void run('start')}>Start private nearby Wi-Fi</button>
  <button onClick={()=>void run('status')}>Refresh network addresses</button>
  <button onClick={()=>void run('stop')}>Stop nearby network</button>
  {state?.wifiRunning&&<p>Network: <strong>{state.ssid}</strong>{password&&<> · Password: <code>{password}</code></>}</p>}
  <label>Local hotspot or Wi-Fi interface<select value={address} onChange={event=>setAddress(event.target.value)}><option value="">Select an interface</option>{state?.interfaces.map(entry=><option key={entry.address} value={entry.address}>{entry.name} — {entry.address}</option>)}</select></label>
  <button disabled={!address} onClick={()=>void run('use')}>Use this interface for offline HTTPS</button>
  {state?.dns&&<p>Device Wi-Fi DNS: <strong>{state.dns.address}</strong>. Open the existing enrollment address, then Share Live. DNS must reach this local resolver even without internet; Android Private DNS or browser Secure DNS may prevent that.</p>}
  <p>This network shares the local app, not internet access. Windows radio/driver support and firewall rules still apply. Stop Sharing also stops the nearby network created for this project.</p>
 </fieldset><p role="status">{notice}</p></details>;
}

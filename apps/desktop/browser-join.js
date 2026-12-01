'use strict';
const $=id=>document.getElementById(id);let keys,publicKey,fingerprint,stream,timer,stopping=false,busy=false;
$('origin').textContent='Secure host: '+location.origin;
const notice=text=>{$('result').textContent=text;};
const base64url=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const identityStore=import('/browser-identity.mjs').then(module=>module.createBrowserIdentity());
async function identity(){try{keys=await(await identityStore).get($('remember').checked);}catch(error){$('replace-key').hidden=false;throw error;}publicKey=await crypto.subtle.exportKey('jwk',keys.publicKey);fingerprint=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await crypto.subtle.exportKey('spki',keys.publicKey)))].map(x=>x.toString(16).padStart(2,'0')).join('');$('fingerprint').textContent='Compare this complete device fingerprint:\n'+fingerprint;}
function invitation(text){text=text.trim();if(!text)throw Error('Scan the invitation QR first. If you already sent a request, use Refresh / recover request.');if(/^[-_A-Za-z0-9]{43}$/.test(text))return text;const url=new URL(text);if(url.origin!==location.origin||url.pathname!=='/join'||url.search)throw Error('Invitation belongs to another host. Open its normally trusted HTTPS page first.');const token=new URLSearchParams(url.hash.slice(1)).get('invite');if(!/^[-_A-Za-z0-9]{43}$/.test(token||''))throw Error('Invalid invitation code.');return token;}
if(location.hash){try{$('invite').value=invitation(location.href);}catch(e){notice(e.message);}history.replaceState(null,'','/join');}
async function post(path,body){const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(path==='/prove'?30*60*1000:10000)});const result=await response.json();if(!response.ok)throw Error(result.error);return result;}
async function signed(action,payload={}){await identity();const body={operation:action,publicKey,payload};const challenge=await post('/challenge',body);const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body))))].map(x=>x.toString(16).padStart(2,'0')).join('');if(challenge.message!==JSON.stringify(['EchoDrop browser enrollment v1',location.origin,challenge.id,digest]))throw Error('Invalid host challenge.');const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys.privateKey,new TextEncoder().encode(challenge.message));return post('/prove',{id:challenge.id,signature:base64url(signature)});}
let projectId,principalId,paused=false,waitingRequest=null;
async function operation(action){
 if(action==='complete'&&!$('verified').checked)throw Error('Compare the full device fingerprint with the host before confirming.');
 // Recover before claiming: a previous POST may already have consumed the invitation.
 let result=await signed('resume');
 if(action==='claim'&&['new','expired'].includes(result.status)){
  const name=$('name').value.trim();
  if(!name||name.length>80||/[\x00-\x1f]/.test(name))throw Error('Enter a device name (1-80 characters).');
  result=await signed('claim',{invitation:invitation($('invite').value),name});
  $('invite').value='';$('verified').checked=false;
 }else if(action==='decline'||(result.status==='approved'&&result.requestId===waitingRequest&&result.fingerprint===fingerprint&&$('verified').checked)){
  if(action==='decline')await signed('decline');
  else await signed('complete',{requestId:waitingRequest});
  result=await signed('resume');
 }
 if(result.fingerprint!==fingerprint)throw Error('Host returned a different identity.');
 const nextRequest=['pending','approved'].includes(result.status)?result.requestId:null;
 if(nextRequest!==waitingRequest)$('verified').checked=false;
 waitingRequest=nextRequest;
 $('verified').disabled=!waitingRequest;
 projectId=result.projectId;
 $('project').textContent=projectId?'Project: '+(result.projectName||projectId):'';
 const guidance={new:'Scan an invitation and request host approval.',expired:'Access expired. A new invitation and host approval are required.',revoked:'Access is revoked. Contact the project administrator.',denied:'The host denied this request.',pending:'Compare your fingerprint with the host.',approved:'Compare the fingerprint and confirm pairing.'};
 notice('Host reports: '+result.status+' � '+(guidance[result.status]||result.projectName||''));
 $('sharing').hidden=result.status!=='accepted';
 $('claim').disabled=!['new','expired'].includes(result.status);
 $('complete').disabled=!['approved','pending'].includes(result.status);
 if(result.status==='accepted'){try{await refreshFiles();}catch{$('progress').textContent='File access could not be refreshed.';}}
}
setInterval(()=>{if(waitingRequest&&!busy&&!document.hidden)void work(()=>operation('status'));},3000);
async function work(fn){if(busy)return;busy=true;try{if(!isSecureContext||location.protocol!=='https:')throw Error('Trusted HTTPS is required.');await fn();}catch(e){if(stream)stop();if(!$('sharing').hidden)$('progress').textContent='Interrupted or denied. Refresh access and files to recover acknowledged progress.';notice(e.message);}finally{busy=false;}}
$('identity').onclick=()=>work(async()=>{await identity();notice($('remember').checked?'Identity saved securely on this browser. Use Refresh to check enrollment.':'Identity available for this page session only. Closing it requires a new approval.');});for(const action of ['claim','status','complete','decline','reconnect'])$(action).onclick=()=>work(()=>operation(action));
$('remember').onchange=()=>work(async()=>{await identity();notice($('remember').checked?'This non-exportable identity is remembered. Host expiry and revocation still apply.':'Saved identity removed; this page keeps the active identity only until it closes.');});
$('sign-out').onclick=()=>work(async()=>{stopChirp();stop();paused=true;const result=await signed('sign-out');if(result.status!=='revoked'||result.fingerprint!==fingerprint)throw Error('Host sign-out was not confirmed.');$('sharing').hidden=true;try{await(await identityStore).forget();}catch{throw Error('Host access revoked, but saved identity cleanup failed. Clear this site’s data before reuse.');}keys=publicKey=fingerprint=undefined;projectId=principalId=undefined;$('fingerprint').textContent='';$('files').replaceChildren();$('file').value='';notice('Signed out. Host access revoked and saved identity removed. Rejoining requires a new invitation and approval.');});
function stop(){stopping=true;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());stream=null;$('video').srcObject=null;$('video').hidden=true;$('camera').disabled=false;$('stop').disabled=true;}
function decoded(text){$('invite').value=invitation(text);stop();notice('Invitation decoded locally. Review the host, then request approval.');}
const canvas=document.createElement('canvas'),context=canvas.getContext('2d',{willReadFrequently:true});
function scan(image,width,height){if(!width||!height)return;const scale=Math.min(1,1200/Math.max(width,height));canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);context.drawImage(image,0,0,canvas.width,canvas.height);return jsQR(context.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height)?.data;}
$('camera').onclick=()=>work(async()=>{stop();if(!navigator.mediaDevices||typeof navigator.mediaDevices.getUserMedia!=='function')throw Error('Live camera is unavailable in this browser. Use a QR image or manual invitation.');stopping=false;notice('Requesting camera permission…');stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});if(stopping){stop();return;}$('video').hidden=false;$('video').srcObject=stream;await $('video').play();$('camera').disabled=true;$('stop').disabled=false;const expires=Date.now()+30000;const tick=()=>{if(stopping)return;if(Date.now()>expires){stop();notice('Camera timed out. Use manual entry or try again.');return;}try{const value=scan($('video'),$('video').videoWidth,$('video').videoHeight);if(value){decoded(value);return;}}catch(e){stop();notice(e.message);return;}timer=setTimeout(tick,150);};tick();});$('stop').onclick=()=>{stop();notice('Camera stopped.');};window.addEventListener('pagehide',stop);
$('image').onchange=()=>work(async()=>{const file=$('image').files[0];$('image').value='';if(!file)return;if(file.size>8*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choose a PNG, JPEG or WebP below 8 MiB.');const bitmap=await createImageBitmap(file);try{if(bitmap.width*bitmap.height>16000000)throw Error('Image dimensions too large.');const value=scan(bitmap,bitmap.width,bitmap.height);if(!value)throw Error('No QR code found.');decoded(value);}finally{bitmap.close();}});
// The same secure content protocol and upload orchestration used by Electron.
const content=command=>signed('content',{...command,version:1,projectId});
const progress=value=>{$('progress').textContent=`${value.phase}: ${value.name} · ${value.retained} / ${value.size} bytes`;};
const encode=bytes=>{let text='';const data=new Uint8Array(bytes);for(let i=0;i<data.length;i+=8192)text+=String.fromCharCode(...data.subarray(i,i+8192));return btoa(text);};
async function cache(action,id,index,value){const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('echodrop-project-downloads-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('chunks');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{return await new Promise((resolve,reject)=>{const tx=db.transaction('chunks',action==='get'?'readonly':'readwrite'),store=tx.objectStore('chunks'),key=[fingerprint,projectId,id,index];let result;const r=action==='get'?store.get(key):action==='put'?store.put(value,key):store.delete(key);r.onsuccess=()=>{result=r.result;};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Browser storage transaction failed.'));});}finally{db.close();}}
async function sendFile(record){const file=$('file').files[0];if(!file)throw Error('Select the original file before sending or resuming.');paused=false;const {uploadContent}=await import('/apps/web/src/project-transfer-flow.mjs');await uploadContent({file,id:record?.id??crypto.randomUUID(),recipientId:record?.recipientId??$('recipient').value,expected:record,operate:(command,bytes)=>content(bytes?{...command,data:encode(bytes)}:command),confirm:result=>Promise.resolve(window.confirm('Secret-Safe review: '+JSON.stringify(result)+' Share this file?')),progress,stopped:()=>paused});await refreshFiles();}
async function receiveFile(record){paused=false;record=await content({action:'content-status',id:record.id});if(record.state!=='completed'||record.recipientId!==principalId)throw Error('Incoming file unavailable.');if(record.size>256*1024*1024)throw Error('This browser download supports up to 256 MiB. Use desktop for larger files.');const chunks=[],count=Math.ceil(record.size/1048576);let retained=0;
 for(let index=0;index<count;index++){if(paused){progress({phase:'Paused; retained in this browser',name:record.name,retained,size:record.size});return;}let chunk=await cache('get',record.id,index);if(!chunk){const response=await content({action:'content-read',id:record.id,index});const bytes=Uint8Array.from(atob(response.data),c=>c.charCodeAt(0));const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');if(response.id!==record.id||response.index!==index||digest!==response.sha256||bytes.length!==Math.min(1048576,record.size-index*1048576))throw Error('Chunk integrity failed.');chunk=new Blob([bytes]);await cache('put',record.id,index,chunk);}chunks.push(chunk);retained+=chunk.size;progress({phase:'Receiving',name:record.name,retained,size:record.size});}
 const file=new File(chunks,record.name);progress({phase:'Verifying SHA-256',name:record.name,retained,size:record.size});if(file.size!==record.size||await sha256File(file)!==record.sha256)throw Error('Final SHA-256 failed. Discard retained download and retry.');await content({action:'content-receipt',id:record.id,delivery:'Delivered',sha256:record.sha256});
 const link=document.createElement('a'),url=URL.createObjectURL(file);link.href=url;link.download=record.id+'-'+record.name;link.textContent='Save verified '+record.name;$('files').prepend(link);link.click();setTimeout(()=>{URL.revokeObjectURL(url);link.remove();},60000);progress({phase:'SHA-256 verified; browser download requested',name:record.name,retained,size:record.size});}
async function refreshFiles(){
 await refreshLive();
 const info=await content({action:'content-info'}),records=await content({action:'content-list'});principalId=info.principalId;$('recipient').replaceChildren(...info.recipients.map(p=>{const o=document.createElement('option');o.value=p.id;o.textContent=p.displayName;return o;}));$('send').disabled=info.role==='guest'||!info.recipients.length;$('files').replaceChildren();for(const record of records){const row=document.createElement('article'),text=document.createElement('p');text.textContent=`${record.name} · ${record.state} · ${record.retainedBytes}/${record.size} bytes · ${record.id}`;row.append(text);const button=(label,fn)=>{const b=document.createElement('button');b.textContent=label;b.onclick=()=>work(fn);row.append(b);};if(record.senderId===principalId&&record.state==='uploading')button('Resume with selected original file',()=>sendFile(record));if(record.recipientId===principalId&&record.state==='completed')button('Accept / resume verified download',()=>receiveFile(record));if(record.status==='active'&&record.senderId===principalId)button('Cancel upload / withdraw',async()=>{await content({action:'content-cancel',id:record.id});await refreshFiles();});if(record.recipientId===principalId){if(record.status==='active')button('Reject incoming file',async()=>{await content({action:'content-reject',id:record.id});await refreshFiles();});button('Discard retained download',async()=>{for(let i=0;i<Math.ceil(record.size/1048576);i++)await cache('delete',record.id,i);notice('Retained download discarded.');});} $('files').append(row);}}
$('send').onclick=()=>work(()=>sendFile());$('pause').onclick=()=>{paused=true;};$('refresh-files').onclick=()=>work(refreshFiles);

let chirpController;
function stopChirp(){chirpController?.abort();chirpController=undefined;}
$('chirp-stop').onclick=()=>{stopChirp();notice('Audio stopped. QR/manual remain available.');};
addEventListener('pagehide',stopChirp);
$('chirp-play').onclick=()=>work(async()=>{
 if(!$('chirp-consent').checked)throw Error('Explicit playback consent is required.');
 const mode=$('chirp-mode').value,gain=Number($('chirp-gain').value);$('chirp-consent').checked=false;
 stopChirp();const controller=new AbortController();chirpController=controller;
 const {encodeInvitation}=await import('/https-chirp.mjs');const payload=await encodeInvitation(location.origin,invitation($('invite').value));
 await EchoDropOnboarding.transmit(payload,notice,controller.signal,()=>{},{consent:true,mode,gain});
});
$('chirp-listen').onclick=()=>work(async()=>{
 stopChirp();const controller=new AbortController();chirpController=controller;
 const {decodeInvitation}=await import('/https-chirp.mjs');
 await EchoDropOnboarding.listen(payload=>{if(controller.signal.aborted)return;decodeInvitation(location.origin,payload).then(token=>{if(controller.signal.aborted)return;$('invite').value=token;notice('Audio invitation decoded. Review the host and request approval; expiry and replay are checked by the host.');}).catch(e=>notice(e.message));},notice,controller.signal);
});

async function refreshLive(){const live=await signed('live-status').catch(()=>null);$('open-live').hidden=live?.running!==true;}
let livePolling=false;const livePoll=setInterval(async()=>{if(livePolling||busy||document.hidden||$('sharing').hidden)return;livePolling=true;try{await refreshLive();}finally{livePolling=false;}},15000);
addEventListener('pagehide',()=>clearInterval(livePoll));
addEventListener('online',()=>{if(!busy&&!$('sharing').hidden)void refreshLive();});
let liveRecoveryTask,liveRecoveryTimer;
function stopLiveRecovery(){clearInterval(liveRecoveryTimer);liveRecoveryTask?.stop();liveRecoveryTask=undefined;}
addEventListener('pagehide',stopLiveRecovery);
addEventListener('online',()=>void liveRecoveryTask?.check());
$('open-live').onclick=()=>{const tab=window.open('about:blank','_blank');if(!tab){notice('Allow this user-initiated preview tab.');return;}tab.opener=null;return work(async()=>{try{
 const {openLiveRoute,liveRecovery}=await import('/browser-live.mjs');
 const current=await openLiveRoute(signed);tab.location.replace(current.url);
 stopLiveRecovery();
 liveRecoveryTask=liveRecovery({signed,current,onError:error=>notice('Reconnecting live preview. '+error.message),navigate:url=>{tab.postMessage({type:'echo-live-route',sessionId:current.sessionId,url},current.origin);current.origin=new URL(url).origin;},end:message=>{tab.postMessage({type:'echo-live-end',sessionId:current.sessionId},current.origin);stopLiveRecovery();notice(message);}});
 liveRecoveryTimer=setInterval(()=>{if(tab.closed)stopLiveRecovery();else void liveRecoveryTask?.check();},5000);
}catch(e){tab.close();throw e;}});};

// Restore an existing persistent identity without creating a key on first visit.
(async()=>{if(await (await identityStore).hasSaved())await work(()=>operation('status'));})().catch(()=>notice('Saved identity unavailable. Restore storage access or request verified enrollment with a replacement key.'));

$('replace-key').onclick=()=>work(async()=>{
 if(!window.confirm('Replace the unavailable signing key in this browser? Ask the host to revoke the old identity. A new invitation and fingerprint approval are required.'))return;
 await(await identityStore).forget();
 keys=publicKey=fingerprint=undefined;
 $('sharing').hidden=true;$('verified').checked=false;
 await operation('status');
 $('replace-key').hidden=true;
});

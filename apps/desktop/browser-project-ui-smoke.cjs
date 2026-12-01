// Real Chromium UI test with isolated profile and explicitly pinned test certificate.
// Never loads the user's project registry or changes OS/browser certificate trust.
const {app,BrowserWindow,safeStorage,session}=require('electron');
const fs=require('node:fs/promises'),sync=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {randomUUID,createHash,X509Certificate}=require('node:crypto');const assert=require('node:assert/strict');
const root=sync.mkdtempSync(path.join(os.tmpdir(),'echodrop-browser-ui-'));app.setPath('userData',path.join(root,'profile'));
let server,window;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function run(){
 await app.whenReady();
 const [{createTestCredentials},{createCollaborationStore},{createSecureContentStore},{createBrowserEnrollment},{createEnrollmentHTTPS},{osIdentityProtection},{guardianSourceRevision}]=await Promise.all([import('./test-credentials.mjs'),import('./collaboration-store.mjs'),import('./secure-content-store.mjs'),import('./browser-enrollment.mjs'),import('./browser-enrollment-https.mjs'),import('./participant-identity.mjs'),import('./guardian-authority.mjs')]);
 const {certificate,key}=await createTestCredentials('127.0.0.1',[{type:7,ip:'127.0.0.1'}]);const reserved=net.createServer();await new Promise(r=>reserved.listen(0,'127.0.0.1',r));const port=reserved.address().port;await new Promise(r=>reserved.close(r));const origin='https://127.0.0.1:'+port,projectId=randomUUID();
 const protection=osIdentityProtection(safeStorage),store=createCollaborationStore(path.join(root,'collaboration.json'),async()=>({projects:[{id:projectId,name:'Browser UI project'}]}),undefined,protection);await store.snapshot(projectId);const content=createSecureContentStore(path.join(root,'content'),store);
 const enrollment=createBrowserEnrollment(path.join(root,'enrollment.json'),{protection,origin:()=>origin,projectLabel:async()=> 'Browser UI project',authorize:id=>store.withGuardianAuthority(null,id,undefined,async a=>{assert(a.canPlan);return guardianSourceRevision(a);}),membership:(id,d,a)=>store.browserMembership(id,d,a),content:content.handle});server=createEnrollmentHTTPS({origin,certificate,key},enrollment);await server.start();
 const ses=session.fromPartition('persist:browser-ui-test');ses.setCertificateVerifyProc((request,callback)=>{const match=request.hostname==='127.0.0.1'&&new X509Certificate(request.certificate.data).fingerprint256===new X509Certificate(certificate).fingerprint256;callback(match?0:-3);});
 window=new BrowserWindow({show:false,width:1000,height:1200,webPreferences:{session:ses,nodeIntegration:false,contextIsolation:true,sandbox:true}});
 const errors=[];window.webContents.on('console-message',event=>{if(event.level==='error')errors.push(event.message);});
 const js=code=>window.webContents.executeJavaScript(code,true);
 async function idle(){for(let i=0;i<300;i++){if(await js('typeof busy!=="undefined"&&!busy'))return;await sleep(50);}throw Error('UI busy timeout');}
 async function click(id){await js(`document.getElementById(${JSON.stringify(id)}).click()`);await idle();}
 async function buttons(text){await js(`[...document.querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(text)}).click()`);await idle();}
 const invite=await enrollment.local(projectId,'invite');await window.loadURL(invite.url);await js("document.getElementById('name').value='Chromium test browser'");await click('claim');let pending=(await enrollment.local(projectId,'list'))[0];assert.equal(pending.status,'pending');assert((await js("document.getElementById('result').textContent")).includes('Browser UI project'));
 await enrollment.local(projectId,'approve',{fingerprint:pending.fingerprint,verifiedFingerprint:pending.fingerprint});await js("document.getElementById('verified').checked=true");await click('complete');assert.equal(await js("document.getElementById('sharing').hidden"),false);
 const setFile="const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(1048576+137).fill(65)],'duplicate.txt',{type:'text/plain'}));document.getElementById('file').files=dt.files;void 0;";
 await js(`{${setFile}}`);
 await js("window.originalFetch=window.fetch;window.fetch=async(...args)=>{const r=await originalFetch(...args);if(args[0]==='/prove'){const v=await r.clone().json();if(v.state==='uploading'&&v.retainedBytes===1048576)document.getElementById('pause').click();}return r;};void 0;");
 await click('send');assert((await js("document.getElementById('progress').textContent")).includes('Paused'));
 const local=q=>content.handle(null,{version:1,projectId,...q});let records=await local({action:'content-list'});assert.equal(records[0].retainedBytes,1048576);
 await window.loadURL(origin+'/join');await click('reconnect');await js(`{${setFile}}`);await buttons('Resume with selected original file');records=await local({action:'content-list'});assert.equal(records[0].state,'completed');
 const browserId=records[0].senderId,bytes=Buffer.alloc(1048576+137,65),hash=createHash('sha256').update(bytes).digest('hex'),downloadId=randomUUID();assert.equal(records[0].sha256,hash);
 await local({action:'content-create',id:downloadId,name:'duplicate.txt',size:bytes.length,sha256:hash,recipientId:browserId});for(const index of [0,1])await local({action:'content-chunk',id:downloadId,index,data:bytes.subarray(index*1048576,(index+1)*1048576).toString('base64')});await local({action:'content-complete',id:downloadId});await click('refresh-files');
 await js("window.originalFetch=window.fetch;window.fetch=async(...args)=>{const r=await originalFetch(...args);if(args[0]==='/prove'){const v=await r.clone().json();if(v.index===0&&v.data)document.getElementById('pause').click();}return r;};void 0;");await buttons('Accept / resume verified download');assert((await js("document.getElementById('progress').textContent")).includes('Paused'));
 await window.loadURL(origin+'/join');await click('reconnect');const saved=path.join(root,downloadId+'-duplicate.txt');let downloaded;
 const finished=new Promise((resolve,reject)=>{ses.once('will-download',(_event,item)=>{downloaded=item.getFilename();item.setSavePath(saved);item.once('done',(_e,state)=>state==='completed'?resolve():reject(Error(state)));});});
 await buttons('Accept / resume verified download');await Promise.race([finished,sleep(10000).then(()=>{throw Error('Download timeout');})]);assert.equal(downloaded,downloadId+'-duplicate.txt');assert.equal(createHash('sha256').update(await fs.readFile(saved)).digest('hex'),hash);
 assert((await js("document.getElementById('progress').textContent")).includes('SHA-256 verified'));
 await enrollment.local(projectId,'revoke',{fingerprint:pending.fingerprint});await click('refresh-files');assert((await js("document.getElementById('result').textContent")).includes('denied'));
 assert.deepEqual(errors,[]);console.log('PASS real Chromium UI: manual invitation, project approval, upload pause/reload/resume, download retained-chunk reload/resume, SHA-256, unique filename, revocation. Native safeStorage used. Test certificate pinned only in isolated session.');
}
run().then(()=>finish(0)).catch(error=>{console.error(error);finish(1);});
async function finish(code){window?.destroy();await server?.stop();console.log('Isolated test profile retained at '+root);app.exit(code);}

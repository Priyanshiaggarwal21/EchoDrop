// Real Chromium QR image decoding under isolated pinned HTTPS; no hardware camera assertion.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict');
const {X509Certificate,randomBytes}=require('node:crypto');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'echodrop-qr-ui-'));app.setPath('userData',root);let win,server;
async function run(){
 await app.whenReady();const {createTestCredentials}=await import('./test-credentials.mjs'),{createEnrollmentHTTPS}=await import('./browser-enrollment-https.mjs');
 const {certificate,key}=await createTestCredentials('127.0.0.1',[{type:7,ip:'127.0.0.1'}]);const reserved=net.createServer();await new Promise(r=>reserved.listen(0,'127.0.0.1',r));const port=reserved.address().port;await new Promise(r=>reserved.close(r));
 const origin='https://127.0.0.1:'+port,token=randomBytes(32).toString('base64url'),url=origin+'/join#invite='+token;
 // Scanning never needs enrollment authority. Any accidental enrollment request is denied.
 server=createEnrollmentHTTPS({origin,certificate,key},{challenge:async()=>{throw Error('No enrollment consent given');},prove:async()=>{throw Error('No enrollment consent given');}});await server.start();
 const ses=session.fromPartition('qr-image-test');ses.setCertificateVerifyProc((r,cb)=>cb(r.hostname==='127.0.0.1'&&new X509Certificate(r.certificate.data).fingerprint256===new X509Certificate(certificate).fingerprint256?0:-3));
 win=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});await win.loadURL(origin+'/join');
 const qr=require('qrcode-generator')(0,'M');qr.addData(url);qr.make();const size=qr.getModuleCount(),matrix=Array.from({length:size},(_,y)=>Array.from({length:size},(_,x)=>qr.isDark(y,x)));
 await win.webContents.executeJavaScript(`(async()=>{const rows=${JSON.stringify(matrix)},c=document.createElement('canvas');c.width=c.height=(rows.length+8)*6;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='black';rows.forEach((r,y)=>r.forEach((dark,x)=>{if(dark)ctx.fillRect((x+4)*6,(y+4)*6,6,6);}));const blob=await new Promise(r=>c.toBlob(r));const dt=new DataTransfer();dt.items.add(new File([blob],'invitation.png',{type:'image/png'}));document.getElementById('image').files=dt.files;document.getElementById('image').dispatchEvent(new Event('change'));})()`,true);
 for(let i=0;i<200;i++){if(await win.webContents.executeJavaScript("document.getElementById('invite').value!==''"))break;await new Promise(r=>setTimeout(r,25));}
 assert.equal(await win.webContents.executeJavaScript("document.getElementById('invite').value"),token);
 assert.equal(await win.webContents.executeJavaScript("document.getElementById('sharing').hidden"),true);
 assert((await win.webContents.executeJavaScript("document.getElementById('result').textContent")).includes('decoded locally'));
 console.log('PASS real Chromium QR PNG decoding and manual field population; no implicit enrollment, no camera claim.');
}
async function finish(code){win?.destroy();await server?.stop();console.log('Retained profile: '+root);app.exit(code);}run().then(()=>finish(0)).catch(e=>{console.error(e);finish(1);});

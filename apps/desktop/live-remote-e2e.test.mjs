import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import https from 'node:https';
import net from 'node:net';
import {once} from 'node:events';
import {randomUUID,createHash,X509Certificate} from 'node:crypto';
import {startFixture} from './live-vite-fixture.mjs';
import {createTestCredentials} from './test-credentials.mjs';
import {startLiveShare} from './live-share.mjs';
import {createBrowserEnrollment} from './browser-enrollment.mjs';
import {createEnrollmentHTTPS} from './browser-enrollment-https.mjs';
import {launch,until} from '../web/src/chrome-test-helper.mjs';
async function port(){const s=net.createServer().listen(0,'127.0.0.1');await once(s,'listening');const value=s.address().port;await new Promise(r=>s.close(r));return value;}

test('Chromium signed enrollment: direct loss, TLS relay fallback, HMR reconnect, direct recovery and Stop Sharing',{timeout:90000},async t=>{
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'echo-remote-e2e-')));
 await fs.mkdir(path.join(root,'public'));
 await fs.writeFile(path.join(root,'index.html'),'<p id="value">Remote fixture</p><script type="module">import.meta.hot.on("remote-update",data=>document.querySelector("#value").textContent=data);</script>');
 const {vite,url}=await startFixture({root,configFile:false,logLevel:'error'});
 const {certificate,key}=await createTestCredentials('localhost',[{type:2,value:'localhost'},{type:7,ip:'127.0.0.1'}]);
 const enrollmentOrigin='https://127.0.0.1:'+await port(),directOrigin='https://localhost:'+await port(),relayPort=await port(),edgePort=await port(),relayOrigin='https://localhost:'+edgePort;
 const projectId=randomUUID(),members=new Set(),configuration={origin:enrollmentOrigin,certificate,key};
 let share,server,browser;const sockets=new Set(),websockets=new Set();let requests=0,upgrades=0;
 // A real TLS-terminating edge with separately verified TLS to the loopback
 // gateway. This exercises the provider contract, not the provider's WAN.
 const upstream=req=>({hostname:'127.0.0.1',port:relayPort,servername:'localhost',ca:certificate,method:req.method,path:req.url,headers:req.headers,agent:false});
 const edge=https.createServer({cert:certificate,key},(req,res)=>{requests++;const r=https.request(upstream(req),response=>{res.writeHead(response.statusCode,response.headers);response.pipe(res);});r.on('error',()=>{res.writeHead(502);res.end();});req.pipe(r);});
 edge.on('connection',s=>{sockets.add(s);s.once('close',()=>sockets.delete(s));});
 edge.on('upgrade',(req,client,head)=>{const r=https.request(upstream(req));r.on('error',()=>client.destroy());r.on('response',res=>{res.resume();client.destroy();});r.on('upgrade',(res,socket,rest)=>{upgrades++;websockets.add(client);client.once('close',()=>{websockets.delete(client);socket.destroy();});socket.on('error',()=>client.destroy());client.on('error',()=>socket.destroy());socket.once('close',()=>client.destroy());client.write('HTTP/1.1 101 Switching Protocols\r\n'+Object.entries(res.headers).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n');if(head.length)socket.write(head);if(rest.length)client.write(rest);client.pipe(socket).pipe(client);});r.end();});
 t.after(async()=>{await browser?.close();await share?.stop();await server?.stop();for(const s of sockets)s.destroy();await new Promise(r=>edge.close(r));await vite.close();});
 edge.listen(edgePort,'127.0.0.1');await once(edge,'listening');
 share=await startLiveShare({url,root,projectId,configuration,enrollmentOrigin,deployment:{directOrigin,relayOrigin,relayPort},authorize:async actor=>{if(!members.has(actor))throw Error('Revoked');}});
 const seals=new Map(),enrollment=createBrowserEnrollment(path.join(root,'devices.json'),{protection:{seal(s){const id=randomUUID();seals.set(id,s);return id;},open:id=>seals.get(id)},origin:()=>enrollmentOrigin,authorize:async()=> 'a'.repeat(64),membership:async(_id,device,action)=>{if(action==='accept')members.add('browser:'+device.fingerprint);if(action==='revoke')members.delete('browser:'+device.fingerprint);},live:(_id,actor,action,selection)=>action==='live-status'?(share.status().running?share.discovery(actor):{running:false}):share.issue(actor,selection)});
 server=createEnrollmentHTTPS(configuration,enrollment,()=>[directOrigin,relayOrigin]);await server.start();
 const invitation=(await enrollment.local(projectId,'invite')).url;
 const pin=createHash('sha256').update(new X509Certificate(certificate).publicKey.export({type:'spki',format:'der'})).digest('base64');
 browser=await launch(path.join(root,'chrome'),invitation,['--ignore-certificate-errors-spki-list='+pin,'--disable-popup-blocking','--no-proxy-server']);
 await until(()=>browser.evaluate("typeof signed==='function'"));
 const device=await browser.evaluate("signed('claim',{invitation:document.getElementById('invite').value,name:'Automated remote viewer'})");
 await enrollment.local(projectId,'approve',{fingerprint:device.fingerprint,verifiedFingerprint:device.fingerprint});
 await browser.evaluate("signed('complete').then(()=>refreshLive())");
 await browser.evaluate("document.getElementById('open-live').click()");
 const target=await until(async()=> (await browser.command('Target.getTargets')).targetInfos.find(v=>v.type==='page'&&v.url.startsWith(directOrigin)));
 const attached=await browser.command('Target.attachToTarget',{targetId:target.targetId,flatten:true});
 const evaluate=async expression=>{const result=await browser.command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},attached.sessionId);if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value;};
 await until(()=>evaluate("document.body?.innerText.includes('Remote fixture')").catch(()=>false));
 await browser.command('Network.enable');await browser.command('Network.setBlockedURLs',{urls:[directOrigin+'/*']});
 await browser.evaluate('liveRecoveryTask.check()');
 await until(()=>evaluate(`location.origin===${JSON.stringify(relayOrigin)}&&document.body?.innerText.includes('Remote fixture')`).catch(()=>false));
 await until(()=>upgrades>0);assert.ok(requests>0);
 vite.ws.send({type:'custom',event:'remote-update',data:'Relay HMR works'});await until(()=>evaluate("document.body.innerText.includes('Relay HMR works')"));
 const before=upgrades;for(const socket of websockets)socket.destroy();
 await until(()=>upgrades>before);
 await until(async()=>{vite.ws.send({type:'custom',event:'remote-update',data:'HMR reconnected'});return evaluate("document.body.innerText.includes('HMR reconnected')");});
 await browser.command('Network.setBlockedURLs',{urls:[]});await browser.evaluate('liveRecoveryTask.check()');
 await until(()=>evaluate(`location.origin===${JSON.stringify(directOrigin)}&&document.body?.innerText.includes('Remote fixture')`).catch(()=>false));
 await share.stop();await browser.evaluate('liveRecoveryTask.check()');assert.equal(await browser.evaluate("document.getElementById('result').textContent"),'The live share ended.');

 await until(()=>evaluate("location.href==='about:blank'").catch(()=>false));
 assert.equal(members.size,1,'Route changes reused the approved identity.');
});

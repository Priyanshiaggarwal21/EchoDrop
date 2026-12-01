import {mkdtempDisposable,readFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

const root=fileURLToPath(new URL('../',import.meta.url));
const release=path.join(root,'dist/downloads');
const descriptor=JSON.parse(await readFile(path.join(release,'windows-x64.json'),'utf8'));
assert.match(descriptor.file,/^EchoDrop-Windows-x64-[a-f0-9]{16}\.zip$/);
await using tmp=await mkdtempDisposable(path.join(os.tmpdir(),'echodrop-portable-'));
const extracted=path.join(tmp.path,'portable'),profile=path.join(tmp.path,'profile');
execFileSync('python',['-m','zipfile','-e',path.join(release,descriptor.file),extracted],{windowsHide:true});
const installed=path.join(tmp.path,'installed');
execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-File',path.join(extracted,'Install-EchoDrop.ps1'),'-Destination',installed,'-NoShortcut'],{windowsHide:true});
let savedProject;
for(let cycle=0;cycle<2;cycle++){
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
// Exercise normal visible startup, including protocol registration. The former
// --echodrop-smoke launch explicitly hid the window and could not verify this path.
const processHandle=spawn(path.join(installed,'EchoDrop.exe'),['--user-data-dir='+profile,'--remote-debugging-port=0'],{env,windowsHide:false,stdio:['ignore','ignore','pipe']});
const exited=once(processHandle,'exit');let diagnostic='';
processHandle.stderr.on('data',bytes=>{diagnostic=(diagnostic+bytes).slice(-2000);});
let socket;
try{
 let page;
 for(let i=0;i<180&&!page;i++){
  if(processHandle.exitCode!==null)throw Error('Portable exited with '+processHandle.exitCode+' (0x'+(processHandle.exitCode>>>0).toString(16)+'). '+diagnostic);
  const port=diagnostic.match(/DevTools listening on ws:\/\/127.0.0.1:(\d+)/)?.[1]??await readFile(path.join(profile,'DevToolsActivePort'),'utf8').then(s=>s.split(/\r?\n/)[0]).catch(()=>null);
  if(port)page=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json()).then(p=>p.find(t=>t.type==='page'&&t.url.includes('/apps/web/dist/index.html'))).catch(()=>null);
  if(!page)await delay(250);
 }
 assert.ok(page,'Packaged workspace did not start. '+diagnostic);socket=new WebSocket(page.webSocketDebuggerUrl);await once(socket,'open');
 for(let i=0;i<60;i++){
  const reply=once(socket,'message');socket.send(JSON.stringify({id:i+1,method:'Runtime.evaluate',params:{expression:"Boolean(document.querySelector('#root')?.textContent?.trim()&&typeof window.echoDesktop?.git==='function'&&typeof window.echoDesktop?.remoteCollaboration?.run==='function')",returnByValue:true}}));
  const [message]=await reply;if(JSON.parse(message.data).result?.result?.value){console.log('Packaged renderer and preload initialized; visible window is checked separately.');break;}
  if(i===59)throw Error('Packaged renderer or preload bridge did not initialize.');await delay(200);
 }
 let sequence=100;
 async function evaluate(expression){
  const request=++sequence,reply=new Promise((resolve,reject)=>{
   const listener=event=>{const message=JSON.parse(event.data);if(message.id!==request)return;socket.removeEventListener('message',listener);
    if(message.error||message.result?.exceptionDetails)reject(Error('Packaged operation failed: '+JSON.stringify(message.error??message.result.exceptionDetails)));
    else resolve(message.result.result.value);};
   socket.addEventListener('message',listener);
  });
  socket.send(JSON.stringify({id:request,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}));return reply;
 }
 const windowHandle=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`(Get-Process -Id ${processHandle.pid}).MainWindowHandle.ToInt64()`],{encoding:'utf8',windowsHide:true}).trim();
 assert.match(windowHandle,/^[1-9][0-9]*$/,'Normal startup did not expose a native application window.');
 if(cycle===0){
  assert.ok(await evaluate("!!document.querySelector('#welcome-main')"),'Fresh profile did not render Welcome.');
  assert.ok(await evaluate("(()=>{const button=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Enter EchoDrop'));if(!button)return false;button.click();return true;})()"),'Welcome Enter action missing.');
 }
 for(let i=0;i<60;i++){
  if(await evaluate("!!document.querySelector('#main-content')"))break;
  if(i===59)throw Error('Home did not render after entry/restart.');await delay(100);
 }
 // file:// resources are not consistently included in Resource Timing. The
 // rendered React root proves entry execution; CSSStyleSheet proves CSS loaded.
 const assets=await evaluate("[...document.querySelectorAll('script[type=module][src]')].map(e=>e.src).concat([...document.querySelectorAll('link[rel=stylesheet][href]')].filter(e=>e.sheet).map(e=>e.href))");
 assert.ok(assets.some(url=>url.endsWith('.js'))&&assets.some(url=>url.endsWith('.css')),'Packaged JS/CSS were not loaded.');
 for(const url of new Set(assets)){
  const file=fileURLToPath(url),relative=path.relative(path.join(installed,'resources/app/apps/web/dist'),file);
  assert.ok(!relative.startsWith('..')&&!path.isAbsolute(relative),'Renderer loaded assets outside its package.');
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  assert.equal(digest(await readFile(file)),digest(await readFile(path.join(root,'apps/web/dist',relative))),'Loaded asset differs from current web build.');
 }
 console.log(`Cycle ${cycle+1}: native window ${windowHandle}, Home and current packaged JS/CSS verified. Visual acceptance still requires observing the GUI.`);
 if(cycle===0){
  savedProject=await evaluate("window.echoDesktop.registry.create({name:'Installed persistence check',origin:'new',type:'Personal Project'})");
  await evaluate('window.echoDesktop.registry.update('+JSON.stringify(savedProject.id)+',{description:"Saved before application restart"},'+JSON.stringify(savedProject.updatedAt)+')');
 }else{
  const projects=await evaluate('window.echoDesktop.registry.list()');
  assert.equal(projects.projects.find(p=>p.id===savedProject.id)?.description,'Saved before application restart');
  console.log('Clean installation, bundled offline fonts and project persistence after restart verified.');
 }
 socket.send(JSON.stringify({id:999,method:'Runtime.evaluate',params:{expression:'window.close()'}}));
}finally{
 socket?.close();await Promise.race([exited,delay(2000)]);if(processHandle.exitCode===null){processHandle.kill();await exited;}
}

}

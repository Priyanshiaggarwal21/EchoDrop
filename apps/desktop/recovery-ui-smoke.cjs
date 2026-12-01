// Production recovery renderer/preload/IPC; deterministic native selections/confirmations.
const {app,BrowserWindow,ipcMain,safeStorage}=require('electron');
const fs=require('node:fs/promises'),sync=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const root=sync.mkdtempSync(path.join(os.tmpdir(),'echodrop-recovery-ui-'));app.setPath('userData',path.join(root,'profile'));let host;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function js(win,source){return win.webContents.executeJavaScript(source,true);}
async function until(win,condition){for(let i=0;i<300;i++){if(await js(win,condition))return;await sleep(50);}throw Error('Timeout: '+condition+'\n'+await js(win,"[...document.querySelectorAll('#project-recovery')].map(e=>e.innerText).join('\\n')"));}
async function click(win,text){const q=JSON.stringify(text);await until(win,`[...document.querySelectorAll('button,summary')].some(b=>b.textContent.includes(${q})&&!b.matches(':disabled')&&!b.closest('[hidden]'))`);await js(win,`[...document.querySelectorAll('button,summary')].find(b=>b.textContent.includes(${q})&&!b.matches(':disabled')&&!b.closest('[hidden]')).click()`);await sleep(100);}
async function input(win,selector,value){await js(win,`{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(e instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e instanceof HTMLSelectElement?'change':'input',{bubbles:true}));}`);}

async function run(){
 await app.whenReady();for(const name of ['app','snap','key'])await fs.mkdir(path.join(root,name));
 const entry=pathToFileURL(path.join(__dirname,'../web/dist/index.html')).href;let picks=[path.join(root,'snap'),path.join(root,'key')];const approvals=[];
 require('./registry-ipc.cjs').installProjectRegistry({ipcMain,trusted:e=>{assert.equal(e.sender,host.webContents);assert.equal(e.senderFrame.url.split('#')[0],entry);},parent:()=>host,registryFile:()=>path.join(root,'app','projects.json'),collaborationFile:()=>path.join(root,'app','people.json'),safeStorage,ui:{dialog:{showMessageBox:async(_p,o)=>{assert.equal(o.defaultId,0);assert.equal(o.cancelId,0);approvals.push(o);return {response:1};},showOpenDialog:async()=>({canceled:false,filePaths:[picks.shift()]})},shell:{}}});
 for(const action of ['restore','start'])ipcMain.handle('workspace:'+action,()=>({ready:false}));ipcMain.handle('workspace:state',()=>({state:{devices:[]}}));ipcMain.handle('workspace:preview',()=>({running:false}));
 host=new BrowserWindow({show:false,webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});await host.loadURL(entry);
 await click(host,'Enter EchoDrop');await click(host,'Create Project');await input(host,'form.project-create input[maxlength="120"]','Recovery original');await click(host,'Review project');await click(host,'Create & open project');await click(host,'Project tools');
 await click(host,'Review export & create snapshot');await until(host,"document.querySelector('#project-recovery')?.textContent.includes('UNVERIFIED')");
 const snap=(await fs.readdir(path.join(root,'snap')))[0],key=(await fs.readdir(path.join(root,'key')))[0];
 await click(host,'Overview');await click(host,'Edit project details');await input(host,'.project-edit input','Recovery changed');await click(host,'Save details');await until(host,"document.querySelector('.project-intro h2')?.textContent==='Recovery changed'");await click(host,'Project tools');
 picks=[path.join(root,'snap',snap),path.join(root,'key',key)];await click(host,'Select material, verify & preview');await until(host,"!!document.querySelector('#project-recovery fieldset input[type=checkbox]:not(:disabled)')");
 await js(host,"document.querySelector('#project-recovery fieldset input[type=checkbox]:not(:disabled)').click()");await click(host,'Restore selected metadata');await until(host,"document.querySelector('.project-intro h2')?.textContent==='Recovery original'");
 await click(host,'Check durable restore history');await until(host,"document.querySelector('#project-recovery')?.textContent.includes('Current registry matches committed result')");assert(approvals.some(o=>o.title==='Restore selected project metadata'&&o.detail.includes('Recovery changed')));
 const before=JSON.parse(await fs.readFile(path.join(root,'app','projects.json'),'utf8'));assert.equal(before.recoveryReceipts.length,1);
 await host.reload();await until(host,"!!document.querySelector('.project-detail')");await click(host,'Project tools');await click(host,'Check durable restore history');await until(host,"document.querySelector('#project-recovery')?.textContent.includes('Current registry matches committed result')");
 console.log('PASS production recovery UI: create, encrypted export, edit, independent verification, selected restore, durable receipt and renderer reload. Native safeStorage; picker/confirmation doubles.');
}
const watchdog=setTimeout(()=>finish(1),90000);function finish(code){clearTimeout(watchdog);host?.destroy();console.log('Retained recovery profile: '+root);app.exit(code);}run().then(()=>finish(0)).catch(e=>{console.error(e);finish(1);});

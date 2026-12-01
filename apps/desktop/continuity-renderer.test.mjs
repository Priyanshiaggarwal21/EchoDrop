import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);

test('real Electron renderer requires request-specific consent and clears it on project switch',async t=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-continuity-renderer-'));
 t.after(async()=>{assert.equal(path.dirname(folder),os.tmpdir());assert(path.basename(folder).startsWith('echodrop-continuity-renderer-'));await fs.rm(folder,{recursive:true,force:true});});
 const result=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {TestingContinuityRequests} from './apps/web/src/TestingContinuityRequests';
 const root=createRoot(document.getElementById('root'));window.calls=[];window.showProject=(key,principalId='requester')=>root.render(<TestingContinuityRequests key={key} requests={[{id:'request-1',requesterId:'requester',participantId:'tester',status:'approved',expiresAt:1,coverage:['Review retained']}]} principalId={principalId} disabled={false} onRevoke={id=>window.calls.push(id)}/>);window.showProject('a');`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'browser',format:'iife',write:false});
 await fs.writeFile(path.join(folder,'renderer.js'),result.outputFiles[0].text);
 await fs.writeFile(path.join(folder,'index.html'),'<html><body><div id="root"></div><script src="renderer.js"></script></body></html>');
 await fs.writeFile(path.join(folder,'main.cjs'),`
 const {app,BrowserWindow}=require('electron');const path=require('node:path');const assert=require('node:assert/strict');
 app.setPath('userData',path.join(__dirname,'profile'));let window;
 const pause=()=>new Promise(r=>setTimeout(r,100));
 app.whenReady().then(async()=>{try{
  window=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  await window.loadFile(path.join(__dirname,'index.html'));await pause();
  const evaluate=s=>window.webContents.executeJavaScript(s);
  assert.equal(await evaluate('document.querySelector("button").disabled'),true);assert.deepEqual(await evaluate('window.calls'),[]);
  await evaluate('document.querySelector("input").click()');await pause();assert.equal(await evaluate('document.querySelector("button").disabled'),false);
  await evaluate('document.querySelector("button").click()');await pause();assert.deepEqual(await evaluate('window.calls'),['request-1']);assert.equal(await evaluate('document.querySelector("button").disabled'),true);
  await evaluate('document.querySelector("input").click()');await pause();await evaluate('window.showProject("b")');await pause();assert.equal(await evaluate('document.querySelector("button").disabled'),true);
  await evaluate('window.showProject("c","tester")');await pause();assert.equal(await evaluate('document.querySelectorAll("button").length'),0);
  process.stdout.write('CONTINUITY_RENDERER_PASS\\n');window.destroy();app.exit(0);
 }catch(e){process.stderr.write(String(e.stack));app.exit(1);}});
 `);
 const executable=require('electron');const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(executable,['--enable-logging=stderr',path.join(folder,'main.cjs')],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
 const timeout=setTimeout(()=>child.kill(),20000);
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);}).finally(()=>clearTimeout(timeout));
 assert.equal(code,0,output);assert(output.includes('CONTINUITY_RENDERER_PASS'),output);
});

import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

const chrome=process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export async function until(check) {
  for(let i=0;i<120;i++){const result=await check(); if(result)return result; await delay(100);}
  throw Error('Timed out waiting for browser');
}
export async function launch(profile,url,extraArgs=[]){
  const child=spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-mode','--disable-extensions','--remote-debugging-port=0','--user-data-dir='+profile,...extraArgs,url],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  const exited=once(child,'exit');
  let announcedPort='',diagnostic='';
  child.stderr.on('data',chunk=>{
    diagnostic=(diagnostic+chunk.toString()).slice(-1600);
    announcedPort=diagnostic.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)?.[1]??announcedPort;
  });
  let socket;
  try{
    const tab=await until(async()=>{
      try{
        const port=announcedPort||(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0].trim();
        return (await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page' && t.url.startsWith(url));
      }catch{return false;}
    });
    socket=new WebSocket(tab.webSocketDebuggerUrl);
    await once(socket,'open');
  }catch(error){
    if(child.exitCode===null){child.kill();await exited.catch(()=>{});}
    throw Error(error.message+' (Chrome startup: '+(diagnostic.trim()||'no DevTools endpoint reported')+')');
  }
  let id=0;
  async function command(method,params={},sessionId){
    const seq=++id;
    const reply=new Promise((resolve,reject)=>{
      const listener=e=>{const msg=JSON.parse(e.data);if(msg.id!==seq)return;socket.removeEventListener('message',listener);msg.error?reject(Error(msg.error.message)):resolve(msg.result);};
      socket.addEventListener('message',listener);
    });
    socket.send(JSON.stringify({id:seq,method,params,sessionId}));return reply;
  }
  async function evaluate(expression){
    const r=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
    return r.result.value;
  }
  return {evaluate,command,close:async()=>{if(child.exitCode===null){socket.send(JSON.stringify({id:++id,method:'Browser.close'}));await exited;}socket.close();}};
}

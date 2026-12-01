import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {networkInterfaces} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {nearbyAddress,nearbyInterfaces} from './nearby-address.mjs';
import {startNearbyDNS} from './nearby-dns.mjs';

export function createNearbyNetwork({launch=spawn,interfaces=networkInterfaces,platform=process.platform}={}){
 let wifi,dns,ssid,capability;
 function helper(mode,configuration){
  if(platform!=='win32')throw Error('Nearby hotspot hosting requires Windows.');
  const env={...process.env};for(const key of Object.keys(env))if(key.toUpperCase()==='PSMODULEPATH')delete env[key];
  const child=launch(path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-STA','-File',fileURLToPath(new URL('./nearby-wifi.ps1',import.meta.url)),'-Mode',mode],{shell:false,windowsHide:true,stdio:['pipe','pipe','pipe'],env});
  let buffer='',settled=false,resolve,reject;
  const ready=new Promise((yes,no)=>{resolve=yes;reject=no;});
  const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
  const timer=setTimeout(()=>{child.kill();finish(Error('Wi-Fi Direct startup timed out.'));},20000);
  const kill=()=>child.kill();process.once('exit',kill);
  const exited=new Promise(done=>{child.once('exit',()=>{process.removeListener('exit',kill);finish(Error('Wi-Fi Direct helper stopped before readiness.'));if(wifi?.child===child){wifi=undefined;ssid=undefined;}done();});});
  child.on('error',()=>{process.removeListener('exit',kill);finish(Error('Windows Wi-Fi Direct helper could not start.'));});
  child.stdin.on('error',()=>{});child.stderr.resume();
  child.stdout.on('data',chunk=>{
   buffer+=chunk.toString();if(buffer.length>8192){child.kill();finish(Error('Invalid Wi-Fi helper output.'));return;}
   for(let index;(index=buffer.indexOf('\n'))!==-1;){const line=buffer.slice(0,index).trim();buffer=buffer.slice(index+1);if(!line)continue;
    try{const result=JSON.parse(line);if(result.error){child.kill();finish(Error(result.error+(result.stage?' Stage: '+result.stage+' ('+result.code+').':'')));}else if(result.started===true||mode==='Probe'&&result.available===true)finish(null,result);}catch{child.kill();finish(Error('Invalid Wi-Fi helper output.'));}
   }
  });
  if(configuration)child.stdin.write(JSON.stringify(configuration)+'\n');else child.stdin.end();
  return {child,ready,async stop(){child.stdin.end('stop\n');let deadline;await Promise.race([exited,new Promise(r=>{deadline=setTimeout(()=>{child.kill();r();},2500);})]);clearTimeout(deadline);}};
 }
 return {
  status(){return {wifiRunning:Boolean(wifi),ssid,interfaces:nearbyInterfaces(interfaces()),dns:dns?{address:dns.address,port:dns.port,names:dns.names}:null,capability};},
  async probe(){try{const result=await helper('Probe').ready;capability={apiAvailable:result.available};}catch(error){capability={apiAvailable:false,error:error.message};}return this.status();},
  async start(){
   if(wifi)throw Error('EchoDrop nearby Wi-Fi is already running.');
   const configuration={ssid:'EchoDrop-'+randomBytes(4).toString('hex'),passphrase:randomBytes(18).toString('base64url')};
   const pending=helper('Start',configuration);
   try{await pending.ready;if(pending.child.exitCode!==null)throw Error('Wi-Fi Direct helper exited.');wifi=pending;ssid=configuration.ssid;return {...this.status(),passphrase:configuration.passphrase};}catch(error){await pending.stop();throw error;}
  },
  async bindDNS(address,names){
   nearbyAddress(address,interfaces());
   if(dns){if(dns.address===address&&JSON.stringify(dns.names)===JSON.stringify(names))return this.status();throw Error('Stop nearby networking before selecting another interface.');}
   dns=await startNearbyDNS({address,names,interfaces:interfaces()});return this.status();
  },
  async stop(){const oldDNS=dns,oldWifi=wifi;dns=wifi=ssid=undefined;await Promise.all([oldDNS?.stop(),oldWifi?.stop()]);return this.status();}
 };
}

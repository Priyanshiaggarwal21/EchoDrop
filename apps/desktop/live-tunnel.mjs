import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {networkInterfaces} from 'node:os';
import {validateEnrollmentTLS} from './browser-enrollment-https.mjs';

export function cloudflareConfiguration({tunnelId,credentialsFile,caFile,origin,port,enrollment}){
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(tunnelId))throw Error('Enter the existing named tunnel UUID.');
 if(![credentialsFile,caFile].every(path.isAbsolute))throw Error('Select local tunnel credentials and trust files.');
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid gateway connector port.');
 const preview=new URL(origin),join=new URL(enrollment.origin);
 if(preview.protocol!=='https:'||join.protocol!=='https:'||preview.port||join.port||preview.origin!==origin||join.origin!==enrollment.origin||preview.hostname===join.hostname)throw Error('Public tunnel hostnames must use separate HTTPS origins on port 443.');
 if(!Number.isInteger(enrollment.port)||enrollment.port<1||enrollment.port>65535)throw Error('Invalid enrollment connector port.');
 const address=enrollment.address&&enrollment.address!=='0.0.0.0'?enrollment.address:'127.0.0.1';
 if(address!=='127.0.0.1'&&!Object.values(networkInterfaces()).flat().some(n=>n?.family==='IPv4'&&n.address===address))throw Error('Enrollment connector must target this machine.');
 const route=(url,localPort,host='127.0.0.1')=>({
  hostname:url.hostname,service:'https://'+host+':'+localPort,
  originRequest:{originServerName:url.hostname,httpHostHeader:url.host,caPool:caFile,noTLSVerify:false,connectTimeout:'5s'}
 });
 return {
  tunnel:tunnelId,'credentials-file':credentialsFile,
  ingress:[route(preview,port),route(join,enrollment.port,address),{service:'http_status:404'}]
 };
}

export async function startNamedTunnel({executable,credentialsFile,tunnelId,origin,port,enrollment,configuration,directory}){
 if(!path.isAbsolute(executable)||!/^cloudflared(?:\.exe)?$/i.test(path.basename(executable)))throw Error('Select the installed cloudflared executable.');
 for(const file of [executable,credentialsFile]){
  const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink())throw Error('Select a regular executable and credentials file.');
 }
 const stat=await fs.stat(credentialsFile);
 if(stat.size>32768)throw Error('Invalid named tunnel credentials.');
 const credentials=JSON.parse(await fs.readFile(credentialsFile,'utf8'));
 if(credentials.TunnelID!==tunnelId||typeof credentials.TunnelSecret!=='string'||!credentials.AccountTag)throw Error('Credentials do not match the selected named tunnel.');
 validateEnrollmentTLS({...configuration,origin});
 const folder=path.join(directory,'live-tunnel-'+randomUUID());
 const caFile=path.join(folder,'origin.pem'),configFile=path.join(folder,'config.json');
 const config=cloudflareConfiguration({tunnelId,credentialsFile,caFile,origin,port,enrollment:{...enrollment,address:configuration.bindAddress}});
 await fs.mkdir(folder,{recursive:true,mode:0o700});
 await fs.writeFile(caFile,configuration.certificate,{flag:'wx',mode:0o600});
 await fs.writeFile(configFile,JSON.stringify(config,null,2),{flag:'wx',mode:0o600});
 const child=spawn(executable,['tunnel','--no-autoupdate','--config',configFile,'run',tunnelId],{
  shell:false,windowsHide:true,stdio:'ignore'
 });
 const terminate=()=>child.kill();
 process.once('exit',terminate);
 const exited=once(child,'exit').catch(()=>{});
 try{await once(child,'spawn');}catch{
  process.removeListener('exit',terminate);
  await fs.unlink(configFile);await fs.unlink(caFile);await fs.rmdir(folder);
  throw Error('Tunnel executable could not start.');
 }
 let stopped=false;
 return {
  status(){return {provider:'cloudflare',running:!stopped&&child.exitCode===null&&child.signalCode===null,publicVerified:false};},
  async stop(){
   stopped=true;process.removeListener('exit',terminate);
   if(child.exitCode===null&&child.signalCode===null){child.kill();await exited;}
   await fs.unlink(configFile);await fs.unlink(caFile);await fs.rmdir(folder);
  }
 };
}

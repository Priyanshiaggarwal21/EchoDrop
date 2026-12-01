import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs/promises';
import path from 'node:path';
import {lookup} from 'node:dns/promises';
import {networkInterfaces} from 'node:os';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {validateEnrollmentTLS} from './browser-enrollment-https.mjs';
const token=()=>randomBytes(32).toString('base64url');
const check=(v,msg)=>{if(!v)throw Error(msg);};
export function devTarget(value){
 const u=new URL(/^(?:localhost|127\.0\.0\.1):\d+$/.test(value)?'http://'+value:value);
 check(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname)&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash&&[3000,3001,4173,5173,5174,8000,8080].includes(+u.port),'Choose a supported loopback HTTP development port.');
 return 'http://127.0.0.1:'+u.port;
}
async function proveRoot(root,target){
 check(path.isAbsolute(root)&&!path.relative(root,await fs.realpath(root)),'Registered project root required.');
 for(const folder of ['public','.']){
  const dir=path.join(root,folder);let st;try{st=await fs.lstat(dir);}catch(e){if(e.code==='ENOENT')continue;throw e;}
  check(st.isDirectory()&&!st.isSymbolicLink()&&!path.relative(dir,await fs.realpath(dir)),'Unsafe challenge directory.');
  const marker='echodrop-proof-'+token()+'.txt',file=path.join(dir,marker),proof=token();await fs.writeFile(file,proof,{flag:'wx',mode:0o600});
  let keep=false;
  const remove=async()=>{const info=await fs.lstat(file).catch(()=>null);if(info?.isFile()&&!info.isSymbolicLink()&&info.size===proof.length&&(await fs.readFile(file,'utf8'))===proof)await fs.unlink(file);};
  try{
   // Vite's public-file watcher may initially serve its HTML fallback for a
   // newly created proof. Retry only this exact file/port; never accept fallback.
   for(let attempt=0;attempt<3;attempt++){
    if(attempt)await delay(100);
    try{
     const r=await fetch(target+'/'+marker,{redirect:'error',signal:AbortSignal.timeout(3000)}),reader=r.body?.getReader();if(!reader)continue;
     try{
      let content=Buffer.alloc(0),oversized=false;
      while(true){const {value,done}=await reader.read();if(done)break;if(content.length+value.length>proof.length){oversized=true;break;}content=Buffer.concat([content,value]);}
      if(!oversized&&r.ok&&content.toString()===proof){keep=true;return {marker,proof,remove};}
     }finally{await reader.cancel().catch(()=>{});}
    }catch{/* Unreachable, redirected and incomplete proof attempts remain denied. */}
   }
  }finally{if(!keep)await remove();}
 }throw Error('The running server must serve the registered root or its public folder.');
}
// Prove the project on the very TCP connection that will carry the application request.
async function verifiedAgent(target, challenge){
 const agent=new http.Agent({keepAlive:true,maxSockets:1,maxFreeSockets:1});
 try{
  await new Promise((resolve,reject)=>{
   const request=http.get(target+'/'+challenge.marker,{agent,signal:AbortSignal.timeout(3000)},response=>{
    let bytes=Buffer.alloc(0);
    response.on('error',reject);response.on('data',part=>{
     if(bytes.length+part.length>challenge.proof.length){response.destroy();reject(Error('Project challenge failed.'));return;}
     bytes=Buffer.concat([bytes,part]);
    });
    response.on('end',()=>response.statusCode===200&&bytes.toString()===challenge.proof?resolve():reject(Error('Running project identity changed.')));
   });request.on('error',reject);
  });
  agent.createConnection=(_options,callback)=>{callback(Error('Verified development connection closed.'));};
  return agent;
 }catch(e){agent.destroy();throw e;}
}
function safeRoute(raw){
 check(raw?.startsWith('/')&&!raw.startsWith('//')&&raw.length<8192&&!/[\\#\x00-\x1f]/.test(raw),'Invalid route.');
 if(/^\/node_modules\/\.vite\/deps\/[A-Za-z0-9_$][A-Za-z0-9_$@+.-]{0,179}\.js(?:\?v=[a-f0-9]{1,64})?$/.test(raw))return raw;
 const pathname=decodeURIComponent(raw.split('?')[0]);
 check(!/[\\%]/.test(pathname)&&!pathname.split('/').some(p=>p==='..'||p==='.'||p.startsWith('echodrop-proof-')||/^(?:\.|@fs$|__open-in-editor|__inspect|__debug|credentials|secrets?|id_rsa)|\.(?:pem|key|pfx)$/i.test(p)),'Private development route.');
 return raw;
}
async function lanAddress(host,address){
 if(address){const {nearbyAddress}=await import('./nearby-address.mjs');return nearbyAddress(address).address;}
 const local=new Set(Object.values(networkInterfaces()).flat().filter(n=>n&&n.family==='IPv4').map(n=>n.address));
 const ips=await lookup(host,{all:true,family:4});
 const match=ips.find(ip=>local.has(ip.address)&&/^(?:10\.|127\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip.address));
 check(match,'The preview hostname must resolve to a private IPv4 address on this host.');return match.address;
}
export async function startDevGateway({url,root,projectId,origin,enrollmentOrigin,configuration,authorize,remote=false,listenPort,sessionId=token(),routeOrigins=[origin]}){
 const target=devTarget(url),out=new URL(origin),workspace=new URL(enrollmentOrigin);
 validateEnrollmentTLS({...configuration,origin});
 check(out.hostname!==workspace.hostname&&!out.hostname.endsWith('.'+workspace.hostname)&&!workspace.hostname.endsWith('.'+out.hostname),'Use a separate preview hostname covered by the trusted TLS certificate.');
 const bindAddress=remote?'127.0.0.1':await lanAddress(out.hostname,configuration.bindAddress);
 const challenge=await proveRoot(root,target);
 const pending=new Map(),sessions=new Map(),streams=new Set(),sockets=new Set();let active=true;
 const cookie='__Host-echo-dev-'+token().slice(0,14);
 const probe=token();
 async function healthy(){const agent=await verifiedAgent(target,challenge);agent.destroy();}
 async function allowed(g){check(active&&g&&g.until>Date.now(),'Expired preview.');await authorize(g.actor,projectId);check(active&&g.until>Date.now(),'Stopped preview.');}
 async function viewer(req){
  check(req.headers.host===out.host&&(!req.headers.origin||req.headers.origin===origin)&&!['cross-site','same-site'].includes(req.headers['sec-fetch-site']),'Invalid gateway origin.');
  const code=(req.headers.cookie??'').split(/; */).find(c=>c.startsWith(cookie+'='))?.slice(cookie.length+1);const grant=sessions.get(code);await allowed(grant);return grant;
 }
 function options(req,g,upgrade=false){
  const headers={host:new URL(target).host};for(const k of ['accept','accept-language','content-type','if-none-match','content-length','sec-websocket-key','sec-websocket-version','sec-websocket-protocol'])if(req.headers[k])headers[k]=req.headers[k];
  if(req.headers.origin)headers.origin=target;
  const pathname=new URL(req.url,target).pathname;
  const cookies=[...g.cookies.values()].filter(c=>c.expires>Date.now()&&(pathname===c.path||pathname.startsWith(c.path.endsWith('/')?c.path:c.path+'/'))).sort((a,b)=>b.path.length-a.path.length);
  if(cookies.length)headers.cookie=cookies.map(c=>c.name+'='+c.value).join('; ');
  if(upgrade){headers.connection='Upgrade';headers.upgrade='websocket';}
  let route=safeRoute(req.url);
  if(route==='/_echo_vite_env'){
   check(!upgrade&&['GET','HEAD'].includes(req.method)&&g.viteEnvironment,'Vite runtime has not been verified.');
   route=g.viteEnvironment;
  }
  if(req.url==='/@vite/client')delete headers['if-none-match'];
  return {hostname:'127.0.0.1',port:new URL(target).port,path:route,method:req.method,headers,timeout:15000};
 }
 function track(g,close){const stream={g,close};streams.add(stream);return ()=>streams.delete(stream);}
 const server=https.createServer({cert:configuration.certificate,key:configuration.key,minVersion:'TLSv1.3'},async(req,res)=>{
  try{
   check(active&&req.headers.host===out.host,'Wrong host.');res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
   // An unguessable, non-authorizing route capability is delivered only by the
   // signed enrollment endpoint. It never sets a cookie or serves project data.
   if(req.url==='/_echo_route/'+probe){
    check(req.method==='GET'&&req.headers.origin===enrollmentOrigin,'Route probe denied.');
    await healthy();check(active,'Stopped preview.');
    res.setHeader('Access-Control-Allow-Origin',enrollmentOrigin);res.setHeader('Vary','Origin');
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({sessionId}));return;
   }
   if(req.url.startsWith('/_echo_open/')){
    const id=req.url.slice(12),g=pending.get(id);pending.delete(id);check(req.method==='GET','Invalid bootstrap.');await allowed(g);
    g.until=Date.now()+15*60000;const key=token();sessions.set(key,g);res.writeHead(200,{'Set-Cookie':cookie+'='+key+'; Secure; HttpOnly; SameSite=Strict; Path=/','Content-Type':'text/html','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"});res.end('<meta http-equiv="refresh" content="0;url=/"><a href="/">Open Live App</a>');return;
   }
   const g=await viewer(req);check(['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(req.method)&&!req.headers['service-worker']&&(['GET','HEAD'].includes(req.method)||req.headers.origin===origin),'Request denied.');
   if(req.url==='/_echo_reconnect.js'){
    check(req.method==='GET','Invalid recovery request.');res.setHeader('Content-Type','text/javascript');
    res.end(`addEventListener('message',event=>{if(event.origin!==${JSON.stringify(enrollmentOrigin)}||!['echo-live-route','echo-live-end'].includes(event.data?.type)||event.data.sessionId!==${JSON.stringify(sessionId)})return;try{if(event.data.type==='echo-live-end'){location.replace('about:blank');return;}const u=new URL(event.data.url);if(!${JSON.stringify(routeOrigins)}.includes(u.origin)||u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!/^\\/_echo_open\\/[A-Za-z0-9_-]{43}$/.test(u.pathname))return;location.replace(u.href);}catch{}});`);return;
   }
   const opts=options(req,g),agent=await verifiedAgent(target,challenge);res.once('close',()=>agent.destroy());if(res.destroyed){agent.destroy();return;}await allowed(g).catch(e=>{agent.destroy();throw e;});
   const upstream=http.request({...opts,agent},async r=>{try{
    await allowed(g);const headers={'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' "+origin.replace('https:','wss:')+"; worker-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",'X-Content-Type-Options':'nosniff'};
    for(const k of ['content-type','content-encoding','etag','last-modified'])if(r.headers[k])headers[k]=r.headers[k];
    if(r.headers.location){const redirect=new URL(r.headers.location,target+req.url);check(redirect.origin===target&&!redirect.username&&!redirect.password,'External redirect denied.');headers.Location=safeRoute(redirect.pathname+redirect.search);}
    for(const entry of r.headers['set-cookie']??[]){
     const parts=entry.split(/;\s*/),match=/^([\w-]{1,64})=([\x21-\x3a\x3c-\x7e]{0,2048})$/.exec(parts.shift());
     check(match,'Unsupported upstream cookie.');
     const requestPath=new URL(req.url,target).pathname;
     let cookiePath=requestPath.slice(0,requestPath.lastIndexOf('/'))||'/',expires=g.until;
     const attributes=new Set();
     for(const part of parts){
      const [attribute,...values]=part.split('='),name=attribute.toLowerCase(),value=values.join('=');
      check(!attributes.has(name),'Duplicate cookie attribute.');attributes.add(name);
      if(name==='path'){safeRoute(value);check(!value.includes('?'),'Invalid cookie path.');cookiePath=value;}
      else if(name==='max-age'){check(/^-?\d{1,9}$/.test(value),'Invalid cookie lifetime.');expires=Math.min(g.until,Date.now()+Number(value)*1000);}
      else check((['httponly','secure'].includes(name)&&!value)||(name==='samesite'&&/^(strict|lax|none)$/i.test(value)),'Unsupported upstream cookie attribute.');
     }
     const key=cookiePath+'|'+match[1];
     for(const [id,c] of g.cookies)if(c.expires<=Date.now())g.cookies.delete(id);
     if(expires<=Date.now())g.cookies.delete(key);
     else{check(g.cookies.size<32||g.cookies.has(key),'Cookie capacity reached.');g.cookies.set(key,{name:match[1],value:match[2],path:cookiePath,expires});}
    }
    if(req.url==='/@vite/client'&&req.method==='GET'&&r.statusCode===200){
     check(!r.headers['content-encoding'],'Compressed Vite runtime is unsupported.');
     const chunks=[];let size=0;
     for await(const chunk of r){size+=chunk.length;check(size<=512*1024,'Vite runtime exceeds its supported size.');chunks.push(chunk);}
     let source=Buffer.concat(chunks).toString('utf8');
     const pattern=/\bimport\s*(["'])(\/@fs\/[^"'\r\n]+\/node_modules\/vite\/dist\/client\/env\.mjs)\1\s*;?/g;
     const matches=[...source.matchAll(pattern)];
     check(matches.length<=1,'Ambiguous Vite runtime dependency.');
     if(matches.length){
      const route=matches[0][2],decoded=decodeURIComponent(route);
      check(route.length<4096&&!/[\\?#\x00-\x1f]/.test(decoded)&&!decoded.split('/').includes('..'),'Invalid Vite runtime path.');
      g.viteEnvironment=new URL(route,target).pathname;source=source.replace(pattern,'import "/_echo_vite_env";');
     }
     await allowed(g);delete headers.etag;res.writeHead(200,headers);res.end(source);return;
    }
    if(req.method==='GET'&&r.statusCode===200&&String(r.headers['content-type']).startsWith('text/html')){
     check(!r.headers['content-encoding'],'Compressed development HTML is unsupported.');
     const chunks=[];let size=0;for await(const chunk of r){size+=chunk.length;check(size<=2*1024*1024,'Development HTML exceeds 2 MiB.');chunks.push(chunk);}
     let html=Buffer.concat(chunks).toString('utf8');const bridge='<script src="/_echo_reconnect.js"></script>';
     html=/<\/head\s*>/i.test(html)?html.replace(/<\/head\s*>/i,bridge+'</head>'):html+bridge;
     await allowed(g);delete headers.etag;res.writeHead(200,headers);res.end(html);return;
    }
    res.writeHead(r.statusCode,headers);r.on('error',()=>res.destroy());r.pipe(res);
   }catch{r.destroy();if(!res.headersSent){res.writeHead(502);res.end();}else res.destroy();}});
   const done=track(g,()=>{upstream.destroy();res.destroy();});res.once('close',()=>{upstream.destroy();done();});upstream.on('timeout',()=>upstream.destroy());upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
   let size=0;req.on('data',b=>{size+=b.length;if(size>16*1024*1024){upstream.destroy();req.destroy();}});req.pipe(upstream);
  }catch{if(!res.headersSent)res.writeHead(403);res.end();}
 });
 server.on('upgrade',async(req,client,head)=>{
  let upstream,remoteSocket;const close=()=>{client.destroy();upstream?.destroy();remoteSocket?.destroy();};
  try{const g=await viewer(req);check(req.headers.origin===origin&&req.headers.upgrade?.toLowerCase()==='websocket'&&req.method==='GET','Invalid upgrade.');
   const opts=options(req,g,true),agent=await verifiedAgent(target,challenge);client.once('close',()=>agent.destroy());if(client.destroyed){agent.destroy();return;}await allowed(g).catch(e=>{agent.destroy();throw e;});upstream=http.request({...opts,agent});const done=track(g,close);client.once('close',()=>{close();done();});client.on('error',close);upstream.on('error',close);upstream.on('timeout',close);upstream.on('response',r=>{r.destroy();close();});
   upstream.on('upgrade',async(r,socket,rest)=>{remoteSocket=socket;socket.pause();socket.setTimeout(0);client.setTimeout(0);socket.on('error',close);socket.on('close',close);try{await allowed(g);check(r.statusCode===101&&typeof r.headers['sec-websocket-accept']==='string','Upgrade refused.');
    let headers='HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+r.headers['sec-websocket-accept']+'\r\n';
    if(r.headers['sec-websocket-protocol'])headers+='Sec-WebSocket-Protocol: '+r.headers['sec-websocket-protocol']+'\r\n';
    client.write(headers+'\r\n');if(head.length)socket.write(head);if(rest.length)client.write(rest);client.pipe(socket).pipe(client);socket.resume();
   }catch{close();}});upstream.end();
  }catch{close();}
 });
 server.maxConnections=64;server.headersTimeout=10000;server.requestTimeout=30000;server.on('connection',s=>{sockets.add(s);s.once('close',()=>sockets.delete(s));});
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(listenPort??Number(out.port||443),bindAddress,ok);}).catch(async e=>{await challenge.remove();throw e;});
 let checking=false;const timer=setInterval(async()=>{if(checking)return;checking=true;try{for(const map of [sessions,pending])for(const [id,g] of map)if(g.until<Date.now())map.delete(id);
  for(const g of new Set([...streams].map(s=>s.g)))try{await allowed(g);}catch{for(const s of streams)if(s.g===g)s.close();}
 }finally{checking=false;}},1000);timer.unref();
 return {projectId,origin,remote,sessionId,probe:origin+'/_echo_route/'+probe,port:server.address().port,async checkViewer(actor){await allowed({actor,until:Date.now()+60000});await healthy();await allowed({actor,until:Date.now()+60000});},async issue(actor){check(sessions.size+pending.size<128,'Preview grant capacity reached.');const g={actor,until:Date.now()+60000,cookies:new Map()};await allowed(g);await healthy();await allowed(g);const id=token();pending.set(id,g);return {url:origin+'/_echo_open/'+id};},
 async stop(){active=false;clearInterval(timer);sessions.clear();pending.clear();for(const s of streams)s.close();for(const s of sockets)s.destroy();await new Promise(ok=>server.close(ok));await challenge.remove();}};
}

import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {labText} from '../../packages/core/testing-lab.mjs';
export function validateFixtureWorld(input){
 if(!input||Array.isArray(input)||Object.keys(input).some(k=>!['routes'].includes(k))||!Array.isArray(input.routes)||input.routes.length<1||input.routes.length>20)throw Error('World configuration requires 1-20 fixed response routes.');
 const seen=new Set();for(const r of input.routes){if(!r||Object.keys(r).some(k=>!['path','status','body','delayMs','disconnect'].includes(k))||typeof r.path!=='string'||!/^\/[a-zA-Z0-9/_-]{0,100}$/.test(r.path)||seen.has(r.path)||!Number.isInteger(r.status)||r.status<200||r.status>599||!Number.isInteger(r.delayMs)||r.delayMs<0||r.delayMs>10000||typeof r.disconnect!=='boolean')throw Error('Invalid bounded fixture route.');seen.add(r.path);labText(r.body,4000);}return input;
}
export function createFixtureWorlds(){
 const worlds=new Map();
 async function stop(id){const world=worlds.get(id);if(!world)return;clearTimeout(world.timer);world.server.closeAllConnections();await new Promise(resolve=>world.server.close(resolve));world.state='stopped';worlds.delete(id);return {id,state:'stopped',requests:world.requests};}
 return {start:async(config,durationSeconds=300)=>{
  validateFixtureWorld(config);if(worlds.size>=2||!Number.isInteger(durationSeconds)||durationSeconds<1||durationSeconds>600)throw Error('At most two fixture worlds, for 1-600 seconds each.');
  const id=randomUUID(),world={id,state:'starting',requests:0,server:null,timer:null};
  const server=http.createServer((req,res)=>{req.resume();world.requests++;const r=config.routes.find(r=>r.path===req.url);if(req.method!=='GET'||!r){res.writeHead(404);res.end();return;}if(r.disconnect){req.socket.destroy();return;}const timer=setTimeout(()=>{if(res.destroyed)return;res.writeHead(r.status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(r.body);},r.delayMs);res.on('close',()=>clearTimeout(timer));});
  server.maxConnections=10;server.requestTimeout=5000;server.headersTimeout=5000;world.server=server;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});world.state='running';world.port=server.address().port;worlds.set(id,world);world.timer=setTimeout(()=>void stop(id),durationSeconds*1000);world.timer.unref();return {id,state:'running',url:'http://127.0.0.1:'+world.port,expiresAt:Date.now()+durationSeconds*1000,isolation:'fixed loopback responses only; no uploaded code, container or VM'};
 },stop,list:()=>[...worlds.values()].map(w=>({id:w.id,state:w.state,url:'http://127.0.0.1:'+w.port,requests:w.requests}))};
}

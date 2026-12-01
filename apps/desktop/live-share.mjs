import {randomUUID} from 'node:crypto';
import {startDevGateway} from './live-dev-gateway.mjs';
import {validateEnrollmentTLS} from './browser-enrollment-https.mjs';

// One project share, at most two existing gateway instances. Each route keeps
// independent origin-bound cookies; neither route can grant membership.
export function validateLiveDeployment(value,configuration){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Configure preview deployment first.');
 const {directOrigin,relayOrigin,relayPort}=value;
 if(!directOrigin&&!relayOrigin)throw Error('At least one trusted preview origin is required.');
 for(const origin of [directOrigin,relayOrigin].filter(Boolean)){
  validateEnrollmentTLS({...configuration,origin});
  const host=new URL(origin).hostname,join=new URL(configuration.origin).hostname;
  if(host===join||host.endsWith('.'+join)||join.endsWith('.'+host))throw Error('Preview must use an isolated hostname.');
 }
 if(directOrigin&&directOrigin===relayOrigin)throw Error('Direct and relay origins must be distinct.');
 if(relayOrigin&&(!Number.isInteger(relayPort)||relayPort<1024||relayPort>65535))throw Error('Choose a fixed loopback relay port from 1024 to 65535.');
 return {directOrigin:directOrigin||undefined,relayOrigin:relayOrigin||undefined,relayPort};
}

export async function startLiveShare({deployment,...options}){
 const config=validateLiveDeployment(deployment,options.configuration),sessionId=randomUUID(),routes=[],failures=[];
 let stopped=false;
 for(const [id,origin,remote] of [['direct',config.directOrigin,false],['relay',config.relayOrigin,true]]){
  if(!origin)continue;
  try{const gateway=await startDevGateway({...options,sessionId,origin,remote,routeOrigins:[config.directOrigin,config.relayOrigin].filter(Boolean),listenPort:remote?config.relayPort:undefined});routes.push({id,gateway});}
  catch(error){failures.push(id+': '+String(error.code||error.message||'Route unavailable').slice(0,200));}
 }
 if(!routes.length)throw Error('No configured preview route could start. '+failures.join(' '));
 const route=id=>{const found=routes.find(r=>r.id===id);if(stopped||!found)throw Error('Share or route is unavailable.');return found.gateway;};
 return {
  projectId:options.projectId,sessionId,origin:routes[0].gateway.origin,
  relay:routes.find(r=>r.id==='relay')?.gateway,
  status(){return {running:!stopped,sessionId,origin:routes[0].gateway.origin,failures,routeKinds:routes.map(r=>r.id)};},
  async discovery(actor){
   if(stopped)throw Error('Sharing stopped.');
   const available=[];
   for(const r of routes){try{await r.gateway.checkViewer(actor);available.push({id:r.id,origin:r.gateway.origin,probe:r.gateway.probe});}catch{}}
   if(stopped)throw Error('Sharing stopped.');
   return {running:available.length>0,sessionId,routes:available};
  },
  async issue(actor,selection){
   if(!selection||selection.sessionId!==sessionId)throw Error('Refresh the current live session before opening it.');
   return {...await route(selection.routeId).issue(actor),sessionId,routeId:selection.routeId};
  },
  async stop(){if(stopped)return;stopped=true;await Promise.all(routes.map(r=>r.gateway.stop()));}
 };
}

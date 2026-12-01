import test from 'node:test';
import assert from 'node:assert/strict';
import {liveRecovery,openLiveRoute} from './browser-live.mjs';
const sessionId='11111111-1111-4111-8111-111111111111';
const routes=['direct','relay'].map(id=>({id,origin:`https://${id}.example.test`,probe:`https://${id}.example.test/_echo_route/${'a'.repeat(43)}`}));
test('recovery changes routes with fresh grants, retries outages, stops on replacement and never extends viewing deadline',async()=>{
 let state={running:true,sessionId,routes},direct=true,offline=false,grants=0,clock=0;
 const request=async url=>{if(offline||(!direct&&url.startsWith(routes[0].origin)))throw Error('Unreachable');return Response.json({sessionId});};
 const signed=async(action,selection)=>{if(offline)throw Error('Offline');if(action==='live-status')return state;grants++;return {...selection,url:routes.find(r=>r.id===selection.routeId).origin+'/_echo_open/'+String(grants).padStart(43,'a')};};
 const current=await openLiveRoute(signed,request),navigations=[],ended=[];
 const recovery=liveRecovery({signed,current,request,now:()=>clock,navigate:url=>navigations.push(url),end:reason=>ended.push(reason)});
 await recovery.check();assert.equal(grants,1);
 offline=true;await recovery.check();assert.equal(navigations.length,0);
 offline=false;direct=false;await Promise.all([recovery.check(),recovery.check()]);assert.equal(grants,2);assert.match(navigations[0],/relay/);
 direct=true;await recovery.check();assert.equal(grants,3);assert.match(navigations[1],/direct/);
 clock=15*60000;await recovery.check();assert.match(ended[0],/expired/);await recovery.check();assert.equal(grants,3);
 const replaced=liveRecovery({signed,current,request,navigate:()=>assert.fail('Reopened replaced session'),end:reason=>ended.push(reason)});
 state={...state,sessionId:'22222222-2222-4222-8222-222222222222'};await replaced.check();assert.match(ended[1],/ended/);
});
test('stopped recovery ignores in-flight work and mismatched bootstrap origins',async()=>{
 const request=async()=>Response.json({sessionId});
 await assert.rejects(openLiveRoute(async action=>action==='live-status'?{running:true,sessionId,routes}:{sessionId,routeId:'direct',url:'https://attacker.test/_echo_open/'+'a'.repeat(43)},request));
 let finish;const recovery=liveRecovery({signed:()=>new Promise(r=>finish=r),current:{sessionId,routeId:'direct'},request,navigate:()=>assert.fail(),end:()=>assert.fail()});
 const check=recovery.check();recovery.stop();finish({running:false});await check;
});

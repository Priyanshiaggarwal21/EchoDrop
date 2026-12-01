export async function selectLiveRoute(state,request=fetch){
 if(!state?.running||!Array.isArray(state.routes)||state.routes.length<1||state.routes.length>2||!/^[-a-f0-9]{36}$/.test(state.sessionId))throw Error('No verified live share is available.');
 const seen=new Set();
 for(const route of state.routes){
  const url=new URL(route.origin),probe=new URL(route.probe);
  if(!['direct','relay'].includes(route.id)||seen.has(route.id)||url.protocol!=='https:'||url.origin!==route.origin||url.username||url.password||probe.origin!==url.origin||probe.search||probe.hash||!/^\/_echo_route\/[A-Za-z0-9_-]{43}$/.test(probe.pathname))throw Error('Invalid live route advertisement.');
  seen.add(route.id);
 }
 for(const route of [...state.routes].sort((a,b)=>(a.id==='direct'?0:1)-(b.id==='direct'?0:1))){
  try{
   const response=await request(route.probe,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(3000)});
   if(!response.ok)continue;
   const reader=response.body.getReader();let text='',size=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1024)throw Error('Oversized probe.');text+=new TextDecoder().decode(value);}}finally{await reader.cancel().catch(()=>{});}
   if(JSON.parse(text).sessionId===state.sessionId)return {sessionId:state.sessionId,routeId:route.id,origin:route.origin};
  }catch{}
 }
 throw Error('No trusted route is reachable. Reconnect to a common network or configure the production relay; browser local-network permission may be required. After a deployment change, reload the enrollment page and reconnect with your saved identity.');
}

export async function openLiveRoute(signed,request=fetch){
 const state=await signed('live-status'),selection=await selectLiveRoute(state,request);
 const result=await signed('live',{sessionId:selection.sessionId,routeId:selection.routeId});
 const url=new URL(result.url);
 if(url.origin!==selection.origin||result.sessionId!==selection.sessionId||result.routeId!==selection.routeId||url.username||url.password||url.search||url.hash||!/^\/_echo_open\/[A-Za-z0-9_-]{43}$/.test(url.pathname))throw Error('Live session changed. Refresh and reopen.');
 return {...selection,url:url.href};
}

// The enrollment page retains its signing key. Preview code never receives it.
// Recovery is bounded to the original viewing lifetime and never resumes a
// stopped/replaced session or replays a one-use bootstrap URL.
export function liveRecovery({signed,current,navigate,end,request=fetch,now=Date.now,onError=()=>{}}){
 const deadline=now()+15*60000;let pending=false,stopped=false;
 return {stop(){stopped=true;},async check(){
  if(stopped||pending)return;
  pending=true;
  try{
   if(now()>=deadline){stopped=true;end('Preview access expired. Open Live App to request fresh access.');return;}
   const state=await signed('live-status');
   if(stopped)return;
   if(!state.running||state.sessionId!==current.sessionId){stopped=true;end('The live share ended.');return;}
   const selected=await selectLiveRoute(state,request);
   if(stopped||selected.routeId===current.routeId)return;
   const next=await openLiveRoute(signed,request);
   if(stopped)return;
   if(next.sessionId!==current.sessionId||now()>=deadline){stopped=true;end('The live share ended or expired.');return;}
   navigate(next.url);current=next;
  }catch(error){onError(error);/* Gateways still enforce access during outages. */}
  finally{pending=false;}
 }};
}

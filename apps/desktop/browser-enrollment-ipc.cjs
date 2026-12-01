const path=require('node:path');
const fs=require('node:fs/promises');
exports.createBrowserEnrollmentController=({getStore,directory,safeStorage,parent,dialog,contentStore,getProjects,createNearby})=>{
 let nearby,nearbyProject,nearbyAddress,nearbyOriginal;
 let managed=false,deploymentError,deployment,connector,gateway,enrollment,server,configuration,loading,serial=Promise.resolve();
 const protection=()=>import('./participant-identity.mjs').then(m=>m.osIdentityProtection(safeStorage));
 const authorize=async projectId=>(await getStore()).withGuardianAuthority(null,projectId,undefined,async a=>{if(!a.canPlan)throw Error('Project administrator permission required.');return (await import('./guardian-authority.mjs')).guardianSourceRevision(a);});
 async function setup(){if(!loading)loading=(async()=>{const p=await protection(),{regularFile}=await import('./secure-content-store.mjs');try{const file=path.join(directory(),'browser-https.json');if((await regularFile(file)).size>200000)throw Error();const envelope=JSON.parse(await fs.readFile(file,'utf8'));if(envelope.version!==1)throw Error();configuration=JSON.parse(p.open(envelope.sealed));(await import('./browser-enrollment-https.mjs')).validateEnrollmentTLS(configuration);}catch(e){if(e.code!=='ENOENT')throw Error('HTTPS configuration unavailable or corrupt. Original preserved.');}try{const file=path.join(directory(),'live-deployment.json');if((await regularFile(file)).size>32768)throw Error();const saved=JSON.parse(await fs.readFile(file,'utf8'));if(saved.version!==1)throw Error();deployment=JSON.parse(p.open(saved.sealed));(await import('./live-share.mjs')).validateLiveDeployment(deployment,configuration);}catch(e){if(e.code!=='ENOENT'){deployment=undefined;deploymentError='Protected live deployment is unavailable or corrupt. Save a verified deployment before sharing.';}}if(!configuration&&!deployment&&!deploymentError){
 const installed=await require('./managed-lan.cjs').loadManagedLan(directory(),{address:nearbyAddress});
 if(installed){({configuration,deployment}=installed);managed=true;}
}enrollment=(await import('./browser-enrollment.mjs')).createBrowserEnrollment(path.join(directory(),'browser-devices.json'),{protection:p,authorize,access:async(id,device,action='access')=>(await getStore()).browserMembership(id,device,action),live:async(id,actor,action,selection)=>{if(gateway?.projectId===id&&gateway.discovery){
 if(action==='live-status'){
  const result=await gateway.discovery(actor);
  if(result.routes?.some(r=>r.id==='relay')&&!(await publicJoin()).join){
   const routes=result.routes.filter(r=>r.id!=='relay');
   return {...result,running:routes.length>0,routes};
  }
  return result;
 }
 if(selection?.routeId==='relay'&&!(await publicJoin()).join)throw Error('Public HTTPS unavailable.');
 return gateway.issue(actor,selection);
}
 const currentGateway=gateway;
 if(currentGateway?.projectId===id&&currentGateway.remote){
  await currentGateway.checkViewer(actor);
  if(!(await publicJoin()).join||gateway!==currentGateway)throw Error('Public HTTPS unavailable.');
  const {sessionId,origin,probe}=currentGateway;
  if(action==='live-status')return {running:true,sessionId,routes:[{id:'relay',origin,probe}]};
  if(selection?.sessionId!==sessionId||selection.routeId!=='relay')throw Error('Refresh the current live session.');
  return {...await currentGateway.issue(actor),sessionId,routeId:'relay'};
 }
 if(action==='live-status'){if(gateway?.projectId!==id)return {running:false};await gateway.checkViewer(actor);return {running:true};}if(gateway?.projectId!==id)throw Error('No live app for this project.');return gateway.issue(actor);},projectLabel:async id=>(await getProjects()).projects.find(p=>p.id===id)?.name??id,membership:async(projectId,device,action)=>(await getStore()).browserMembership(projectId,device,action),content:async(fp,q)=>(await contentStore()).handle(fp,q),origin:()=>{if(!configuration)throw Error('Configure trusted HTTPS first.');return configuration.origin;}});})().catch(error=>{loading=undefined;throw error;});return loading;}
 async function pick(title,max){const selection=await dialog.showOpenDialog(parent(),{title,properties:['openFile'],filters:[{name:'PEM certificate / key',extensions:['pem','crt','key']}]});if(selection.canceled||!selection.filePaths[0])throw Error('Selection cancelled.');const file=await fs.open(selection.filePaths[0],'r');try{const stat=await file.stat();if(!stat.isFile()||stat.size>max)throw Error('Unsupported certificate file.');const data=Buffer.alloc(max+1);const {bytesRead}=await file.read(data,0,data.length,0);if(bytesRead>max)throw Error('File exceeds limit.');return data.subarray(0,bytesRead).toString('utf8');}finally{await file.close();}}
 async function publicJoin(){
  const join=configuration.origin+'/join';
  const relayOrigin=gateway?.remote?gateway.origin:deployment?.relayOrigin;
  if(!relayOrigin)return {join};
  try{
   if(!gateway?.remote&&!connector?.status().running)throw Error();
   const {verifyPublicEndpoint}=await import('./live-public-tls.mjs');
   const readiness=server.readiness(),route=gateway.remote?gateway:gateway.relay;
   await Promise.all([verifyPublicEndpoint(readiness.url,{readinessId:readiness.readinessId}),verifyPublicEndpoint(route.probe,{sessionId:route.sessionId},configuration.origin)]);
   return {join};
  }catch{return {relayError:'Public HTTPS is not verified. Check the tunnel, DNS and certificates for both hostnames, then click Check live session.'};}
 }
 async function liveStatus(){
  const status=gateway.status(),verified=await publicJoin();
  const routeKinds=status.routeKinds.filter(id=>id!=='relay'||!verified.relayError);
  return {...status,running:routeKinds.length>0,routeKinds,connector:connector?{...connector.status(),publicVerified:!verified.relayError}:undefined,...verified,...(verified.relayError&&routeKinds.includes('direct')?{join:configuration.origin+'/join'}:{})};
 }
 async function stopConnector(){if(connector){const current=connector;connector=undefined;await current.stop();}}
 async function stopNearby(){
  await nearby?.stop();nearbyProject=undefined;nearbyAddress=undefined;
  if(nearbyOriginal){await server?.stop();server=undefined;({configuration,deployment}=nearbyOriginal);nearbyOriginal=undefined;}
 }
 async function nearbyAction(projectId,action,value){
  nearby??=createNearby?await createNearby():(await import('./nearby-network.mjs')).createNearbyNetwork();
  if(action==='dev-nearby-status')return nearby.status();
  if(action==='dev-nearby-probe')return nearby.probe();
  if(nearbyProject&&nearbyProject!==projectId)throw Error('Nearby networking belongs to another project.');
  if(action==='dev-nearby-start'){const result=await nearby.start();nearbyProject=projectId;return result;}
  if(action==='dev-nearby-use'){
   if(gateway)throw Error('Stop Sharing before switching network interfaces.');
   const selected=(await import('./nearby-address.mjs')).nearbyAddress(value.address).address;
   const previousAddress=nearbyAddress;nearbyAddress=selected;
   try{
    await setup();
    if(!configuration||!deployment?.directOrigin)throw Error('Configure trusted LAN enrollment and preview HTTPS first.');
    const names=[configuration.origin,deployment.directOrigin].map(origin=>new URL(origin).hostname);
    const result=await nearby.bindDNS(selected,names);
    nearbyOriginal??={configuration,deployment};
    await server?.stop();server=undefined;configuration={...configuration,bindAddress:selected};nearbyProject=projectId;
    return {...result,join:configuration.origin+'/join',message:'Local DNS is ready. Devices must use this address as their Wi-Fi DNS server; secure/private DNS may bypass it. Existing HTTPS names and enrollment identity are unchanged.'};
   }catch(error){nearbyAddress=previousAddress;throw error;}
  }
  throw Error('Unsupported nearby network operation.');
 }
 async function run(projectId,action,value={}){if(action==='dev-nearby-stop'){if(nearbyProject&&nearbyProject!==projectId)throw Error('Nearby networking belongs to another project.');if(gateway?.projectId===projectId){await gateway.stop();gateway=undefined;await stopConnector();}await stopNearby();return nearby?.status()??{wifiRunning:false,interfaces:[],dns:null};}if(action==='dev-stop'){if(gateway?.projectId===projectId){await gateway.stop();gateway=undefined;await stopConnector();}if(nearbyProject===projectId)await stopNearby();return {running:false};}if(action.startsWith('dev-'))await (await getStore()).withContentAuthority(null,projectId,undefined,a=>{if(!a.canWrite||a.contentWriteFence)throw Error('Active project write access required.');});else await authorize(projectId);if(action.startsWith('dev-nearby-'))return nearbyAction(projectId,action,value);await setup();
  if(action==='dev-status'&&gateway?.projectId===projectId&&gateway.status)return liveStatus();
  if(action==='dev-status'&&gateway?.projectId===projectId&&gateway.remote){const verified=await publicJoin();return {running:Boolean(verified.join),remote:true,...(verified.join?{origin:gateway.origin}:{}),connector:connector?.status(),...verified};}
  if(action==='dev-status')return {configurationError:deploymentError,configured:Boolean(deployment),running:gateway?.projectId===projectId,remote:gateway?.projectId===projectId?gateway.remote:undefined,origin:gateway?.projectId===projectId?gateway.origin:undefined,connector:gateway?.projectId===projectId?connector?.status():undefined};
  if((action==='dev-configure'||action==='configure')&&nearbyOriginal)throw Error('Stop nearby networking before changing saved HTTPS deployment.');
  if(action==='dev-configure'){
   if(gateway)throw Error('Stop sharing before changing deployment.');
   if(!configuration)throw Error('Configure trusted enrollment HTTPS first.');
   const next=(await import('./live-share.mjs')).validateLiveDeployment({directOrigin:value.directOrigin,relayOrigin:value.relayOrigin,relayPort:Number(value.port)},configuration);
   if(next.relayOrigin){
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.tunnelId))throw Error('Enter the existing production named tunnel UUID.');
    const binary=await dialog.showOpenDialog(parent(),{title:'Select installed cloudflared executable',properties:['openFile'],filters:[{name:'Connector',extensions:['exe']}]});
    if(binary.canceled)throw Error('Connector selection cancelled.');
    const credentials=await dialog.showOpenDialog(parent(),{title:'Select existing named tunnel credentials JSON',properties:['openFile'],filters:[{name:'Credentials',extensions:['json']}]});
    if(credentials.canceled)throw Error('Credentials selection cancelled.');
    Object.assign(next,{tunnelId:value.tunnelId,executable:binary.filePaths[0],credentialsFile:credentials.filePaths[0]});
   }
   await (await getStore()).withContentAuthority(null,projectId,undefined,async a=>{if(!a.canWrite||a.contentWriteFence)throw Error('Project authority changed.');const {writeAtomic}=await import('./secure-content-store.mjs');await fs.mkdir(directory(),{recursive:true});await writeAtomic(path.join(directory(),'live-deployment.json'),{version:1,sealed:(await protection()).seal(JSON.stringify(next))});deployment=next;deploymentError=undefined;});
   return {running:false,configured:true};
  }
  if(action==='dev-tunnel'){
   if(!gateway||gateway.projectId!==projectId||!gateway.remote)throw Error('Start this project in tunnel mode first.');
   if(connector)throw Error('Stop the active share before starting another connector.');
   const binary=await dialog.showOpenDialog(parent(),{title:'Select installed cloudflared executable',properties:['openFile'],filters:[{name:'Cloudflare connector',extensions:['exe']}]});
   if(binary.canceled)throw Error('Connector selection cancelled.');
   const credentials=await dialog.showOpenDialog(parent(),{title:'Select existing named tunnel credentials JSON',properties:['openFile'],filters:[{name:'Tunnel credentials',extensions:['json']}]});
   if(credentials.canceled)throw Error('Credentials selection cancelled.');
   connector=await (await getStore()).withContentAuthority(null,projectId,undefined,async authority=>{if(!authority.canWrite||authority.contentWriteFence)throw Error('Project permission changed while selecting the connector.');return(await import('./live-tunnel.mjs')).startNamedTunnel({executable:binary.filePaths[0],credentialsFile:credentials.filePaths[0],tunnelId:value.tunnelId,origin:gateway.origin,port:gateway.port,enrollment:{origin:configuration.origin,port:Number(new URL(configuration.origin).port||443)},configuration,directory:directory()});});
   const verified=await publicJoin();
   return {running:Boolean(verified.join),remote:true,...(verified.join?{origin:gateway.origin}:{}),connector:connector.status(),...verified};
  }
  if(managed&&(action==='dev-start'||action==='start')&&!gateway){
   const installed=await require('./managed-lan.cjs').loadManagedLan(directory(),{address:nearbyAddress});
   if(!installed)throw Error('Managed LAN identity unavailable.');
   if(configuration.certificate!==installed.configuration.certificate||configuration.bindAddress!==installed.configuration.bindAddress){await server?.stop();server=undefined;}
   ({configuration,deployment}=installed);
  }
  if(action==='dev-start'){
   if(gateway)throw Error('Stop the active live share first.');if(!server?.state().listening){if(!configuration)throw Error('Configure trusted enrollment HTTPS first.');server??=(await import('./browser-enrollment-https.mjs')).createEnrollmentHTTPS(configuration,enrollment,()=>deployment?[deployment.directOrigin,deployment.relayOrigin].filter(Boolean):gateway?[gateway.origin]:[]);await server.start();}
   if(!deployment&&!value.origin)throw Error(deploymentError||'Save the one-time trusted preview deployment first.');
   const project=(await getProjects()).projects.find(p=>p.id===projectId&&!p.archivedAt);if(!project?.localRoot)throw Error('Connect the running project folder first.');
   const remote=value.remote===true,port=remote?Number(value.port):undefined;if(remote&&(!Number.isInteger(port)||port<1024||port>65535))throw Error('Invalid tunnel connector port.');
   const options={url:value.url,origin:value.origin,remote,listenPort:port,configuration,enrollmentOrigin:configuration.origin,root:project.localRoot,projectId,
    authorize:async(actor,id)=>{const current=(await getProjects()).projects.find(p=>p.id===id&&!p.archivedAt);if(current?.localRoot!==project.localRoot)throw Error('Project unavailable.');for(const member of [null,actor])await (await getStore()).withContentAuthority(member,id,undefined,a=>{if(!a.canWrite||a.contentWriteFence)throw Error('Active project member required.');return true;});}};
   if(deployment&&!value.origin){
    gateway=await(await import('./live-share.mjs')).startLiveShare({...options,deployment});
    let relayError;
    if(gateway.relay){try{connector=await(await import('./live-tunnel.mjs')).startNamedTunnel({...deployment,origin:gateway.relay.origin,port:gateway.relay.port,enrollment:{origin:configuration.origin,port:Number(new URL(configuration.origin).port||443)},configuration,directory:directory()});}catch{relayError='Production relay connector unavailable. Direct access, if configured, remains available.';}}
    return {...await liveStatus(),...(relayError?{relayError}:{})};
   }
   gateway=await(await import('./live-dev-gateway.mjs')).startDevGateway({...options,sessionId:require('node:crypto').randomUUID()});
   const url=new URL(gateway.origin);
   const verified=await publicJoin();
   return {running:Boolean(verified.join),remote,...(verified.join?{origin:gateway.origin}:{}),...verified,...(remote?{tunnelRule:{hostname:url.hostname,service:'https://127.0.0.1:'+port,originRequest:{originServerName:url.hostname,httpHostHeader:url.host,noTLSVerify:false}}}:{})};
  }
  if(action==='configure'){const certificate=await pick('HTTPS server certificate chain (hostname-valid, browser-trusted)',65536),key=await pick('Matching HTTPS private key (kept OS-protected)',32768);const config={origin:value.origin,certificate,key};const module=await import('./browser-enrollment-https.mjs');module.validateEnrollmentTLS(config);await gateway?.stop();gateway=undefined;await stopConnector();await server?.stop();server=undefined;const {writeAtomic}=await import('./secure-content-store.mjs');await fs.mkdir(directory(),{recursive:true});await writeAtomic(path.join(directory(),'browser-https.json'),{version:1,sealed:(await protection()).seal(JSON.stringify(config))});configuration=config;managed=false;}
  else if(action==='start'){if(!configuration)throw Error('Import a hostname-valid browser-trusted HTTPS certificate first.');server??=(await import('./browser-enrollment-https.mjs')).createEnrollmentHTTPS(configuration,enrollment,()=>deployment?[deployment.directOrigin,deployment.relayOrigin].filter(Boolean):gateway?[gateway.origin]:[]);await server.start();}
  else if(action==='stop'){await gateway?.stop();gateway=undefined;await stopConnector();await server?.stop();server=undefined;await stopNearby();}
  else if(['invite','list','approve','deny','revoke'].includes(action)){if(action==='invite'&&!server?.state().listening)throw Error('Start HTTPS before issuing an invitation.');if(action==='invite'&&(gateway?.remote||deployment?.relayOrigin)){const {verifyPublicOrigin}=await import('./live-public-tls.mjs');await verifyPublicOrigin(configuration.origin);}return enrollment.local(projectId,action,value);}
  else if(action!=='status')throw Error('Unsupported browser enrollment action.');
  return{configured:Boolean(configuration),origin:configuration?.origin??null,listening:server?.state().listening??false,fingerprint:configuration?(await import('./browser-enrollment-https.mjs')).validateEnrollmentTLS(configuration).fingerprint:null};
 }
 const controller=(projectId,action,value)=>{const result=serial.then(()=>run(projectId,action,value));serial=result.catch(()=>{});return result;};
 controller.withInventoryEvidence=async(scope,operation)=>{await setup();return enrollment.withInventoryEvidence(scope,operation);};
 return controller;
};

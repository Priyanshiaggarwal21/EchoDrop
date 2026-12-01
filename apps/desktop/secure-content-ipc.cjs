const path = require('node:path');
function installSecureContent({ ipcMain, trusted, getStore, service, contentStore, directory, parent, dialog, safeStorage, getIntentionClient, getContractClient, getEnvironmentClient, getPulseClient, getProjects, runtimeStore, dnaStore, guardianStore, intentionStore, inventoryStore, recovery, testingController, testingStore, setGuardianQueue }) {
  let receiver, saving = false, queue, running = false, capturingEnvironment = false;
  const protection = () => import('./participant-identity.mjs').then(m => m.osIdentityProtection(safeStorage));
  const executeFor = async (localProjectId, target, command) => {
    await (await getStore()).snapshot(localProjectId);
    (await import('./delivery-queue.mjs')).validateTarget(target, localProjectId);
    const request = { ...command, version: 1, projectId: target.projectId, ...(target.contextId ? { contextId: target.contextId } : {}) };
    const value = target.mode === 'local' ? await (await contentStore()).handle(null, request) : await (await service()).query(target.fingerprint, target.host, target.port, request);
    return (await import('./secure-content-reply.mjs')).contentReply(request, value);
  };
  const getQueue = () => queue ||= Promise.all([import('./delivery-queue.mjs'), protection()]).then(([m, protector]) => m.createDeliveryQueue(path.join(directory(), 'queue'), { protection: protector, authorize: async id => (await getStore()).snapshot(id), execute: executeFor }));
  setGuardianQueue?.(getQueue);
  // One chunk per tick; no app-closed or always-on delivery promise.
  const timer = setInterval(async () => { if (running) return; running = true; try { await (await getQueue()).tick(); } catch { /* Queue UI surfaces fail-closed storage errors. */ } finally { running = false; } }, 2000);
  timer.unref();
  const getReceiver = () => receiver ||= import('./secure-content-receiver.mjs').then(({ createContentReceiver }) => protection().then(protector => createContentReceiver(path.join(directory(), 'received'), protector)));
  ipcMain.handle('workspace:secure-content', async (event, localProjectId, action, payload = {}) => {
    trusted(event);
    const collaboration = await getStore(); await collaboration.snapshot(localProjectId);
    if(action==='intent-handoff'){
      const target=payload.target;(await import('./delivery-queue.mjs')).validateTarget(target,localProjectId);if(Object.keys(payload).some(k=>!['target','operation'].includes(k)))throw Error('Invalid handoff fields.');
      const query={version:1,action,projectId:target.projectId,...(target.contextId?{contextId:target.contextId}:{}),operation:payload.operation};
      return target.mode==='local'?(await intentionStore()).handle(null,query):(await service()).query(target.fingerprint,target.host,target.port,query);
    }
    if(action==='context-find'){
      const target=payload.target;(await import('./delivery-queue.mjs')).validateTarget(target,localProjectId);
      if(target.mode!=='local'||Object.keys(payload).some(k=>!['target','text'].includes(k)))throw Error('Context Finder currently supports the selected hosted project only.');
      const q={version:1,projectId:target.projectId,...(target.contextId?{contextId:target.contextId}:{})};
      return(await import('./context-finder.mjs')).findProjectContext(collaboration,q.projectId,q.contextId,payload.text,{
        revocations:async()=>({items:q.contextId?[]:(await collaboration.revocationHistory(null,q.projectId)).map(r=>({id:r.id,title:r.guardian?'Never-provisioned project member departed':'Project access revoked',summary:r.committedAt+' '+r.principalId+' '+(r.guardian?'Verified empty scoped obligations; host authority unchanged.':'Project access only; device obligations and host authority unchanged.')}))}),
        migration:async()=>({items:q.contextId?[]:(await collaboration.migrationHistory(null,q.projectId)).map(e=>({id:e.id,title:e.action+' '+e.status,summary:e.at+' Preparation evidence only; host authority unchanged.'}))}),
        recovery:async()=>({items:q.contextId?[]:(await recovery.run(localProjectId,'recovery-history',{target})).map(r=>({id:r.operationId,title:'Metadata restored '+r.fields.join(', '),summary:r.appliedAt+' '+(r.currentMatches?'committed result still matches':'project changed since restore')}))}),
        fileRecovery:async()=>{const p=await recovery.fileEvidence(null,q);return {items:p?[...p.operations.map(o=>({id:o.id,title:'File restore '+o.status,summary:o.finishedAt??o.createdAt})),...p.snapshots.filter(s=>s.portable).map(s=>({id:s.id,title:'Portable recovery imported',summary:'Content copy from '+s.portable.sourceProjectId})),...(p.metadataOperations??[]).map(o=>({id:o.id,title:'Portable metadata restore '+o.status,summary:o.appliedAt??''}))]:[]};},
        files:async()=>({items:(await(await contentStore()).handle(null,{...q,action:'content-list'})).map(r=>({id:r.id,title:r.name,summary:r.state}))}),
        history:async()=>{const p=await(await dnaStore()).handle(null,{...q,action:'dna-read',since:0,limit:50});return {more:p.more,items:p.events.map(e=>({id:e.id,title:e.type+' '+(e.facts.action??e.facts.status??''),summary:JSON.stringify(e.facts)}))};},
        testing:async()=>{const p=await(await testingStore()).handle(null,{...q,action:'testing-read'});return {items:[...p.records.map(r=>({id:r.id,title:r.fields.title??r.kind,summary:r.kind+' '+r.status})),...p.decisions.map(d=>({id:d.id,title:'Release '+d.action,summary:d.reason})),...p.exchangeRequests.map(r=>({id:r.id,title:'Testing request '+r.status,summary:r.coverage.join(', ')})),...p.artifacts.filter(a=>a.shared&&!a.purged).map(a=>({id:a.id,title:a.name,summary:'Verified evidence '+a.sha256.slice(0,12)}))]};},
        handoffs:async()=>{const work=await(await intentionStore()).handle(null,{...q,action:'intent-sync',since:0});const workItems=work.records.filter(r=>r.handoffs?.length).map(r=>({id:r.id,title:'Work responsibility handoff',summary:r.handoffs.map(h=>h.status+' '+h.fromId+' '+h.toId).join(' ')}));const p=await(await guardianStore()).handle(null,{...q,action:'guardian-list',since:0});return {more:p.more||work.more,items:[...workItems,...p.records.map(r=>({id:r.id,title:r.proposal,summary:(r.departureReceipt?'Project membership departure completed. ':r.administrativeReceipt?'Administrative step-down completed; host unchanged. ':r.status+' ')+r.actions.join(' ')}))]};}
      });
    }
    if(typeof action==='string'&&action.startsWith('lab-')&&testingController)return testingController.run(localProjectId,action.slice(4),payload);
    if(['inventory-list','inventory-publish','inventory-settle'].includes(action)){
      if(Object.keys(payload).some(k=>!['target',...(action==='inventory-settle'?['operation']:[])].includes(k)))throw Error('Inventory accepts scoped references only, never client-supplied evidence.');
      const target=payload.target;(await import('./delivery-queue.mjs')).validateTarget(target,localProjectId);
      if(action!=='inventory-publish'){
        if(action==='inventory-settle')(await import('../../packages/core/dependency-settlement.mjs')).validateSettlementRequest(payload.operation);
        const query={version:1,action,projectId:target.projectId,...(target.contextId?{contextId:target.contextId}:{}),...(action==='inventory-settle'?{operation:payload.operation}:{})};
        const result=target.mode==='local'?await(await inventoryStore()).handle(null,query):await(await service()).query(target.fingerprint,target.host,target.port,query);
        return(await import('../../packages/core/dependency-inventory.mjs')).validateInventoryView(result,target);
      }
      return(await import('./dependency-inventory.mjs')).publishDependencyInventory({localProjectId,target,collaboration,queue:await getQueue(),receiver:await getReceiver(),query:async(t,q)=>(await service()).query(t.fingerprint,t.host,t.port,q)});
    }
    if((typeof action==='string'&&action.startsWith('recovery-files-'))||['recovery-history','recovery-list','recovery-create','recovery-preview','recovery-forget','recovery-restore'].includes(action))return recovery.run(localProjectId,action,payload);
    if(['guardian-departure-execute','guardian-admin-execute','guardian-list','guardian-create','guardian-update','guardian-review','guardian-cancel','guardian-request-approval','guardian-approve','guardian-reject','guardian-accept','guardian-decline'].includes(action)){
      const target=payload?.target;(await import('./delivery-queue.mjs')).validateTarget(target,localProjectId);
      const query={version:1,action,projectId:target.projectId,...(target.contextId?{contextId:target.contextId}:{}),since:payload.since??0,...(payload.operation?{operation:payload.operation}:{})};
      const reply=target.mode==='local'?await(await guardianStore()).handle(null,query):await(await service()).query(target.fingerprint,target.host,target.port,query);
      return (await import('../../packages/core/guardian.mjs')).validateGuardianReply(reply,target);
    }
    if(['dna-read','dna-detail'].includes(action)){
      const target=payload?.target;const {validateTarget}=await import('./delivery-queue.mjs');validateTarget(target,localProjectId);
      const query={version:1,action,...(action==='dna-detail'?{id:payload.id}:{}),projectId:target.projectId,...(target.contextId?{contextId:target.contextId}:{}),since:payload.since??0,...(payload.epoch?{epoch:payload.epoch}:{}),...(payload.type?{type:payload.type}:{}),limit:25};
      const reply=target.mode==='local'?await(await dnaStore()).handle(null,query):await(await service()).query(target.fingerprint,target.host,target.port,query);
      return action==='dna-detail'?(await import('../../packages/core/dna-relationships.mjs')).validateDnaDetail(reply,target,payload.id):(await import('../../packages/core/project-dna.mjs')).validateDnaReply(reply,target);
    }
    if (typeof action === 'string' && action.startsWith('runtime-')){
      const target=payload?.target;
      if(!runtimeStore||target?.mode!=='local'||target.projectId!==localProjectId||Object.keys(target).some(k=>!['mode','projectId','contextId'].includes(k)))throw Error('Runtime execution is available only for this desktop’s hosted project/context.');
      return (await runtimeStore()).run(localProjectId,target.contextId,action.slice(8),payload);
    }
    if (action === 'contract-verify' || action === 'environment-compare') {
      const target=payload?.target;
      (await import('./delivery-queue.mjs')).validateTarget(target,localProjectId);
      if (typeof payload.bindingId !== 'string' || typeof payload.leftId !== 'string' || typeof payload.rightId !== 'string') throw Error('Select two synchronized records before verifying compatibility.');
      const client=action === 'contract-verify' ? await getContractClient() : await getEnvironmentClient();
      const view=await client.local(localProjectId,'view',{id:payload.bindingId});
      const left=view.records.find(record=>record.id===payload.leftId),right=view.records.find(record=>record.id===payload.rightId);
      if(!left||!right)throw Error('The selected records are no longer available in the authorized synchronized scope.');
      if(action === 'contract-verify' && left.fields.side === right.fields.side) throw Error('Choose one frontend expected contract and one backend implemented contract.');
      const report=action === 'contract-verify'
        ? (await import('../../packages/core/contract-compatibility.mjs')).compareContracts(left.fields.document,right.fields.document)
        : (await import('../../packages/core/environments.mjs')).compareEnvironments(left.fields,right.fields);
      if(getPulseClient){
        const pulse=await getPulseClient();
        const binding=await pulse.local(localProjectId,'attach',{target});
        await pulse.local(localProjectId,'refresh',{id:binding.id});
        await pulse.tick(binding.id);
      }
      return {version:1,kind:action==='contract-verify'?'contract':'environment',leftId:left.id,rightId:right.id,leftVersion:left.contentVersion,rightVersion:right.contentVersion,report,retainedInProjectHistory:true};
    }
    if (typeof action === 'string' && action.startsWith('pulse-') && getPulseClient) {
      const client = await getPulseClient();
      const value = await client.local(localProjectId, action.slice(6), payload);
      if (['pulse-attach','pulse-refresh','pulse-submit','pulse-rebase'].includes(action)) { await client.tick(value.id); return client.local(localProjectId, 'view', {id:value.id}); }
      return value;
    }
    if (action === 'environment-capture') {
      if (capturingEnvironment) throw Error('An environment capture is already running.');
      capturingEnvironment = true;
      try {
        const projects = await getProjects();
        const project = projects.projects.find(item => item.id === localProjectId);
        if (!project) throw Error('Project is unavailable.');
        return await (await import('./environment-capture.mjs')).captureEnvironment(project.localRoot, payload);
      } finally { capturingEnvironment = false; }
    }
    if (typeof action === 'string' && action.startsWith('environment-') && getEnvironmentClient) return (await getEnvironmentClient()).local(localProjectId, action.slice(12), payload);
    if (typeof action === 'string' && action.startsWith('contract-') && getContractClient) return (await getContractClient()).local(localProjectId, action.slice(9), payload);
    if (typeof action === 'string' && action.startsWith('intent-') && getIntentionClient) return (await getIntentionClient()).local(localProjectId, action.slice(7), payload);
    if (action.startsWith('queue-')) {
      const queue = await getQueue();
      if (action === 'queue-retention') return queue.retention(localProjectId,payload.days);
      if (action === 'queue-cleanup') return queue.cleanup(localProjectId);
      if (action === 'queue-list') return queue.list(localProjectId);
      if (action === 'queue-create') return queue.create(localProjectId, payload.target, payload.meta);
      if (action === 'queue-stage') {
        if (!(payload.bytes instanceof ArrayBuffer) || payload.bytes.byteLength > 1024 * 1024) throw Error('Invalid staged chunk.');
        return queue.stage(localProjectId, payload.id, payload.index, Buffer.from(payload.bytes));
      }
      if (['queue-commit','queue-pause','queue-resume','queue-cancel','queue-archive'].includes(action)) return queue.control(localProjectId, payload.id, action.slice(6));
      throw Error('Unsupported queue action.');
    }
    if (action === 'setup') {
      const snapshot = await collaboration.snapshot(localProjectId), remote = await collaboration.remoteStatus();
      return { scopes: [{ projectId: localProjectId, projectName: 'Project files', role: snapshot.role === 'guest' ? 'guest' : 'member' }, ...snapshot.contexts.map(context => ({ projectId: localProjectId, projectName: 'Project files', contextId: context.id, contextName: context.name, role: context.access.canContribute ? 'member' : 'guest' }))], peers: remote.peers.filter(peer => peer.status === 'active').map(peer => ({ fingerprint: peer.fingerprint, displayName: peer.displayName })), ...(await service()).state() };
    }
    const target = payload?.target;
    if (!target || !['local','remote'].includes(target.mode) || Object.keys(target).some(key => !['mode','projectId','contextId','fingerprint','host','port'].includes(key)) || (target.mode === 'local' && (target.projectId !== localProjectId || target.fingerprint !== undefined || target.host !== undefined || target.port !== undefined))) throw Error('Invalid secure content destination.');
    const transport = await service();
    if (action === 'scopes') {
      if (target.mode !== 'remote') throw Error('Choose a verified remote host.');
      const result = await transport.query(target.fingerprint, target.host, target.port, { version: 1, action: 'access' });
      return (await import('./remote-reply.mjs')).validateRemoteReply(result);
    }
    const execute = command => executeFor(localProjectId, target, command);
    if (action === 'operate') {
      const command = payload.command;
      if (!command || !['content-info','content-list','content-create','content-status','content-chunk','content-complete','content-cancel','content-archive'].includes(command.action) || 'projectId' in command || 'contextId' in command || 'version' in command) throw Error('Unsupported content action.');
      if (command.action === 'content-chunk') {
        if (!(payload.bytes instanceof ArrayBuffer) || payload.bytes.byteLength > 1024 * 1024 || 'data' in command) throw Error('Invalid chunk payload.');
        return execute({ ...command, data: Buffer.from(payload.bytes).toString('base64') });
      }
      return execute(command);
    }
    if (!['receive-start','receive-chunk','receive-finish','receive-cleanup'].includes(action)) throw Error('Unsupported secure content action.');
    const { contentId } = await import('../../packages/transfer/secure-content.mjs');
    if (!contentId(payload.id)) throw Error('Invalid shared file.');
    const request = { id: payload.id };
    const cache = await getReceiver();
    if (action === 'receive-cleanup') return cache.cleanup(target,request,execute);
    if (action === 'receive-start') return cache.start(target, request, execute);
    if (action === 'receive-chunk') return cache.chunk(target, { ...request, index: payload.index }, execute);
    if (saving || !dialog) throw Error('A destination dialog is unavailable or already open.');
    saving = true;
    try { return await cache.finish(target, request, execute, async () => {
      const result = await dialog.showOpenDialog(parent(), { title: 'Save verified content in a new EchoDrop folder', properties: ['openDirectory','createDirectory'] });
      return result.canceled ? null : result.filePaths[0];
    }); } finally { saving = false; }
  });
}
module.exports = { installSecureContent };

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {createCollaborationStore} from './collaboration-store.mjs';
import {createRemoteTransport} from './remote-transport.mjs';
import {createTestCredentials} from './test-credentials.mjs';
import {readCertificate} from './remote-identity.mjs';
import {createTestingLabStore} from './testing-lab-store.mjs';
import {labFields} from '../../packages/core/testing-lab.mjs';

test('Testing Lab uses pinned TLS and accepted scope authority; remote clients cannot forge execution or bypass revocation',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-lab-tls-')),transports=[];t.after(async()=>{for(const transport of transports)await transport.stop();assert.equal(path.dirname(root),os.tmpdir());assert(path.basename(root).startsWith('echodrop-lab-tls-'));await fs.rm(root,{recursive:true,force:true});});
 const seals=new Map(),protection={seal:s=>{const id=randomUUID();seals.set(id,s);return id;},open:id=>{if(!seals.has(id))throw Error('Unavailable');return seals.get(id);}};
 async function endpoint(name){const projectId=randomUUID(),otherId=randomUUID(),store=createCollaborationStore(path.join(root,name+'.json'),async()=>({projects:[{id:projectId,name:'Test project'},{id:otherId,name:'Other project'}]}),undefined,protection);await store.snapshot(projectId);await store.snapshot(otherId);const credentials=await createTestCredentials('EchoDrop TEST ONLY lab '+name);await store.remoteLocal(projectId,'import-identity',credentials);return {projectId,otherId,store,certificate:credentials.certificate,fingerprint:readCertificate(credentials.certificate).fingerprint};}
 const host=await endpoint('host'),peer=await endpoint('peer');
 async function trust(a,b){await a.store.remoteLocal(a.projectId,'create-invitee',{displayName:'Lab tester'});const person=(await a.store.snapshot(a.projectId)).directory.filter(p=>p.kind==='record').at(-1);await a.store.remoteLocal(a.projectId,'trust-peer',{certificate:b.certificate,fingerprint:b.fingerprint,principalId:person.id});return person.id;}
 const tester=await trust(host,peer);await trust(peer,host);const lab=createTestingLabStore(path.join(root,'lab.json'),host.store,{protection});
 const server=createRemoteTransport(host.store,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,lab.handle),client=createRemoteTransport(peer.store);transports.push(server,client);const {port}=await server.start();const query=q=>client.query(host.fingerprint,'127.0.0.1',port,q),read={version:1,action:'testing-read',projectId:host.projectId};await assert.rejects(query(read));
 const draft=(await host.store.execute(host.projectId,{action:'prepare-invitation-draft',recipientId:tester,role:'member',expiresAt:null})).invitationDrafts.at(-1);await host.store.remoteLocal(host.projectId,'offer',{invitationId:draft.id});await host.store.remoteRequest(peer.fingerprint,{version:1,action:'accept',invitationId:draft.id});
 const initial=await query(read);assert.equal(initial.principalId,tester);const operation={id:randomUUID(),kind:'create',recordId:randomUUID(),baseVersion:0,authorityRevision:initial.authorityRevision,value:{kind:'case'},fields:labFields('case',{title:'TLS case',steps:['observe result']})};const result=await query({...read,action:'testing-mutate',operation});assert.equal(result.records[0].authorId,tester);assert.equal((await query({...read,action:'testing-mutate',operation})).replayed,true);
 await assert.rejects(query({...read,projectId:host.otherId}));await assert.rejects(query({...read,action:'testing-mutate',operation:{...operation,id:randomUUID(),kind:'runner-start',value:{state:'passed'}}}));
 const buildOp={id:randomUUID(),kind:'create',recordId:randomUUID(),baseVersion:0,authorityRevision:initial.authorityRevision,value:{kind:'build'},fields:labFields('build',{title:'Registered web build'})};await query({...read,action:'testing-mutate',operation:buildOp});const runView=await query({...read,action:'testing-mutate',operation:{id:randomUUID(),kind:'run-start',recordId:randomUUID(),baseVersion:0,authorityRevision:initial.authorityRevision,value:{buildId:buildOp.recordId,scenarioId:operation.recordId,environment:'manually observed test browser',sourceFingerprint:'forged'}}});assert.equal(runView.runs[0].provenance.authenticatedSource,peer.fingerprint);assert.equal(runView.runs[0].provenance.deviceClaim,'unverified observation');
 await host.store.remoteLocal(host.projectId,'revoke',{invitationId:draft.id});await assert.rejects(query(read));const retained=await lab.handle(null,read);assert.equal(retained.records[0].id,operation.recordId);assert.equal(retained.records[0].authorId,tester);
});

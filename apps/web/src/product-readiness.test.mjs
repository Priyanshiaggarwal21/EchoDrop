import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {inventoryPresentation,settlementOperation} from './inventory-ui.mjs';
import {localScopeKey,PROJECT_TOOLS} from './project-tools.mjs';
import {INVENTORY_CATEGORIES,INVENTORY_UNKNOWN,knownDeviceCoverage} from '../../../packages/core/dependency-inventory.mjs';
import {settlementReadiness} from '../../../packages/core/dependency-settlement.mjs';
import {captureDependencies,emptySettlementJournal} from '../../desktop/dependency-settlement.mjs';

async function fixture(fact={id:randomUUID(),category:'inbound-deliveries',state:'inbound-pending'}) {
 const now=Date.now(), at=new Date(now).toISOString(), projectId=randomUUID(), contextId=randomUUID();
 const report={version:1,evidenceVersion:1,projectId,contextId,nonce:randomUUID(),sourceFingerprint:Array(32).fill('AA').join(':'),sourcePrincipalId:randomUUID(),hostFingerprint:Array(32).fill('BB').join(':'),authorityRevision:'a'.repeat(64),generatedAt:at,role:'member',categories:INVENTORY_CATEGORIES.map(category=>({category,status:'OBSERVED'})),facts:[fact],unsupported:INVENTORY_UNKNOWN,complete:false};
 const journal=emptySettlementJournal();await captureDependencies(journal,{report,receivedAt:at},async()=>({binding:'b'.repeat(64)}),{now});
 const device={principalId:report.sourcePrincipalId,fingerprint:report.sourceFingerprint,status:'BLOCKED',report,provenance:'authenticated-report',firstObservedAt:at,lastTrustedObservation:at,participation:'CURRENT',unresolvedDependencies:true,decommission:'UNKNOWN'};
 const view={version:1,projectId,contextId,checkedAt:at,complete:false,unsupported:INVENTORY_UNKNOWN,devices:[device],dependencies:journal.observations,enrollments:[]};
 const update=()=>{device.settlement=settlementReadiness(device,view.dependencies);device.unresolvedDependencies=device.settlement.unresolved>0;view.coverage=knownDeviceCoverage(view.devices);};update();
 return {view,device,report,journal,now,update,target:{mode:'remote',projectId,contextId},observation:journal.observations[0]};
}

test('local tools choose the exact project/context and never fall back on revoked or unrelated scopes',()=>{
 const p=randomUUID(),c=randomUUID(),other=randomUUID(),scopes=[{projectId:other},{projectId:p},{projectId:p,contextId:c}];
 assert.equal(localScopeKey(scopes,p,c),`${p}:${c}`);assert.equal(localScopeKey(scopes,p),`${p}:`);
 assert.equal(localScopeKey(scopes,p,randomUUID()),'');assert.equal(localScopeKey([],p,c),'');
});
test('verification request contains exact immutable references and no client verification claim',async()=>{
 const f=await fixture(),id=randomUUID(),request=settlementOperation(f.view,f.target,f.observation.id,id,f.now);
 assert.deepEqual(request,{id,observationId:f.observation.id,observationDigest:f.observation.digest,sourceFingerprint:f.report.sourceFingerprint,authorityRevision:f.report.authorityRevision,policyVersion:'host-delivery-withdrawal-v1'});
 assert.deepEqual(settlementOperation(f.view,f.target,f.observation.id,id,f.now),request);
 assert.throws(()=>settlementOperation(f.view,{...f.target,projectId:randomUUID()},f.observation.id,id,f.now));
 assert.throws(()=>settlementOperation(f.view,{...f.target,contextId:randomUUID()},f.observation.id,id,f.now));
 assert.throws(()=>settlementOperation(f.view,f.target,randomUUID(),id,f.now));
});
test('stale authority, expiry, revocation and forged source binding cannot expose an enabled verification',async()=>{
 const f=await fixture();assert.equal(inventoryPresentation(f.view,f.target,f.now+300000).observations[0].canVerify,false);
 f.report.authorityRevision='c'.repeat(64);assert.equal(inventoryPresentation(f.view,f.target,f.now).observations[0].canVerify,false);
 delete f.device.report;f.device.status='REVOKED';f.device.participation='HISTORICAL';f.update();
 assert.equal(inventoryPresentation(f.view,f.target,f.now).observations[0].canVerify,false);assert.equal(f.device.settlement.unresolved,1);
 f.observation.sourceFingerprint=Array(32).fill('DD').join(':');assert.throws(()=>inventoryPresentation(f.view,f.target,f.now));
});
test('unsupported source queue, cache and saved-file observations never enable settlement',async()=>{
 for(const [category,state,status] of [['outbound-queue','pending','BLOCKED'],['inbound-deliveries','download-complete','OBSERVED'],['save-receipts','save-recorded','OBSERVED']]){
  const f=await fixture({id:randomUUID(),category,state});f.device.status=status;f.update();
  assert.equal(inventoryPresentation(f.view,f.target,f.now).observations[0].canVerify,false);
  assert.throws(()=>settlementOperation(f.view,f.target,f.observation.id,randomUUID(),f.now));
 }
});
test('new observations supersede action targets while preserving old immutable audit',async()=>{
 const f=await fixture();f.report.nonce=randomUUID();await captureDependencies(f.journal,{report:f.report,receivedAt:new Date(f.now).toISOString()},async()=>({binding:'b'.repeat(64)}),{now:f.now});f.update();
 assert.equal(f.view.dependencies.length,2);assert.equal(f.observation.history.at(-1).state,'INVALIDATED');
 assert.equal(inventoryPresentation(f.view,f.target,f.now).observations.length,1);
 assert.throws(()=>settlementOperation(f.view,f.target,f.observation.id,randomUUID(),f.now));
});
test('corrupt views fail closed and legacy missing settlement evidence does not invent readiness',async()=>{
 const f=await fixture();f.view.devices[0].settlement.knownDependencies='VERIFIED_SETTLED';assert.throws(()=>inventoryPresentation(f.view,f.target));
 const legacy={version:1,projectId:f.target.projectId,contextId:f.target.contextId,checkedAt:new Date().toISOString(),complete:false,unsupported:INVENTORY_UNKNOWN,devices:[]};
 assert.deepEqual(inventoryPresentation(legacy,f.target).observations,[]);
});

// Render the real components with the existing toolchain; no additional test dependency.
const compiled=await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {InventoryEvidence} from './apps/web/src/DependencyInventory';import {ProjectTransfers} from './apps/web/src/ProjectTransfers';export const evidence=(view,target)=>renderToStaticMarkup(<InventoryEvidence view={view} target={target} busy={false} onVerify={()=>{}}/>);export const tools=()=>{globalThis.window={echoDesktop:{secureContent:{run:async()=>{}}}};return renderToStaticMarkup(<ProjectTransfers projectId="test" onLocalContext={()=>{}} onMetadataRestored={async()=>{}}/>);};`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.css':'empty'},plugins:[{name:'existing-transfer-hash-export',setup(builder){builder.onLoad({filter:/browser-sha256\.js$/},async args=>({contents:await readFile(args.path,'utf8')+'\nexport { sha256File };',loader:'js'}));}}]});
const mod={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
test('rendered tools directory exposes real feature names and unavailable-scope guidance',()=>{
 const html=mod.exports.tools();for(const [,label] of PROJECT_TOOLS)assert(html.includes(label.replaceAll('&','&amp;')));
 assert(html.includes('choose an authorized scope'));assert(html.includes('href="#project-queue"'));
});
test('rendered evidence distinguishes browser participation, original report, history and UNKNOWN completion',async()=>{
 const f=await fixture();f.view.enrollments=[{kind:'browser',id:randomUUID(),fingerprint:'e'.repeat(64),status:'accepted',updatedAt:f.now,lastSeen:f.now,authorityRevision:f.report.authorityRevision,participationEvidence:'OBSERVED',inventory:'UNKNOWN',decommission:'UNKNOWN'}];
 const html=mod.exports.evidence(f.view,f.target);
 for(const text of ['Verify hosted withdrawal','Original report','Enrollment evidence','Inventory: UNKNOWN','completion: UNKNOWN','Immutable observation audit',f.observation.id,f.observation.fact.id])assert(html.includes(text),text);
 assert(!html.includes('Mark settled'));assert(!html.includes('Decommission complete'));
});

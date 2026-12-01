import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {LAB_FIELDS,labFields,labMissions} from '../../../packages/core/testing-lab.mjs';
const compiled=await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {TestingLab,MissionOutcomes,testingCompatibilityWarning,testingRunnerStatusLine,testingUnsupportedEnvironmentMessage} from './apps/web/src/TestingLab';export const render=()=>renderToStaticMarkup(<TestingLab projectId="local-association" target={{mode:'remote',projectId:'remote-project',contextId:'specific-context'}} api={{run:async()=>{throw Error('not during render');}}}/>);export const renderMissions=(records,history)=>renderToStaticMarkup(<MissionOutcomes section="Release confidence" records={records} history={history} disabled={false} onSubmit={()=>{}}/>);export {testingCompatibilityWarning,testingRunnerStatusLine,testingUnsupportedEnvironmentMessage};`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false});const mod={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
test('Testing Lab renders all functional screen entries with explicit remote scope and no simulated success',()=>{const html=mod.exports.render();for(const label of ['Testing Lab','Studio','Runs','Bugs','Builds &amp; matrix','Live rooms','Reality &amp; rehearsal','Test worlds','Evidence','Exchange','Release confidence','remote-project','specific-context'])assert(html.includes(label),label);assert(html.includes('No production deployment or remote code execution'));assert(html.includes('Authorized state is loading or unavailable'));assert(!html.includes('All tests passed'));});
test('editor defaults use real domain schemas and safe execution defaults',()=>{for(const [kind,fields]of Object.entries(LAB_FIELDS))assert.doesNotThrow(()=>labFields(kind,{...fields,title:'Example'}));assert.equal(LAB_FIELDS.world.adapter,'http-fixture');assert.equal(LAB_FIELDS.rehearsal.adapter,'guided-manual');assert.equal(LAB_FIELDS.criteria.requireArtifact,true);assert.throws(()=>labFields('case',{title:'x',execute:'rm -rf'}));});
test('adaptive missions expose their fields and provide outcome entry plus durable history UI',()=>{const mission={id:crypto.randomUUID(),kind:'mission',status:'active',fields:labFields('mission',{title:'First checkout',description:'Cover retry behavior',kind:'first-time'})},summary=labMissions([mission],[])[0];assert.equal(summary.code,'first-time');assert.equal(summary.detail,'Cover retry behavior');const html=mod.exports.renderMissions([mission],[{id:crypto.randomUUID(),outcome:'failed',buildId:'build',at:'now',notes:'Retry timed out'}]);for(const text of ['Record adaptive mission outcome','First checkout','passed','failed','blocked','skipped','Retry timed out'])assert(html.includes(text),text);});
test('build matrix warnings distinguish manual, local and imported evidence',()=>{
 const manual=mod.exports.testingCompatibilityWarning('mobile',{environment:'Android on 2G',provenance:{method:'manual'}});
 const local=mod.exports.testingCompatibilityWarning('desktop',{environment:'local win32 x64',provenance:{method:'local-runner'}});
 const imported=mod.exports.testingCompatibilityWarning('web',{environment:'external pytest',provenance:{method:'imported-runner',framework:'pytest'}});
 assert.match(manual,/not independently verified/);assert.match(local,/project folder on this host, not the registered desktop build artifact/);assert.match(imported,/authenticity and source\/build equivalence are unverified/);
});
test('framework status labels preserve detected, compatible, unsupported and unverified meanings',()=>{
 for(const state of ['detected','compatible','unsupported','unverified']){
  const line=mod.exports.testingRunnerStatusLine({id:'jest',version:'30.0.0',state,detection:'local metadata only',message:'Actionable next step'});
  assert(line.includes(`jest: ${state}`));assert(line.includes('Actionable next step'));
 }
 assert.match(mod.exports.testingUnsupportedEnvironmentMessage(),/To validate a registered build or device/);
});

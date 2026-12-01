import test from 'node:test';
import assert from 'node:assert/strict';
import {PROJECT_GROUPS,PROJECT_TOOLS,toolsForGroup,projectGroup,pulseSourceTarget} from './project-tools.mjs';
import {ENTRY,planNavigation,readNavigation,persistedProjectRoute,restoredProjectRoute} from './navigation.mjs';
const projectId='11111111-1111-4111-8111-111111111111',contextId='22222222-2222-4222-8222-222222222222';
test('all existing destinations remain reachable under the six approved groups',()=>{
 assert.deepEqual(PROJECT_GROUPS,['overview','build','test','collaborate','continuity','delivery']);
 const mapped=PROJECT_GROUPS.flatMap(toolsForGroup);assert.equal(mapped.length,PROJECT_TOOLS.length);
 assert.deepEqual(mapped.map(([id])=>id).sort(),PROJECT_TOOLS.map(([id])=>id).sort());
 assert.equal(projectGroup('teams'),'collaborate');assert.equal(projectGroup('collaboration'),'collaborate');
 assert.equal(projectGroup('tools'),'delivery');assert.deepEqual(toolsForGroup('all'),PROJECT_TOOLS);
});
test('Pulse evidence points to its source feature and project area',()=>{
 assert.deepEqual(pulseSourceTarget('intent'),{id:'pulse-source-intent',group:'collaborate'});
 assert.deepEqual(pulseSourceTarget('contract'),{id:'pulse-source-contract',group:'build'});
 assert.deepEqual(pulseSourceTarget('environment'),{id:'pulse-source-environment',group:'build'});
 assert.deepEqual(pulseSourceTarget('content'),{id:'pulse-source-content',group:'delivery'});
 assert.deepEqual(pulseSourceTarget('guardian'),{id:'pulse-source-guardian',group:'continuity'});
 assert.deepEqual(pulseSourceTarget('testing'),{id:'project-testing',group:'test'});
 assert.equal(pulseSourceTarget('unknown'),null);
});
test('group and exact scope survive reload; switching projects drops old context',()=>{
 for(const group of PROJECT_GROUPS.filter(g=>g!=='overview')){
  const route=planNavigation(ENTRY,'Project','files',projectId,false,group,contextId).route;
  assert.equal(readNavigation({echoNavigation:route}).contextId,contextId);
  const restored=restoredProjectRoute(JSON.stringify(persistedProjectRoute(route)));
  assert.equal(restored.projectSection,group);assert.equal(restored.contextId,contextId);
  const changed=planNavigation(route,'Project','files',contextId).route;
  assert.equal(changed.contextId,undefined);assert.equal(changed.activeContextId,undefined);
 }
});

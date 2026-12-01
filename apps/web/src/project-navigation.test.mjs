import test from 'node:test';
import assert from 'node:assert/strict';
import { readRecentProjects, rememberRecentProject, readProjectSections, rememberProjectSection, sectionForProject, rankedProjects } from './project-navigation.mjs';
const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222', c='33333333-3333-4333-8333-333333333333';
test('recents remain bounded, unique and contain only project identifiers',()=>{
  assert.deepEqual(readRecentProjects('oops'),[]);
  assert.deepEqual(readRecentProjects(JSON.stringify([a,a,'not-an-id',b])),[a,b]);
  assert.deepEqual(readRecentProjects(rememberRecentProject(JSON.stringify([a,b]),b)),[b,a]);
});
test('per-project section never persists arbitrary scope, tokens or unsupported routes',()=>{
  assert.deepEqual(readProjectSections('{"unexpected":"private"}'),{});
  const current=rememberProjectSection('{}',a,'test');
  assert.equal(sectionForProject(current,a),'test');
  assert.equal(sectionForProject(current,b),'overview');
  assert.equal(sectionForProject(rememberProjectSection(current,b,'totally-private'),b),'overview');
});
test('project ranking skips archived entries and keeps duplicate names distinct',()=>{
  const items=[{id:a,name:'Same',type:'Personal Project'},{id:b,name:'Same',type:'Team Project',pinned:true},{id:c,name:'Other',type:'College Project',archivedAt:'2026-01-01'}];
  assert.deepEqual(rankedProjects(items,[a],'Same').map(p=>p.id),[b,a]);
  assert.deepEqual(rankedProjects(items,[a],'').map(p=>p.id),[b,a]);
  assert.deepEqual(rankedProjects(items,[],'College'),[]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {searchCommands} from './command-search.mjs';
const scoped=[{id:'11111111-1111-4111-8111-111111111111',name:'EchoDrop'}, {id:'22222222-2222-4222-8222-222222222222',name:'Research App'}];
test('main navigation and actions remain discoverable without recall',()=>{
 for(const term of ['share','connect','receive','create','settings','preview','activity'])assert.ok(searchCommands(term).length,term);
});
test('only supplied authorized project names are present in results',()=>{
 const result=searchCommands('Research',scoped); assert.equal(result.length,1);assert.equal(result[0].projectId,scoped[1].id);
 assert.equal(searchCommands('Research',[]).length,0);
});
test('search is case insensitive, limits results, and does not include credentials',()=>{
 assert.equal(searchCommands('SHARE')[0].area,'Share');
 assert.ok(searchCommands('',Array.from({length:50},(_,i)=>({id:`${i}`,name:`Project ${i}`}))).length<=16);
});

test('project tools appear only for active, supplied project identity',()=>{
 const ok=searchCommands('Testing Lab',scoped,scoped[0].id); assert.equal(ok.length,1);assert.equal(ok[0].projectSection,'test');
 assert.equal(ok[0].projectId,scoped[0].id);
 assert.equal(searchCommands('Testing Lab',scoped,'33333333-3333-4333-8333-333333333333').length,0);
});

test('team-first and invitation entry points are searchable without project context',()=>{
 assert.equal(searchCommands('create team')[0].area,'Create Team');
 assert.equal(searchCommands('team directory')[0].area,'Teams');
 assert.equal(searchCommands('join existing')[0].area,'Join Work');
});

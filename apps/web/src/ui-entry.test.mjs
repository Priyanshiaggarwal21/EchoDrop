import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveInitialNavigation} from './ui-entry.mjs';
import {ENTRY} from './navigation.mjs';
const project={screen:'Project',mode:'files',depth:2,previous:'Home',projectId:'11111111-1111-4111-8111-111111111111'};
test('first launch shows welcome before entry',()=>assert.deepEqual(resolveInitialNavigation(ENTRY,false),ENTRY));
test('returning launch skips marketing welcome but does not invent authentication',()=>assert.deepEqual(resolveInitialNavigation(ENTRY,true),{screen:'Home',mode:'files',depth:1,previous:'Welcome'}));
test('valid project context is not replaced by onboarding',()=>assert.deepEqual(resolveInitialNavigation(project,true),project));

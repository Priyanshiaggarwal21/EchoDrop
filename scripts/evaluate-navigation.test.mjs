import test from 'node:test';
import assert from 'node:assert/strict';
import {parseNavigationCsv,evaluateNavigation,median} from './evaluate-navigation.mjs';
const date='2026-11-07T00:00:00.000Z';
function csv(rows){return 'action,outcome,duration_ms,recorded_at_utc\n'+rows.map(([a,o,t])=>`${a},${o},${t},${date}`).join('\n')+'\n';}
test('CSV parsing blocks fields that could expose private names or IDs',()=>{
 const rows=parseNavigationCsv(csv([['project_switch','completed',3200],['project_create','cancelled',6500]]));
 assert.deepEqual(rows.map(x=>x.durationMs),[3200,6500]);
 for(const value of ['project,completed,123,secret','project_switch,completed,123,secret','project_switch,completed,-2,'+date,'project_switch,completed,450,2020-xx-xx'])
   assert.throws(()=>parseNavigationCsv('action,outcome,duration_ms,recorded_at_utc\n'+value));
});
test('median and improvement compare completions only and never claim absent sample sizes',()=>{
 const old=Array.from({length:5},()=>({action:'project_switch',outcome:'completed',durationMs:4000}));
 const latest=Array.from({length:5},()=>({action:'project_switch',outcome:'completed',durationMs:2800}));
 assert.equal(median([2000,4000,1000,3000]),2500);
 const analysis=evaluateNavigation(old,latest);assert.equal(analysis.results[0].reductionPercent,30);assert(analysis.allMeasuredTargetsMet);
 const weak=evaluateNavigation(old,latest.slice(0,2));assert(!weak.allMeasuredTargetsMet);assert.equal(weak.results[0].caveat,'Insufficient samples for this target.');
});

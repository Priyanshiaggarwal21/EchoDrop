import test from 'node:test';
import assert from 'node:assert/strict';
import {appendNavigationMetric,sanitizeNavigationMetrics,metricCsv} from './navigation-benchmark.mjs';
const now=1794120000000;
test('only bounded numeric metrics survive; private fields are removed',()=>{
 const raw=JSON.stringify([{action:'project_switch',outcome:'completed',durationMs:2010,at:now,projectId:'private-uuid',name:'secret'},{action:'arbitrary',outcome:'completed',durationMs:1,at:now}]);
 assert.deepEqual(sanitizeNavigationMetrics(raw,now),[{action:'project_switch',outcome:'completed',durationMs:2010,at:now}]);
 assert.ok(!metricCsv(raw,now).includes('private'));
});
test('appends validated timings without collecting contextual data',()=>{
 const raw=appendNavigationMetric('[]',{action:'project_create',outcome:'completed',durationMs:3025.5,projectId:'sensitive'},now);
 assert.deepEqual(sanitizeNavigationMetrics(raw,now),[{action:'project_create',outcome:'completed',durationMs:3026,at:now}]);
 assert.deepEqual(sanitizeNavigationMetrics('{broken',now),[]);
});

/** Offline UX evidence, deliberately separate from product telemetry and marketing claims. */
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const ACTIONS=new Set(['project_switch','project_create','command_search','team_create','team_link','join_navigation']);
const OUTCOMES=new Set(['completed','cancelled']);
export function parseNavigationCsv(input){
  if(typeof input!=='string'||input.length>2_000_000)throw Error('Benchmark CSV is too large.');
  const rows=input.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  if(rows.shift()!=='action,outcome,duration_ms,recorded_at_utc')throw Error('Unexpected benchmark columns.');
  if(rows.length>10_000)throw Error('Too many benchmark samples.');
  return rows.filter(Boolean).map((line,index)=>{
    const parts=line.split(',');
    if(parts.length!==4||!ACTIONS.has(parts[0])||!OUTCOMES.has(parts[1])||!/^(0|[1-9]\d{0,5})$/.test(parts[2]))
      throw Error(`Invalid row ${index+2}.`);
    const duration=Number(parts[2]);
    if(duration>600_000||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(parts[3])||!Number.isFinite(Date.parse(parts[3])))throw Error(`Invalid row ${index+2}.`);
    return {action:parts[0],outcome:parts[1],durationMs:duration};
  });
}
export function median(values){
 if(!values.length)return null;
 const sorted=[...values].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}
export function evaluateNavigation(baseline,candidate,{minimumPerAction=5,target=25}={}){
 if(!Array.isArray(baseline)||!Array.isArray(candidate))throw Error('Expected two validated sample sets.');
 const result=[];
 for(const action of ACTIONS){
   const original=baseline.filter(item=>item.action===action),improved=candidate.filter(item=>item.action===action);
   if(!original.length&&!improved.length)continue;
   const oldTimes=original.filter(item=>item.outcome==='completed').map(item=>item.durationMs);
   const newTimes=improved.filter(item=>item.outcome==='completed').map(item=>item.durationMs);
   const before=median(oldTimes),after=median(newTimes);
   const reduction=before!==null&&after!==null&&before>0?100*(before-after)/before:null;
   const sufficient=oldTimes.length>=minimumPerAction&&newTimes.length>=minimumPerAction;
   result.push({action,baselineN:original.length,candidateN:improved.length,baselineSuccess:original.length?oldTimes.length/original.length:null,candidateSuccess:improved.length?newTimes.length/improved.length:null,
     baselineMedianMs:before,candidateMedianMs:after,reductionPercent:reduction,
     meetsTarget:sufficient&&reduction!==null&&reduction>=target,sufficientEvidence:sufficient,
     caveat:!sufficient?'Insufficient samples for this target.':null});
 }
 return {targetPercent:target,minimumPerAction,results:result,allMeasuredTargetsMet:result.length>0&&result.every(item=>item.meetsTarget),
   limits:'Timing records alone do not establish wrong-click rates, correct project/team choice, user representativeness or statistical causality. Use matched tasks, counterbalanced participants and independent observation.'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [basePath,candidatePath]=process.argv.slice(2);
  if(!basePath||!candidatePath){console.error('Usage: node scripts/evaluate-navigation.mjs baseline.csv improved.csv');process.exitCode=2;}
  else {
    try{
      const result=evaluateNavigation(parseNavigationCsv(await readFile(basePath,'utf8')),parseNavigationCsv(await readFile(candidatePath,'utf8')));
      console.log('EchoDrop navigation study — descriptive results, not proof of causality');
      for(const row of result.results)console.log(`${row.action.padEnd(18)} baseline ${String(row.baselineMedianMs??'n/a').padStart(7)}ms (${row.baselineN}) | new ${String(row.candidateMedianMs??'n/a').padStart(7)}ms (${row.candidateN}) | reduction ${row.reductionPercent===null?'n/a':row.reductionPercent.toFixed(1)+'%'} | ${row.meetsTarget?'meets target':row.caveat||'below target'}`);
      console.log(result.limits);
      if(!result.results.length){console.log('No comparable task data found. Benchmark unproven.');process.exitCode=1;}
    }catch(error){console.error(error instanceof Error?error.message:String(error));process.exitCode=1;}
  }
}

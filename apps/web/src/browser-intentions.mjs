import {access,owner} from './browser-workspace.mjs';
import {contextAccess} from '../../../packages/core/collaboration.mjs';
import {intentFields,intentId,validIntent} from '../../../packages/core/intentions.mjs';

const check=(ok,message)=>{if(!ok)throw Error(message);};
function exact(value,fields){
 check(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===fields.length&&fields.every(k=>Object.hasOwn(value,k)),'Invalid intent evidence fields.');
}
function operation(op,system=false){
 const {id,recordId,baseVersion,kind}=op;
 const hasFields=kind==='create'||kind==='revise',note=kind==='coordinate';
 check(hasFields||note||['resolve','cancel'].includes(kind)||(system&&kind==='expire'),'Unsupported intent decision.');
 exact(op,['id','recordId','baseVersion','kind',...(hasFields?['fields']:note?['text']:[])]);
 check(intentId(id)&&intentId(recordId)&&Number.isSafeInteger(baseVersion)&&baseVersion>=0,'Invalid intent operation identity or version.');
 const result={id,recordId,baseVersion,kind};
 if(hasFields){exact(op.fields,['description','paths','modules','hours']);result.fields=intentFields(op.fields);}
 if(note){check(typeof op.text==='string'&&op.text.trim()&&op.text.length<=400,'Enter a coordination note of up to 400 characters.');result.text=op.text.trim();}
 return result;
}
function authority(state,p,c,write){
 owner(state,p,!write);const graph=state.collaboration,actor=graph.localPrincipalId;
 if(c!==undefined){const rights=contextAccess(graph,p,c,actor);check(intentId(c)&&(write?rights.canContribute:rights.canRead),'Intent context access denied.');}
 return actor;
}
function journal(state,p,c){
 const journals=state.intentions??[];check(Array.isArray(journals)&&journals.length<=100,'Invalid intent registry.');
 const found=journals.filter(j=>j.projectId===p&&j.contextId===c);
 check(found.length<=1,'Duplicate intent scope.');
 return found[0]??{projectId:p,...(c?{contextId:c}:{}),events:[]};
}
// Replay the very same transition used for new events. Current records are projections,
// so an interrupted write cannot persist a decision without its audit entry.
function apply(view,j,event,actor){
 exact(event,['op','actor','at','projectId','contextId']);
 check(event.projectId===j.projectId&&event.contextId===(j.contextId??null),'Intent receipt scope mismatch.');
 const op=operation(event.op,true),system=op.kind==='expire';
 check(event.actor===(system?null:actor),'Invalid intent actor.');
 const time=Date.parse(event.at);
 check(Number.isFinite(time)&&new Date(time).toISOString()===event.at&&(!view.history.length||event.at>=view.history.at(-1).at),'Invalid intent chronology.');
 let record=view.records.find(r=>r.id===op.recordId);
 check((op.kind==='create')===!record&&(record?.version??0)===op.baseVersion,'Intent version conflict. Refresh before deciding.');
 if(record){
  const due=record.status==='active'&&time>=Date.parse(record.expiresAt);
  check(system?due:!due,'Intent expired. Refresh before deciding.');
  check(op.kind==='revise'||record.status==='active','This intent is no longer active.');
 }else{
  check(view.records.length<100,'Intent record limit reached.');
  record={schemaVersion:1,id:op.recordId,projectId:j.projectId,...(j.contextId?{contextId:j.contextId}:{}),participantId:actor,displayName:'Local owner',createdAt:event.at,notes:[],version:0};
  view.records.push(record);
 }
 if(op.fields){Object.assign(record,op.fields);record.status='active';record.expiresAt=new Date(time+op.fields.hours*3600000).toISOString();}
 if(op.kind==='resolve')record.status='resolved';
 if(op.kind==='cancel')record.status='cancelled';
 if(system)record.status='stale';
 if(op.kind==='coordinate'){check(record.notes.length<12,'Coordination note limit reached.');record.notes.push({kind:'coordinate',text:op.text,participantId:actor,displayName:'Local owner',at:event.at});}
 record.version++;record.revision=view.history.length+1;record.updatedAt=event.at;validIntent(record);
 view.history.push(event);
}
function replay(j,actor){
 exact(j,['projectId',...(j.contextId===undefined?[]:['contextId']),'events']);
 check(intentId(j.projectId)&&(j.contextId===undefined||intentId(j.contextId))&&Array.isArray(j.events)&&j.events.length<=10000,'Invalid intent journal.');
 const view={records:[],history:[]},ids=new Set();
 for(const event of j.events){check(!ids.has(event.op.id),'Duplicate intent receipt.');ids.add(event.op.id);apply(view,j,event,actor);}
 return view;
}
function due(r,time){return r.status==='active'&&Date.parse(r.expiresAt)<=time;}
function update(state,p,c,op){
 const actor=authority(state,p,c,!!op),j=journal(state,p,c),view=replay(j,actor);
 const at=new Date(Math.max(Date.now(),Date.parse(view.history.at(-1)?.at) || 0)).toISOString();
 const append=(action,who)=>{const event={op:action,actor:who,at,projectId:p,contextId:c??null};apply(view,j,event,actor);j.events.push(event);};
 for(const r of view.records)if(due(r,Date.parse(at)))append({id:crypto.randomUUID(),recordId:r.id,baseVersion:r.version,kind:'expire'},null);
 if(op){
  for(const scope of state.intentions??[]){
   const previous=scope.events.find(e=>e.op.id===op.id);
   if(previous){check(scope===j&&previous.actor===actor&&JSON.stringify(previous.op)===JSON.stringify(op),'Operation ID already bound.');return view;}
   check(scope===j||!scope.events.some(e=>e.op.recordId===op.recordId),'Intent belongs to another scope.');
  }
  check(j.events.filter(e=>e.op.kind!=='expire').length<5000,'Intent operation capacity reached.');
  append(op,actor);state.intentions??=[];if(!state.intentions.includes(j))state.intentions.push(j);
  check(state.intentions.length<=100&&JSON.stringify(state.intentions).length<=8000000,'Intent storage capacity reached.');
 }
 return view;
}
export async function intentView(p,c){
 const state=await access(),actor=authority(state,p,c,false),view=replay(journal(state,p,c),actor);
 if(view.records.some(r=>due(r,Date.now())))return access(s=>update(s,p,c));
 return view;
}
export function intentAction(p,c,input){
 const op=operation(input);return access(state=>update(state,p,c,op));
}
export function requireIntentLink(state,p,c,id){
 const actor=authority(state,p,c,false);
 check(replay(journal(state,p,c),actor).records.some(r=>r.id===id),'Linked intention unavailable in this project/context.');
}
export function validateIntentBackup(state){
 const scopes=new Set(),ids=new Set(),records=new Set();check(Array.isArray(state.intentions)&&state.intentions.length<=100,'Invalid intent registry.');
 for(const j of state.intentions){
  const key=JSON.stringify([j.projectId,j.contextId]);check(!scopes.has(key),'Duplicate intent scope.');scopes.add(key);
  const view=replay(j,authority(state,j.projectId,j.contextId,false));
  for(const e of view.history){check(!ids.has(e.op.id),'Duplicate intent receipt.');ids.add(e.op.id);}
  for(const r of view.records){check(!records.has(r.id),'Duplicate intent identity.');records.add(r.id);}
 }
}

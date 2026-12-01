import {requireIntentLink} from './browser-intentions.mjs';
import {access,owner} from './browser-workspace.mjs';
import {contextAccess} from '../../../packages/core/collaboration.mjs';
import {contractFields,validContract} from '../../../packages/core/contracts.mjs';
import {compareContracts} from '../../../packages/core/contract-compatibility.mjs';
import {effectiveSecurity,responseFor} from '../../../packages/core/openapi-contract.mjs';
import {checkValue,verifyResponse} from '../../../packages/core/runtime-contract.mjs';
import {isProjectId} from '../../../packages/core/projects.mjs';

const methods=['get','head','options','post','put','patch','delete'];
const encoder=new TextEncoder();
const requireThat=(ok,message)=>{if(!ok)throw Error(message);};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const same=(a,b)=>a.projectId===b.projectId&&a.contextId===b.contextId;
const secretName=/passw(?:or)?d|secret|token|api[-_]?key|authorization|cookie|credential/i;
const secretValue=/-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:Bearer|Basic)\s+[\w+/=.~-]+|(?:password|secret|token|api[-_]?key)\s*[:=]\s*[^\s,;]{4,}|(?:gh[pousr]_|sk_live_|AKIA)[A-Za-z0-9]{12,}/i;
function cleanDocument(doc){
 function inspect(v){
  if(typeof v==='string')requireThat(!secretValue.test(v),'Remove credential material from the specification.');
  else if(v&&typeof v==='object')for(const [k,child] of Object.entries(v)){inspect(k);inspect(child);}
 }
 inspect(doc);
}
function originOf(value){
 let url;try{url=new URL(value);}catch{throw Error('Enter an exact HTTP or HTTPS origin.');}
 requireThat(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==='/'&&
  [url.origin,url.origin+'/'].includes(value),'Use an exact origin without paths, credentials, or query strings.');
 return url;
}
function getScope(state,projectId,contextId,write){
 owner(state,projectId,!write);
 const graph=state.collaboration,actor=graph.localPrincipalId;
 if(contextId!==undefined){
  const rights=contextAccess(graph,projectId,contextId,actor);
  requireThat(isProjectId(contextId)&&(write?rights.canManage:rights.canRead),'Contract context access denied.');
 }
 const target={projectId,...(contextId?{contextId}:{})};
 return {actor,target,scope:state.apiContracts?.find(s=>same(s,target))??{...target,version:1,revision:0,records:[],comparisons:[],reports:[]}};
}
const reasons={
 passed:'Observed response matched this fixture.',status:'Undeclared HTTP status.',schema:'Response failed its declared schema, media type or header checks.',
 hidden:'Browser cannot verify a declared response header.',format:'The runtime cannot verify this format or body.',
 network:'Browser blocked the request or response, the connection failed, or the request timed out.',
 mixed:'HTTPS workspace cannot check this HTTP target.',limit:'Response exceeded the 1 MiB observation limit.',
 interrupted:'No final observation was saved. The server may have received the request.'
};
export {reasons};
function operation(record,method,route){
 const paths=record.fields.document.paths;
 requireThat(methods.includes(method)&&Object.hasOwn(paths,route)&&Object.hasOwn(paths[route],method),'Undeclared operation.');
 return paths[route][method];
}
function validate(scope,actor,state){
 requireThat(scope.version===1&&Number.isSafeInteger(scope.revision)&&scope.revision>=0&&Array.isArray(scope.records)&&scope.records.length<=100&&Array.isArray(scope.reports)&&scope.reports.length<=200&&Array.isArray(scope.comparisons)&&scope.comparisons.length<=100,'Invalid Contracts journal.');
 const ids=new Set();
 for(const row of [...scope.records,...scope.reports,...scope.comparisons]){
  requireThat(isProjectId(row.id)&&!ids.has(row.id),'Invalid or duplicate Contracts identity.');ids.add(row.id);
 }
 for(const record of scope.records){
  validContract(record);cleanDocument(record.fields.document);
  requireThat(same(scope,record)&&record.participantId===actor&&record.status==='published'&&!record.reviews.length&&record.contentVersion===1&&record.history[0].actorId===actor ,'Invalid local contract provenance.');
  if(record.fields.intentionId)requireIntentLink(state,scope.projectId,scope.contextId,record.fields.intentionId);
 }
 for(const c of scope.comparisons){
  requireThat(scope.records.some(r=>r.id===c.left&&r.fields.side==='expected')&&scope.records.some(r=>r.id===c.right&&r.fields.side==='implemented')&&Number.isFinite(Date.parse(c.at)),'Invalid comparison references.');
 }
 for(const r of scope.reports){
  const record=scope.records.find(x=>x.id===r.contractId);
  requireThat(record&&Object.hasOwn(reasons,r.reason)&&r.state===(r.reason==='passed'?'PASS':['status','schema'].includes(r.reason)?'FAIL':'BLOCKED')&&Number.isFinite(Date.parse(r.at))&&r.contentVersion===record.contentVersion&&
   (r.status===null||Number.isInteger(r.status)&&r.status>=100&&r.status<=599)&&originOf(r.origin).origin===r.origin,'Invalid browser observation.');
  operation(record,r.method,r.route);
 }
}
export function validateContractsBackup(state){
 requireThat(Array.isArray(state.apiContracts)&&state.apiContracts.length<=100,'Invalid contract scopes.');
 const seen=new Set();
 for(const scope of state.apiContracts){
  const {actor}=getScope(state,scope.projectId,scope.contextId,false),key=JSON.stringify([scope.projectId,scope.contextId]);
  requireThat(!seen.has(key),'Duplicate contract scope.');seen.add(key);validate(scope,actor,state);
 }
}
export async function contractView(p,c){
 const state=await access(),{scope,actor}=getScope(state,p,c,false);validate(scope,actor,state);return scope;
}
function mutate(p,c,fn){
 return access(state=>{
  const {scope,actor,target}=getScope(state,p,c,true);validate(scope,actor,state);
  fn(scope,actor,target);scope.revision++;validate(scope,actor,state);
  state.apiContracts??=[];if(!state.apiContracts.includes(scope))state.apiContracts.push(scope);
  requireThat(state.apiContracts.length<=100&&encoder.encode(JSON.stringify(state.apiContracts)).length<=8*1024*1024,'Contracts storage capacity reached.');
  return scope;
 });
}
export function importContract(p,c,side,source,intentionId){
 requireThat(typeof source==='string'&&encoder.encode(source).length<=32768,'Maximum specification size is 32 KiB.');
 let document;try{document=JSON.parse(source);}catch{throw Error('Import valid OpenAPI 3.0.3 JSON. YAML parsing is unavailable.');}
 const fields=contractFields({side,document,...(intentionId!==undefined?{intentionId}:{})});cleanDocument(fields.document);
 return mutate(p,c,(scope,actor,target)=>{
  const at=new Date().toISOString();
  scope.records.push({schemaVersion:1,id:crypto.randomUUID(),...target,participantId:actor,displayName:'Local owner',authorActive:true,
   status:'published',version:1,revision:scope.revision+1,contentVersion:1,createdAt:at,updatedAt:at,fields,
   history:[{contentVersion:1,actorId:actor,at,fields}],reviews:[]});
 });
}
export function compareLocal(p,c,left,right){
 return mutate(p,c,scope=>{
  const a=scope.records.find(r=>r.id===left&&r.fields.side==='expected'),b=scope.records.find(r=>r.id===right&&r.fields.side==='implemented');
  requireThat(a&&b,'Choose expected and implemented contracts from this scope.');
  const result=compareContracts(a.fields.document,b.fields.document);
  scope.comparisons.push({id:crypto.randomUUID(),at:new Date().toISOString(),left,right,status:result.status,findings:result.issues.length});
 });
}
const plans=new WeakMap();
const blockedHeader=/^(?:accept|accept-.*|access-control-.*|authorization|connection|content-.*|cookie2?|date|dnt|expect|host|keep-alive|origin|permissions-policy|proxy-.*|referer|sec-.*|set-cookie|te|trailer|transfer-encoding|upgrade|user-agent|via|x-http-method.*|x-method-override|x-forwarded-.*|forwarded)$/i;
export async function reviewRequest(p,c,{contractId,method,route,origin,fixture='{}',scheme='',credential=''}){
 const {scope}=getScope(await access(),p,c,true);
 const record=scope.records.find(r=>r.id===contractId);
 requireThat(record,'Contract unavailable in this scope.');validContract(record);
 const op=operation(record,method,route),doc=record.fields.document;
 const target=originOf(origin),headers=new Headers({Accept:'application/json'});
 requireThat(typeof fixture==='string'&&encoder.encode(fixture).length<=65536,'Fixture exceeds 64 KiB.');
 let f;try{f=JSON.parse(fixture);}catch{throw Error('Invalid fixture JSON.');}
 requireThat(object(f)&&Object.keys(f).every(k=>['parameters','body'].includes(k))&&object(f.parameters??{}),'Use JSON parameters and an optional JSON body. Multipart execution is unavailable.');
 const params=new Map([...(doc.paths[route].parameters??[]),...(op.parameters??[])].map(x=>[x.in+':'+x.name,x]));
 const values=f.parameters??{},query=new URLSearchParams();
 requireThat(Object.keys(values).every(k=>params.has(k)),'Undeclared fixture parameter.');
 let path=route;
 for(const [key,param] of params){
  if(!Object.hasOwn(values,key)){requireThat(!param.required,'Required parameter missing.');continue;}
  const v=values[key];requireThat(v!==null&&!checkValue(param.schema,v).length,'Parameter violates its schema.');
  requireThat(!secretName.test(param.name)&&!secretValue.test(String(v)),'Use the separate credential field for authentication.');
  if(param.in==='path'){requireThat(!/[\\/%]/.test(String(v))&&!['.','..',''].includes(String(v)),'Unsafe path value.');path=path.replace('{'+param.name+'}',()=>encodeURIComponent(v));}
  else if(param.in==='query')query.set(param.name,String(v));
  else if(param.in==='header'&&!blockedHeader.test(param.name))headers.set(param.name,String(v));
  else throw Error('Cookie or reserved header fixtures are unavailable.');
 }
 requireThat(!path.startsWith('//')&&!/[\\\x00-\x1f]/.test(path)&&!/%(?:2f|5c|2e|25)/i.test(path)&&!path.split('/').some(s=>['.','..'].includes(s)),'Unsafe contract route.');
 const url=new URL(path,target);requireThat(url.origin===target.origin,'Request escaped its selected origin.');url.search=query.toString();
 let body;
 if(Object.hasOwn(f,'body')){
  const schema=op.requestBody?.content?.['application/json']?.schema;
  requireThat(schema&&!checkValue(schema,f.body).length,'JSON request body violates its schema.');
  body=JSON.stringify(f.body);headers.set('Content-Type','application/json');
 }else requireThat(!op.requestBody?.required,'Required request body missing.');
 const alternatives=effectiveSecurity(doc,op);
 if(credential||scheme){
  requireThat(typeof credential==='string'&&credential.length>0&&credential.length<=4096&&!/[\x00-\x1f\x7f]/.test(credential)&&
   (target.protocol==='https:'||['localhost','127.0.0.1','[::1]'].includes(target.hostname)),'Credentials require HTTPS or loopback and a bounded single-line value.');
  requireThat(alternatives.some(a=>Object.keys(a).length===1&&Object.hasOwn(a,scheme)&&a[scheme].length===0),'Credential scheme is not declared for this operation.');
  const s=doc.components.securitySchemes[scheme];
  if(s.type==='http'&&s.scheme==='bearer')headers.set('Authorization','Bearer '+credential);
  else if(s.type==='http'&&s.scheme==='basic')headers.set('Authorization','Basic '+btoa(credential));
  else if(s.type==='apiKey'&&s.in==='header'&&!blockedHeader.test(s.name))headers.set(s.name,credential);
  else throw Error('Unsupported credential transport.');
 }else requireThat(alternatives.some(a=>!Object.keys(a).length),'Operation requires a declared credential.');
 const preview=Object.freeze({method:method.toUpperCase(),url:url.href,hasCredential:!!credential});
 plans.set(preview,{p,c,contractId,method,route,url,headers,body,op,expires:Date.now()+60000});return preview;
}
async function observe(plan,signal){
 if(location.protocol==='https:'&&plan.url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(plan.url.hostname))return {reason:'mixed',status:null};
 const res=await fetch(plan.url,{method:plan.method.toUpperCase(),headers:plan.headers,body:plan.body,credentials:'omit',mode:'cors',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal});
 const status=res.status,selected=responseFor(plan.op.responses,status);
 if(!selected){await res.body?.cancel();return {reason:'status',status};}
 const headers=Object.create(null);res.headers.forEach((v,k)=>headers[k]=v);
 const hidden=new Set(Object.keys(selected.value.headers??{}).filter(name=>!Object.hasOwn(headers,name)&&
  (['set-cookie','set-cookie2'].includes(name)||res.type==='cors'&&!['cache-control','content-language','content-length','content-type','expires','last-modified','pragma'].includes(name))));
 let size=0;const chunks=[],reader=res.body?.getReader();
 while(reader){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1048576){await reader.cancel();return {reason:'limit',status};}chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 if(plan.method==='head'&&selected.value.content)return {reason:'format',status};
 const issues=verifyResponse(plan.op,status,headers,bytes);
 // Filter inaccessible header findings before deciding whether an observable mismatch exists.
 const observable=issues.filter(i=>!(i.message==='Required response header missing.'&&hidden.has(i.field.slice(7))));
 const unknown=observable.some(i=>/not verified|budget exceeded/i.test(i.message));
 return {status,reason:unknown?'format':observable.length?'schema':hidden.size?'hidden':'passed'};
}
export async function executeRequest(p,c,preview,confirmed,signal){
 const plan=plans.get(preview);plans.delete(preview);
 requireThat(confirmed===true&&plan&&plan.p===p&&plan.c===c&&Date.now()<plan.expires,'A current, explicitly confirmed request in this scope is required.');
 const id=crypto.randomUUID(),at=new Date().toISOString();
 await mutate(p,c,scope=>{
  requireThat(scope.records.some(r=>r.id===plan.contractId),'Contract unavailable.');
  scope.reports.push({id,at,contractId:plan.contractId,contentVersion:1,origin:plan.url.origin,route:plan.route,method:plan.method,state:'BLOCKED',reason:'interrupted',status:null});
 });
 const controller=new AbortController(),abort=()=>controller.abort();
 signal?.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(abort,10000);
 let result;
 try{
  getScope(await access(),p,c,true);requireThat(!signal?.aborted&&Date.now()<plan.expires,'Request cancelled.');
  result=await observe(plan,controller.signal);
 }catch{result={reason:'network',status:null};}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 return mutate(p,c,scope=>{
  const r=scope.reports.find(r=>r.id===id);requireThat(r,'Observation unavailable.');
  Object.assign(r,result,{state:result.reason==='passed'?'PASS':['schema','status'].includes(result.reason)?'FAIL':'BLOCKED'});
 });
}

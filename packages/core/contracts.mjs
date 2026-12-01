import {resolveLocalReferences,canonical,validateSecurity} from './openapi-contract.mjs';
import {intentId} from './intentions.mjs';
import {checkValue} from './runtime-contract.mjs';
const own=(value,key)=>Object.hasOwn(value,key);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=(value,max)=>typeof value==='string'&&value.length<=max;
function keys(value,allowed,label){if(!object(value)||Object.keys(value).some(key=>!allowed.includes(key)))throw Error(`${label}: unsupported or malformed fields. Supported OpenAPI 3.0.3 subset only; unsupported constructs must be revised explicitly.`);}
function description(value){if(value!==undefined&&!text(value,1000))throw Error('Description must be at most 1000 characters.');}
function boolean(value){if(value!==undefined&&typeof value!=='boolean')throw Error('Expected a boolean.');}
const sampleFormats=new Set(['uuid','date-time','int32','int64','float','double','byte']);
function sampleSchema(value){
 const result={...value};
 if(result.format&&!sampleFormats.has(result.format))delete result.format;
 if(result.properties)result.properties=Object.fromEntries(Object.entries(result.properties).map(([name,child])=>[name,sampleSchema(child)]));
 if(result.items)result.items=sampleSchema(result.items);
 for(const key of ['allOf','oneOf','anyOf'])if(result[key])result[key]=result[key].map(sampleSchema);
 return result;
}
function validateSample(schema,value,label){
 const issues=checkValue(sampleSchema(schema),value);
 if(issues.length)throw Error(`${label} does not satisfy its declared schema (${issues[0].field}: ${issues[0].message}).`);
}
function exampleObject(value,schema,label){
 keys(value,['summary','description','value'],'Example');
 if(!own(value,'value'))throw Error(`${label} requires an inline value; external examples are not fetched.`);
 if(value.summary!==undefined&&!text(value.summary,1000))throw Error('Example summary must be at most 1000 characters.');
 description(value.description);
 if(schema)validateSample(schema,value.value,label);
}
export function validateContractDocument(input){
 if(new TextEncoder().encode(JSON.stringify(input)).length>32768)throw Error('Contract document exceeds 32 KiB.');
 const doc=resolveLocalReferences(JSON.parse(JSON.stringify(input)));let nodes=0,operations=0;const operationIds=new Set();
 function schema(value,depth=0){
  if(++nodes>500||depth>8)throw Error('Schema complexity limit exceeded.');
  keys(value,['type','description','properties','required','additionalProperties','items','enum','nullable','format','minimum','maximum','minLength','maxLength','minItems','maxItems','allOf','oneOf','anyOf','example'],'Schema');
  const compositions=['allOf','oneOf','anyOf'].filter(k=>own(value,k));for(const k of compositions){if(!Array.isArray(value[k])||!value[k].length||value[k].length>10)throw Error(`${k} requires 1â€“10 schemas.`);for(const child of value[k])schema(child,depth+1);}
  if(value.type===undefined&&compositions.length){if(Object.keys(value).some(k=>!['allOf','oneOf','anyOf','description','example'].includes(k)))throw Error('Composition siblings require an explicit type; nullable without type is ambiguous.');description(value.description);if(own(value,'example'))validateSample(value,value.example,'Schema example');return;}
  if(!['object','array','string','integer','number','boolean'].includes(value.type))throw Error('Each schema needs a supported explicit type.');description(value.description);boolean(value.nullable);boolean(value.additionalProperties);
  if(value.format!==undefined&&(!text(value.format,80)||!['string','integer','number'].includes(value.type)))throw Error('Invalid schema format.');
  for(const [min,max,type] of [['minimum','maximum','numeric'],['minLength','maxLength','string'],['minItems','maxItems','array']]){
   for(const key of [min,max])if(value[key]!==undefined&&(!Number.isFinite(value[key])||(type==='numeric'?!['number','integer'].includes(value.type):value.type!==type||!Number.isInteger(value[key])||value[key]<0)))throw Error(`Invalid ${key}.`);
   if(value[min]!==undefined&&value[max]!==undefined&&value[min]>value[max])throw Error('Schema minimum exceeds maximum.');
  }
  if(value.enum!==undefined){if(!Array.isArray(value.enum)||!value.enum.length||value.enum.length>50||['object','array'].includes(value.type))throw Error('Supported enums contain 1â€“50 primitive values.');const seen=new Set();for(const item of value.enum){const valid=item===null?value.nullable===true:value.type==='integer'?Number.isInteger(item):value.type==='number'?typeof item==='number'&&Number.isFinite(item):typeof item===value.type;if(!valid||(typeof item==='string'&&item.length>200)||seen.has(JSON.stringify(item)))throw Error('Invalid enum value.');if(item!==null&&((typeof item==='number'&&((value.minimum!==undefined&&item<value.minimum)||(value.maximum!==undefined&&item>value.maximum)))||(typeof item==='string'&&((value.minLength!==undefined&&[...item].length<value.minLength)||(value.maxLength!==undefined&&[...item].length>value.maxLength)))))throw Error('Enum values must satisfy declared bounds.');seen.add(JSON.stringify(item));}}
  if(value.type==='object'){
   if(value.properties!==undefined&&(!object(value.properties)||Object.keys(value.properties).length>50))throw Error('Invalid object properties.');
   for(const [name,child] of Object.entries(value.properties??{})){if(!name||name.length>100)throw Error('Invalid property name.');schema(child,depth+1);}
   if(value.required!==undefined&&(!Array.isArray(value.required)||new Set(value.required).size!==value.required.length||value.required.some(name=>typeof name!=='string'||!own(value.properties??{},name))))throw Error('Required fields must name declared properties.');
  }else if(value.properties!==undefined||value.required!==undefined||value.additionalProperties!==undefined)throw Error('Object keywords require object type.');
  if(value.type==='array'){if(!value.items)throw Error('Array schemas require items.');schema(value.items,depth+1);}else if(value.items!==undefined)throw Error('Items require array type.');
  if(own(value,'example'))validateSample(value,value.example,'Schema example');
 }
 function validateResponse(response){keys(response,['description','content','headers'],'Response');if(!text(response.description,1000))throw Error('Response description required.');if(response.content!==undefined)content(response.content);if(response.headers!==undefined){if(!object(response.headers)||Object.keys(response.headers).length>30)throw Error('Invalid response headers.');const seen=new Set(),headers={};for(const [name,header] of Object.entries(response.headers)){if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)||name.toLowerCase()==='content-type'||seen.has(name.toLowerCase()))throw Error('Invalid/duplicate response header.');seen.add(name.toLowerCase());keys(header,['required','description','schema'],'Header');boolean(header.required);description(header.description);schema(header.schema);if(!['string','integer','number','boolean'].includes(header.schema.type)||['allOf','oneOf','anyOf'].some(k=>header.schema[k]))throw Error('Header schemas must be primitive.');Object.defineProperty(headers,name.toLowerCase(),{value:header,enumerable:true,writable:true,configurable:true});}response.headers=headers;}}
 function content(value,request=false){keys(value,request?['application/json','multipart/form-data']:['application/json'],'Content');if(!Object.keys(value).length)throw Error('Content requires a supported media type.');for(const [media,entry] of Object.entries(value)){keys(entry,media==='multipart/form-data'?['schema','encoding','example','examples']:['schema','example','examples'],'Media type');schema(entry.schema);if(own(entry,'example')&&own(entry,'examples'))throw Error('Use either example or examples, not both.');if(own(entry,'example'))validateSample(entry.schema,entry.example,'Media example');if(own(entry,'examples')){if(!object(entry.examples)||!Object.keys(entry.examples).length||Object.keys(entry.examples).length>20)throw Error('Declare 1â€“20 named examples.');for(const [name,example] of Object.entries(entry.examples)){if(!/^[-A-Za-z0-9._]{1,100}$/.test(name))throw Error('Invalid example name.');exampleObject(example,entry.schema,`Example ${name}`);}}if(media==='multipart/form-data'){if(entry.schema.type!=='object')throw Error('Multipart root must declare object fields explicitly.');if(entry.encoding!==undefined){if(!object(entry.encoding))throw Error('Invalid multipart encoding.');for(const [name,encoding] of Object.entries(entry.encoding)){if(!own(entry.schema.properties??{},name))throw Error('Multipart encoding must name a declared field.');keys(encoding,['contentType','style','explode','allowReserved'],'Multipart encoding');if(encoding.contentType!==undefined&&(!text(encoding.contentType,200)||!encoding.contentType.split(',').every(v=>/^[\w!#$&^_.+-]+\/[\w!#$&^_.+*-]+$/.test(v.trim()))))throw Error('Invalid multipart contentType.');if(encoding.style!==undefined&&!['form','spaceDelimited','pipeDelimited','deepObject'].includes(encoding.style))throw Error('Unsupported multipart style.');boolean(encoding.explode);boolean(encoding.allowReserved);}}}}}
 function parameters(list,templates=null){if(list===undefined)return[];if(!Array.isArray(list)||list.length>30)throw Error('Invalid parameters.');const seen=new Set();for(const p of list){keys(p,['name','in','required','schema','description'],'Parameter');if(!text(p.name,100)||!p.name||!['path','query','header','cookie'].includes(p.in))throw Error('Invalid parameter name/location.');boolean(p.required);description(p.description);schema(p.schema);if(!['string','integer','number','boolean'].includes(p.schema.type)||['allOf','oneOf','anyOf'].some(k=>p.schema[k]))throw Error('Parameter serialization supports primitive schemas only.');if(p.in==='path'&&((templates&&!templates.includes(p.name))||p.required!==true))throw Error('Path parameters must match the route and be required.');if(p.in==='header'){if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(p.name)||['accept','content-type','authorization'].includes(p.name.toLowerCase()))throw Error('Use JSON content declarations; security/Authorization headers are outside this subset.');p.name=p.name.toLowerCase();}const key=p.in+':'+p.name;if(seen.has(key))throw Error('Duplicate parameter.');seen.add(key);}return list;}
 keys(doc,['openapi','info','paths','components','security'],'Document');if(doc.openapi!=='3.0.3')throw Error('Use OpenAPI 3.0.3 JSON.');keys(doc.info,['title','version','description'],'Info');if(!text(doc.info.title,120)||!doc.info.title.trim()||!text(doc.info.version,80)||!doc.info.version.trim())throw Error('Contract title and version are required.');doc.info.title=doc.info.title.trim();doc.info.version=doc.info.version.trim();description(doc.info.description);
 if(!object(doc.paths)||!Object.keys(doc.paths).length||Object.keys(doc.paths).length>30)throw Error('Declare 1â€“30 API paths.');const shapes=new Set();
 if(doc.components!==undefined){keys(doc.components,['schemas','parameters','requestBodies','responses','securitySchemes','examples'],'Components');for(const entries of Object.values(doc.components)){if(!object(entries)||Object.keys(entries).length>100||Object.keys(entries).some(k=>!/^[-A-Za-z0-9._]{1,100}$/.test(k)))throw Error('Invalid component map.');}for(const value of Object.values(doc.components.schemas??{}))schema(value);for(const value of Object.values(doc.components.parameters??{}))parameters([value]);for(const value of Object.values(doc.components.requestBodies??{})){keys(value,['required','description','content'],'Request body');boolean(value.required);description(value.description);content(value.content,true);}for(const value of Object.values(doc.components.responses??{}))validateResponse(value);for(const [name,example] of Object.entries(doc.components.examples??{}))exampleObject(example,undefined,`Component example ${name}`);}
 validateSecurity(doc);
 for(const [route,item] of Object.entries(doc.paths)){
  if(route.length>240||!route.startsWith('/')||/[\s?#\\]/.test(route))throw Error('Invalid API route.');const templates=[...route.matchAll(/\{([A-Za-z0-9_-]+)\}/g)].map(m=>m[1]);if(/[{}]/.test(route.replace(/\{[A-Za-z0-9_-]+\}/g,''))||new Set(templates).size!==templates.length)throw Error('Invalid path template.');const shape=route.replace(/\{[^}]+\}/g,'{}');if(shapes.has(shape))throw Error('Ambiguous path templates.');shapes.add(shape);
  keys(item,['get','post','put','patch','delete','head','options','parameters','summary','description'],'Path item');description(item.description);description(item.summary);const common=parameters(item.parameters,templates);let count=0;
  for(const method of ['get','post','put','patch','delete','head','options'])if(own(item,method)){
   count++;if(++operations>60)throw Error('Maximum 60 operations per document.');const op=item[method];keys(op,['summary','description','operationId','parameters','requestBody','responses','security'],'Operation');description(op.summary);description(op.description);if(op.operationId!==undefined){if(!text(op.operationId,100)||!op.operationId.trim()||operationIds.has(op.operationId))throw Error('Invalid or duplicate operation ID.');operationIds.add(op.operationId);}
   const effective=new Map(common.map(p=>[p.in+':'+p.name,p]));for(const p of parameters(op.parameters,templates))effective.set(p.in+':'+p.name,p);for(const name of templates)if(!effective.has('path:'+name))throw Error('Every path template needs a required parameter.');
   if(op.requestBody!==undefined){if(['get','head','delete'].includes(method))throw Error('Request bodies on GET/HEAD/DELETE are outside this subset.');keys(op.requestBody,['required','description','content'],'Request body');boolean(op.requestBody.required);description(op.requestBody.description);content(op.requestBody.content,true);}
   if(!object(op.responses)||!Object.keys(op.responses).length||Object.keys(op.responses).length>15)throw Error('Declare 1â€“15 explicit HTTP response codes.');
   for(const [code,response] of Object.entries(op.responses)){if(!/^(?:[1-5][0-9]{2}|[1-5]XX|default)$/.test(code))throw Error('Use an exact HTTP status, uppercase 1XXâ€“5XX range, or default.');validateResponse(response);}
  }if(!count)throw Error('Path must contain an HTTP operation.');
 }
 return doc;
}
export function normalizeContractDocument(input){
 const doc=canonical(validateContractDocument(input));
 function order(value,key=''){if(Array.isArray(value)){const result=value.map(v=>order(v));return ['required','enum','allOf','anyOf','oneOf','security','parameters'].includes(key)?result.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b),'en')):result;}if(object(value))return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,order(v,k)]));return value;}
 return order(doc);
}
export function contractFields(value){
 if(!object(value)||Object.keys(value).some(k=>!['side','document','intentionId'].includes(k))||!['expected','implemented'].includes(value.side)||(value.intentionId!==undefined&&!intentId(value.intentionId)))throw Error('Select expected or implemented and a valid optional intention link.');
 return{side:value.side,document:validateContractDocument(value.document),...(value.intentionId?{intentionId:value.intentionId}:{})};
}
export function validContract(record){
 if(!record||record.schemaVersion!==1||!intentId(record.id)||!intentId(record.projectId)||(record.contextId!==undefined&&!intentId(record.contextId))||!intentId(record.participantId)||!text(record.displayName,120)||!Number.isInteger(record.version)||record.version<1||!Number.isInteger(record.revision)||record.revision<1||!Number.isInteger(record.contentVersion)||record.contentVersion<1||!['published','approved'].includes(record.status)||!Array.isArray(record.history)||record.history.length<1||record.history.length>20||!Array.isArray(record.reviews)||record.reviews.length>40||typeof record.authorActive!=='boolean')throw Error('Invalid contract record.');
 const fields=contractFields(record.fields);for(const key of ['createdAt','updatedAt'])if(!Number.isFinite(Date.parse(record[key])))throw Error('Invalid contract timestamp.');
 if(record.history.length!==record.contentVersion)throw Error('Contract history is incomplete.');
 for(const [i,h] of record.history.entries()){if(h.contentVersion!==i+1||!intentId(h.actorId)||!Number.isFinite(Date.parse(h.at)))throw Error('Invalid contract history.');h.fields=contractFields(h.fields);}
 if(JSON.stringify(record.history.at(-1).fields)!==JSON.stringify(fields))throw Error('Latest contract does not match its history.');
 for(const review of record.reviews)if(!['review','approve','withdraw-approval'].includes(review.kind)||!intentId(review.participantId)||!text(review.displayName,120)||!text(review.text,1000)||!Number.isInteger(review.contentVersion)||review.contentVersion<1||review.contentVersion>record.contentVersion||typeof review.active!=='boolean'||!Number.isFinite(Date.parse(review.at)))throw Error('Invalid contract review.');
 if(record.reviews.some(r=>r.kind==='approve'&&r.participantId===record.participantId)||record.status!==(record.authorActive&&record.reviews.some(r=>r.kind==='approve'&&r.active&&r.contentVersion===record.contentVersion)?'approved':'published'))throw Error('Invalid approval state.');
 record.fields=fields;return record;
}
function validateContractChange(current,op,actor){
 if(!current)return;
 if(op.kind==='revise'){
  if(op.fields?.side!==current.fields.side)throw Error('Publish a separate contract to change expected/implemented role.');
  if(current.history.some(h=>h.fields.document.info.version===op.fields?.document?.info?.version?.trim()))throw Error('This contract version already exists. Retain/copy your draft, discard its local retry, then publish an edit with a new info.version.');
 }
 if(op.kind==='approve'&&(current.participantId===actor||!current.authorActive))throw Error('Approval needs a different participant and an active publisher.');
}
export const contractClientModel={validateChange:validateContractChange,validateRecord:validContract,validateFields:contractFields,kinds:['create','revise','review','approve','withdraw-approval'],fieldKinds:['create','revise'],sharedKinds:['review','approve','withdraw-approval'],textKinds:['review','approve','withdraw-approval'],requiredTextKinds:['review'],textLimit:1000,prefix:'contract'};

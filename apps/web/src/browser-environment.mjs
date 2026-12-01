import {access,owner} from './browser-workspace.mjs';
import {contextAccess} from '../../../packages/core/collaboration.mjs';
import {isProjectId} from '../../../packages/core/projects.mjs';
import {compareEnvironmentEvidence} from '../../../packages/core/environments.mjs';

const locks=['package-lock.json','pnpm-lock.yaml','yarn.lock','bun.lock','bun.lockb'];
const sources=['package.json','.node-version','.nvmrc','.env.example','diagnostic log',...locks];
const scripts=['build','test','start','dev','lint','typecheck','prepare','install','postinstall','prebuild','postbuild'];
const platforms=['linux','darwin','win32','freebsd','openbsd','aix','sunos'];
const arches=['x64','arm64','ia32','arm','ppc64','s390x','riscv64','loong64'];
const configValues={NODE_ENV:['development','production','test','redacted'],CI:['true','false','redacted']};
const numeric=/^v?\d{1,4}(?:\.\d{1,5}){0,2}$/;
const range=/^(?=.{1,80}$)(?:[~^<>=]{0,2}v?(?:\d{1,5}|[x*])(?:\.(?:\d{1,5}|[x*])){0,2})(?:(?: +(?:\|\| +)?| *\|\| *)[~^<>=]{0,2}v?(?:\d{1,5}|[x*])(?:\.(?:\d{1,5}|[x*])){0,2})*$/;
const manager=/^(?:npm|pnpm|yarn|bun)@\d{1,4}\.\d{1,5}\.\d{1,5}$/;
const depName=v=>typeof v==='string'&&v.length<=100&&/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(v)&&!/(?:passw(?:or)?d|secret|token|credential|private[-_]?key|api[-_]?key|gh[pousr]_|github_pat_|npm_[a-z0-9]{20}|glpat-|pypi-|aiza[0-9a-z_-]{20}|akia[a-z0-9]{12}|xox[baprs]-|sk_(?:live|test)_|eyj[a-z0-9_-]+\.)/i.test(v);
const diagnostics={
 EBADENGINE:[/\bEBADENGINE\b/,'Compare the Node requirement and package manager in the manifest with the versions used by the failing build.'],
 ERESOLVE:[/\bERESOLVE\b/,'Review direct and peer dependency ranges and compare the lockfile with the working snapshot.'],
 MODULE_NOT_FOUND:[/\b(?:ERR_)?MODULE_NOT_FOUND\b/,'Check the import path, its casing and the dependencies available to the build.'],
 MISSING_SCRIPT:[/\bmissing script\s*:/i,'Compare the requested script with the scripts declared in the intended package directory.'],
 EACCES:[/\bEACCES\b/,'Check which file or directory the build user can access.'],
 ENOSPC:[/\bENOSPC\b/,'Check available storage and the file watcher limit on the build machine.'],
 TYPESCRIPT:[/\berror TS\d{4,5}\s*:/,'Inspect the first compiler diagnostic locally and compare TypeScript requirements.'],
 EADDRINUSE:[/\bEADDRINUSE\b/,'Check the configured port and its current listener locally.']
};
export function guidance(s){
 const lines=s.signals.map(code=>'Log signature detected: '+code+'. Suggested check: '+diagnostics[code][1]);
 if(s.config.nodeRequirement)lines.push('Manifest requires Node '+s.config.nodeRequirement+'. Check the runtime used by the build.');
 if(s.nodeFile)lines.push('Node version file declares '+s.nodeFile+'. Compare it with the shell or CI runtime.');
 if(s.config.packageManager)lines.push('Manifest declares '+s.config.packageManager+'. Check the version used to install dependencies.');
 if(s.scripts.includes('build'))lines.push('A build script is declared. Inspect its command and lifecycle hooks locally before running it.');
 if(s.sources.includes('diagnostic log')&&!s.signals.length)lines.push('No supported diagnostic signatures found in this log.');
 return lines;
}
const check=(ok,msg='Invalid environment evidence.')=>{if(!ok)throw Error(msg);};
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const keys=(v,allowed)=>check(obj(v)&&Object.keys(v).every(k=>allowed.includes(k)));
const list=(v,allowed)=>check(Array.isArray(v)&&v.length<=allowed.length&&new Set(v).size===v.length&&v.every(k=>allowed.includes(k)));
function validateSnapshot(s){
 keys(s,['sources','system','node','nodeFile','config','scripts','dependencies','locks','signals','omitted']);
 list(s.sources,sources);list(s.scripts,scripts);list(s.signals,Object.keys(diagnostics));keys(s.system,['platform','arch']);
 check((s.system.platform===undefined||platforms.includes(s.system.platform))&&(s.system.arch===undefined||arches.includes(s.system.arch)));
 for(const v of [s.node,s.nodeFile])check(v===undefined||typeof v==='string'&&numeric.test(v));
 keys(s.config,['CI','NODE_ENV','nodeRequirement','packageManager']);
 for(const [k,v] of Object.entries(s.config))check(typeof v==='string'&&(k==='nodeRequirement'?range.test(v):k==='packageManager'?manager.test(v):configValues[k].includes(v)));
 check(Number.isSafeInteger(s.omitted)&&s.omitted>=0&&Array.isArray(s.dependencies)&&s.dependencies.length<=100);
 const names=new Set();for(const d of s.dependencies){keys(d,['name','required','installed']);check(depName(d.name)&&!names.has(d.name)&&typeof d.required==='string'&&(d.required==='redacted'||range.test(d.required))&&d.installed==='unknown');names.add(d.name);}
 check(Array.isArray(s.locks)&&s.locks.length<=locks.length);list(s.locks.map(l=>l.name),locks);
 for(const l of s.locks){keys(l,['name','sha256']);check(typeof l.sha256==='string'&&/^[0-9a-f]{64}$/.test(l.sha256)&&s.sources.includes(l.name));}
 check(!s.signals.length||s.sources.includes('diagnostic log'));
 check(!s.nodeFile||s.sources.some(n=>n==='.node-version'||n==='.nvmrc'));
 check(s.sources.includes('package.json')||!(s.dependencies.length||s.scripts.length||s.omitted||s.config.nodeRequirement||s.config.packageManager));
 check(s.sources.includes('.env.example')||!(s.config.CI||s.config.NODE_ENV));
 check(s.sources.filter(n=>locks.includes(n)).length===s.locks.length);
 check(s.sources.length||s.node||Object.keys(s.system).length,'Select a supported file or enter manual environment details.');
 return s;
}
function projectManifest(s,data){
 check(obj(data),'Invalid package manifest.');
 for(const k of ['engines','dependencies','devDependencies','optionalDependencies','peerDependencies','scripts'])check(data[k]===undefined||obj(data[k]),'Invalid package manifest section.');
 if(data.engines?.node!==undefined){if(typeof data.engines.node==='string'&&range.test(data.engines.node))s.config.nodeRequirement=data.engines.node;else s.omitted++;}
 if(data.packageManager!==undefined){if(typeof data.packageManager==='string'&&manager.test(data.packageManager))s.config.packageManager=data.packageManager;else s.omitted++;}
 for(const [k,v] of Object.entries(data.scripts??{})){check(typeof v==='string','Invalid script declaration.');if(scripts.includes(k))s.scripts.push(k);else s.omitted++;}
 const deps=new Map();
 for(const group of ['dependencies','devDependencies','peerDependencies','optionalDependencies']){
  for(const [name,value] of Object.entries(data[group]??{})){
   check(typeof value==='string','Invalid dependency declaration.');
   if(!depName(name)){s.omitted++;continue;}
   const safe=range.test(value)?value:'redacted';
   deps.set(name,deps.has(name)&&deps.get(name)!==safe?'redacted':safe);
  }
 }
 check(deps.size<=100,'Select a manifest with at most 100 direct dependencies.');
 s.dependencies=Array.from(deps,([name,required])=>({name,required,installed:'unknown'}));
}
export async function prepareEnvironment(files,manual={},consent=false){
 check(consent===true,'Consent is required to read selected files.');
 check(Array.isArray(files)&&files.length<=10,'Select at most ten files.');
 keys(manual,['platform','arch','node']);
 const s={sources:[],system:{},config:{},scripts:[],dependencies:[],locks:[],signals:[],omitted:0};
 for(const key of ['platform','arch'])if(manual[key])s.system[key]=manual[key];if(manual.node)s.node=manual.node.trim();
 for(const f of files){
  check(f instanceof File&&typeof f.arrayBuffer==='function','Selected file access is unavailable.');
  const name=/\.log$/i.test(f.name)?'diagnostic log':f.name;
  check(sources.includes(name)&&!s.sources.includes(name),'Unsupported or duplicate file type.');
  check(f.size<=(locks.includes(name)?8*1024*1024:256*1024),'Selected file exceeds the size limit.');
  let raw;try{raw=await f.arrayBuffer();}catch{throw Error('Selected file could not be read. Select it again and check permission.');}
  s.sources.push(name);
  if(locks.includes(name)){
   const digest=await crypto.subtle.digest('SHA-256',raw);
   s.locks.push({name,sha256:Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')});continue;
  }
  let body;try{body=new TextDecoder('utf-8',{fatal:true}).decode(raw);}catch{throw Error('Selected text must be UTF-8.');}
  if(name==='package.json'){let data;try{data=JSON.parse(body);}catch{throw Error('Invalid package.json syntax.');}projectManifest(s,data);}
  else if(name==='diagnostic log'){s.signals=Object.keys(diagnostics).filter(k=>diagnostics[k][0].test(body));}
  else if(name==='.env.example'){
   for(const line of body.split(/\r?\n/)){const match=/^(?:export\s+)?(NODE_ENV|CI)=(.*)$/.exec(line.trim());if(match){const [,key,value]=match;s.config[key]=configValues[key].includes(value)?value:'redacted';}}
  }else{const version=body.trim();check(numeric.test(version),'Only numeric Node version files are supported.');check(!s.nodeFile||s.nodeFile===version,'Selected Node version files disagree. Capture each separately.');s.nodeFile=version;}
 }
 return validateSnapshot(s);
}
const validTime=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v));
function validateJournal(j){
 keys(j,['projectId','contextId','records','comparisons']);check(isProjectId(j.projectId)&&(j.contextId===undefined||isProjectId(j.contextId)));
 check(Array.isArray(j.records)&&j.records.length<=50&&Array.isArray(j.comparisons)&&j.comparisons.length<=100,'Environment history limit reached or history is damaged.');
 const ids=new Set();
 for(const r of j.records){keys(r,['id','at','snapshot']);check(isProjectId(r.id)&&!ids.has(r.id)&&validTime(r.at));ids.add(r.id);validateSnapshot(r.snapshot);}
 for(const c of j.comparisons){keys(c,['left','right','at']);check(c.left!==c.right&&ids.has(c.left)&&ids.has(c.right)&&validTime(c.at));}
 return j;
}
function journal(state,p,c,write){
 owner(state,p,!write);
 if(c!==undefined){const g=state.collaboration,rights=contextAccess(g,p,c,g.localPrincipalId);check(write?rights.canManage:rights.canRead,'Environment context access denied.');}
 return validateJournal(state.environments?.find(j=>j.projectId===p&&j.contextId===c)??{projectId:p,...(c?{contextId:c}:{}),records:[],comparisons:[]});
}
export function validateEnvironmentBackup(state){
 check(Array.isArray(state.environments)&&state.environments.length<=100);const seen=new Set();
 for(const j of state.environments){validateJournal(j);const key=JSON.stringify([j.projectId,j.contextId]);check(!seen.has(key));seen.add(key);journal(state,j.projectId,j.contextId,false);}
}
export async function environmentView(p,c){return journal(await access(),p,c,false);}
function update(p,c,fn){return access(state=>{
 const j=journal(state,p,c,true);fn(j);validateJournal(j);
 state.environments??=[];if(!state.environments.includes(j))state.environments.push(j);
 check(state.environments.length<=100&&JSON.stringify(state.environments).length<=4000000,'Browser environment history capacity reached.');return j;
});}
export function saveSnapshot(p,c,s,confirmed){
 check(confirmed===true,'Review and confirm the sanitized snapshot before saving.');
 return update(p,c,j=>j.records.push({id:crypto.randomUUID(),at:new Date().toISOString(),snapshot:validateSnapshot(structuredClone(s))}));
}
export function saveComparison(p,c,left,right){return update(p,c,j=>j.comparisons.push({left,right,at:new Date().toISOString()}));}
export function comparison(j,c){
 const a=j.records.find(r=>r.id===c.left).snapshot,b=j.records.find(r=>r.id===c.right).snapshot;
 const compatible=s=>({...s,ports:[],tools:s.node?[{name:'node',available:'detected',version:s.node}]:[]});
 const {issues}=compareEnvironmentEvidence(compatible(a),compatible(b));
 for(const lock of b.locks)if(!a.locks.some(x=>x.name===lock.name))issues.push({severity:'info',field:lock.name,expected:'not captured',observed:lock.sha256,guidance:'Compare the selected lockfiles.'});
 for(const d of b.dependencies)if(!a.dependencies.some(x=>x.name===d.name))issues.push({severity:'info',field:d.name,expected:'not captured',observed:d.required,guidance:'Check both selected manifests for this requirement.'});
 for(const field of ['scripts','signals','nodeFile','node']){
  if(field==='node'&&a.node&&b.node)continue;
  const show=v=>Array.isArray(v)?[...v].sort().join(', ')||'none captured':v??'not captured';
  if(show(a[field])!==show(b[field]))issues.push({severity:'info',field,expected:show(a[field]),observed:show(b[field]),guidance:'Compare the selected inputs and the build configuration.'});
 }
 return issues;
}
export async function exportReport(p,c){
 const j=await environmentView(p,c);
 return {format:'EchoDrop browser environment report v1',records:j.records.map(r=>({...r,guidance:guidance(r.snapshot)})),comparisons:j.comparisons.map(e=>({...e,issues:comparison(j,e)}))};
}

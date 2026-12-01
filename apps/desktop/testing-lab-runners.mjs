import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn,execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {StringDecoder} from 'node:string_decoder';
import {redactLabText} from '../../packages/core/testing-lab.mjs';
const MAX=4*1024*1024;
export const FRAMEWORKS=['playwright','vitest','jest','pytest'];
const ADAPTERS=[
 {id:'playwright',pkg:'@playwright/test',entry:'cli.js',minMajor:1,maxMajor:1},
 {id:'vitest',pkg:'vitest',entry:'vitest.mjs',minMajor:1,maxMajor:4},
 {id:'jest',pkg:'jest',entry:'bin/jest.js',minMajor:27,maxMajor:30},
 {id:'pytest',minMajor:7,maxMajor:9}
];
const UNSUPPORTED_PACKAGES=['cypress','mocha','puppeteer','@wdio/cli'];
const digest=b=>createHash('sha256').update(b).digest('hex');
const inside=(root,file)=>{const relative=path.relative(root,file);return relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);};
function parsedVersion(value){
 if(typeof value!=='string')return null;
 const match=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value);
 return match?{major:Number(match[1]),prerelease:!!match[4]}:null;
}
function compatibility(id,version){
 const adapter=ADAPTERS.find(item=>item.id===id),parsed=parsedVersion(version);
 if(!parsed||parsed.prerelease)return {status:'unverified',message:'Version metadata is missing, non-semantic or a prerelease; adapter compatibility cannot be established without running the framework.'};
 if(parsed.major<adapter.minMajor||parsed.major>adapter.maxMajor)return {status:'unsupported',message:`${id} ${version} is outside the supported adapter range ${adapter.minMajor}.x–${adapter.maxMajor}.x. Use a supported version line or run it outside Testing Lab and import the report as unverified evidence.`};
 return {status:'compatible',message:`${id} ${version} is within the fixed adapter range ${adapter.minMajor}.x–${adapter.maxMajor}.x. Actual framework execution and application/device compatibility remain unverified.`};
}
export async function labProjectRoot(root){
 if(typeof root!=='string'||!path.isAbsolute(root))throw Error('Associate an absolute trusted local project folder first.');
 const canonical=await fs.realpath(root);if(!(await fs.stat(canonical)).isDirectory()||canonical===path.parse(canonical).root)throw Error('Select a project directory, not a filesystem root.');return canonical;
}
async function fileIdentity(file,root,max=64*1024*1024){
 const canonical=await fs.realpath(file);if(root&&!inside(root,canonical))throw Error('Runner files must remain inside the registered project.');
 const stat=await fs.stat(canonical);if(!stat.isFile()||stat.size>max||stat.nlink!==1)throw Error('Unsafe or oversized runner file.');
 return {path:canonical,sha256:digest(await fs.readFile(canonical))};
}
async function projectManifest(root,diagnostics){
 const file=path.join(root,'package.json');
 try{
  const identity=await fileIdentity(file,root,1024*1024),value=JSON.parse(await fs.readFile(identity.path,'utf8'));
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error();
  const dependencies=[value.dependencies,value.devDependencies,value.optionalDependencies].map(item=>item&&typeof item==='object'&&!Array.isArray(item)?item:{});
  return Object.assign(Object.create(null),...dependencies);
 }catch(error){
  if(error?.code!=='ENOENT')diagnostics.push({id:'package.json',status:'unverified',message:'The project package manifest could not be safely read. Check that package.json is a regular, valid JSON file inside the project; no scripts were run.'});
  return {};
 }
}
async function pytestVersion(site,modulePath){
 try{
  const source=await fs.readFile(modulePath,'utf8'),match=/^\s*__version__\s*=\s*['"]([^'"]{1,100})['"]/m.exec(source);
  if(match)return match[1];
 }catch{}
 try{
  const names=await fs.readdir(site);
  for(const name of names.filter(entry=>/^pytest-[^/]+\.dist-info$/.test(entry))){
   const metadata=await fileIdentity(path.join(site,name,'METADATA'),path.dirname(path.dirname(site)),64*1024),text=await fs.readFile(metadata.path,'utf8');
   if(/^Name:\s*pytest\s*$/im.test(text)){const match=/^Version:\s*(\S+)\s*$/im.exec(text);if(match)return match[1];}
  }
 }catch{}
 return null;
}
export async function inspectLabEnvironment(root){
 root=await labProjectRoot(root);const diagnostics=[],manifest=await projectManifest(root,diagnostics),runners=[];
 const addMissing=(id,declaredVersion,message)=>runners.push({id,version:declaredVersion??'not installed',state:'detected',installed:false,detection:'dependency declaration found; adapter files not found',message});
 for(const {id,pkg,entry,minMajor,maxMajor}of ADAPTERS.filter(adapter=>adapter.pkg)){
  const declared=manifest[pkg],folder=path.join(root,'node_modules',pkg);
  try{
   const packageFile=await fileIdentity(path.join(folder,'package.json'),root,256*1024),info=JSON.parse(await fs.readFile(packageFile.path,'utf8'));
   if(info.name!==pkg||typeof info.version!=='string'||info.version.length>100)throw Error('invalid package metadata');
   const compatibilityResult=compatibility(id,info.version);
   let executable;
   try{executable=await fileIdentity(path.join(folder,entry),root);}
   catch{
    const message=`${id} package metadata exists but its fixed adapter entry is missing or unsafe. Restore the project-local dependency using your normal package workflow; nothing was installed.`;
    runners.push({id,version:info.version,state:'detected',installed:false,detection:'package metadata found; adapter entry unavailable',message});
    diagnostics.push({id,status:'detected',message});continue;
   }
   const identity=digest(JSON.stringify({root,id,packageFile,executable,runtime:process.execPath}));
   runners.push({id,version:redactRunnerOutput(info.version),root,entry:executable.path,identity,installed:true,state:compatibilityResult.status,detection:'project-local package files; execution not yet verified',message:compatibilityResult.message});
   if(compatibilityResult.status!=='compatible')diagnostics.push({id,status:compatibilityResult.status,message:compatibilityResult.message});
  }catch(error){
   if(error?.code==='ENOENT'){
    if(declared!==undefined){
     const message=`${id} is declared (${String(declared).slice(0,100)}) but its project-local package files are missing. Restore dependencies with your normal project workflow, then detect again; Testing Lab will not install them.`;
     addMissing(id,String(declared).slice(0,100),message);diagnostics.push({id,status:'detected',message});
    }
   }else{
    const message=`${id} files were found but could not be safely verified (for example, an external link, malformed manifest or unsafe file). Replace them with regular project-local package files, then detect again.`;
    runners.push({id,version:'unknown',state:'unverified',installed:false,detection:'package files could not be verified',message});diagnostics.push({id,status:'unverified',message});
   }
  }
 }
 for(const pkg of UNSUPPORTED_PACKAGES){
  let version=Object.prototype.hasOwnProperty.call(manifest,pkg)?String(manifest[pkg]).slice(0,100):null,installed=false;
  if(version===null)try{
   const packageFile=await fileIdentity(path.join(root,'node_modules',pkg,'package.json'),root,256*1024),info=JSON.parse(await fs.readFile(packageFile.path,'utf8'));
   if(info.name===pkg){version=typeof info.version==='string'?info.version:'unknown';installed=true;}
  }catch{}
  if(version===null)continue;
  const message=`${pkg} is ${installed?'installed':'declared'} in this project, but Testing Lab has no fixed adapter for it. Run it through your normal trusted workflow and import a supported report as unverified external evidence; no project command was run.`;
  runners.push({id:pkg,version,state:'unsupported',installed,detection:installed?'unsupported project-local framework files':'unsupported framework declared in project manifest',message});diagnostics.push({id:pkg,status:'unsupported',message});
 }
 const pytestDeclared=await declaredPytest(root);
 const pythonPaths=[path.join(root,'.venv','Scripts','python.exe'),path.join(root,'.venv','bin','python')];
 let pythonFound=false;
 for(const executablePath of pythonPaths){
  try{
   const binary=await fileIdentity(executablePath,root),config=await fileIdentity(path.join(root,'.venv','pyvenv.cfg'),root,64000),sites=[path.join(root,'.venv','Lib','site-packages')];
   try{for(const name of await fs.readdir(path.join(root,'.venv','lib')))if(/^python[0-9]+\.[0-9]+$/.test(name))sites.push(path.join(root,'.venv','lib',name,'site-packages'));}catch{}
   let matched=false;
   for(const site of sites){
    const modulePath=path.join(site,'pytest','__init__.py');
    try{
     const module=await fileIdentity(modulePath,root),version=await pytestVersion(site,modulePath),compatibilityResult=compatibility('pytest',version);
     const identity=digest(JSON.stringify({root,binary,config,module,runtime:version}));
     runners.push({id:'pytest',root,version:version??'version unverified',entry:binary.path,identity,installed:true,state:compatibilityResult.status,detection:'project-local Python and pytest module files; Python runtime not invoked',message:compatibilityResult.message});
     if(compatibilityResult.status!=='compatible')diagnostics.push({id:'pytest',status:compatibilityResult.status,message:compatibilityResult.message});
     matched=true;pythonFound=true;break;
    }catch{}
   }
   if(!matched&&pytestDeclared){
    const message='A project-local Python environment exists, but pytest module files are missing. Restore pytest through your normal project workflow, then detect again; Testing Lab will not install or invoke Python.';
    addMissing('pytest',pytestDeclared,message);diagnostics.push({id:'pytest',status:'detected',message});pythonFound=true;break;
   }
   if(matched)break;
  }catch(error){
   if(error?.code!=='ENOENT'){const message='The project-local Python environment could not be safely verified. Replace external links or unsafe files, then detect again; Python was not invoked.';diagnostics.push({id:'pytest',status:'unverified',message});}
  }
 }
 if(pytestDeclared&&!pythonFound){
  const message=`pytest is declared (${pytestDeclared}) but no eligible project-local Python environment and pytest module files were found. Create/restore the project environment using your normal workflow; Testing Lab will not install dependencies or search PATH.`;
  addMissing('pytest',pytestDeclared,message);diagnostics.push({id:'pytest',status:'detected',message});
 }
 return {runners,diagnostics,host:{node:process.versions.node,platform:process.platform,architecture:process.arch,state:'unverified',message:'Host runtime facts do not establish compatibility with the registered build, a physical device, emulator, container or VM.'}};
}
async function declaredPytest(root){
 let declared=null;
 try{
  const names=(await fs.readdir(root)).filter(name=>/^requirements(?:[-_.][^/]+)?\.txt$/i.test(name));
  for(const name of names){const file=await fileIdentity(path.join(root,name),root,256*1024),text=await fs.readFile(file.path,'utf8'),match=/^\s*pytest(?:\[[^\]]+\])?\s*([<>=!~][^\s;#]*)?/im.exec(text);if(match){declared=match[1]??'declared';break;}}
 }catch{}
 if(declared)return declared;
 try{
  const file=await fileIdentity(path.join(root,'pyproject.toml'),root,256*1024),text=await fs.readFile(file.path,'utf8');
  const dependencies=/^\s*dependencies\s*=\s*\[([\s\S]*?)^\s*\]/im.exec(text)?.[1],match=dependencies&&/['"]pytest(?:\[[^\]]+\])?\s*([<>=!~][^'"\s]*)?['"]/i.exec(dependencies);
  return match?.[1]??(match?'declared':null);
 }catch{return null;}
}
export async function detectLabRunners(root){
 return (await inspectLabEnvironment(root)).runners.filter(runner=>runner.installed&&FRAMEWORKS.includes(runner.id));
}
// Decode complete streams before redaction, so split credentials cannot evade masking.
// This is heuristic redaction, not a guarantee that arbitrary logs are safe to share.
export function redactRunnerOutput(value){return redactLabText(String(value).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'')).replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*$/g,'[REDACTED INCOMPLETE KEY]').replace(/(["']?(?:password|secret|token|authorization|api[_-]?key)["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi,'$1[REDACTED]');}
const state=v=>({passed:'passed',pass:'passed',failed:'failed',fail:'failed',skipped:'skipped',pending:'skipped',disabled:'skipped',timedOut:'blocked',interrupted:'blocked'})[v]??'blocked';
export function parseLabResult(framework,text){
 if(!FRAMEWORKS.includes(framework)||typeof text!=='string'||Buffer.byteLength(text)>MAX)throw Error('Unsupported or oversized runner report.');let tests=[];
 if(framework==='pytest'){
  if(/<!DOCTYPE|<!ENTITY/i.test(text)||!/<testsuites?\b/.test(text))throw Error('Only bounded JUnit XML without DTD/entities is accepted.');
  const unescape=x=>x.replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
  for(const m of text.matchAll(/<testcase\b([^>]*)(?:\/>|>([\s\S]*?)<\/testcase>)/g)){const name=/\bname=["']([^"']*)["']/.exec(m[1])?.[1];if(!name)throw Error('Missing JUnit test identity.');tests.push({title:unescape(name).slice(0,240),state:/<failure\b/.test(m[2]??'')?'failed':/<error\b/.test(m[2]??'')?'blocked':/<skipped\b/.test(m[2]??'')?'skipped':'passed'});}
 }else {let data;try{data=JSON.parse(text);}catch{throw Error('Runner did not produce a valid JSON report. Raw output was not retained.');}
  if(framework==='playwright'){const visit=s=>{for(const spec of s.specs??[])for(const t of spec.tests??[]){const result=t.results?.at(-1);tests.push({title:String(spec.title).slice(0,240),state:state(result?.status)});}for(const child of s.suites??[])visit(child);};visit(data);if(data.errors?.length)tests.push({title:'Runner-level error',state:'blocked'});}
  else {if(!Array.isArray(data.testResults))throw Error('Expected Jest/Vitest JSON testResults.');for(const suite of data.testResults){const cases=suite.assertionResults??suite.testResults;if(!Array.isArray(cases)){tests.push({title:'Runner suite without case evidence',state:'blocked'});continue;}for(const t of cases)tests.push({title:String(t.fullName??t.title??t.name??'Unnamed test').slice(0,240),state:state(t.status)});}if(data.success===false&&!tests.some(t=>t.state!=='passed'))tests.push({title:'Runner-level failure',state:'blocked'});}
 }
 if(!tests.length||tests.length>500)throw Error('Report must contain between 1 and 500 test cases.');tests=tests.map(t=>({...t,title:redactRunnerOutput(t.title)}));
 return {tests,state:['failed','blocked','skipped'].find(s=>tests.some(t=>t.state===s))??'passed',reportSha256:digest(text)};
}
export function runnerCommand(runner,output){
 if(runner.id==='pytest')return {file:runner.entry,args:['-m','pytest','--junitxml='+output,'-q']};
 const args=runner.id==='playwright'?['test','--reporter=json','--workers=1']:runner.id==='vitest'?['run','--reporter=json','--outputFile='+output,'--maxWorkers=1']:['--runInBand','--json','--outputFile='+output];
 return {file:process.execPath,args:[runner.entry,...args]};
}
export async function executeLabRunner(root,framework,{timeoutMs=120000,signal,onStart=()=>{},spawnProcess=spawn,expectedIdentity}={}){
 if(!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>300000)throw Error('Execution timeout must be 1-300 seconds.');
 if(signal?.aborted)return {state:'cancelled',tests:[],reportSha256:null,stdout:'',stderr:''};
 const environment=await inspectLabEnvironment(root),runner=environment.runners.find(r=>r.id===framework&&r.installed);
 if(!runner)throw Error(environment.diagnostics.find(item=>item.id===framework)?.message??'Framework not installed in the selected local project.');
 if(runner.state!=='compatible')throw Error(runner.message??`Framework compatibility is ${runner.state}; execution is not allowed.`);
 if(expectedIdentity&&runner.identity!==expectedIdentity)throw Error('Runner changed after approval. Detect and authorize it again.');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-lab-')),output=path.join(dir,framework==='pytest'?'report.xml':'report.json'),command=runnerCommand(runner,output);
 let stdout='',stderr='',bytes=0,overflow=false,timedOut=false,child,timer,exitCode=null,spawnFailed=false;
 const reportChunks=[];
 const decoders={stdout:new StringDecoder('utf8'),stderr:new StringDecoder('utf8')};
 const stop=()=>{if(!child?.pid)return;if(process.platform==='win32')execFile(path.join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true},()=>{});else{try{process.kill(-child.pid,'SIGKILL');}catch{child.kill('SIGKILL');}};};
 const evidence=()=>{const out=redactRunnerOutput(stdout),err=redactRunnerOutput(stderr);return {stdout:out.slice(0,65536),stderr:err.slice(0,65536),outputTruncated:overflow||out.length>65536||err.length>65536,exitCode,runnerVersion:runner.version,runnerIdentity:runner.identity};};
 const blocked=reason=>({state:'blocked',tests:[],reportSha256:null,reason,...evidence()});
 try{
  // Recheck after filesystem awaits immediately before starting. This is not an OS sandbox:
  // the approved user's project code/dependencies can still change or access user resources.
  const current=(await inspectLabEnvironment(root)).runners.find(r=>r.id===framework&&r.installed&&r.state==='compatible');
  if(!current||current.identity!==runner.identity)throw Error('Runner changed before launch.');
  if(signal?.aborted)return {state:'cancelled',tests:[],reportSha256:null,...evidence()};
  const env={PATH:process.env.PATH??'',SystemRoot:process.env.SystemRoot??'',TEMP:dir,TMP:dir,HOME:dir,USERPROFILE:dir,CI:'true',ELECTRON_RUN_AS_NODE:'1',PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD:'1',PYTHONNOUSERSITE:'1'};
  await new Promise(resolve=>{
   const finish=()=>{clearTimeout(timer);signal?.removeEventListener('abort',stop);resolve();};
   try{child=spawnProcess(command.file,command.args,{cwd:runner.root,shell:false,windowsHide:true,detached:process.platform!=='win32',env,stdio:['ignore','pipe','pipe']});}catch{spawnFailed=true;finish();return;}
   const capture=(stream,chunk)=>{const remaining=Math.max(0,MAX-bytes);bytes+=chunk.length;if(framework==='playwright'&&stream==='stdout'&&remaining)reportChunks.push(chunk.subarray(0,remaining));const text=decoders[stream].write(chunk.subarray(0,remaining));if(stream==='stdout')stdout+=text;else stderr+=text;if(bytes>MAX){overflow=true;stop();}};
   child.stdout.on('data',chunk=>capture('stdout',chunk));child.stderr.on('data',chunk=>capture('stderr',chunk));
   timer=setTimeout(()=>{timedOut=true;stop();},timeoutMs);signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
   child.on('error',()=>{spawnFailed=true;});
   child.on('close',code=>{exitCode=code;child=null;stdout+=decoders.stdout.end();stderr+=decoders.stderr.end();finish();});
   try{onStart(child.pid);}catch{spawnFailed=true;stop();}
  });
  if(signal?.aborted)return {state:'cancelled',tests:[],reportSha256:null,...evidence()};
  if(timedOut||overflow||spawnFailed)return blocked(timedOut?'Execution time limit exceeded':overflow?'Runner output limit exceeded':'Runner process could not start.');
  let text;
  try{if(framework==='playwright')text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(reportChunks));else text=await (await import('./testing-lab-provenance.mjs')).readReport(output,MAX);
   const parsed=parseLabResult(framework,text);if(exitCode!==0&&parsed.state==='passed')return {...parsed,...evidence(),state:'blocked',reason:'Runner exited unsuccessfully despite a passing report.'};return {...parsed,...evidence()};
  }catch{return blocked('Runner produced no safe, complete supported report. Review private output for diagnostics.');}
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);stop();const resolved=path.resolve(dir);if(path.dirname(resolved)===path.resolve(os.tmpdir())&&path.basename(resolved).startsWith('echodrop-lab-'))await fs.rm(resolved,{recursive:true,force:true}).catch(()=>{});}
}

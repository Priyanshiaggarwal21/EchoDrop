import {createHash} from 'node:crypto';
import path from 'node:path';
import {realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const exec=promisify(execFile);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const recipe='wat-i32-arithmetic-v1';
const operations=new Map([['i32.add',0x6a],['i32.sub',0x6b],['i32.mul',0x6c]]);
export const isI32=n=>Number.isInteger(n)&&n>=-2147483648&&n<=2147483647;

export async function committedModule(root,commit){
 if(!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit))throw Error('Provide a full Git commit ID.');
 const git=async(args,limit)=>(await exec('git',['--no-replace-objects','-C',root,...args],{env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:''},encoding:'buffer',windowsHide:true,timeout:5000,maxBuffer:limit})).stdout;
 if(path.relative(root,await realpath((await git(['rev-parse','--show-toplevel'],8192)).toString().trim())))throw Error('Select the registered Git repository root.');
 if((await git(['cat-file','-t',commit],32)).toString().trim()!=='commit')throw Error('Source is not a commit.');
 const entry=(await git(['ls-tree',commit,'--','module.wat'],256)).toString();
 const blob=/^100(?:644|755) blob ([0-9a-f]+)\tmodule\.wat\n$/.exec(entry)?.[1];
 if(!blob)throw Error('This adapter requires a tracked regular module.wat at the repository root.');
 const source=await git(['cat-file','blob',blob],4096);
 return {source,blob,commit,sourceSha256:digest(source)};
}

function leb(n,signed=false){
 const bytes=[];
 for(;;){
  const low=n&127;
  n=signed?n>>7:n>>>7;
  const done=signed?(n===0&&!(low&64))||(n===-1&&!!(low&64)):n===0;
  bytes.push(done?low:low|128);
  if(done)return bytes;
 }
}
const section=(type,body)=>[type,...leb(body.length),...body];

// Only straight-line arithmetic is accepted. No imports, memory, start function,
// calls, loops or host APIs can be encoded by this assembler.
export function assemble(input){
 const text=new TextDecoder('utf-8',{fatal:true}).decode(input.source).trim();
 const match=/^\(module\s+\(func\s+\(export\s+"([A-Za-z_][A-Za-z_0-9]{0,63})"\)\s+\(param\s+i32\)\s+\(result\s+i32\)\s+([^()]+)\)\s*\)$/.exec(text);
 if(!match)throw Error('Unsupported WAT. Use one exported (param i32) (result i32) function with flat arithmetic instructions.');
 const tokens=match[2].trim().split(/\s+/);
 if(tokens.length>128)throw Error('WAT instruction limit exceeded.');
 const code=[0];
 for(let i=0;i<tokens.length;i++){
  const op=tokens[i];
  if(op==='local.get'&&tokens[++i]==='0')code.push(0x20,0);
  else if(op==='i32.const'){
   const literal=tokens[++i];
   if(!/^-?(0|[1-9]\d*)$/.test(literal)||!isI32(Number(literal)))throw Error('Invalid signed i32 constant.');
   code.push(0x41,...leb(Number(literal),true));
  }else if(operations.has(op))code.push(operations.get(op));
  else throw Error('Unsupported WAT instruction.');
 }
 code.push(0x0b);
 const name=Buffer.from(match[1]);
 const bytes=Buffer.from([0,97,115,109,1,0,0,0,...section(1,[1,0x60,1,0x7f,1,0x7f]),...section(3,[1,0]),...section(7,[1,name.length,...name,0,0]),...section(10,[1,...leb(code.length),...code])]);
 if(!WebAssembly.validate(bytes))throw Error('Invalid WebAssembly instruction stack.');
 const manifest={recipe,commit:input.commit,sourcePath:'module.wat',blob:input.blob,sourceSha256:input.sourceSha256,artifactSha256:digest(bytes),exportName:match[1]};
 return {bytes,manifest:{...manifest,buildSha256:digest(JSON.stringify(manifest))}};
}

export function exerciseArtifact(saved,generated,input,expected){
 if(!isI32(input)||!isI32(expected))throw Error('Provide a signed i32 input and expected result.');
 if(!saved.equals(generated.bytes))throw Error('Registered artifact differs from the approved build.');
 const instance=new WebAssembly.Instance(new WebAssembly.Module(saved));
 const actual=instance.exports[generated.manifest.exportName](input);
 return {input,expected,actual,sha256:digest(saved),runtime:'V8 '+process.versions.v8,state:actual===expected?'passed':'failed'};
}

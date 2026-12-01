import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
const exec=promisify(execFile),git=process.platform==='win32'?path.join(process.env.ProgramFiles,'Git','cmd','git.exe'):'/usr/bin/git';
async function run(cwd,args){
 const env={SystemRoot:process.env.SystemRoot,TEMP:os.tmpdir(),PATH:path.dirname(git),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0',GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:'file',LC_ALL:'C'};
 try{return (await exec(git,['--no-pager','-c','core.hooksPath='+path.join(os.devNull,'hooks'),'-c','core.fsmonitor=false','-c','gc.auto=0','-c','maintenance.auto=false','-c','protocol.ext.allow=never','-c','fetch.fsckObjects=true',...args],{cwd,env,windowsHide:true,timeout:30000,maxBuffer:1024*1024})).stdout;}
 catch(e){throw Error(e.code==='ENOENT'?'Native Git is unavailable.':'Git refused this operation or its output exceeded the limit.');}
}
async function repository(root){
 if(!root||!path.isAbsolute(root))throw Error('Connect a local repository folder first.');
 const dot=path.join(root,'.git');let st;try{st=await fs.lstat(dot);}catch{throw Error('This project folder has no Git repository.');}
 if(!st.isDirectory()||st.isSymbolicLink()||path.relative(path.resolve(root),await fs.realpath(root)))throw Error('Linked roots and linked worktrees are unsupported.');
 for(const name of ['objects','refs','config','HEAD']){
  const file=path.join(dot,name);if(path.relative(file,await fs.realpath(file)))throw Error('External repository storage is unsupported.');
 }
 for(const name of ['objects/info/alternates','objects/info/http-alternates','info/grafts','commondir']){
  if(await fs.lstat(path.join(dot,name)).catch(e=>{if(e.code!=='ENOENT')throw e;}))throw Error('Repository references external object storage or history.');
 }
 const keys=(await run(root,['config','--local','--no-includes','--name-only','--list'])).trim().split(/\r?\n/);
 if(keys.some(k=>!/^core\.(repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase|autocrlf|precomposeunicode)$|^remote\.[^.]+\.(url|fetch|pushurl)$|^branch\.[^.]+\.(remote|merge|vscode-merge-base)$|^user\.(name|email)$|^extensions\.objectformat$/.test(k)))throw Error('Repository configuration exceeds the supported local Git subset.');
 if((await run(root,['rev-parse','--show-toplevel'])).trim().replaceAll('\\','/').toLowerCase()!==(await fs.realpath(root)).replaceAll('\\','/').toLowerCase())throw Error('Repository root mismatch.');
}
export async function gitChanges(root,action,file){
 await repository(root);
 if(action==='history'){
  const lines=(await run(root,['log','--all','-20','--format=%H %cI'])).trim();
  return lines?lines.split(/\r?\n/).map(line=>{const [oid,at]=line.split(' ');if(!/^[a-f0-9]{40}$/.test(oid)||!Number.isFinite(Date.parse(at)))throw Error('Unsupported commit.');return {oid,at};}):[];
 }
 if(action==='branch'){
  if(!file||!/^refs\/echodrop\/incoming\/[0-9a-f-]{36}$/.test(file.ref)||typeof file.name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/.test(file.name))throw Error('Choose a verified incoming ref and a simple new branch name.');
  const oid=(await run(root,['rev-parse','--verify',file.ref+'^{commit}'])).trim();
  await run(root,['update-ref','refs/heads/'+file.name,oid,'0'.repeat(40)]);
  return {status:'Created local branch '+file.name+' at '+oid};
 }
 if(action==='status'){
 const status=await run(root,['status','--short','--branch','--ignore-submodules=all']);
 const branches=await run(root,['for-each-ref','--count=100','--format=%(refname:short) %(objectname:short)','refs/heads','refs/echodrop']);
 const head=await run(root,['rev-parse','--verify','HEAD^{commit}']).catch(()=>'');
 const exists=(await run(root,['for-each-ref','--count=1','--format=%(objectname)'])).trim();
 const commits=exists?await run(root,['log','--all','-20','--format=%h %ad %s','--date=short']):'';
 return {status,branches,commits,diff:await run(root,['diff','--no-ext-diff','--no-textconv','--ignore-submodules=all',...(head?['HEAD']:['--cached']), '--']).catch(async e=>{if(exists)throw e;return '';})};
 }
 if(!['export','import'].includes(action)||typeof file!=='string'||!path.isAbsolute(file))throw Error('Select a Git bundle.');
 await using temp=await fs.mkdtempDisposable(path.join(os.tmpdir(),'echo-bundle-'));const bundle=path.join(temp.path,'change.bundle');
 if(action==='export'){await run(root,['bundle','create',bundle,'HEAD']);await fs.copyFile(bundle,file,fs.constants.COPYFILE_EXCL);return {status:'Exported committed HEAD and its reachable history.'};}
 const st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>256*1024*1024)throw Error('Select a regular bundle up to 256 MiB.');
 await fs.copyFile(file,bundle,fs.constants.COPYFILE_EXCL);
 const quarantine=path.join(temp.path,'verify');await run(temp.path,['init','--bare',quarantine]);
 await run(quarantine,['bundle','verify',bundle]);const heads=(await run(quarantine,['bundle','list-heads',bundle])).trim();
 const match=/^([a-f0-9]{40}) HEAD$/.exec(heads);if(!match)throw Error('Select a complete bundle with one committed HEAD.');
 await run(quarantine,['bundle','unbundle',bundle]);await run(quarantine,['cat-file','-e',match[1]+'^{commit}']);await run(quarantine,['fsck','--strict','--no-reflogs',match[1]]);
 await run(root,['bundle','unbundle',bundle]);const ref='refs/echodrop/incoming/'+randomUUID();await run(root,['update-ref',ref,match[1],'0'.repeat(40)]);return {status:'Verified incoming commit '+match[1]+' retained at '+ref};
}

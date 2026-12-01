import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';

const exec=promisify(execFile);
const oid=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

// A checked-in artifact can be verified offline against immutable Git objects.
// This records byte identity, not a claim about a compiler or test environment.
export async function sourceArtifacts(root,build,artifacts){
 const commit=(build.fields.source??'').trim();
 if(!oid.test(commit)||!build.fields.artifactIds.length)return null;
 const git=async(args,maxBuffer)=> (await exec('git',['--no-replace-objects','-C',root,...args],{encoding:'buffer',windowsHide:true,timeout:10000,maxBuffer})).stdout;
 if((await git(['cat-file','-t',commit],100)).toString().trim()!=='commit')throw Error('Build source must identify a Git commit.');
 const listing=await git(['ls-tree','-rz','--full-tree',commit],4*1024*1024);
 const entries=listing.toString('utf8').split('\0').map(line=>/^(100644|100755) blob ([a-f0-9]+)\t([^\n]+)$/.exec(line)).filter(Boolean);
 const bindings=[];
 for(const id of build.fields.artifactIds){
  const artifact=artifacts.find(a=>a.id===id&&a.shared&&!a.purged&&a.expiresAt>Date.now());
  if(!artifact)throw Error('Build artifact is unavailable.');
  const candidates=entries.filter(e=>e[3].split('/').pop()===artifact.name);
  if(!candidates.length&&artifact.type==='.wasm')return null;
  if(candidates.length!==1||artifact.size>128*1024*1024)throw Error('Build artifact needs one matching tracked filename in the selected commit.');
  const [, ,blob,file]=candidates[0];
  if(Number((await git(['cat-file','-s',blob],100)).toString())!==artifact.size)throw Error('Build artifact size mismatch.');
  const bytes=await git(['cat-file','blob',blob],Math.max(1,artifact.size));
  const sha256=createHash('sha256').update(bytes).digest('hex');
  if(sha256!==artifact.sha256)throw Error('Build artifact digest mismatch.');
  bindings.push({id,file,blob,sha256});
 }
 return {method:'git-commit-blobs',commit,artifacts:bindings};
}

export function reportOrigin(runs,{buildId,buildVersion,suiteId,suiteVersion,caseSnapshots,framework,authorityRevision,digest}){
 if(!/^[a-f0-9]{64}$/.test(digest))throw Error('Invalid report digest.');
 if(runs.some(r=>r.provenance.method==='imported-runner'&&r.runnerEvidence?.reportSha256===digest))throw Error('This report has already been imported into this scope.');
 const matches=runs.filter(r=>r.provenance.method==='local-runner'&&r.runnerEvidence?.reportSha256===digest);
 if(!matches.length)return null;
 const run=matches[0];
 if(matches.length!==1||run.buildId!==buildId||run.buildVersion!==buildVersion||(run.suiteId??null)!==(suiteId??null)||(run.suiteVersion??null)!==(suiteVersion??null)||run.caseSnapshots.some(c=>!caseSnapshots?.some(current=>current.id===c.id&&current.version===c.version))||run.provenance.framework!==framework||run.authorityRevision!==authorityRevision)throw Error('Report matches ambiguous, stale or differently scoped execution evidence.');
 return run;
}

export async function readReport(file,limit){
 const {regularFile}=await import('./secure-content-store.mjs');
 const {open}=await import('node:fs/promises');
 const before=await regularFile(file);
 if(before.size>limit)throw Error('Report too large.');
 const handle=await open(file,'r');
 try{
  const current=await handle.stat();
  if(current.dev!==before.dev||current.ino!==before.ino||current.size!==before.size||!current.isFile())throw Error('Report changed before opening.');
  const buffer=Buffer.alloc(current.size+1);
  let offset=0;
  while(offset<buffer.length){
   const {bytesRead}=await handle.read(buffer,offset,buffer.length-offset,offset);
   if(!bytesRead)break;
   offset+=bytesRead;
  }
  if(offset!==current.size)throw Error('Report changed during review.');
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buffer.subarray(0,offset));
 }finally{await handle.close();}
}

export function reviewedReport(runs,id,{actorId,authorityRevision,buildId,buildVersion,suiteId,suiteVersion,framework,caseSnapshots}){
 if(id===undefined)return null;
 const claim=runs.find(r=>r.id===id&&r.provenance.method==='imported-runner'&&r.provenance.submission==='pinned-peer');
 if(!claim||claim.actorId===actorId||claim.authorityRevision!==authorityRevision||claim.buildId!==buildId||claim.buildVersion!==buildVersion||(claim.suiteId??null)!==(suiteId??null)||(claim.suiteVersion??null)!==(suiteVersion??null)||claim.provenance.framework!==framework||claim.caseSnapshots.some(c=>!caseSnapshots.some(current=>current.id===c.id&&current.version===c.version)))throw Error('Independent retest requires the current peer report, build, suite and authority.');
 return claim;
}

export function compareReport(claim,observed){
 const outcomes=tests=>tests.map(t=>JSON.stringify([t.title,t.state])).sort();
 if(!observed.runnerEvidence?.reportSha256)return 'no-comparable-report';
 return observed.state===claim.state&&JSON.stringify(outcomes(observed.runnerResults))===JSON.stringify(outcomes(claim.runnerResults))?'agrees':'differs';
}

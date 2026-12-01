import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,mkdir,access,stat,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';

const root=fileURLToPath(new URL('../',import.meta.url));
const temp=await mkdtemp(path.join(os.tmpdir(),'echodrop-installer-test-'));
const installer=await readFile(path.join(root,'scripts/install-windows.ps1'));
const uninstaller=await readFile(path.join(root,'scripts/uninstall-windows.ps1'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const powershell=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File'];

async function createRelease(name,entries){
 const source=path.join(temp,name);
 await mkdir(source,{recursive:true});
 await writeFile(path.join(source,'Install-EchoDrop.ps1'),installer);
 await writeFile(path.join(source,'Uninstall-EchoDrop.ps1'),uninstaller);
 const files=[
  {path:'Install-EchoDrop.ps1',bytes:installer},
  {path:'Uninstall-EchoDrop.ps1',bytes:uninstaller},
  ...Object.entries(entries).map(([file,contents])=>({path:file,bytes:Buffer.from(contents)})),
 ];
 for(const file of files){
  const destination=path.join(source,file.path);
  await mkdir(path.dirname(destination),{recursive:true});
  await writeFile(destination,file.bytes);
 }
 await writeFile(path.join(source,'release-files.json'),JSON.stringify(files.map(file=>({
  path:file.path,size:file.bytes.length,sha256:hash(file.bytes),
 }))));
 return {source,files};
}

function runScript(source,script,args=[],env=process.env){
 const result=spawnSync('powershell.exe',[...powershell,path.join(source,script),...args],{encoding:'utf8',windowsHide:true,env});
 return result;
}

try{
 const userData=path.join(temp,'preserved user data');
 await mkdir(userData);
 const userDataFile=path.join(userData,'project.json');
 await writeFile(userDataFile,'keep this project');

 const {source,files}=await createRelease('release with spaces',{
  'EchoDrop.exe':'fixture executable',
  'resources/app/runtime dependency.txt':'required runtime asset',
 });
 const occupied=path.join(temp,'pre-existing install');
 await mkdir(occupied);
 const occupiedFile=path.join(occupied,'user-file.txt');
 await writeFile(occupiedFile,'do not overwrite');
 const collision=runScript(source,'Install-EchoDrop.ps1',['-Destination',occupied,'-NoShortcut']);
 assert.notEqual(collision.status,0,'Installer must reject an existing destination.');
 assert.equal(await readFile(occupiedFile,'utf8'),'do not overwrite');

 const installed=path.join(temp,'installed app with spaces');
 execFileSync('powershell.exe',[...powershell,path.join(source,'Install-EchoDrop.ps1'),'-Destination',installed,'-NoShortcut'],{windowsHide:true});
 for(const file of files)assert.equal(hash(await readFile(path.join(installed,file.path))),hash(file.bytes));
 await access(path.join(installed,'release-files.json'));
 const originalManifest=await readFile(path.join(installed,'release-files.json'));
 const unknownFile=path.join(installed,'user-added.txt');
 await writeFile(unknownFile,'keep unrecognized files');
 const alteredManifest=JSON.parse(originalManifest.toString('utf8'));
 alteredManifest.push({path:'user-added.txt',size:22,sha256:hash(Buffer.from('keep unrecognized files'))});
 await writeFile(path.join(installed,'release-files.json'),JSON.stringify(alteredManifest));
 const refusedUninstall=runScript(installed,'Uninstall-EchoDrop.ps1',['-Force']);
 assert.notEqual(refusedUninstall.status,0,'Uninstaller must reject a modified release manifest.');
 await access(path.join(installed,'EchoDrop.exe'));
 assert.equal(await readFile(userDataFile,'utf8'),'keep this project');
 await writeFile(path.join(installed,'release-files.json'),originalManifest);
 execFileSync('powershell.exe',[...powershell,path.join(installed,'Uninstall-EchoDrop.ps1'),'-Force'],{windowsHide:true});
 assert.equal(await readFile(userDataFile,'utf8'),'keep this project');
 assert.equal(await readFile(unknownFile,'utf8'),'keep unrecognized files');
 await assert.rejects(access(path.join(installed,'EchoDrop.exe')));
 await assert.rejects(access(path.join(installed,'resources/app/runtime dependency.txt')));
 console.log('Installer: spaces, verified nested assets, existing-destination refusal, and user-data-preserving uninstall passed.');

 const single=await createRelease('single-entry release',{'EchoDrop.exe':'fixture executable'});
 const singleManifest=JSON.parse(await readFile(path.join(single.source,'release-files.json'),'utf8'));
 await writeFile(path.join(single.source,'release-files.json'),JSON.stringify([singleManifest[0]]));
 const singleInstall=path.join(temp,'single-entry install');
 execFileSync('powershell.exe',[...powershell,path.join(single.source,'Install-EchoDrop.ps1'),'-Destination',singleInstall,'-NoShortcut'],{windowsHide:true});
 assert.equal(hash(await readFile(path.join(singleInstall,'Install-EchoDrop.ps1'))),hash(installer));
 console.log('Installer: single-entry JSON manifest accepted.');

 const defaultRelease=await createRelease('default release',{'EchoDrop.exe':'fixture executable'});
 const localAppData=path.join(temp,'isolated local app data');
 const defaultManifest=await readFile(path.join(defaultRelease.source,'release-files.json'));
 const defaultInstall=path.join(localAppData,'Programs','EchoDrop',hash(defaultManifest).slice(0,16));
 const isolatedEnv={...process.env,LOCALAPPDATA:localAppData};
 execFileSync('powershell.exe',[...powershell,path.join(defaultRelease.source,'Install-EchoDrop.ps1'),'-NoShortcut'],{windowsHide:true,env:isolatedEnv});
 await access(path.join(defaultInstall,'EchoDrop.exe'));
 execFileSync('powershell.exe',[...powershell,path.join(defaultInstall,'Uninstall-EchoDrop.ps1'),'-Force'],{windowsHide:true,env:isolatedEnv});
 await assert.rejects(access(defaultInstall));
 console.log('Installer: default per-user destination and isolated removal passed.');

 for(const [name,badPath] of [['backslash traversal','..\\outside.txt'],['absolute path',path.join(temp,'outside.txt')]]){
  const hostile=await createRelease(name,{'EchoDrop.exe':'fixture executable'});
  const manifestPath=path.join(hostile.source,'release-files.json');
  const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  manifest.push({path:badPath,size:1,sha256:hash(Buffer.from('x'))});
  await writeFile(manifestPath,JSON.stringify(manifest));
  const outside=path.join(temp,'outside.txt');
  await writeFile(outside,'preserve outside files');
  const destination=path.join(temp,'rejected-'+name.replaceAll(' ','-'));
  const rejected=runScript(hostile.source,'Install-EchoDrop.ps1',['-Destination',destination,'-NoShortcut']);
  assert.notEqual(rejected.status,0,`${name} must be rejected.`);
  assert.equal(await readFile(outside,'utf8'),'preserve outside files');
  await assert.rejects(stat(destination));
 }
 console.log('Installer: Windows backslash traversal and absolute manifest paths were rejected without touching outside files.');
}finally{
 await rm(temp,{recursive:true,force:true});
}

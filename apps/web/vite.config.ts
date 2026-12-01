import {readFile,copyFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import { defineConfig } from 'vite';
import { transferHash } from './transfer-build';
import { offlineShell } from './offline-build';
export default defineConfig({ base: './', plugins: [transferHash, offlineShell, {
 name:'available-windows-download',apply:'build',async writeBundle(options){
  const source=resolve(__dirname,'../../dist/downloads'),target=resolve(options.dir!,'downloads');
  const manifest=await readFile(resolve(source,'windows-x64.json'),'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return '';});
  if(!manifest)return;
  const {file,sha256}=JSON.parse(manifest);
  if(typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256)||file!=='EchoDrop-Windows-x64-'+sha256.slice(0,16)+'.zip')throw Error('Invalid Windows release descriptor.');
  await mkdir(target,{recursive:true});await copyFile(resolve(source,file),resolve(target,file));await copyFile(resolve(source,'windows-x64.json'),resolve(target,'windows-x64.json'));
 }
}] });

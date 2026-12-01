/** Install official open-font assets locally on the user's machine for offline-first builds.
 * Assets are not checked in or shipped in project archives. Uses official Google Fonts endpoints.
 */
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planLocalFonts, validWoff2 } from './font-installer-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(root, 'apps/web/src/fonts');
const desktopCss = path.join(root, 'apps/web/src/fonts.local.css');
const joinCss = path.join(root, 'apps/desktop/browser-fonts.local.css');
const manifestPath = path.join(directory, 'installed.json');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const endpoint = 'https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400..700&family=Newsreader:opsz,wght@6..72,400&family=IBM+Plex+Mono:wght@400;500;600&display=swap';

async function installed() {
  try {
    const manifest = JSON.parse(await fs.readFile(manifestPath,'utf8'));
    if (manifest.version !== 2 || !Array.isArray(manifest.files) || manifest.files.length < 3 || manifest.files.length > 100) return false;
    await fs.access(desktopCss); await fs.access(joinCss);
    for (const entry of manifest.files) {
      if (!/^[a-f0-9]{20}\.woff2$/.test(entry.file) || !/^[a-f0-9]{64}$/.test(entry.sha256)) return false;
      const asset=await fs.readFile(path.join(directory,entry.file));
      if (!validWoff2(asset) || digest(asset)!==entry.sha256) return false;
    }
    return true;
  } catch { return false; }
}

async function response(url, max) {
  const reply = await fetch(url, {headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'}, signal:AbortSignal.timeout(30000)});
  if (!reply.ok) throw Error(`Official font service returned HTTP ${reply.status}.`);
  const declared=Number(reply.headers.get('content-length')||0);
  if (declared > max) throw Error('Typography asset exceeds the allowed size.');
  const data = Buffer.from(await reply.arrayBuffer());
  if (data.length > max) throw Error('Typography download exceeded the allowed size.');
  return data;
}
async function atomicWrite(file, data) {
  const temporary = `${file}.echodrop-install-${process.pid}.tmp`;
  try { await fs.writeFile(temporary,data,{flag:'wx'});await fs.rename(temporary,file); }
  finally { await fs.rm(temporary,{force:true}).catch(()=>{}); }
}

if (await installed()) {
  console.log('EchoDrop typography is installed locally. Offline use is ready.');
} else {
  try {
    await fs.mkdir(directory,{recursive:true});
    const stylesheet = (await response(endpoint,450000)).toString('utf8');
    const plan = planLocalFonts(stylesheet);
    let next = 0;
    await Promise.all(Array.from({length:Math.min(5,plan.fonts.length)},async()=>{
      while(next<plan.fonts.length){const {url,file}=plan.fonts[next++];const target=path.join(directory,file);
        try{if(validWoff2(await fs.readFile(target)))continue;}catch{}
        const bytes=await response(url,1_500_000);
        if(!validWoff2(bytes))throw Error('Downloaded font failed WOFF2 integrity check.');
        await atomicWrite(target,bytes);
      }
    }));
    await atomicWrite(desktopCss,'/* Generated from official Google Fonts; cached locally for offline use. */\n'+plan.desktopCss);
    await atomicWrite(joinCss,'/* Local typography for trusted HTTPS device enrollment. */\n'+plan.joinCss);
    const files=[];for (const entry of plan.fonts)files.push({file:entry.file,sha256:digest(await fs.readFile(path.join(directory,entry.file)))});
    await atomicWrite(manifestPath,JSON.stringify({version:2,files},null,2)+'\n');
    console.log(`Installed ${plan.fonts.length} official typography assets for offline EchoDrop use.`);
  } catch (error) {
    console.error(`EchoDrop typography setup was not completed: ${error.message}`);
    console.error('Connect to the internet once and re-run START_ECHODROP.bat. Existing font cache is preserved.');
    process.exitCode=1;
  }
}

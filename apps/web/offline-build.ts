import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

export const offlineShell: Plugin = {
  name: 'echodrop-offline-shell',
  apply: 'build',
  async writeBundle(options, bundle) {
    const directory = options.dir!;
    const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="32" fill="#F7F9FD"/><text x="96" y="128" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="96">E</text></svg>';
    const manifest = { id: './', name: 'EchoDrop', short_name: 'EchoDrop', start_url: './', scope: './', display: 'standalone', icons: [{src:'./workspace-icon.svg', sizes:'any', type:'image/svg+xml'}] };
    await writeFile(resolve(directory,'workspace.webmanifest'), JSON.stringify(manifest));
    await writeFile(resolve(directory,'workspace-icon.svg'), icon);
    const paths = ['index.html','workspace.webmanifest','workspace-icon.svg', ...Object.keys(bundle).filter(path => /^assets\/[^/]+\.(?:js|css|woff2)$/.test(path)).sort()];
    const hashes: Record<string,string> = {};
    for (const path of paths) {
      hashes[path] = 'sha256-' + createHash('sha256').update(await readFile(resolve(directory,path))).digest('base64');
    }
    const template = await readFile(resolve(__dirname,'offline-worker.js'),'utf8');
    const worker = template.replace('__ASSET_DIGESTS__', JSON.stringify(hashes));
    const release = createHash('sha256').update(worker).digest('hex');
    await writeFile(resolve(directory,'sw.js'), worker.replace('__RELEASE__',release));
  }
};

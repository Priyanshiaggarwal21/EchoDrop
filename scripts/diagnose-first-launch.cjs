/* EchoDrop first-launch diagnostics. Read-only. No project/user files are changed. */
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const checks = [
  ['electron installer', 'node_modules/electron/install.js'],
  ['electron executable', 'node_modules/electron/dist/electron.exe'],
  ['V8 snapshot', 'node_modules/electron/dist/snapshot_blob.bin'],
  ['V8 context snapshot', 'node_modules/electron/dist/v8_context_snapshot.bin'],
  ['TypeScript compiler', 'node_modules/typescript/bin/tsc'],
  ['Vite CLI', 'node_modules/vite/bin/vite.js'],
  ['React', 'node_modules/react/package.json'],
];
console.log(`[INFO] Platform: ${process.platform}/${process.arch}; Node: ${process.version}`);
console.log(`[INFO] NODE_ENV=production: ${process.env.NODE_ENV === 'production' ? 'yes' : 'no'}`);
console.log(`[INFO] npm omit setting present: ${process.env.npm_config_omit ? 'yes' : 'no'}`);
console.log(`[INFO] Electron download disabled: ${process.env.ELECTRON_SKIP_BINARY_DOWNLOAD ? 'yes' : 'no'}`);
for (const [label, relative] of checks) {
  const file = path.join(root,relative);
  let result = 'MISSING';
  try { const stat=fs.statSync(file); result=`OK (${stat.size} bytes)`; } catch {}
  console.log(`[CHECK] ${label}: ${result}`);
}

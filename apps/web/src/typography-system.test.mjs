import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src=fs.readFileSync(new URL('./design-system.css',import.meta.url),'utf8');
const welcome=fs.readFileSync(new URL('./welcome.css',import.meta.url),'utf8');
const entry=fs.readFileSync(new URL('./WorkspaceApp.tsx',import.meta.url),'utf8');
const join=fs.readFileSync(new URL('../../desktop/browser-join.html',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../../desktop/browser-enrollment-https.mjs',import.meta.url),'utf8');
const launcher=fs.readFileSync(new URL('../../../START_ECHODROP.bat',import.meta.url),'utf8');
test('three approved font roles are applied in the right contexts',()=>{
  assert.match(src,/--font-ui:.*'Instrument Sans'/);
  assert.match(src,/--font-display:.*'Instrument Sans'/);
  assert.match(src,/--font-technical:'IBM Plex Mono'/);
  assert.match(welcome,/\.welcome-page h1,\.welcome-page h2\{font-family:var\(--font-display\)/);
  assert.match(src,/:where\(\.workspace-main\) h1.*font-family:var\(--font-ui\)/);
});
test('Windows launch caches local fonts before building; desktop and HTTPS join use them',()=>{
  assert.match(launcher,/node (?:")?scripts\\install-fonts\.mjs(?:")?[\s\S]*npm run build/);
  assert.match(entry,/import '\.\/fonts\.local\.css'/);
  assert.match(join,/href="\/join-fonts\.css"/);
  assert.match(server,/font-src 'self'/);
  assert.match(server,/\/font-assets/);
});
test('monospaced data and readable detail sizes are explicit',()=>{
  assert.match(src,/--type-caption:13px/);
  assert.match(src,/font-variant-numeric:tabular-nums/);
  assert.match(src,/--type-eyebrow:12px/);
  assert.match(src,/font-family:var\(--font-technical\)/);
});

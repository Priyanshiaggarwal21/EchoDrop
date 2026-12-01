import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planLocalFonts,validWoff2} from './font-installer-core.mjs';
const css = ['Instrument Sans','Newsreader','IBM Plex Mono'].map((family,i)=>`/* latin */\n@font-face {font-family: '${family}';font-style: normal;font-weight: 400;src: url(https://fonts.gstatic.com/s/sample/font${i}.woff2) format('woff2');unicode-range: U+0000-00FF;}`).join('\n');
test('local typography plans exact face names and Electron-relative assets',()=>{
 const plan=planLocalFonts(css);assert.equal(plan.fonts.length,3);assert.equal((plan.desktopCss.match(/@font-face/g)||[]).length,3);assert.match(plan.desktopCss,/\.\/fonts\/\w{20}\.woff2/);assert.match(plan.joinCss,/\/font-assets\/\w{20}\.woff2/);
});
test('rejects untrusted font origins and incomplete font families',()=>{
 assert.throws(()=>planLocalFonts(css.replace('fonts.gstatic.com','attacker.example')),/could not be verified|unexpected asset origin/);
 assert.throws(()=>planLocalFonts(css.replace('IBM Plex Mono','Other Font')),/incomplete/);
});
test('checks WOFF2 header and bounded asset sizes',()=>{
 const buffer=Buffer.alloc(180);buffer.write('wOF2');assert(validWoff2(buffer));buffer.write('BOGUS');assert(!validWoff2(buffer));
});

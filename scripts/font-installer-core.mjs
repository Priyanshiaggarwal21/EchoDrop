import { createHash } from 'node:crypto';

const familyNames = new Set(['Instrument Sans', 'Newsreader', 'IBM Plex Mono', 'IBM Plex Sans']);
const fontUrlPattern = /url\(\s*['"]?(https:\/\/fonts\.gstatic\.com\/[^)'"\s]+)['"]?\s*\)/g;

/** Parse official Google Fonts stylesheet without executing or trusting external CSS rules. */
export function planLocalFonts(css) {
  if (typeof css !== 'string' || css.length > 450_000) throw Error('Unexpected typography stylesheet size.');
  const faces = [...css.matchAll(/@font-face\s*\{[^{}]*\}/g)].map(match => match[0]);
  const urls = new Map();
  const retained = [];
  const present = new Set();
  for (const face of faces) {
    const family = face.match(/font-family:\s*['"]([^'"]+)['"]\s*;/)?.[1];
    if (!familyNames.has(family)) continue;
    const sources = [...face.matchAll(fontUrlPattern)];
    if ([...face.matchAll(/url\(/g)].length !== 1 || sources.length !== 1) throw Error(`Font source could not be verified for ${family}.`);
    const address = new URL(sources[0][1]);
    if (address.protocol !== 'https:' || address.hostname !== 'fonts.gstatic.com' || !address.pathname.endsWith('.woff2') || address.username || address.password || address.search || address.hash) {
      throw Error('Typography CSS contains an unexpected asset origin or format.');
    }
    const file = `${createHash('sha256').update(address.href).digest('hex').slice(0,20)}.woff2`;
    urls.set(address.href, file);
    present.add(family);
    const safeFace = face.replace(fontUrlPattern, `url('./fonts/${file}')`);
    retained.push(safeFace);
  }
  if (present.size < 3 || urls.size < 3 || urls.size > 100) throw Error('Official typography stylesheet is incomplete.');
  const desktopCss = retained.join('\n') + '\n';
  const joinCss = desktopCss.replaceAll("url('./fonts/", "url('/font-assets/");
  return { fonts: [...urls].map(([url, file]) => ({ url, file })), desktopCss, joinCss };
}

export function validWoff2(buffer) {
  return buffer?.length > 100 && buffer?.length <= 1_500_000 && buffer.subarray(0, 4).toString('ascii') === 'wOF2';
}

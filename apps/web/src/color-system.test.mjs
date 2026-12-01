import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const src = readFileSync(new URL('./design-system.css', import.meta.url), 'utf8');
const transfers = readFileSync(new URL('./project-transfers.css', import.meta.url), 'utf8');

function themeBlock(theme) {
  const marker = theme === 'dark' ? ':root[data-theme=dark]{' : ':root{';
  const from = src.indexOf(marker);
  assert.ok(from >= 0, `${theme} theme exists`);
  return src.slice(from + marker.length, src.indexOf('}', from));
}
function color(theme, key) {
  const block = themeBlock(theme);
  const m = block.match(new RegExp(`--${key}:\\s*(#[a-fA-F0-9]{6})\\s*;`));
  assert.ok(m, `${theme} has ${key} hex token`);
  return m[1];
}
function lightness(hex) {
  const channels = [1,3,5].map((i) => parseInt(hex.slice(i,i+2),16)/255);
  const linear = channels.map((c) => c <= 0.04045 ? c / 12.92 : ((c+0.055)/1.055)**2.4);
  return linear[0]*0.2126 + linear[1]*0.7152 + linear[2]*0.0722;
}
function contrast(a,b) {
  const [low,high] = [lightness(a),lightness(b)].sort((x,y)=>x-y);
  return (high+0.05)/(low+0.05);
}

test('exact 11 approved design system tokens are implemented in both themes', () => {
  const expectedTokens = {
    brand: '#2456A6',
    secondary: '#EAF1FF',
    success: '#16885B',
    warning: '#D99032',
    danger: '#D64550',
    transfer: '#16B3C6',
    testing: '#8B6CE6',
    'light-base': '#F7F9FD',
    'light-surface': '#FFFFFF',
    'dark-base': '#000000',
    'dark-surface': '#152036'
  };
  for (const theme of ['light', 'dark']) {
    for (const [token, hex] of Object.entries(expectedTokens)) {
      assert.equal(color(theme, token).toUpperCase(), hex.toUpperCase(), `${theme} defines --${token} as ${hex}`);
    }
  }
});

test('both themes have legible body text and accessible focus and buttons', () => {
  for (const theme of ['light', 'dark']) {
    const canvas = color(theme, 'canvas');
    const onPanel = color(theme, 'surface-raised');
    for (const role of ['ink', 'muted']) {
      assert.ok(contrast(color(theme, role), canvas) >= 4.5, `${theme}/${role} readable on canvas`);
      assert.ok(contrast(color(theme, role), onPanel) >= 4.5, `${theme}/${role} readable on raised panel`);
    }
    assert.ok(contrast(color(theme, 'control-border'), onPanel) >= 3, `${theme} input boundary distinguishable`);
    assert.ok(contrast(color(theme, 'focus-ring'), canvas) >= 3, `${theme} focus is distinguishable`);
    assert.ok(contrast(color(theme, 'accent'), color(theme, 'on-button')) >= 4.5, `${theme} button foreground readable`);
  }
});

test('navigation context, active destination and CTA use distinct treatments', () => {
  assert.match(src, /\.project-switch-trigger\{background:var\(--context-surface\)/);
  assert.match(src, /\.primary-navigation button\[aria-current=page\][^}]*border-bottom-color:var\(--accent\)/);
  assert.match(src, /--button:var\(--accent\)/);
  assert.match(src, /\.project-switch-option\[aria-current=true\]\{background:var\(--selection-surface\)/);
});

test('transfers reuse global role tokens instead of legacy blue/purple theme', () => {
  assert.match(transfers, /--pt-accent:var\(--accent\)/);
  assert.match(transfers, /--pt-bg:var\(--workspace-surface\)/);
  assert.doesNotMatch(transfers, /#315fd0|#7150bb|#8fc7ff/i);
  assert.match(transfers, /\.pt-state\.completed\{color:var\(--success\)/);
  assert.match(transfers, /\.pt-state\.failed\{color:var\(--danger\)/);
});

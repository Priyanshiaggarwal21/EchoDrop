/* Actual React SSR for approved Welcome + Team directory. UI behaviour still needs Windows interaction testing. */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const assert = require('node:assert/strict');
require.extensions['.css'] = () => {};
const transpile = (module, filename) => {
  const js = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename, compilerOptions: {
      module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022, esModuleInterop: true
    }
  }).outputText;
  module._compile(js, filename);
};
require.extensions['.tsx'] = transpile;
require.extensions['.ts'] = transpile;
globalThis.window = {
  echoDesktop: {
    registry:{list: async () => ({projects:[],readOnly:false})},
    collaboration:{teams: async () => ({teams:[]})}
  },
  matchMedia:()=>({matches:false})
};
globalThis.matchMedia = window.matchMedia;
const src=path.join(__dirname,'../apps/web/src');
const { WelcomePage } = require(path.join(src,'WelcomePage.tsx'));
const { TeamDirectory } = require(path.join(src,'TeamDirectory.tsx'));
const html = renderToStaticMarkup(React.createElement(WelcomePage,{onEnter:()=>{},theme:'light',onThemeChange:()=>{},motion:'system'}));
for (const expected of ['Build together.', 'Go further.', 'Enter EchoDrop', 'Organize with clarity', 'welcome-overview']) assert.ok(html.includes(expected),`Welcome missing ${expected}`);
const teams = renderToStaticMarkup(React.createElement(TeamDirectory,{createImmediately:true,onOpenProject:()=>{}}));
assert.ok(teams.includes('Your teams'),'Teams screen missing');
assert.ok(teams.includes('Create team'),'Team creation not rendered');
assert.ok(teams.includes('Team name'),'Standalone team input missing');
const app=fs.readFileSync(path.join(src,'WorkspaceApp.tsx'),'utf8');
for (const expected of ["'Teams'", "'Create Team'", "'Join Work'", 'onClick={openWelcome}', "echodrop-welcome-seen-v3", "'Connect'"]) assert.ok(app.includes(expected),`Navigation source missing ${expected}`);
const css=fs.readFileSync(path.join(src,'design-system.css'),'utf8');
assert.match(css,/\[hidden\]\s*\{\s*display:\s*none\s*!important\s*\}/);
console.log('PASS: React-rendered Welcome has approved headline, CTA and dot motif.');
console.log('PASS: React-rendered standalone team form exists in the desktop flow.');
console.log('PASS: Teams, Join, Connect, Welcome return and hidden-route guard are wired.');

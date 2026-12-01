const fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
require.extensions['.css']=()=>{};
require.extensions['.tsx']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{fileName:f,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f);
globalThis.window={matchMedia:()=>({matches:false})};
const {WelcomePage}=require('../apps/web/src/WelcomePage.tsx');
const html=renderToStaticMarkup(React.createElement(WelcomePage,{onEnter:()=>{},theme:'light',onThemeChange:()=>{},motion:'system'}));
const css=fs.readFileSync('apps/web/src/styles.css','utf8')+'\n'+fs.readFileSync('apps/web/src/design-system.css','utf8')+'\n'+fs.readFileSync('apps/web/src/welcome.css','utf8')+'\n'+fs.readFileSync('apps/web/src/workspace.css','utf8');
for(const mode of ['light','dark'])fs.writeFileSync(`/mnt/data/echodrop_repair/welcome-${mode}.html`,`<!doctype html><html data-theme="${mode}"><head><meta charset="utf-8"><style>${css}</style></head><body>${html}</body></html>`);

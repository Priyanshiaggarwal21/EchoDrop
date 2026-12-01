const {app,dialog}=require('electron');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const manifest=require('./portable-fonts.json');

async function start(){
 for(const font of manifest.fonts){
  const paths=[
   path.join(__dirname,'apps/web/src/fonts',font.file),
   ...manifest.assets.filter(name=>name.startsWith(font.file.slice(0,-6)+'-'))
    .map(name=>path.join(__dirname,'apps/web/dist/assets',name))
  ];
  for(const file of paths)if(digest(await fs.readFile(file))!==font.sha256)throw Error('Bundled font integrity failed. Extract a verified release again.');
 }
 const css=await fs.readFile(path.join(__dirname,'apps/web/dist/lan/omnidrop.css'));
 if(digest(css)!==manifest.lanHash)throw Error('Bundled LAN stylesheet integrity failed.');
 require('./apps/desktop/main.cjs');
}
app.whenReady().then(start).catch(error=>{
 dialog.showErrorBox('EchoDrop could not start',error.message);app.quit();
});

const { app, BrowserWindow } = require('electron');
const path = require('node:path');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { preload: path.resolve('apps/desktop/preload.cjs'), contextIsolation: true } });
  await win.loadURL('file:///' + path.resolve('apps/web/dist/index.html').replace(/\\/g, '/'));
  await new Promise(r => setTimeout(r, 1000));
  
  const before = await win.webContents.executeJavaScript('({ welcome: Boolean(document.querySelector(".welcome-page")), home: Boolean(document.querySelector(".project-hub")) })');
  console.log('Before click:', JSON.stringify(before));

  const clickResult = await win.webContents.executeJavaScript(`
    (() => {
      const btn = document.querySelector(".welcome-btn-primary");
      if (!btn) return "btn not found";
      btn.click();
      return "clicked";
    })()
  `);
  console.log('Click result:', clickResult);

  await new Promise(r => setTimeout(r, 1000));

  const after = await win.webContents.executeJavaScript('({ welcome: Boolean(document.querySelector(".welcome-page")), home: Boolean(document.querySelector(".project-hub")), heading: document.querySelector("h1")?.innerText })');
  console.log('After click:', JSON.stringify(after));

  const image = await win.webContents.capturePage();
  const fs = require('fs');
  fs.writeFileSync(path.resolve('home-screen-captured.png'), image.toPNG());
  console.log('Saved home-screen-captured.png');

  app.quit();
});

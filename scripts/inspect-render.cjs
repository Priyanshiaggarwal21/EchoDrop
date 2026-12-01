const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const logFile = path.resolve('inspect-render.log');
function log(...args) {
  fs.appendFileSync(logFile, args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' ') + '\n');
}

app.whenReady().then(async () => {
  log('Starting full visual audit script v2');
  try {
    const win = new BrowserWindow({
      width: 1280,
      height: 860,
      show: false,
      webPreferences: {
        preload: path.resolve('apps/desktop/preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    const entry = 'file:///' + path.resolve('apps/web/dist/index.html').replace(/\\/g, '/');
    await win.loadURL(entry);
    await new Promise(r => setTimeout(r, 1200));

    // 1. Capture Welcome Dark Mode
    let image = await win.webContents.capturePage();
    fs.writeFileSync(path.resolve('welcome-dark.png'), image.toPNG());
    log('Captured welcome-dark.png');

    // 2. Switch to Light Mode on Welcome
    await win.webContents.executeJavaScript(`
      document.querySelector('.welcome-theme-toggle')?.click();
    `);
    await new Promise(r => setTimeout(r, 600));
    image = await win.webContents.capturePage();
    fs.writeFileSync(path.resolve('welcome-light.png'), image.toPNG());
    log('Captured welcome-light.png');

    // 3. Click "Get Started" to navigate to Home (in Light Mode)
    await win.webContents.executeJavaScript(`
      document.querySelector('.welcome-btn-primary')?.click();
    `);
    await new Promise(r => setTimeout(r, 1000));
    image = await win.webContents.capturePage();
    fs.writeFileSync(path.resolve('home-light.png'), image.toPNG());
    log('Captured home-light.png');

    // 4. Toggle theme on Home to Dark Mode
    await win.webContents.executeJavaScript(`
      document.querySelector('.theme-toggle-btn')?.click();
    `);
    await new Promise(r => setTimeout(r, 600));
    image = await win.webContents.capturePage();
    fs.writeFileSync(path.resolve('home-dark.png'), image.toPNG());
    log('Captured home-dark.png');

    app.quit();
  } catch (err) {
    log('Error in script:', err.stack || err);
    app.exit(1);
  }
});

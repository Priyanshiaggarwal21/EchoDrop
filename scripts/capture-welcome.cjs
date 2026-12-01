// Capture Welcome screen with truly fresh profile
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

// Fresh temp user data dir
app.setPath('userData', path.join(require('os').tmpdir(), 'echodrop-verify-' + Date.now()));

const OUT = path.join(__dirname, '..', 'verify-out');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

const DIST = path.join(__dirname, '..', 'apps', 'web', 'dist', 'index.html');

async function capture(win, name) {
  await new Promise(r => setTimeout(r, 1500));
  const img = await win.webContents.capturePage();
  const dest = path.join(OUT, `${name}.png`);
  fs.writeFileSync(dest, img.toPNG());
  console.log(`SAVED: ${dest}`);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    webPreferences: { contextIsolation: false, nodeIntegration: true }
  });

  // ---- Dark Welcome (fresh = no welcome-seen key) ----
  await win.loadFile(DIST);
  await new Promise(r => setTimeout(r, 600));
  await win.webContents.executeJavaScript(`document.documentElement.setAttribute('data-theme','dark');`);
  await new Promise(r => setTimeout(r, 300));
  await capture(win, 'fresh-welcome-dark');

  // ---- Light Welcome ----
  await win.webContents.executeJavaScript(`document.documentElement.setAttribute('data-theme','light');`);
  await new Promise(r => setTimeout(r, 300));
  await capture(win, 'fresh-welcome-light');

  console.log('DONE');
  app.quit();
}).catch(e => { console.error(e); app.quit(); });

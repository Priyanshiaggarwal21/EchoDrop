// Final verification render — captures Welcome (dark+light) and Home screens
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const OUT = path.join(__dirname, '..', 'verify-out');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT);

const DIST = path.join(__dirname, '..', 'apps', 'web', 'dist', 'index.html');

async function capture(win, name) {
  await new Promise(r => setTimeout(r, 1200));
  const img = await win.webContents.capturePage();
  const dest = path.join(OUT, `${name}.png`);
  fs.writeFileSync(dest, img.toPNG());
  console.log(`SAVED: ${dest}`);
}

async function runVerify() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    webPreferences: { contextIsolation: false, nodeIntegration: true }
  });

  // ---- Dark Welcome ----
  await win.loadFile(DIST);
  await new Promise(r => setTimeout(r, 800));
  await win.webContents.executeJavaScript(`
    document.documentElement.setAttribute('data-theme','dark');
    localStorage.removeItem('echodrop-welcome-seen-v3');
    localStorage.removeItem('echodrop-welcome-seen-v4');
  `);
  await new Promise(r => setTimeout(r, 400));
  await capture(win, 'welcome-dark');

  // ---- Light Welcome ----
  await win.webContents.executeJavaScript(`
    document.documentElement.setAttribute('data-theme','light');
  `);
  await new Promise(r => setTimeout(r, 400));
  await capture(win, 'welcome-light');

  // ---- Home Dark (simulate Get Started click) ----
  await win.webContents.executeJavaScript(`
    document.documentElement.setAttribute('data-theme','dark');
    localStorage.setItem('echodrop-welcome-seen-v3','1');
    localStorage.setItem('echodrop-welcome-seen-v4','1');
  `);
  await win.loadFile(DIST);
  await new Promise(r => setTimeout(r, 1000));
  await capture(win, 'home-dark');

  // ---- Home Light ----
  await win.webContents.executeJavaScript(`
    document.documentElement.setAttribute('data-theme','light');
  `);
  await new Promise(r => setTimeout(r, 400));
  await capture(win, 'home-light');

  console.log('DONE');
  app.quit();
}

app.whenReady().then(runVerify).catch(e => { console.error(e); app.quit(); });

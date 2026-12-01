const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { preload: path.resolve('apps/desktop/preload.cjs'), contextIsolation: true } });
  await win.loadURL('file:///' + path.resolve('apps/web/dist/index.html').replace(/\\/g, '/'));
  await new Promise(r => setTimeout(r, 1000));
  
  const styles = await win.webContents.executeJavaScript(`
    (() => {
      document.querySelector('.welcome-theme-toggle')?.click();
      const row = document.querySelector('.timeline-stage-row.is-active');
      const card = document.querySelector('.welcome-timeline-card');
      const body = document.body;
      const html = document.documentElement;
      return {
        themeAttr: html.dataset.theme,
        bodyBg: window.getComputedStyle(body).backgroundColor,
        cardBg: card ? window.getComputedStyle(card).backgroundColor : null,
        rowBg: row ? window.getComputedStyle(row).backgroundColor : null,
        rowColor: row ? window.getComputedStyle(row).color : null,
        welcomeSurfaceVar: window.getComputedStyle(html).getPropertyValue('--welcome-surface'),
        welcomeBgVar: window.getComputedStyle(html).getPropertyValue('--welcome-bg')
      };
    })()
  `);
  fs.writeFileSync(path.resolve('styles-out.json'), JSON.stringify(styles, null, 2));
  app.quit();
});

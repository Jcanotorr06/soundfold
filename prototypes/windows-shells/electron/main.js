// PROTOTYPE, throwaway.
const { app, BrowserWindow, Menu, Tray, ipcMain, net, protocol } = require('electron');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

app.setAppUserModelId('dev.soundfold.shelltest.electron');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
let win, tray, quitting = false;
const quit = () => { quitting = true; app.quit(); };

app.whenReady().then(() => {
  protocol.handle('app', r => net.fetch(pathToFileURL(join(__dirname, 'player', new URL(r.url).pathname)).href));
  win = new BrowserWindow({ width: 760, height: 560, show: false, icon: join(__dirname, 'tray.png'),
    webPreferences: { preload: join(__dirname, 'preload.js'), backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
  win.showInactive();
  win.loadURL('app://player/index.html');
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
  tray = new Tray(join(__dirname, 'tray.png'));
  tray.setToolTip('Shell Test Electron');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Show', click: () => win.show() }, { label: 'Quit', click: quit }]));
  tray.on('click', () => win.show());
  ipcMain.handle('hide', () => win.hide());
  ipcMain.handle('show', () => win.showInactive());
  ipcMain.handle('quit', quit);
});

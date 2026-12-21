const { app, BrowserWindow, Menu, ipcMain, net, safeStorage, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createAuth } = require('./auth');
const config = require('./config');

let win;

// The refresh token is encrypted with the Windows account. Without encryption it isn't saved.
const file = () => path.join(app.getPath('userData'), 'session');
const store = {
  load() { try { return safeStorage.decryptString(fs.readFileSync(file())); } catch { return null; } },
  save(token) { if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(file(), safeStorage.encryptString(token)); },
  clear() { fs.rmSync(file(), { force: true }); },
};

const auth = createAuth({
  ...config,
  // Local testing only: a packaged app always uses the real project.
  url: (!app.isPackaged && process.env.MOONWALK_URL) || config.url,
  fetch: (...args) => net.fetch(...args),
  store,
  openBrowser: url => shell.openExternal(url),
});

ipcMain.handle('start', async () => {
  try {
    const user = await auth.restore();
    if (user) return { user, providers: [] };
    const providers = await auth.providers();
    return providers.length ? { providers } : { providers, error: 'No sign-in is switched on yet.' };
  } catch {
    return { providers: [], error: 'Can’t reach the moon. Check your internet.' };
  }
});

ipcMain.handle('signIn', async (_, provider) => {
  try {
    const user = await auth.signIn(provider);
    win?.show();
    win?.focus();
    return { user };
  } catch (error) {
    return { error: error.message, replaced: !!error.replaced };
  }
});

ipcMain.handle('signOut', () => auth.signOut());

function open() {
  win = new BrowserWindow({
    width: 400, height: 540, minWidth: 340, minHeight: 460,
    backgroundColor: '#000',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#000', symbolColor: '#fff', height: 36 },
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.focus(); });
  app.on('window-all-closed', () => app.quit());
  Menu.setApplicationMenu(null);
  app.whenReady().then(open);
}

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

let win = null;

function userDir() {
  const dir = path.join(__dirname, 'user');
  try { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); }
  catch (e) { console.error('DonCrypTon: user/ fail:', e); }
  return dir;
}

function sanitizeName(name) {
  const s = String(name || 'guest').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 64);
  return s || 'guest';
}

function statsFile(name) { return path.join(userDir(), sanitizeName(name) + '.json'); }

function loadStats(name) {
  try {
    const p = statsFile(name);
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf-8'));
  } catch (e) { console.error('load fail:', e); return null; }
}

function saveStats(name, data) {
  try {
    fs.writeFileSync(statsFile(name), JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (e) { console.error('save fail:', e); return false; }
}

function listProfiles() {
  try {
    const dir = userDir();
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
      .filter(f => f.endsWith('.json'))
      .map(f => f.replace(/\.json$/, ''));
  } catch (e) { return []; }
}

function createWindow() {
  win = new BrowserWindow({
    width: 450, height: 800, resizable: false, maximizable: false,
    fullscreenable: false, title: 'DonCrypTon', backgroundColor: '#FFFFFF',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
    },
  });
  win.setAspectRatio(9 / 16);
  win.loadFile('index.html');
}

app.whenReady().then(() => {
  ipcMain.handle('stats:load', (_e, name) => loadStats(name));
  ipcMain.handle('stats:save', (_e, name, data) => saveStats(name, data));
  ipcMain.handle('profiles:list', () => listProfiles());
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
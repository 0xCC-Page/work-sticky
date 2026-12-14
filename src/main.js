'use strict';

const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const store = require('./store');

const DATA_DIR = path.join(app.getPath('appData'), 'work-sticky');
const DATA_FILE = path.join(DATA_DIR, 'data.json');

let win = null;
let state = null;
let startupWarning = null;
let isQuitting = false;
let saveTimer = null;

function snapshot() {
  const warning = startupWarning;
  startupWarning = null;
  return { items: state.items, settings: state.settings, warning };
}

function persistNow() {
  clearTimeout(saveTimer);
  store.saveState(DATA_FILE, state);
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      store.saveState(DATA_FILE, state);
    } catch (err) {
      win?.webContents.send('save:failed', err.message);
    }
  }, 150);
}

function visibleBounds() {
  const fallback = () => {
    const wa = screen.getPrimaryDisplay().workArea;
    return { width: 300, height: 400, x: wa.x + wa.width - 332, y: wa.y + 32 };
  };
  const saved = state.settings.bounds;
  if (!saved || typeof saved !== 'object') return fallback();
  const b = {
    width: saved.width || 300,
    height: saved.height || 400,
    x: saved.x,
    y: saved.y
  };
  if (typeof b.x !== 'number' || typeof b.y !== 'number') return fallback();
  const visible = screen.getAllDisplays().some((d) => {
    const w = d.workArea;
    return b.x < w.x + w.width && b.x + b.width > w.x && b.y < w.y + w.height && b.y + b.height > w.y;
  });
  return visible ? b : fallback();
}

function createWindow() {
  win = new BrowserWindow({
    ...visibleBounds(),
    minWidth: 240,
    minHeight: 280,
    frame: false,
    transparent: true,
    resizable: true,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setAlwaysOnTop(true, 'floating');
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  const remember = () => {
    state.settings.bounds = win.getBounds();
    persist();
  };
  win.on('moved', remember);
  win.on('resized', remember);
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });
}

function registerIpc() {
  ipcMain.handle('state:get', () => snapshot());
  ipcMain.handle('win:hide', () => {
    win?.hide();
  });
}

function init() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const loaded = store.loadState(DATA_FILE);
  state = loaded.state;
  startupWarning = loaded.warning;
  store.rollover(state, store.todayStr());
  store.saveState(DATA_FILE, state);
  registerIpc();
  createWindow();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      win.show();
      win.focus();
    }
  });
  app.on('window-all-closed', () => {
    /* 常驻托盘，不退出 */
  });
  app.whenReady().then(init);
}

'use strict';

const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, globalShortcut } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const store = require('./store');

const DATA_DIR = path.join(app.getPath('appData'), 'work-sticky');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const TRAY_ICON = path.join(__dirname, '..', 'assets', 'tray.png');
const TRAY_ICON_LOCKED = path.join(__dirname, '..', 'assets', 'tray-locked.png');
const LOCK_ACCELERATOR = 'Control+Alt+L';
const OPACITY_OPTIONS = [0.6, 0.75, 0.87, 0.95];

let win = null;
let state = null;
let tray = null;
let lastDeleted = null;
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

function applyClickThrough(enabled) {
  if (!win) return;
  win.setIgnoreMouseEvents(enabled, { forward: true });
  state.settings.clickThrough = enabled;
  persist();
  updateTrayState();
  win.webContents.send('settings:lock', enabled);
  if (enabled) {
    tray?.displayBalloon({
      title: '已锁定（鼠标穿透）',
      content: `右键托盘图标选择「解除锁定」，或按 ${LOCK_ACCELERATOR}`,
      iconType: 'info',
      noSound: true
    });
  }
}

function setOpacity(value) {
  state.settings.opacity = value;
  persist();
  win?.webContents.send('settings:opacity', value);
  updateTrayState();
}

function isAutoLaunch() {
  try {
    return app.getLoginItemSettings().openAtLogin;
  } catch (_) {
    return false;
  }
}

function setAutoLaunch(enabled) {
  app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath });
}

function setAlwaysOnTop(enabled) {
  state.settings.alwaysOnTop = enabled;
  win?.setAlwaysOnTop(enabled, 'floating');
  persist();
  updateTrayState();
}

function toggleVisible() {
  if (!win) return;
  if (win.isVisible()) win.hide();
  else win.show();
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: win?.isVisible() ? '隐藏到托盘' : '显示贴纸', click: toggleVisible },
    {
      label: '始终置顶',
      type: 'checkbox',
      checked: state.settings.alwaysOnTop !== false,
      click: (mi) => setAlwaysOnTop(mi.checked)
    },
    {
      label: `锁定（鼠标穿透）　${LOCK_ACCELERATOR}`,
      type: 'checkbox',
      checked: !!state.settings.clickThrough,
      click: (mi) => applyClickThrough(mi.checked)
    },
    { type: 'separator' },
    { label: '开机自启', type: 'checkbox', checked: isAutoLaunch(), click: (mi) => setAutoLaunch(mi.checked) },
    {
      label: '透明度',
      submenu: OPACITY_OPTIONS.map((v) => ({
        label: `${Math.round(v * 100)}%`,
        type: 'radio',
        checked: Math.abs(state.settings.opacity - v) < 0.001,
        click: () => setOpacity(v)
      }))
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
}

function updateTrayState() {
  if (!tray) return;
  const locked = !!state.settings.clickThrough;
  let icon = nativeImage.createFromPath(locked ? TRAY_ICON_LOCKED : TRAY_ICON);
  if (!icon.isEmpty()) icon = icon.resize({ width: 16, height: 16 });
  tray.setImage(icon);
  tray.setToolTip(locked ? '工作便利贴 · 已锁定（鼠标穿透）' : '工作便利贴');
  tray.setContextMenu(buildTrayMenu());
}

function createTray() {
  let icon = nativeImage.createFromPath(TRAY_ICON);
  if (!icon.isEmpty()) icon = icon.resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('工作便利贴');
  tray.setContextMenu(buildTrayMenu());
  tray.on('double-click', () => {
    if (state.settings.clickThrough) applyClickThrough(false);
    else toggleVisible();
  });
  updateTrayState();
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
    alwaysOnTop: state.settings.alwaysOnTop !== false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setAlwaysOnTop(state.settings.alwaysOnTop !== false, 'floating');
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.show();
    applyClickThrough(!!state.settings.clickThrough);
  });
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
  ipcMain.handle('win:clickThrough', (_e, { enabled }) => {
    applyClickThrough(enabled);
    return snapshot();
  });
  ipcMain.handle('win:lockHover', (_e, { active }) => {
    if (!win || !state.settings.clickThrough) return false;
    win.setIgnoreMouseEvents(!active, { forward: true });
    return true;
  });
  ipcMain.handle('win:opacity', (_e, { value }) => {
    setOpacity(value);
    return snapshot();
  });
  ipcMain.handle('item:add', (_e, { section, text }) => {
    store.addItem(state, { section, text });
    persistNow();
    return snapshot();
  });
  ipcMain.handle('item:toggle', (_e, { id }) => {
    store.toggleItem(state, id);
    persistNow();
    return snapshot();
  });
  ipcMain.handle('item:delete', (_e, { id }) => {
    lastDeleted = store.deleteItem(state, id);
    persistNow();
    return snapshot();
  });
  ipcMain.handle('item:restore', () => {
    if (lastDeleted) {
      store.restoreItem(state, lastDeleted);
      lastDeleted = null;
      persistNow();
    }
    return snapshot();
  });
  ipcMain.handle('item:move', (_e, { id, section }) => {
    store.moveItem(state, id, section);
    persistNow();
    return snapshot();
  });
  ipcMain.handle('history:get', (_e, { days }) => ({ entries: store.getHistory(state, days) }));
}

function startDateWatch() {
  setInterval(() => {
    const today = store.todayStr();
    if (today !== state.settings.lastRolloverDate) {
      store.rollover(state, today);
      try {
        persistNow();
      } catch (_) {
        /* 保存失败由下次写入重试 */
      }
      win?.webContents.send('state:changed');
    }
  }, 60 * 1000);
}

function init() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const loaded = store.loadState(DATA_FILE);
  state = loaded.state;
  startupWarning = loaded.warning;
  state.settings.clickThrough = false;
  store.rollover(state, store.todayStr());
  store.saveState(DATA_FILE, state);
  registerIpc();
  createWindow();
  createTray();
  startDateWatch();
  globalShortcut.register(LOCK_ACCELERATOR, () => applyClickThrough(!state.settings.clickThrough));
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
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.whenReady().then(init);
}

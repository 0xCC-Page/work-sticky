'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sticky', {
  getState: () => ipcRenderer.invoke('state:get'),
  hide: () => ipcRenderer.invoke('win:hide'),
  onStateChanged: (cb) => ipcRenderer.on('state:changed', () => cb()),
  onSaveFailed: (cb) => ipcRenderer.on('save:failed', (_e, msg) => cb(msg)),
  onOpacityChanged: (cb) => ipcRenderer.on('settings:opacity', (_e, value) => cb(value))
});

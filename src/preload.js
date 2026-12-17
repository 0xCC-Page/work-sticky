'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sticky', {
  getState: () => ipcRenderer.invoke('state:get'),
  addItem: (payload) => ipcRenderer.invoke('item:add', payload),
  toggleItem: (payload) => ipcRenderer.invoke('item:toggle', payload),
  updateItem: (payload) => ipcRenderer.invoke('item:update', payload),
  addComment: (payload) => ipcRenderer.invoke('comment:add', payload),
  deleteComment: (payload) => ipcRenderer.invoke('comment:delete', payload),
  deleteItem: (payload) => ipcRenderer.invoke('item:delete', payload),
  restoreItem: () => ipcRenderer.invoke('item:restore'),
  moveItem: (payload) => ipcRenderer.invoke('item:move', payload),
  getHistory: (payload) => ipcRenderer.invoke('history:get', payload),
  setClickThrough: (payload) => ipcRenderer.invoke('win:clickThrough', payload),
  lockHover: (payload) => ipcRenderer.invoke('win:lockHover', payload),
  setOpacity: (payload) => ipcRenderer.invoke('win:opacity', payload),
  hide: () => ipcRenderer.invoke('win:hide'),
  onStateChanged: (cb) => ipcRenderer.on('state:changed', () => cb()),
  onSaveFailed: (cb) => ipcRenderer.on('save:failed', (_e, msg) => cb(msg)),
  onOpacityChanged: (cb) => ipcRenderer.on('settings:opacity', (_e, value) => cb(value)),
  onLockChanged: (cb) => ipcRenderer.on('settings:lock', (_e, value) => cb(value))
});

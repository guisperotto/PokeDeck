'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deck', {
  info: () => ipcRenderer.invoke('app:info'),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (cfg) => ipcRenderer.invoke('config:set', cfg),
  registerGuest: (id) => ipcRenderer.invoke('guest:register', id),
  clearSession: (partition) => ipcRenderer.invoke('session:clear', partition),
  detach: (payload) => ipcRenderer.invoke('slot:detach', payload),
  extList: () => ipcRenderer.invoke('ext:list'),
  extInstall: () => ipcRenderer.invoke('ext:install'),
  extFolder: () => ipcRenderer.invoke('ext:folder'),
  diagSave: (data) => ipcRenderer.invoke('diag:save', data),
  gpuStatus: () => ipcRenderer.invoke('gpu:status'),
  setKeepAwake: (on) => ipcRenderer.invoke('power:set', on),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
  onShortcut: (cb) => ipcRenderer.on('shortcut', (_e, data) => cb(data)),
  onReattach: (cb) => ipcRenderer.on('slot:reattach', (_e, index) => cb(index)),
});

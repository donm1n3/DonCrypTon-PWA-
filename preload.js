const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  loadStats: (name) => ipcRenderer.invoke('stats:load', name),
  saveStats: (name, data) => ipcRenderer.invoke('stats:save', name, data),
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
});
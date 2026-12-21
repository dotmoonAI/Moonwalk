const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('moonwalk', {
  start: () => ipcRenderer.invoke('start'),
  signIn: provider => ipcRenderer.invoke('signIn', provider),
  signOut: () => ipcRenderer.invoke('signOut'),
});

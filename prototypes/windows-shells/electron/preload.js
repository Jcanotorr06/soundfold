const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bridge', { name: 'electron', call: c => ipcRenderer.invoke(c) });

const {contextBridge, ipcRenderer} = require('electron')
contextBridge.exposeInMainWorld('launcher', {
  allowLocal: process.argv.includes('--allow-local'),
  connect: input => ipcRenderer.send('connect', input),
  cancel: () => ipcRenderer.send('cancel'),
  status: callback => ipcRenderer.on('status', (_, status) => callback(status))
})

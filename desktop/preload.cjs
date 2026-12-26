const {contextBridge, ipcRenderer} = require('electron')
contextBridge.exposeInMainWorld('launcher', {
  connect: input => ipcRenderer.send('connect', input),
  cancel: () => ipcRenderer.send('cancel'),
  status: callback => ipcRenderer.on('status', (_, status) => callback(status))
})

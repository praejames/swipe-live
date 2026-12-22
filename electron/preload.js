const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('swipeDesktop', {
  isElectron: true,
  getDisplays: () => ipcRenderer.invoke('get-displays'),
  openProjector: (displayId) => ipcRenderer.invoke('open-projector', displayId),
  closeProjector: () => ipcRenderer.invoke('close-projector'),
  toggleProjectorFullscreen: () => ipcRenderer.invoke('toggle-projector-fullscreen'),
  saveFile: (payload) => ipcRenderer.invoke('save-file', payload),
  getServerInfo: () => ipcRenderer.invoke('get-server-info'),
  onProjectorState: (cb) => {
    ipcRenderer.on('projector-state', (_e, state) => cb(state));
  },
});

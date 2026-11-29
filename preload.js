const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel, cb) => {
  const handler = (_event, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('launcher', {
  getState: () => ipcRenderer.invoke('app:state'),
  browseFolder: (current) => ipcRenderer.invoke('folder:browse', current),
  saveFolder: (dir) => ipcRenderer.invoke('setup:save', dir),
  changeFolder: (dir) => ipcRenderer.invoke('folder:change', dir),
  openFolder: () => ipcRenderer.invoke('folder:open'),
  install: (id) => ipcRenderer.invoke('game:install', id),
  uninstall: (id) => ipcRenderer.invoke('game:uninstall', id),
  play: (id) => ipcRenderer.invoke('game:play', id),
  onProgress: (cb) => listen('install:progress', cb),
  onPlaying: (cb) => listen('game:playing', cb)
});

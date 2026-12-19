const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  getState: () => ipcRenderer.invoke('navigation:get-state'),
  open: (url) => ipcRenderer.invoke('navigation:open', url),
  retry: () => ipcRenderer.invoke('navigation:retry'),
  readPage: () => ipcRenderer.invoke('page:read'),
  find: (question) => ipcRenderer.invoke('search:find', question),
  respond: (ref) => ipcRenderer.invoke('search:respond', ref),
  eraseSearches: () => ipcRenderer.invoke('search:erase'),
  highlight: (ref) => ipcRenderer.invoke('page:highlight', ref),
  openDemo: (page) => ipcRenderer.invoke('demo:open', page),
  openDeveloper: () => ipcRenderer.invoke('developer:open'),
  back: () => ipcRenderer.invoke('navigation:back'),
  forward: () => ipcRenderer.invoke('navigation:forward'),
  reload: () => ipcRenderer.invoke('navigation:reload'),
  onFocusAddress: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('navigation:focus-address', listener);
    return () => ipcRenderer.removeListener('navigation:focus-address', listener);
  },
  onState: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('navigation:state', listener);
    return () => ipcRenderer.removeListener('navigation:state', listener);
  },
});

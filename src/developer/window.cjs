const { BrowserWindow, session } = require('electron');
const { startDeveloper } = require('./server.cjs');

async function createWorkbench(db, getDemo) {
  const { origin, token, close } = await startDeveloper(db, getDemo);
  const partition = session.fromPartition('touchyourweb-workbench');
  let workbench;

  partition.setPermissionRequestHandler((_view, _permission, callback) => callback(false));
  partition.setPermissionCheckHandler(() => false);
  partition.on('will-download', (event) => event.preventDefault());
  partition.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith(origin + '/') });
  });
  partition.webRequest.onBeforeSendHeaders((details, callback) => {
    if (!workbench || details.webContentsId !== workbench.webContents.id || !details.url.startsWith(origin + '/')) {
      return callback({ cancel: true });
    }
    callback({ requestHeaders: { ...details.requestHeaders, Authorization: 'Bearer ' + token } });
  });

  async function open(parent) {
    if (workbench && !workbench.isDestroyed()) {
      if (workbench.isMinimized()) workbench.restore();
      workbench.focus();
      return;
    }
    workbench = new BrowserWindow({
      width: 1340, height: 890, minWidth: 900, minHeight: 650,
      title: 'TouchYourWeb 开发者工作台', parent,
      backgroundColor: '#f4f6f8',
      webPreferences: { session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    workbench.setMenuBarVisibility(false);
    workbench.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    workbench.webContents.on('will-navigate', (event) => {
      if (!event.url.startsWith(origin + '/developer/')) event.preventDefault();
    });
    workbench.on('closed', () => { workbench = undefined; });
    try {
      await workbench.loadURL(origin + '/developer/tasks');
    } catch (error) {
      workbench?.destroy();
      throw error;
    }
  }

  return { open, close };
}

module.exports = { createWorkbench };

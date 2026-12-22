const { app, BrowserWindow, ipcMain, screen, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { startServer } = require('../server/index');

let hostWindow = null;
let projectorWindow = null;
let serverInfo = null;

function createHostWindow(port) {
  const primary = screen.getPrimaryDisplay().workAreaSize;
  hostWindow = new BrowserWindow({
    width: Math.min(1360, primary.width),
    height: Math.min(880, primary.height),
    minWidth: 960,
    minHeight: 640,
    title: 'Swipe Live — Host Console',
    backgroundColor: '#F6F3EE',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  hostWindow.loadURL(`http://127.0.0.1:${port}/host.html`);
  hostWindow.on('closed', () => {
    hostWindow = null;
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.close();
    }
  });
}

function openOrFocusProjector(port, targetDisplayId = null) {
  if (projectorWindow && !projectorWindow.isDestroyed()) {
    projectorWindow.focus();
    return { opened: true, reused: true };
  }

  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  let target = displays.find((d) => String(d.id) === String(targetDisplayId));
  if (!target) {
    target = displays.find((d) => d.id !== primary.id) || primary;
  }

  const isExternal = target.id !== primary.id;
  projectorWindow = new BrowserWindow({
    x: target.bounds.x + (isExternal ? 0 : 60),
    y: target.bounds.y + (isExternal ? 0 : 40),
    width: isExternal ? target.bounds.width : Math.min(1280, target.bounds.width - 120),
    height: isExternal ? target.bounds.height : Math.min(760, target.bounds.height - 80),
    fullscreen: isExternal,
    title: 'Swipe Live — Projector',
    backgroundColor: '#F6F3EE',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  projectorWindow.loadURL(`http://127.0.0.1:${port}/projector.html`);
  projectorWindow.on('closed', () => {
    projectorWindow = null;
    if (hostWindow && !hostWindow.isDestroyed()) {
      hostWindow.webContents.send('projector-state', { open: false });
    }
  });
  return { opened: true, external: isExternal };
}

function registerIpc(port) {
  ipcMain.handle('get-displays', () => {
    const primaryId = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, idx) => ({
      id: d.id,
      label: d.label || (d.id === primaryId ? 'Main Mac Display' : `External Screen ${idx + 1}`),
      primary: d.id === primaryId,
      width: d.bounds.width,
      height: d.bounds.height,
    }));
  });

  ipcMain.handle('open-projector', (_evt, displayId) => {
    return openOrFocusProjector(port, displayId);
  });

  ipcMain.handle('close-projector', () => {
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.close();
      projectorWindow = null;
    }
    return { open: false };
  });

  ipcMain.handle('toggle-projector-fullscreen', () => {
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      const next = !projectorWindow.isFullScreen();
      projectorWindow.setFullScreen(next);
      return { fullscreen: next };
    }
    return { fullscreen: false };
  });

  ipcMain.handle('save-file', async (_evt, { defaultName, content, filters }) => {
    const { canceled, filePath } = await dialog.showSaveDialog(hostWindow, {
      defaultPath: defaultName,
      filters: filters || [{ name: 'Data', extensions: ['csv', 'txt'] }],
    });
    if (canceled || !filePath) return { saved: false };
    fs.writeFileSync(filePath, content, 'utf-8');
    return { saved: true, filePath };
  });

  ipcMain.handle('get-server-info', () => ({
    port: serverInfo.port,
    urls: serverInfo.urls,
    primaryUrl: serverInfo.primaryUrl,
  }));
}

app.whenReady().then(async () => {
  const dataDir = path.join(app.getPath('userData'), 'swipe-live-data');
  serverInfo = await startServer({
    port: Number(process.env.PORT) || 3000,
    dataDir,
    autoPort: true,
  });

  registerIpc(serverInfo.port);
  createHostWindow(serverInfo.port);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createHostWindow(serverInfo.port);
    }
  });
});

app.on('window-all-closed', () => {
  if (serverInfo && serverInfo.server) {
    try {
      serverInfo.server.close();
    } catch (_) {
      // ignore close errors during quit
    }
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

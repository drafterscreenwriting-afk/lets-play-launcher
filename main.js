const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;

const GAMES = require('./games.json');

// ---------- paths & config ----------

// Game files ship inside the app. This is the "store" the launcher installs from.
const bundledGamesDir = () =>
  app.isPackaged ? path.join(process.resourcesPath, 'games') : path.join(__dirname, 'games');

const configPath = () => path.join(app.getPath('userData'), 'config.json');
const defaultFolder = () => path.join(app.getPath('documents'), 'lets play');

function readConfig() {
  try { return JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch { return {}; }
}
function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2));
}

let config = {};
let mainWin = null;
const gameWins = new Map(); // game id -> BrowserWindow

const findGame = (id) => {
  const g = GAMES.find((x) => x.id === id);
  if (!g) throw new Error('Unknown game');
  return g;
};
const gameDir = (g, root = config.installDir) => path.join(root, g.folder);
const gameFile = (g, root = config.installDir) => path.join(gameDir(g, root), g.file);
const isInstalled = (g, root = config.installDir) => !!root && fs.existsSync(gameFile(g, root));

// Make sure a folder exists and we can write to it.
async function prepareFolder(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) throw new Error('Pick a full folder path.');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.access(dir, fs.constants.W_OK);
}

function sendPlaying(id, playing) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('game:playing', { id, playing });
}

// ---------- windows ----------

function createMainWindow() {
  mainWin = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 620,
    title: "Let's play",
    backgroundColor: '#2433c9',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWin.once('ready-to-show', () => mainWin.show());
  mainWin.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Closing the launcher closes every game with it.
  mainWin.on('closed', () => {
    mainWin = null;
    app.quit();
  });
}

function playGame(id) {
  const g = findGame(id);
  const file = gameFile(g);
  if (!isInstalled(g)) throw new Error(`${g.name} isn't installed.`);

  const existing = gameWins.get(id);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    return;
  }

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 480,
    title: g.name,
    backgroundColor: '#14143a',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      // Each game gets its own storage, so saves never collide between games.
      partition: `persist:game-${g.id}`,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });
  win.setMenuBarVisibility(false);

  const allowed = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write']);
  win.webContents.session.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)));

  win.once('ready-to-show', () => win.show());
  win.webContents.on('did-finish-load', () => {
    if (g.hideCss) win.webContents.insertCSS(g.hideCss).catch(() => {});
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) e.preventDefault();
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
  });
  win.on('closed', () => {
    gameWins.delete(id);
    sendPlaying(id, false);
  });

  gameWins.set(id, win);
  win.loadFile(file);
  sendPlaying(id, true);
}

// ---------- install / uninstall ----------

async function installGame(sender, g) {
  if (!config.installDir) throw new Error('Choose an install folder first.');
  await fsp.mkdir(gameDir(g), { recursive: true });

  const src = path.join(bundledGamesDir(), g.file);
  const dest = gameFile(g);
  const tmp = `${dest}.part`;
  const total = (await fsp.stat(src)).size;
  let done = 0;

  const report = (pct) => { if (!sender.isDestroyed()) sender.send('install:progress', { id: g.id, pct }); };
  report(0);

  // Small chunks with a short pause so the progress bar is visible.
  await new Promise((resolve, reject) => {
    const rs = fs.createReadStream(src, { highWaterMark: 8 * 1024 });
    const ws = fs.createWriteStream(tmp);
    rs.on('data', (chunk) => {
      done += chunk.length;
      report(Math.min(done / total, 1));
      rs.pause();
      setTimeout(() => rs.resume(), 35);
    });
    rs.on('error', reject);
    ws.on('error', reject);
    ws.on('finish', resolve);
    rs.pipe(ws);
  }).catch(async (err) => {
    await fsp.rm(tmp, { force: true });
    throw err;
  });

  await fsp.rename(tmp, dest);
}

function closeGameWindow(id) {
  const w = gameWins.get(id);
  if (w && !w.isDestroyed()) w.destroy();
  gameWins.delete(id);
  sendPlaying(id, false);
}

// ---------- IPC ----------

const fail = (err) => ({ error: (err && err.message) || 'Something went wrong.' });

ipcMain.handle('app:state', () => ({
  installDir: config.installDir || null,
  defaultFolder: defaultFolder(),
  playing: [...gameWins.keys()],
  games: GAMES.map(({ hideCss, ...g }) => ({ ...g, installed: isInstalled(g) }))
}));

ipcMain.handle('folder:browse', async (e, current) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const res = await dialog.showOpenDialog(win, {
    title: 'Choose where to put your games',
    defaultPath: typeof current === 'string' ? current : defaultFolder(),
    properties: ['openDirectory', 'createDirectory']
  });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle('setup:save', async (_e, dir) => {
  try {
    await prepareFolder(dir);
    config.installDir = dir;
    writeConfig(config);
    return { ok: true };
  } catch (err) {
    return fail(new Error("We can't use that folder. Pick one you have permission to write to."));
  }
});

ipcMain.handle('folder:change', async (_e, dir) => {
  try {
    const old = config.installDir;
    if (dir === old) return { ok: true, moved: 0 };
    if (dir.startsWith(old + path.sep)) throw new Error("Pick a folder that isn't inside your current games folder.");
    await prepareFolder(dir);

    let moved = 0;
    for (const g of GAMES) {
      if (!isInstalled(g, old)) continue;
      closeGameWindow(g.id);
      await fsp.cp(gameDir(g, old), gameDir(g, dir), { recursive: true });
      await fsp.rm(gameDir(g, old), { recursive: true, force: true });
      moved++;
    }
    config.installDir = dir;
    writeConfig(config);
    return { ok: true, moved };
  } catch (err) {
    return fail(err);
  }
});

ipcMain.handle('folder:open', async () => {
  if (config.installDir) await shell.openPath(config.installDir);
});

ipcMain.handle('game:install', async (e, id) => {
  try { await installGame(e.sender, findGame(id)); return { ok: true }; } catch (err) { return fail(err); }
});

ipcMain.handle('game:uninstall', async (_e, id) => {
  try {
    const g = findGame(id);
    closeGameWindow(id);
    await fsp.rm(gameDir(g), { recursive: true, force: true });
    return { ok: true };
  } catch (err) { return fail(err); }
});

ipcMain.handle('game:play', (_e, id) => {
  try { playGame(id); return { ok: true }; } catch (err) { return fail(err); }
});

// ---------- app lifecycle ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWin) {
      if (mainWin.isMinimized()) mainWin.restore();
      mainWin.focus();
    }
  });
  app.whenReady().then(() => {
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    config = readConfig();
    createMainWindow();
  });
  app.on('window-all-closed', () => app.quit());
}

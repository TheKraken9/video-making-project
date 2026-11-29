// Application de bureau (Electron) : le serveur tourne en local, dans l'application,
// avec FFmpeg fourni. Rien à installer pour le client, aucune vidéo ne quitte l'ordinateur.
const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// Les binaires ne peuvent pas s'exécuter depuis l'archive app.asar : ils sont « dépaquetés » à côté.
const unpacked = (p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

// Dossier des données (vidéos envoyées, exports) : nom explicite, sans accent
app.setPath('userData', path.join(app.getPath('appData'), 'Monteur Video'));

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;

async function start() {
  process.env.FFMPEG_PATH ||= unpacked(require('ffmpeg-static'));
  process.env.FFPROBE_PATH ||= unpacked(require('ffprobe-static').path);

  // Le serveur lit FFMPEG_PATH au chargement : on l'importe après avoir défini les chemins
  const root = path.join(__dirname, '..');
  const { createApp } = await import(pathToFileURL(path.join(root, 'server', 'app.js')).href);
  const server = await createApp({
    dataDir: path.join(app.getPath('userData'), 'data'),
    staticDir: path.join(root, 'web', 'dist'),
  });

  // Port libre choisi automatiquement, accessible uniquement depuis cet ordinateur
  const listener = await new Promise((resolve, reject) => {
    const l = server.listen(0, '127.0.0.1', () => resolve(l));
    l.on('error', reject);
  });
  const url = `http://127.0.0.1:${listener.address().port}`;

  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: 'Monteur Vidéo',
    backgroundColor: '#0f1115',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.maximize();
  // Liens externes : ouverts dans le navigateur, jamais dans l'application
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/.test(target)) shell.openExternal(target);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, target) => {
    if (!target.startsWith(url)) e.preventDefault();
  });
  await win.loadURL(url);
}

app.whenReady().then(start).catch((err) => {
  dialog.showErrorBox('Monteur Vidéo', `Impossible de démarrer l'application :\n${err?.stack || err}`);
  app.quit();
});

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.on('window-all-closed', () => app.quit());

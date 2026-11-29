// Application de bureau (Electron) : le serveur tourne en local, dans l'application,
// avec FFmpeg fourni. Rien à installer pour le client, aucune vidéo ne quitte l'ordinateur.
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createUpdater, RELEASES_URL } = require('./updater.cjs');

// Les binaires ne peuvent pas s'exécuter depuis l'archive app.asar : ils sont « dépaquetés » à côté.
const unpacked = (p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

// Dossier des données (vidéos envoyées, exports) : nom explicite, sans accent
app.setPath('userData', path.join(app.getPath('appData'), 'Monteur Video'));

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
const updater = createUpdater(() => win);

function buildMenu() {
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'Fichier', submenu: [
      { label: 'Ouvrir le dossier des exports', click: async () => {
        const error = await shell.openPath(path.join(app.getPath('userData'), 'data', 'Exports'));
        if (error) dialog.showErrorBox('Dossier des exports', error);
      } },
      { type: 'separator' },
      { role: process.platform === 'darwin' ? 'close' : 'quit', label: 'Quitter' }] },
    { label: 'Édition', submenu: [{ role: 'undo', label: 'Annuler' }, { role: 'redo', label: 'Rétablir' }, { type: 'separator' }, { role: 'cut', label: 'Couper' }, { role: 'copy', label: 'Copier' }, { role: 'paste', label: 'Coller' }, { role: 'selectAll', label: 'Tout sélectionner' }] },
    { label: 'Affichage', submenu: [{ role: 'resetZoom', label: 'Taille réelle' }, { role: 'zoomIn', label: 'Zoom avant' }, { role: 'zoomOut', label: 'Zoom arrière' }, { type: 'separator' }, { role: 'togglefullscreen', label: 'Plein écran' }] },
    {
      label: 'Aide',
      submenu: [
        { label: 'Vérifier les mises à jour…', click: () => updater.check(true) },
        { label: 'Page de téléchargement', click: () => shell.openExternal(RELEASES_URL) },
        { type: 'separator' },
        {
          label: 'À propos de Monteur Vidéo',
          click: () => dialog.showMessageBox(win, { type: 'info', title: 'À propos', message: `Monteur Vidéo ${app.getVersion()}`, detail: 'Montage vidéo local : textes, musique, filtres, censure.\nFFmpeg est distribué sous licence GPL.' }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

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
    autoHideMenuBar: false,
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

  // Mises à jour : vérification peu après le démarrage, puis toutes les 6 heures
  setTimeout(() => updater.check(false), 5000);
  setInterval(() => updater.check(false), 6 * 3600 * 1000).unref();
}

app.whenReady().then(() => {
  buildMenu();
  return start();
}).catch((err) => {
  dialog.showErrorBox('Monteur Vidéo', `Impossible de démarrer l'application :\n${err?.stack || err}`);
  app.quit();
});

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.on('window-all-closed', () => app.quit());

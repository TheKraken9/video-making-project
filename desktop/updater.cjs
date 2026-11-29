// Mises à jour de l'application de bureau, publiées dans les Releases GitHub du dépôt.
//  - Windows (installateur) et Linux (AppImage) : téléchargement en arrière-plan puis
//    « Redémarrer pour mettre à jour » (electron-updater).
//  - macOS non signé et Windows portable : la mise à jour automatique est impossible ;
//    on prévient le client et on ouvre la page de téléchargement.
const { app, dialog, shell, net } = require('electron');

const OWNER = 'TheKraken9';
const REPO = 'video-making-project';
const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases/latest`;

/** Compare deux versions « 1.2.3 » : > 0 si a est plus récente que b. */
function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** La mise à jour automatique est-elle possible sur cette installation ? */
function canAutoUpdate() {
  if (process.platform === 'darwin') return false; // exige une application signée par Apple
  if (process.env.PORTABLE_EXECUTABLE_DIR) return false; // version portable Windows
  if (process.platform === 'linux' && !process.env.APPIMAGE) return false; // seulement l'AppImage
  return true;
}

/** Dernière version publiée (API GitHub), ou null si indisponible (hors ligne…). */
async function latestRelease() {
  const res = await net.fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'monteur-video-updater' },
  });
  if (!res.ok) return null;
  const json = await res.json();
  return { version: String(json.tag_name || '').replace(/^v/, ''), url: json.html_url || RELEASES_URL };
}

function createUpdater(getWindow) {
  let autoUpdater = null;
  let downloadedVersion = null;

  if (canAutoUpdate()) {
    ({ autoUpdater } = require('electron-updater'));
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true; // « Plus tard » : installée à la fermeture
    // Tests uniquement : serveur de mises à jour local à la place de GitHub
    if (process.env.MONTEUR_UPDATE_URL) autoUpdater.setFeedURL({ provider: 'generic', url: process.env.MONTEUR_UPDATE_URL });
    autoUpdater.on('update-available', (info) => console.log(`[mise à jour] version ${info.version} disponible, téléchargement…`));
    autoUpdater.on('update-not-available', () => console.log('[mise à jour] application à jour'));
    autoUpdater.on('update-downloaded', async (info) => {
      console.log(`[mise à jour] version ${info.version} téléchargée`);
      if (downloadedVersion === info.version) return;
      downloadedVersion = info.version;
      const { response } = await dialog.showMessageBox(getWindow(), {
        type: 'info',
        title: 'Mise à jour prête',
        message: `La version ${info.version} de Monteur Vidéo est prête.`,
        detail: "Redémarre l'application pour l'installer. Sinon, elle s'installera à la prochaine fermeture.",
        buttons: ['Redémarrer maintenant', 'Plus tard'],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) autoUpdater.quitAndInstall();
    });
    autoUpdater.on('error', (err) => console.warn('[mise à jour]', err?.message || err));
  }

  /** @param {boolean} manual true si le client a cliqué sur « Vérifier les mises à jour » */
  async function check(manual = false) {
    if (!app.isPackaged) {
      if (manual) dialog.showMessageBox(getWindow(), { message: 'Les mises à jour ne sont vérifiées que dans la version installée.' });
      return;
    }
    try {
      if (autoUpdater) {
        const result = await autoUpdater.checkForUpdates();
        const remote = result?.updateInfo?.version;
        if (manual && (!remote || compareVersions(remote, app.getVersion()) <= 0)) {
          dialog.showMessageBox(getWindow(), { type: 'info', message: `Monteur Vidéo est à jour (version ${app.getVersion()}).` });
        } else if (manual) {
          dialog.showMessageBox(getWindow(), { type: 'info', message: `Téléchargement de la version ${remote} en cours…`, detail: 'Un message apparaîtra quand elle sera prête.' });
        }
        return;
      }
      // Sans mise à jour automatique : simple vérification + lien de téléchargement
      const latest = await latestRelease();
      if (latest && compareVersions(latest.version, app.getVersion()) > 0) {
        const { response } = await dialog.showMessageBox(getWindow(), {
          type: 'info',
          title: 'Nouvelle version disponible',
          message: `La version ${latest.version} de Monteur Vidéo est disponible (tu as la ${app.getVersion()}).`,
          detail: 'Télécharge-la puis installe-la à la place de celle-ci. Tes réglages sont conservés.',
          buttons: ['Télécharger', 'Plus tard'],
          defaultId: 0,
          cancelId: 1,
        });
        if (response === 0) shell.openExternal(latest.url);
      } else if (manual) {
        dialog.showMessageBox(getWindow(), { type: 'info', message: `Monteur Vidéo est à jour (version ${app.getVersion()}).` });
      }
    } catch (err) {
      console.warn('[mise à jour]', err?.message || err);
      if (manual) dialog.showMessageBox(getWindow(), { type: 'warning', message: 'Impossible de vérifier les mises à jour.', detail: 'Vérifie ta connexion internet et réessaie.' });
    }
  }

  return { check };
}

module.exports = { createUpdater, compareVersions, canAutoUpdate, RELEASES_URL };

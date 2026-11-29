import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';

const require = createRequire(import.meta.url);
// hors d'Electron, require('electron') renvoie un chemin : seules les fonctions pures sont testées
const { compareVersions, canAutoUpdate } = require('../desktop/updater.cjs');

describe('mises à jour de l\'application de bureau', () => {
  test('comparaison des versions', () => {
    assert.ok(compareVersions('0.2.0', '0.1.9') > 0);
    assert.ok(compareVersions('v1.0.0', '0.9.12') > 0);
    assert.ok(compareVersions('0.1.10', '0.1.9') > 0, 'numérique, pas alphabétique');
    assert.equal(compareVersions('0.1.0', 'v0.1.0'), 0);
    assert.ok(compareVersions('0.1.0', '0.1.1') < 0);
  });

  test('mise à jour automatique : seulement installateur Windows et AppImage', () => {
    const saved = { ...process.env };
    try {
      if (process.platform === 'linux') {
        delete process.env.APPIMAGE;
        assert.equal(canAutoUpdate(), false, 'Linux hors AppImage');
        process.env.APPIMAGE = '/tmp/monteur-video.AppImage';
        assert.equal(canAutoUpdate(), true, 'AppImage');
      }
      process.env.PORTABLE_EXECUTABLE_DIR = 'C:/portable';
      assert.equal(canAutoUpdate(), false, 'version portable');
    } finally {
      process.env = saved;
    }
  });
});

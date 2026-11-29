// API HTTP : envoi de médias, lancement des rendus, téléchargement.

import express from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createJobQueue, publicJob } from './jobs.js';
import { probe, sha256File } from './media.js';
import { ValidationError, validateProject } from './validate.js';

const MAX_UPLOAD = 2 * 1024 ** 3; // 2 Go
const MAX_AGE = 24 * 3600 * 1000; // fichiers conservés 24 h

export async function createApp({ dataDir, staticDir } = {}) {
  const uploadDir = path.join(dataDir, 'uploads');
  const outputDir = path.join(dataDir, 'outputs');
  const tmpRoot = path.join(dataDir, 'tmp');
  await Promise.all([uploadDir, outputDir, tmpRoot].map((d) => mkdir(d, { recursive: true })));

  /** id -> { id, path, name, kind, probe, sha256 } */
  const media = new Map();
  const jobs = createJobQueue({ outputDir, tmpRoot });

  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      filename: (_req, file, cb) => cb(null, randomUUID() + path.extname(file.originalname).toLowerCase().slice(0, 10)),
    }),
    limits: { fileSize: MAX_UPLOAD, files: 1 },
  });

  const app = express();
  app.use(express.json({ limit: '80mb' })); // les textes arrivent en images PNG

  app.post('/api/media', upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    try {
      const info = await probe(req.file.path);
      if (info.kind === 'unknown' || info.duration <= 0) throw new Error('Format non reconnu.');
      const item = {
        id: path.parse(req.file.filename).name,
        path: req.file.path,
        name: req.file.originalname,
        kind: info.kind,
        probe: info,
        sha256: await sha256File(req.file.path),
      };
      media.set(item.id, item);
      res.json({ id: item.id, name: item.name, kind: item.kind, sha256: item.sha256, ...info });
    } catch (err) {
      await rm(req.file.path, { force: true });
      res.status(400).json({ error: `Fichier illisible : ${err.message}` });
    }
  });

  app.get('/api/media/:id', (req, res) => {
    const item = media.get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Média introuvable.' });
    // dotfiles : le dossier de données peut être caché (ex. ~/.config sous Linux)
    res.sendFile(item.path, { dotfiles: 'allow' });
  });

  app.post('/api/render', (req, res) => {
    const video = media.get(req.body?.videoId);
    if (!video || video.kind !== 'video') return res.status(400).json({ error: 'Vidéo introuvable, renvoie-la.' });
    try {
      const musicId = req.body?.music?.id;
      const music = musicId ? media.get(musicId) : null;
      if (musicId && !music?.probe.hasAudio) throw new ValidationError('Musique introuvable, renvoie-la.');
      const project = validateProject(req.body, video.probe.duration, music?.probe.duration);
      const job = jobs.enqueue({
        project,
        video: { path: video.path, ...video.probe },
        music: music && { path: music.path, duration: music.probe.duration },
        sourceSha256: video.sha256,
      });
      res.status(202).json(publicJob(job));
    } catch (err) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      throw err;
    }
  });

  app.get('/api/jobs/:id', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Rendu introuvable.' });
    res.json(publicJob(job));
  });

  app.get('/api/jobs/:id/download', (req, res) => {
    const job = jobs.get(req.params.id);
    if (job?.status !== 'done') return res.status(404).json({ error: 'Rendu indisponible.' });
    res.download(job.output.path, `video-${job.output.fingerprintId.slice(0, 8)}.mp4`, { dotfiles: 'allow' });
  });

  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  }

  app.use((err, _req, res, _next) => {
    const tooBig = err?.code === 'LIMIT_FILE_SIZE';
    const status = tooBig ? 413 : Number(err?.status || err?.statusCode) || 500;
    res.status(status).json({ error: tooBig ? 'Fichier trop volumineux (2 Go max).' : err.message });
  });

  // Nettoyage périodique des fichiers anciens
  async function cleanup() {
    await jobs.prune(MAX_AGE);
    const now = Date.now();
    for (const item of media.values()) {
      const s = await stat(item.path).catch(() => null);
      if (!s || now - s.mtimeMs > MAX_AGE) {
        await rm(item.path, { force: true });
        media.delete(item.id);
      }
    }
    // Fichiers orphelins (redémarrage du serveur)
    const known = new Set([...media.values()].map((m) => path.basename(m.path)));
    for (const f of await readdir(uploadDir)) if (!known.has(f)) await rm(path.join(uploadDir, f), { force: true });
  }
  const timer = setInterval(() => cleanup().catch(() => {}), 3600 * 1000);
  timer.unref();
  await cleanup();

  return app;
}

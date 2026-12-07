// API HTTP : envoi de médias, lancement des rendus, téléchargement.

import express from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseTextMedia } from '../shared/publications.js';
import { openGenerations } from './generations.js';
import { createJobQueue, publicJob } from './jobs.js';
import { probe, sha256File } from './media.js';
import { ValidationError, validateProject } from './validate.js';

const MAX_UPLOAD = 2 * 1024 ** 3; // 2 Go
const MAX_AGE = 24 * 3600 * 1000; // médias temporaires et rendus

const mediaCategories = ['sources', 'endings', 'music', 'texts'];

function validFolderPath(value) {
  return typeof value === 'string' && value.length <= 1024 && (value === '' || value.split('/').every(
    (name) => name.length <= 255 && name.trim() && name !== '.' && name !== '..' && !/[\\\u0000-\u001f]/.test(name),
  ));
}

function validName(value) {
  return typeof value === 'string' && value.length > 0 && !value.includes('/') && validFolderPath(value);
}

const inFolder = (value, folder) => value === folder || value.startsWith(`${folder}/`);

async function writeJson(file, value) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(value));
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function createApp({ dataDir, staticDir } = {}) {
  const uploadDir = path.join(dataDir, 'uploads');
  const outputDir = path.join(dataDir, 'outputs');
  const tmpRoot = path.join(dataDir, 'tmp');
  const projectDir = path.join(dataDir, 'projects');
  await Promise.all([uploadDir, outputDir, tmpRoot, projectDir].map((d) => mkdir(d, { recursive: true })));

  /** id -> { id, path, name, kind, probe, sha256 } */
  const media = new Map();
  const projects = new Map();
  const folders = new Map();
  const placements = new Map();
  const collectionWrites = new Map();
  const folderKey = (projectId, category, folderPath) => JSON.stringify([projectId, category, folderPath]);
  const findFolder = (projectId, category, folderPath) => folders.get(folderKey(projectId, category, folderPath));
  for (const entry of await readdir(projectDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(projectDir, entry.name);
    const projectFile = path.join(folder, 'project.json');
    if (!existsSync(projectFile)) continue;
    const project = JSON.parse(await readFile(projectFile, 'utf8'));
    projects.set(project.id, project);
    for (const file of await readdir(folder)) {
      if (['project.json', 'organisation.json'].includes(file) || !file.endsWith('.json')) continue;
      const item = JSON.parse(await readFile(path.join(folder, file), 'utf8'));
      if (file.startsWith('folder-')) {
        folders.set(folderKey(item.projectId, item.category, item.path), item);
        continue;
      }
      item.path = path.join(uploadDir, item.filename);
      if (existsSync(item.path)) media.set(item.id, item);
    }
  }

  function applyOrganisation(projectId, entries, locations) {
    for (const [key, folder] of folders) if (folder.projectId === projectId) folders.delete(key);
    for (const folder of entries) folders.set(folderKey(projectId, folder.category, folder.path), folder);
    placements.set(projectId, locations);
    for (const [id, folderPath] of locations) {
      const item = media.get(id);
      if (item?.projectId === projectId) media.set(id, { ...item, folderPath });
    }
  }

  for (const projectId of projects.keys()) {
    const file = path.join(projectDir, projectId, 'organisation.json');
    if (!existsSync(file)) continue;
    const stored = JSON.parse(await readFile(file, 'utf8'));
    applyOrganisation(projectId, stored.folders, new Map(stored.placements));
  }

  function withCollectionWrite(projectId, action) {
    const pending = (collectionWrites.get(projectId) ?? Promise.resolve()).then(action);
    const settled = pending.catch(() => {});
    collectionWrites.set(projectId, settled);
    return pending.finally(() => {
      if (collectionWrites.get(projectId) === settled) collectionWrites.delete(projectId);
    });
  }

  const collectionFolders = (projectId) => [...folders.values()].filter((folder) => folder.projectId === projectId);
  async function saveOrganisation(projectId, entries, locations) {
    await writeJson(path.join(projectDir, projectId, 'organisation.json'), { folders: entries, placements: [...locations] });
    applyOrganisation(projectId, entries, locations);
  }

  const library = { id: 'bibliotheque', name: 'Bibliothèque' };
  if (!projects.has(library.id)) {
    const folder = path.join(projectDir, library.id);
    await mkdir(folder, { recursive: true });
    await writeJson(path.join(folder, 'project.json'), library);
    projects.set(library.id, library);
  }

  const generations = await openGenerations(path.join(dataDir, 'Exports'), writeJson);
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

  const publicMedia = (item) => ({
    id: item.id, name: item.name, sha256: item.sha256, folder: item.folder, folderPath: item.projectId ? item.folderPath ?? '' : undefined, ...item.probe,
  });

  app.get('/api/projects', (_req, res) => res.json([...projects.values()]));

  app.post('/api/projects', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 100) return res.status(400).json({ error: 'Indique un nom de projet (100 caractères max).' });
    const project = { id: randomUUID(), name };
    const folder = path.join(projectDir, project.id);
    await mkdir(folder);
    try {
      await writeJson(path.join(folder, 'project.json'), project);
    } catch (err) {
      await rm(folder, { recursive: true, force: true });
      throw err;
    }
    projects.set(project.id, project);
    res.status(201).json(project);
  });

  app.get('/api/projects/:id/media', (req, res) => {
    if (!projects.has(req.params.id)) return res.status(404).json({ error: 'Projet introuvable.' });
    res.json([...media.values()].filter((item) => item.projectId === req.params.id).map(publicMedia));
  });

  app.get('/api/projects/:id/folders', (req, res) => {
    if (!projects.has(req.params.id)) return res.status(404).json({ error: 'Projet introuvable.' });
    res.json(collectionFolders(req.params.id));
  });

  app.post('/api/projects/:id/folders', async (req, res) => {
    const projectId = req.params.id;
    if (!projects.has(projectId)) return res.status(404).json({ error: 'Projet introuvable.' });
    const { category, path: folderPath } = req.body ?? {};
    if (!mediaCategories.includes(category) || !folderPath || !validFolderPath(folderPath)) {
      return res.status(400).json({ error: 'Nom de dossier invalide.' });
    }

    await withCollectionWrite(projectId, async () => {
      let current = '';
      const created = [];
      const additions = [];
      for (const name of folderPath.split('/')) {
        current = current ? `${current}/${name}` : name;
        const existing = findFolder(projectId, category, current);
        const folder = existing ?? { projectId, category, path: current };
        if (!existing) additions.push(folder);
        created.push(folder);
      }
      if (additions.length) {
        await saveOrganisation(projectId, [...collectionFolders(projectId), ...additions], placements.get(projectId) ?? new Map());
      }
      res.json(created);
    });
  });

  app.patch('/api/projects/:id/folders', async (req, res) => {
    const projectId = req.params.id;
    const { category, path: current, name: rawName } = req.body ?? {};
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!mediaCategories.includes(category) || !current || !validFolderPath(current) || !validName(name)) {
      return res.status(400).json({ error: 'Nom ou chemin de dossier invalide.' });
    }
    await withCollectionWrite(projectId, async () => {
      if (!findFolder(projectId, category, current)) return res.status(404).json({ error: 'Dossier introuvable.' });
      const destination = current.slice(0, current.lastIndexOf('/') + 1) + name;
      if (destination !== current && findFolder(projectId, category, destination)) {
        return res.status(409).json({ error: 'Un dossier porte déjà ce nom à cet emplacement.' });
      }
      const updatePath = (value) => destination + value.slice(current.length);
      const entries = collectionFolders(projectId).map((folder) => folder.category === category && inFolder(folder.path, current)
        ? { ...folder, path: updatePath(folder.path) } : folder);
      if (entries.some((folder) => !validFolderPath(folder.path))) return res.status(400).json({ error: 'Le nouveau chemin est trop long.' });
      const locations = new Map(placements.get(projectId));
      for (const item of media.values()) {
        if (item.projectId === projectId && item.folder === category && inFolder(item.folderPath ?? '', current)) {
          locations.set(item.id, updatePath(item.folderPath));
        }
      }
      await saveOrganisation(projectId, entries, locations);
      res.json({ path: destination, folders: entries });
    });
  });

  app.patch('/api/projects/:id/media/:mediaId', async (req, res) => {
    const projectId = req.params.id;
    await withCollectionWrite(projectId, async () => {
      const item = media.get(req.params.mediaId);
      if (item?.projectId !== projectId) return res.status(404).json({ error: 'Média introuvable dans cette collection.' });
      const { name: rawName, folderPath } = req.body ?? {};
      if (rawName !== undefined) {
        const name = typeof rawName === 'string' ? rawName.trim() : '';
        if (!validName(name) || folderPath !== undefined) return res.status(400).json({ error: 'Nom de fichier invalide.' });
        if ([...media.values()].some((other) => other.id !== item.id && other.projectId === projectId && other.folder === item.folder
          && (other.folderPath ?? '') === (item.folderPath ?? '') && other.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'))) {
          return res.status(409).json({ error: 'Un fichier porte déjà ce nom à cet emplacement.' });
        }
        const updated = { ...item, name };
        await writeJson(path.join(projectDir, projectId, `${item.id}.json`), updated);
        media.set(item.id, updated);
        return res.json(publicMedia(updated));
      }
      if (!validFolderPath(folderPath) || (folderPath && !findFolder(projectId, item.folder, folderPath))) {
        return res.status(400).json({ error: 'Dossier introuvable dans cette catégorie.' });
      }
      const locations = new Map(placements.get(projectId));
      locations.set(item.id, folderPath);
      await saveOrganisation(projectId, collectionFolders(projectId), locations);
      res.json(publicMedia(media.get(item.id)));
    });
  });

  async function saveMedia(req, res) {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    try {
      const projectId = req.params.id;
      const folder = req.params.folder;
      let info;
      if (folder === 'texts') {
        const textFormat = path.extname(req.file.originalname).toLowerCase().slice(1);
        if (!['txt', 'json'].includes(textFormat)) throw new Error('Choisis un fichier TXT ou JSON.');
        if (req.file.size > 5 * 1024 ** 2) throw new Error('Le fichier texte dépasse 5 Mo.');
        parseTextMedia(await readFile(req.file.path, 'utf8'), req.file.originalname, textFormat);
        info = { kind: 'text', textFormat, duration: 0, width: 0, height: 0, hasAudio: false, hasVideo: false };
      } else {
        info = await probe(req.file.path);
        if (info.kind === 'unknown' || info.duration <= 0) throw new Error('Format non reconnu.');
        if (folder && info.kind !== (folder === 'music' ? 'audio' : 'video')) {
          throw new Error(folder === 'music' ? 'Un fichier audio est attendu.' : 'Une vidéo est attendue.');
        }
      }
      const item = {
        id: path.parse(req.file.filename).name,
        path: req.file.path,
        filename: req.file.filename,
        projectId,
        folder,
        folderPath: projectId ? req.query.path ?? '' : undefined,
        name: typeof req.body?.displayName === 'string' && req.body.displayName.length <= 1024
          ? req.body.displayName : req.file.originalname,
        kind: info.kind,
        probe: info,
        sha256: await sha256File(req.file.path),
      };
      if (projectId) {
        await withCollectionWrite(projectId, async () => {
          if (item.folderPath && !findFolder(projectId, folder, item.folderPath)) throw new Error('Dossier de destination introuvable.');
          await writeJson(path.join(projectDir, projectId, `${item.id}.json`), item);
          media.set(item.id, item);
        });
      } else {
        media.set(item.id, item);
      }
      res.json(publicMedia(item));
    } catch (err) {
      await rm(req.file.path, { force: true });
      res.status(400).json({ error: `Fichier illisible : ${err.message}` });
    }
  }

  app.post('/api/media', upload.single('file'), saveMedia);
  app.post('/api/projects/:id/media/:folder', (req, res, next) => {
    if (!projects.has(req.params.id)) return res.status(404).json({ error: 'Projet introuvable.' });
    if (!mediaCategories.includes(req.params.folder)) {
      return res.status(400).json({ error: 'Dossier inconnu.' });
    }
    const folderPath = req.query.path ?? '';
    if (!validFolderPath(folderPath) || (folderPath && !findFolder(req.params.id, req.params.folder, folderPath))) {
      return res.status(400).json({ error: 'Dossier introuvable dans cette catégorie.' });
    }
    next();
  }, upload.single('file'), saveMedia);

  app.get('/api/media/:id', (req, res) => {
    const item = media.get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Média introuvable.' });
    // dotfiles : le dossier de données peut être caché (ex. ~/.config sous Linux)
    res.sendFile(item.path, { dotfiles: 'allow' });
  });

  app.get('/api/generations', async (_req, res) => res.json(await generations.list()));

  async function createGeneration(videoIds, variantCount, timeZone) {
    if (!Array.isArray(videoIds) || !videoIds.length || new Set(videoIds).size !== videoIds.length
      || !Number.isInteger(variantCount) || variantCount < 1 || variantCount > 100
      || (timeZone !== undefined && typeof timeZone !== 'string')) {
      throw new ValidationError('Sélection ou nombre de variantes invalide.');
    }
    const videos = videoIds.map((id) => media.get(id));
    if (videos.some((video) => video?.kind !== 'video')) throw new ValidationError('Une source est introuvable.');
    return generations.create(videos, variantCount, timeZone);
  }

  app.post('/api/generations', async (req, res) => {
    const { videoIds, variantCount, timeZone } = req.body ?? {};
    try {
      res.status(201).json(await createGeneration(videoIds, variantCount, timeZone));
    } catch (err) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      throw err;
    }
  });

  app.get('/api/generations/:id/:source/:file', (req, res) => {
    const file = generations.file(req.params.id, req.params.source, req.params.file);
    if (!file) return res.status(404).json({ error: 'Fichier introuvable.' });
    const options = { dotfiles: 'allow' };
    if (req.query.download === '1') return res.download(file, req.params.file, options);
    res.sendFile(file, options);
  });

  app.post('/api/render', async (req, res) => {
    const video = media.get(req.body?.videoId);
    if (!video || video.kind !== 'video') return res.status(400).json({ error: 'Vidéo introuvable, renvoie-la.' });
    try {
      const musicId = req.body?.music?.id;
      const music = musicId ? media.get(musicId) : null;
      if (musicId && !music?.probe.hasAudio) throw new ValidationError('Musique introuvable, renvoie-la.');
      const endingId = req.body?.endingId;
      const ending = endingId ? media.get(endingId) : null;
      if (endingId && (!video.projectId || ending?.folder !== 'endings' || ending.projectId !== video.projectId)) {
        throw new ValidationError('Vidéo de fin introuvable dans ce projet.');
      }
      const endingMusicId = req.body?.endingMusicId;
      const endingMusic = endingMusicId ? media.get(endingMusicId) : null;
      if (endingMusicId && (!ending || endingMusic?.folder !== 'music' || endingMusic.projectId !== video.projectId)) {
        throw new ValidationError('Musique de la vidéo associée introuvable dans ce projet.');
      }
      const project = validateProject(req.body, video.probe.duration, music?.probe.duration);
      let archive;
      if (req.body.generationId) {
        archive = generations.reserve(req.body.generationId, video.id, req.body.variant);
      } else if (req.body.archiveExport === true) {
        const generation = await createGeneration([video.id], 1, req.body.timeZone);
        archive = generations.reserve(generation.id, video.id, 1);
      }
      const job = jobs.enqueue({
        project,
        archive,
        video: { path: video.path, ...video.probe },
        music: music && { path: music.path, duration: music.probe.duration },
        ending: ending && {
          path: ending.path,
          ...ending.probe,
          beforeSource: req.body.endingBefore === true,
          keepAudio: req.body.keepEndingAudio !== false,
          musicPath: endingMusic?.path,
        },
        sourceSha256: video.sha256,
      });
      res.status(202).json(publicJob(job));
    } catch (err) {
      if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
      throw err;
    }
  });

  app.post('/api/jobs/status', (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      return res.status(400).json({ error: 'Liste de rendus invalide.' });
    }
    res.json(ids.map((id) => {
      const job = jobs.get(id);
      return job ? publicJob(job) : null;
    }));
  });

  app.get('/api/jobs/:id', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Rendu introuvable.' });
    res.json(publicJob(job));
  });

  app.get('/api/jobs/:id/preview', (req, res) => {
    const job = jobs.get(req.params.id);
    if (job?.status !== 'done') return res.status(404).json({ error: 'Rendu indisponible.' });
    res.sendFile(job.output.path, { dotfiles: 'allow' });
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
      if (item.projectId) continue;
      const s = await stat(item.path).catch(() => null);
      if (!s || now - s.mtimeMs > MAX_AGE) {
        await rm(item.path, { force: true });
        media.delete(item.id);
      }
    }
  }

  // Au démarrage uniquement pour éviter de supprimer un import en cours.
  async function cleanupOrphans() {
    const known = new Set([...media.values()].map((m) => path.basename(m.path)));
    for (const f of await readdir(uploadDir)) if (!known.has(f)) await rm(path.join(uploadDir, f), { force: true });
  }
  const timer = setInterval(() => cleanup().catch(() => {}), 3600 * 1000);
  timer.unref();
  await cleanup();
  await cleanupOrphans();

  return app;
}

import { randomUUID } from 'node:crypto';
import { copyFile, link, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ValidationError } from './validate.js';

function dateFolder(time, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('fr-FR', {
      timeZone, day: '2-digit', month: 'long', year: 'numeric',
    }).formatToParts(time);
    const part = (type) => parts.find((item) => item.type === type).value;
    const month = part('month');
    return `${part('day')}-${month[0].toLocaleUpperCase('fr-FR')}${month.slice(1)}-${part('year')}`;
  } catch {
    throw new ValidationError('Fuseau horaire invalide.');
  }
}

const variantFilename = (index) => `Variante-${index}.mp4`;

export async function openGenerations(root, writeJson) {
  await mkdir(root, { recursive: true });
  const entries = new Map();
  const reserved = new Set();

  for (const day of await readdir(root, { withFileTypes: true })) {
    if (!day.isDirectory()) continue;
    const directory = path.join(root, day.name);
    for (const generation of await readdir(directory, { withFileTypes: true })) {
      if (!generation.isDirectory() || !/^G[1-9]\d*$/.test(generation.name)) continue;
      const folder = path.join(directory, generation.name);
      const manifest = path.join(folder, 'generation.json');
      if (!existsSync(manifest)) continue;
      const record = JSON.parse(await readFile(manifest, 'utf8'));
      entries.set(record.id, { folder, record });
    }
  }

  function sourceFolder(entry, source) {
    return path.join(entry.folder, source.folder);
  }

  async function publicRecord(entry) {
    const { record } = entry;
    const sources = await Promise.all(record.sources.map(async (source) => {
      const filenames = await readdir(sourceFolder(entry, source)).catch((err) => {
        if (err.code === 'ENOENT') return [];
        throw err;
      });
      const variants = filenames.map((name) => /^Variante-([1-9]\d*)\.mp4$/.exec(name))
        .filter(Boolean).map((match) => Number(match[1]))
        .filter((index) => index <= record.variantCount).sort((a, b) => a - b);
      return { ...source, variants };
    }));
    return { ...record, sources };
  }

  return {
    async create(videos, variantCount, timeZone) {
      const createdAt = new Date();
      const day = dateFolder(createdAt, timeZone);
      const datePath = path.join(root, day);
      await mkdir(datePath, { recursive: true });
      let index = (await readdir(datePath)).reduce((last, name) => /^G[1-9]\d*$/.test(name) ? Math.max(last, Number(name.slice(1))) : last, 0);
      let name;
      let folder;
      for (;;) {
        name = `G${++index}`;
        folder = path.join(datePath, name);
        try {
          await mkdir(folder);
          break;
        } catch (err) {
          if (err.code !== 'EEXIST') throw err;
        }
      }

      const record = {
        id: randomUUID(), day, name, createdAt: createdAt.toISOString(), variantCount,
        sources: videos.map((video, index) => ({
          id: video.id,
          name: video.name,
          folder: `V${index + 1}`,
          original: `Originale${path.extname(video.filename)}`,
        })),
      };
      try {
        for (const [index, source] of record.sources.entries()) {
          const target = path.join(folder, source.folder);
          await mkdir(target);
          const original = path.join(target, source.original);
          try {
            await link(videos[index].path, original);
          } catch {
            await copyFile(videos[index].path, original);
          }
        }
        await writeJson(path.join(folder, 'generation.json'), record);
      } catch (err) {
        await rm(folder, { recursive: true, force: true });
        throw err;
      }
      entries.set(record.id, { folder, record });
      return { ...record, sources: record.sources.map((source) => ({ ...source, variants: [] })) };
    },

    reserve(id, videoId, variant) {
      const entry = entries.get(id);
      const source = entry?.record.sources.find((item) => item.id === videoId);
      if (!source || !Number.isInteger(variant) || variant < 1 || variant > entry.record.variantCount) {
        throw new ValidationError('Destination de génération invalide.');
      }
      const destination = path.join(sourceFolder(entry, source), variantFilename(variant));
      if (reserved.has(destination) || existsSync(destination)) throw new ValidationError('Cette variante existe déjà.');
      reserved.add(destination);
      return {
        destination,
        publish: (staging) => rename(staging, destination),
        release: () => reserved.delete(destination),
      };
    },

    list() {
      const ordered = [...entries.values()].sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt)
        || Number(b.record.name.slice(1)) - Number(a.record.name.slice(1)));
      return Promise.all(ordered.map(publicRecord));
    },

    file(id, sourceFolderName, filename) {
      const entry = entries.get(id);
      const source = entry?.record.sources.find((item) => item.folder === sourceFolderName);
      if (!source) return null;
      const variant = /^Variante-([1-9]\d*)\.mp4$/.exec(filename);
      if (filename !== source.original && (!variant || Number(variant[1]) > entry.record.variantCount)) return null;
      const file = path.join(sourceFolder(entry, source), filename);
      return existsSync(file) ? file : null;
    },
  };
}

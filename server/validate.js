// Valide et normalise un projet reçu du client.

import { ADJUSTMENTS, FILTER_PRESETS } from '../shared/filters.js';

export class ValidationError extends Error {}

const LIMITS = { texts: 20, censors: 30, bleeps: 50 };

function number(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function timeRange(item, duration, label) {
  const start = number(item.start, 0, duration, 0);
  const end = number(item.end, 0, duration, duration);
  if (end - start < 0.05) throw new ValidationError(`${label} : la fin doit être après le début.`);
  return { start, end };
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_IMAGE = 15 * 1024 * 1024;

/** Décode une image PNG envoyée en data URL et vérifie qu'il s'agit bien d'un PNG. */
export function decodePng(value, label) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(value ?? ''));
  if (!m) throw new ValidationError(`${label} : image manquante ou invalide.`);
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > MAX_IMAGE) throw new ValidationError(`${label} : image trop lourde.`);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) throw new ValidationError(`${label} : ce n'est pas un PNG.`);
  return buf;
}

function list(value, max, label) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new ValidationError(`${label} doit être une liste.`);
  if (value.length > max) throw new ValidationError(`${label} : ${max} éléments maximum.`);
  return value;
}

/**
 * Tous les temps des éléments (textes, zones, bips, saturation) sont exprimés
 * dans la vidéo FINALE, c'est-à-dire après coupe et changement de vitesse.
 * @param {any} input  corps de la requête
 * @param {number} sourceDuration durée de la vidéo d'origine en secondes
 * @param {number} [musicDuration] durée du fichier musique
 */
export function validateProject(input, sourceDuration, musicDuration = Infinity) {
  if (!input || typeof input !== 'object') throw new ValidationError('Projet invalide.');

  // ---------- Montage : coupe + vitesse ----------
  const e = input.edit ?? {};
  // Morceaux gardés de la vidéo d'origine (coupes au milieu possibles), dans l'ordre
  const rawSegments = Array.isArray(e.segments) && e.segments.length
    ? e.segments
    : [{ start: e.trimStart, end: e.trimEnd }];
  if (rawSegments.length > 50) throw new ValidationError('Montage : 50 morceaux maximum.');
  const segments = rawSegments
    .map((s) => ({ start: number(s?.start, 0, sourceDuration, 0), end: number(s?.end, 0, sourceDuration, sourceDuration) }))
    .filter((s) => s.end - s.start >= 0.05)
    .sort((a, b) => a.start - b.start)
    .reduce((acc, s) => {
      const last = acc[acc.length - 1];
      if (last && s.start <= last.end) last.end = Math.max(last.end, s.end); // morceaux qui se chevauchent : fusionnés
      else acc.push({ ...s });
      return acc;
    }, []);
  const kept = segments.reduce((t, s) => t + s.end - s.start, 0);
  if (kept < 0.2) throw new ValidationError('Coupe : il faut garder au moins 0,2 s de vidéo.');
  const trimStart = segments[0].start;
  const trimEnd = segments[segments.length - 1].end;
  const edit = {
    trimStart,
    trimEnd,
    segments,
    speed: number(e.speed, 0.25, 4, 1),
    aspect: oneOf(e.aspect, ['original', '9:16', '1:1', '4:5'], 'original'),
    fit: oneOf(e.fit, ['crop', 'blur'], 'crop'),
    posX: number(e.posX, 0, 100, 50),
    posY: number(e.posY, 0, 100, 50),
  };
  const duration = kept / edit.speed;

  // Textes : images PNG transparentes rendues par le navigateur (aperçu = export)
  const texts = list(input.texts, LIMITS.texts, 'Textes').map((t, i) => ({
    image: decodePng(t?.image, `Texte ${i + 1}`),
    ...timeRange(t ?? {}, duration, `Texte ${i + 1}`),
  }));

  const f = input.filter ?? {};
  const filter = {
    preset: FILTER_PRESETS.some((p) => p.id === f.preset) ? f.preset : 'none',
    intensity: number(f.intensity, 0, 1, 1),
    adjust: Object.fromEntries(ADJUSTMENTS.map((a) => [a.id, number(f.adjust?.[a.id], a.min, a.max, 0)])),
  };

  const censors = list(input.censors, LIMITS.censors, 'Zones de censure').map((c, i) => ({
    x: number(c?.x, 0, 100, 0),
    y: number(c?.y, 0, 100, 0),
    w: number(c?.w, 1, 100, 20),
    h: number(c?.h, 1, 100, 20),
    mode: oneOf(c?.mode, ['saturate', 'blur', 'pixelate', 'black'], 'saturate'),
    intensity: number(c?.intensity, 1, 10, 7),
    ...timeRange(c ?? {}, duration, `Zone ${i + 1}`),
  }));

  const bleeps = list(input.bleeps, LIMITS.bleeps, 'Bips').map((b, i) => ({
    mode: oneOf(b?.mode, ['beep', 'mute'], 'beep'),
    ...timeRange(b ?? {}, duration, `Bip ${i + 1}`),
  }));

  const sat = input.saturation ?? {};
  const saturation = {
    enabled: Boolean(sat.enabled),
    level: number(sat.level, 1, 10, 7),
    ...(sat.enabled ? timeRange(sat, duration, 'Saturation') : { start: 0, end: duration }),
  };

  const m = input.music ?? {};
  const music = {
    id: typeof m.id === 'string' && m.id ? m.id : null,
    volume: number(m.volume, 0, 2, 0.6),
    offset: number(m.offset, 0, Math.max(0, musicDuration - 0.2), 0),
    end: m.end == null || m.end === '' ? null : number(m.end, 0, musicDuration, musicDuration),
    speed: number(m.speed, 0.25, 4, 1),
    loop: m.loop !== false,
    fadeOut: number(m.fadeOut, 0, 10, 2),
    /** placement dans la vidéo finale : début et fin (null = jusqu'au bout) */
    delay: number(m.delay, 0, Math.max(0, duration - 0.1), 0),
    until: m.until == null || m.until === '' ? null : number(m.until, 0, duration, duration),
  };
  if (music.until != null && music.until - music.delay < 0.1) {
    throw new ValidationError('Musique : la fin dans la vidéo doit être après son début.');
  }

  if (music.end != null && music.end - music.offset < 0.2) {
    throw new ValidationError('Musique : la fin doit être au moins 0,2 s après le début.');
  }

  return {
    duration,
    edit,
    texts,
    censors,
    bleeps,
    filter,
    saturation,
    music,
    originalVolume: number(input.originalVolume, 0, 2, 1),
    beepVolume: number(input.beepVolume, 0, 1, 0.3),
  };
}

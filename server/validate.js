// Valide et normalise un projet reçu du client.

export class ValidationError extends Error {}

const LIMITS = { texts: 20, censors: 30, bleeps: 50, textLength: 500 };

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

/** FFmpeg (drawtext) ne sait pas dessiner les emojis : on les retire. */
export function stripEmoji(s) {
  return s.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200D\uFE0F]/gu, '').replace(/[ \t]+$/gm, '');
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
  const trimStart = number(e.trimStart, 0, sourceDuration, 0);
  const trimEnd = number(e.trimEnd, 0, sourceDuration, sourceDuration);
  if (trimEnd - trimStart < 0.2) throw new ValidationError('Coupe : il faut garder au moins 0,2 s de vidéo.');
  const edit = {
    trimStart,
    trimEnd,
    speed: number(e.speed, 0.25, 4, 1),
    aspect: oneOf(e.aspect, ['original', '9:16', '1:1', '4:5'], 'original'),
    fit: oneOf(e.fit, ['crop', 'blur'], 'crop'),
    posX: number(e.posX, 0, 100, 50),
    posY: number(e.posY, 0, 100, 50),
  };
  const duration = (trimEnd - trimStart) / edit.speed;

  const texts = list(input.texts, LIMITS.texts, 'Textes').map((t, i) => {
    const text = stripEmoji(String(t?.text ?? '')).replace(/\r\n?/g, '\n').trim();
    if (!text) throw new ValidationError(`Texte ${i + 1} : le texte est vide.`);
    if (text.length > LIMITS.textLength) throw new ValidationError(`Texte ${i + 1} : ${LIMITS.textLength} caractères maximum.`);
    const color = /^#[0-9a-f]{6}$/i.test(t.color) ? t.color.toLowerCase() : '#ffffff';
    return {
      text,
      x: number(t.x, 0, 100, 50),
      y: number(t.y, 0, 100, 85),
      size: number(t.size, 1, 40, 6),
      color,
      box: Boolean(t.box),
      outline: t.outline !== false,
      ...timeRange(t, duration, `Texte ${i + 1}`),
    };
  });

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
  };

  if (music.end != null && music.end - music.offset < 0.2) {
    throw new ValidationError('Musique : la fin doit être au moins 0,2 s après le début.');
  }

  return {
    duration,
    edit,
    texts,
    censors,
    bleeps,
    saturation,
    music,
    originalVolume: number(input.originalVolume, 0, 2, 1),
    beepVolume: number(input.beepVolume, 0, 1, 0.3),
  };
}

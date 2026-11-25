// Filtres et réglages d'image, partagés entre :
//  - l'aperçu dans le navigateur : filtre SVG (feColorMatrix…) généré à partir des mêmes opérations
//  - le rendu FFmpeg : table de couleurs 3D .cube (filterLut) + filtres spatiaux
// Toutes les opérations de couleur sont affines (matrice 3x3 + décalage), appliquées
// dans l'ordre avec écrêtage à chaque étape, comme une chaîne de feColorMatrix.

/**
 * @typedef {'grayscale'|'sepia'|'saturate'|'hue-rotate'|'brightness'|'contrast'|'invert'|'temperature'|'tint'|'fade'|'offset'} OpName
 * @typedef {[OpName, number]} FilterOp
 * @typedef {{ id: string, label: string, category: string, ops: FilterOp[] }} FilterPreset
 */

export const FILTER_CATEGORIES = [
  { id: 'all', label: 'Tous' },
  { id: 'natural', label: 'Naturel' },
  { id: 'warm', label: 'Chaud' },
  { id: 'cool', label: 'Froid' },
  { id: 'retro', label: 'Rétro' },
  { id: 'bw', label: 'N&B' },
  { id: 'cinema', label: 'Cinéma' },
  { id: 'art', label: 'Artistique' },
];

/** @type {FilterPreset[]} */
export const FILTER_PRESETS = [
  { id: 'none', label: 'Original', category: 'natural', ops: [] },
  // Naturel
  { id: 'bright', label: 'Lumineux', category: 'natural', ops: [['brightness', 1.12], ['contrast', 1.05], ['saturate', 1.1]] },
  { id: 'vivid', label: 'Éclatant', category: 'natural', ops: [['saturate', 1.6], ['contrast', 1.1]] },
  { id: 'soft', label: 'Doux', category: 'natural', ops: [['contrast', 0.88], ['brightness', 1.06], ['saturate', 0.95], ['fade', 0.25]] },
  { id: 'crisp', label: 'Net', category: 'natural', ops: [['contrast', 1.2], ['saturate', 1.15], ['brightness', 1.02]] },
  { id: 'portrait', label: 'Portrait', category: 'natural', ops: [['temperature', 0.25], ['saturate', 1.05], ['contrast', 0.95], ['brightness', 1.06]] },
  // Chaud
  { id: 'warm', label: 'Chaud', category: 'warm', ops: [['temperature', 0.6], ['saturate', 1.2], ['brightness', 1.04]] },
  { id: 'golden', label: 'Doré', category: 'warm', ops: [['temperature', 0.9], ['tint', 0.15], ['saturate', 1.3], ['contrast', 1.05]] },
  { id: 'sunset', label: 'Coucher de soleil', category: 'warm', ops: [['temperature', 1], ['tint', 0.45], ['saturate', 1.35], ['contrast', 1.1], ['brightness', 0.97]] },
  { id: 'peach', label: 'Pêche', category: 'warm', ops: [['temperature', 0.5], ['tint', 0.35], ['fade', 0.2], ['brightness', 1.08]] },
  { id: 'summer', label: 'Été', category: 'warm', ops: [['temperature', 0.45], ['saturate', 1.5], ['brightness', 1.08], ['contrast', 1.05]] },
  // Froid
  { id: 'cool', label: 'Froid', category: 'cool', ops: [['temperature', -0.6], ['saturate', 0.95], ['brightness', 1.04]] },
  { id: 'winter', label: 'Hiver', category: 'cool', ops: [['temperature', -0.9], ['saturate', 0.7], ['brightness', 1.1], ['contrast', 1.05]] },
  { id: 'ocean', label: 'Océan', category: 'cool', ops: [['temperature', -0.8], ['tint', -0.3], ['saturate', 1.3], ['contrast', 1.08]] },
  { id: 'mint', label: 'Menthe', category: 'cool', ops: [['temperature', -0.35], ['tint', -0.5], ['fade', 0.15], ['brightness', 1.06]] },
  { id: 'night', label: 'Nuit', category: 'cool', ops: [['temperature', -1], ['brightness', 0.78], ['contrast', 1.2], ['saturate', 0.8]] },
  // Rétro
  { id: 'vintage', label: 'Vintage', category: 'retro', ops: [['sepia', 0.45], ['saturate', 0.8], ['contrast', 0.9], ['brightness', 1.1]] },
  { id: 'sepia', label: 'Sépia', category: 'retro', ops: [['sepia', 0.85], ['contrast', 1.05]] },
  { id: 'polaroid', label: 'Polaroid', category: 'retro', ops: [['temperature', 0.3], ['tint', -0.15], ['fade', 0.35], ['contrast', 0.95], ['saturate', 0.9]] },
  { id: '70s', label: 'Années 70', category: 'retro', ops: [['sepia', 0.3], ['temperature', 0.5], ['tint', 0.2], ['saturate', 1.25], ['fade', 0.2]] },
  { id: 'faded', label: 'Délavé', category: 'retro', ops: [['fade', 0.6], ['saturate', 0.7], ['brightness', 1.05]] },
  { id: 'film', label: 'Pellicule', category: 'retro', ops: [['temperature', -0.15], ['tint', -0.1], ['contrast', 1.1], ['fade', 0.3], ['saturate', 0.85]] },
  // Noir & blanc
  { id: 'bw', label: 'Noir & blanc', category: 'bw', ops: [['grayscale', 1], ['contrast', 1.15]] },
  { id: 'noir', label: 'Noir intense', category: 'bw', ops: [['grayscale', 1], ['contrast', 1.6], ['brightness', 0.9]] },
  { id: 'silver', label: 'Argentique', category: 'bw', ops: [['grayscale', 1], ['fade', 0.35], ['contrast', 1.05]] },
  { id: 'selenium', label: 'Sélénium', category: 'bw', ops: [['grayscale', 1], ['temperature', -0.35], ['contrast', 1.2]] },
  { id: 'bwwarm', label: 'N&B chaud', category: 'bw', ops: [['grayscale', 1], ['sepia', 0.3], ['contrast', 1.1]] },
  // Cinéma
  { id: 'drama', label: 'Dramatique', category: 'cinema', ops: [['contrast', 1.45], ['saturate', 1.2], ['brightness', 0.9]] },
  { id: 'matte', label: 'Mat', category: 'cinema', ops: [['fade', 0.45], ['contrast', 1.15], ['saturate', 0.85]] },
  { id: 'bleach', label: 'Bleach', category: 'cinema', ops: [['saturate', 0.45], ['contrast', 1.35], ['brightness', 1.05]] },
  { id: 'blockbuster', label: 'Blockbuster', category: 'cinema', ops: [['temperature', -0.3], ['tint', -0.1], ['contrast', 1.3], ['saturate', 1.15]] },
  { id: 'thriller', label: 'Thriller', category: 'cinema', ops: [['temperature', -0.4], ['tint', -0.35], ['saturate', 0.65], ['contrast', 1.25], ['brightness', 0.92]] },
  // Artistique
  { id: 'pink', label: 'Rose', category: 'art', ops: [['tint', 0.8], ['temperature', 0.2], ['saturate', 1.3], ['brightness', 1.05]] },
  { id: 'violet', label: 'Violet', category: 'art', ops: [['tint', 0.6], ['temperature', -0.6], ['saturate', 1.3]] },
  { id: 'neon', label: 'Néon', category: 'art', ops: [['saturate', 2.2], ['hue-rotate', 40], ['contrast', 1.2]] },
  { id: 'pop', label: 'Pop', category: 'art', ops: [['saturate', 2.5], ['contrast', 1.35]] },
  { id: 'infrared', label: 'Infrarouge', category: 'art', ops: [['hue-rotate', 180], ['saturate', 1.4], ['contrast', 1.1]] },
  { id: 'invert', label: 'Négatif', category: 'art', ops: [['invert', 1]] },
];

const IDENTITY = {
  grayscale: 0, sepia: 0, saturate: 1, 'hue-rotate': 0, brightness: 1, contrast: 1,
  invert: 0, temperature: 0, tint: 0, fade: 0, offset: 0,
};

/**
 * Opérations d'un filtre à une intensité donnée (0 = aucun effet, 1 = filtre complet).
 * @returns {FilterOp[]}
 */
export function filterOps(id, intensity = 1) {
  const preset = FILTER_PRESETS.find((p) => p.id === id);
  if (!preset) return [];
  const k = Math.min(1, Math.max(0, intensity));
  return preset.ops.map(([name, value]) => [name, IDENTITY[name] + (value - IDENTITY[name]) * k]);
}

// ---------------------------------------------------------------- Réglages manuels

/** Réglages manuels : -100 à 100 (ou 0 à 100 pour les effets). */
export const ADJUSTMENTS = [
  { id: 'exposure', label: 'Exposition', group: 'Lumière', min: -100, max: 100 },
  { id: 'brightness', label: 'Luminosité', group: 'Lumière', min: -100, max: 100 },
  { id: 'contrast', label: 'Contraste', group: 'Lumière', min: -100, max: 100 },
  { id: 'fade', label: 'Délavé', group: 'Lumière', min: 0, max: 100 },
  { id: 'saturation', label: 'Saturation', group: 'Couleur', min: -100, max: 100 },
  { id: 'temperature', label: 'Température', group: 'Couleur', min: -100, max: 100 },
  { id: 'tint', label: 'Teinte (vert ↔ magenta)', group: 'Couleur', min: -100, max: 100 },
  { id: 'hue', label: 'Rotation des couleurs', group: 'Couleur', min: -100, max: 100 },
  { id: 'vignette', label: 'Vignette', group: 'Effets', min: 0, max: 100 },
  { id: 'grain', label: 'Grain', group: 'Effets', min: 0, max: 100 },
  { id: 'sharpen', label: 'Netteté', group: 'Effets', min: 0, max: 100 },
  { id: 'blur', label: 'Flou', group: 'Effets', min: 0, max: 100 },
];

/** @returns {Record<string, number>} */
export const emptyAdjust = () => Object.fromEntries(ADJUSTMENTS.map((a) => [a.id, 0]));

/** Opérations de couleur correspondant aux réglages manuels (appliquées après le filtre). */
export function adjustOps(adjust) {
  const a = { ...emptyAdjust(), ...adjust };
  /** @type {FilterOp[]} */
  const ops = [];
  if (a.exposure) ops.push(['brightness', 2 ** (a.exposure / 100)]);
  if (a.brightness) ops.push(['offset', (a.brightness / 100) * 0.25]);
  if (a.contrast) ops.push(['contrast', 1 + (a.contrast / 100) * 0.6]);
  if (a.fade) ops.push(['fade', a.fade / 100]);
  if (a.saturation) ops.push(['saturate', 1 + a.saturation / 100]);
  if (a.temperature) ops.push(['temperature', a.temperature / 100]);
  if (a.tint) ops.push(['tint', a.tint / 100]);
  if (a.hue) ops.push(['hue-rotate', a.hue * 1.8]);
  return ops;
}

/** Effets spatiaux, en paramètres utilisables par FFmpeg et par l'aperçu. */
export function spatialEffects(adjust) {
  const a = { ...emptyAdjust(), ...adjust };
  return {
    /** opacité maximale du noir sur les bords (0-0,85) */
    vignette: (a.vignette / 100) * 0.85,
    /** force du bruit (FFmpeg noise alls, 0-40) */
    grain: (a.grain / 100) * 40,
    /** quantité de netteté (FFmpeg unsharp luma_amount, 0-1,5) */
    sharpen: (a.sharpen / 100) * 1.5,
    /** sigma du flou en pixels de la vidéo exportée pour une hauteur de 1080 */
    blur: (a.blur / 100) * 12,
  };
}

/** Opérations de couleur complètes : filtre (à son intensité) puis réglages. */
export function colorOps(filter) {
  return [...filterOps(filter?.preset ?? 'none', filter?.intensity ?? 1), ...adjustOps(filter?.adjust ?? {})];
}

/** Opacité de la vignette en un point (x, y normalisés 0-1). Même formule pour FFmpeg (geq). */
export function vignetteAlpha(strength, x, y) {
  const r = Math.hypot((x - 0.5) * 2, (y - 0.5) * 2) / Math.SQRT2;
  const t = Math.min(1, Math.max(0, (r - 0.3) / 0.7));
  return strength * t ** 1.6;
}

// ---------------------------------------------------------------- Calcul des couleurs

const clamp = (v) => Math.min(1, Math.max(0, v));

/**
 * Matrice 3x4 [r g b décalage] par ligne (R, G, B) pour une opération.
 * Formules de la spécification CSS Filter Effects pour les opérations CSS.
 */
export function opMatrix(name, v) {
  const diag = (r, g, b, or = 0, og = 0, ob = 0) => [r, 0, 0, or, 0, g, 0, og, 0, 0, b, ob];
  switch (name) {
    case 'grayscale': {
      const a = 1 - Math.min(1, v);
      return [
        0.2126 + 0.7874 * a, 0.7152 - 0.7152 * a, 0.0722 - 0.0722 * a, 0,
        0.2126 - 0.2126 * a, 0.7152 + 0.2848 * a, 0.0722 - 0.0722 * a, 0,
        0.2126 - 0.2126 * a, 0.7152 - 0.7152 * a, 0.0722 + 0.9278 * a, 0,
      ];
    }
    case 'sepia': {
      const a = 1 - Math.min(1, v);
      return [
        0.393 + 0.607 * a, 0.769 - 0.769 * a, 0.189 - 0.189 * a, 0,
        0.349 - 0.349 * a, 0.686 + 0.314 * a, 0.168 - 0.168 * a, 0,
        0.272 - 0.272 * a, 0.534 - 0.534 * a, 0.131 + 0.869 * a, 0,
      ];
    }
    case 'saturate':
      return [
        0.213 + 0.787 * v, 0.715 - 0.715 * v, 0.072 - 0.072 * v, 0,
        0.213 - 0.213 * v, 0.715 + 0.285 * v, 0.072 - 0.072 * v, 0,
        0.213 - 0.213 * v, 0.715 - 0.715 * v, 0.072 + 0.928 * v, 0,
      ];
    case 'hue-rotate': {
      const r = (v * Math.PI) / 180;
      const c = Math.cos(r);
      const s = Math.sin(r);
      return [
        0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0,
        0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0,
        0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0,
      ];
    }
    case 'brightness':
      return diag(v, v, v);
    case 'contrast':
      return diag(v, v, v, 0.5 - 0.5 * v, 0.5 - 0.5 * v, 0.5 - 0.5 * v);
    case 'invert':
      return diag(1 - 2 * v, 1 - 2 * v, 1 - 2 * v, v, v, v);
    case 'temperature': // chaud (+) : plus de rouge, moins de bleu
      return diag(1 + 0.15 * v, 1, 1 - 0.15 * v, 0.03 * v, 0, -0.03 * v);
    case 'tint': // magenta (+) / vert (-)
      return diag(1, 1 - 0.12 * v, 1, 0, -0.02 * v, 0);
    case 'fade': // noirs relevés, blancs adoucis
      return diag(1 - 0.25 * v, 1 - 0.25 * v, 1 - 0.25 * v, 0.1 * v, 0.1 * v, 0.1 * v);
    case 'offset':
      return diag(1, 1, 1, v, v, v);
    default:
      return diag(1, 1, 1);
  }
}

/** Applique les opérations à une couleur RGB (0-1), avec écrêtage à chaque étape. */
export function applyOps(ops, rgb) {
  let [r, g, b] = rgb;
  for (const [name, v] of ops) {
    const m = opMatrix(name, v);
    [r, g, b] = [
      clamp(m[0] * r + m[1] * g + m[2] * b + m[3]),
      clamp(m[4] * r + m[5] * g + m[6] * b + m[7]),
      clamp(m[8] * r + m[9] * g + m[10] * b + m[11]),
    ];
  }
  return [r, g, b];
}

/** Valeurs d'un feColorMatrix SVG (matrice 4x5) pour une opération. */
export function svgMatrixValues(name, v) {
  const m = opMatrix(name, v);
  // ordre feColorMatrix, par ligne : r g b a décalage
  const row = (i) => [m[i], m[i + 1], m[i + 2], 0, m[i + 3]];
  return [...row(0), ...row(4), ...row(8), 0, 0, 0, 1, 0].map((x) => Number(x.toFixed(5))).join(' ');
}

/** Table de couleurs 3D (.cube) pour le filtre FFmpeg lut3d. */
export function filterLut(ops, size = 33) {
  const lines = [`LUT_3D_SIZE ${size}`];
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        const out = applyOps(ops, [ri / (size - 1), gi / (size - 1), bi / (size - 1)]);
        lines.push(out.map((v) => v.toFixed(4)).join(' '));
      }
    }
  }
  return lines.join('\n') + '\n';
}

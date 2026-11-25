// Filtres couleur (comme dans Messenger, Instagram…), partagés entre :
//  - l'aperçu dans le navigateur : chaîne de filtres CSS (cssFilter)
//  - le rendu FFmpeg : table de couleurs 3D .cube (filterLut), calculée avec les
//    mêmes formules que la spécification CSS Filter Effects.

/**
 * @typedef {['grayscale'|'sepia'|'saturate'|'hue-rotate'|'brightness'|'contrast'|'invert', number]} FilterOp
 * @typedef {{ id: string, label: string, ops: FilterOp[] }} FilterPreset
 */

/** @type {FilterPreset[]} */
export const FILTER_PRESETS = [
  { id: 'none', label: 'Aucun', ops: [] },
  { id: 'vivid', label: 'Éclatant', ops: [['saturate', 1.6], ['contrast', 1.1]] },
  { id: 'warm', label: 'Chaud', ops: [['sepia', 0.3], ['saturate', 1.4], ['hue-rotate', -10], ['brightness', 1.05]] },
  { id: 'cool', label: 'Froid', ops: [['saturate', 0.85], ['hue-rotate', 12], ['contrast', 1.05], ['brightness', 1.05]] },
  { id: 'bw', label: 'Noir & blanc', ops: [['grayscale', 1], ['contrast', 1.15]] },
  { id: 'noir', label: 'Noir intense', ops: [['grayscale', 1], ['contrast', 1.6], ['brightness', 0.9]] },
  { id: 'sepia', label: 'Sépia', ops: [['sepia', 0.85], ['contrast', 1.05]] },
  { id: 'vintage', label: 'Vintage', ops: [['sepia', 0.45], ['saturate', 0.8], ['contrast', 0.9], ['brightness', 1.1]] },
  { id: 'dream', label: 'Rêve', ops: [['brightness', 1.15], ['contrast', 0.85], ['saturate', 1.2], ['hue-rotate', -8]] },
  { id: 'drama', label: 'Dramatique', ops: [['contrast', 1.45], ['saturate', 1.2], ['brightness', 0.9]] },
  { id: 'pink', label: 'Rose', ops: [['sepia', 0.35], ['hue-rotate', -40], ['saturate', 1.5], ['brightness', 1.05]] },
  { id: 'neon', label: 'Néon', ops: [['saturate', 2.2], ['hue-rotate', 40], ['contrast', 1.2]] },
  { id: 'faded', label: 'Délavé', ops: [['contrast', 0.75], ['saturate', 0.7], ['brightness', 1.12]] },
  { id: 'invert', label: 'Négatif', ops: [['invert', 1]] },
];

const IDENTITY = { grayscale: 0, sepia: 0, saturate: 1, 'hue-rotate': 0, brightness: 1, contrast: 1, invert: 0 };

/**
 * Opérations d'un filtre à une intensité donnée (0 = aucun effet, 1 = filtre complet).
 * @param {string} id
 * @param {number} intensity
 * @returns {FilterOp[]}
 */
export function filterOps(id, intensity = 1) {
  const preset = FILTER_PRESETS.find((p) => p.id === id);
  if (!preset) return [];
  const k = Math.min(1, Math.max(0, intensity));
  return preset.ops.map(([name, value]) => [name, IDENTITY[name] + (value - IDENTITY[name]) * k]);
}

/** Chaîne CSS équivalente, ex. "sepia(0.3) saturate(1.4)". */
export function cssFilter(ops) {
  return ops.map(([name, v]) => (name === 'hue-rotate' ? `hue-rotate(${v}deg)` : `${name}(${v})`)).join(' ');
}

const clamp = (v) => Math.min(1, Math.max(0, v));

/** Matrice 3x3 (spécification CSS Filter Effects) ou null pour les opérations non matricielles. */
function matrix(name, v) {
  switch (name) {
    case 'grayscale': {
      const a = 1 - Math.min(1, v);
      return [
        0.2126 + 0.7874 * a, 0.7152 - 0.7152 * a, 0.0722 - 0.0722 * a,
        0.2126 - 0.2126 * a, 0.7152 + 0.2848 * a, 0.0722 - 0.0722 * a,
        0.2126 - 0.2126 * a, 0.7152 - 0.7152 * a, 0.0722 + 0.9278 * a,
      ];
    }
    case 'sepia': {
      const a = 1 - Math.min(1, v);
      return [
        0.393 + 0.607 * a, 0.769 - 0.769 * a, 0.189 - 0.189 * a,
        0.349 - 0.349 * a, 0.686 + 0.314 * a, 0.168 - 0.168 * a,
        0.272 - 0.272 * a, 0.534 - 0.534 * a, 0.131 + 0.869 * a,
      ];
    }
    case 'saturate':
      return [
        0.213 + 0.787 * v, 0.715 - 0.715 * v, 0.072 - 0.072 * v,
        0.213 - 0.213 * v, 0.715 + 0.285 * v, 0.072 - 0.072 * v,
        0.213 - 0.213 * v, 0.715 - 0.715 * v, 0.072 + 0.928 * v,
      ];
    case 'hue-rotate': {
      const r = (v * Math.PI) / 180;
      const c = Math.cos(r);
      const s = Math.sin(r);
      return [
        0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
        0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
        0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
      ];
    }
    default:
      return null;
  }
}

/** Applique les opérations à une couleur RGB (0-1), avec écrêtage à chaque étape comme le navigateur. */
export function applyOps(ops, rgb) {
  let [r, g, b] = rgb;
  for (const [name, v] of ops) {
    const m = matrix(name, v);
    if (m) {
      [r, g, b] = [m[0] * r + m[1] * g + m[2] * b, m[3] * r + m[4] * g + m[5] * b, m[6] * r + m[7] * g + m[8] * b];
    } else if (name === 'brightness') {
      [r, g, b] = [r * v, g * v, b * v];
    } else if (name === 'contrast') {
      [r, g, b] = [r, g, b].map((x) => (x - 0.5) * v + 0.5);
    } else if (name === 'invert') {
      [r, g, b] = [r, g, b].map((x) => v + x * (1 - 2 * v));
    }
    [r, g, b] = [clamp(r), clamp(g), clamp(b)];
  }
  return [r, g, b];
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

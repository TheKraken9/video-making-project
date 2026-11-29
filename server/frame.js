// Recadrage (format de sortie) : partagé par la validation et la commande FFmpeg.
// Même logique que web/src/frame.ts pour l'aperçu.

/** Formats proposés et taille de sortie standard (réseaux sociaux). */
export const ASPECTS = {
  original: null,
  '9:16': { ratio: 9 / 16, width: 1080, height: 1920 },
  '1:1': { ratio: 1, width: 1080, height: 1080 },
  '4:5': { ratio: 4 / 5, width: 1080, height: 1350 },
};

/**
 * Fond flouté : la vidéo est réduite (÷ downscale), floutée (boxblur x3), agrandie, assombrie.
 * sigma = force équivalente du flou en pixels de la vidéo exportée (pour l'aperçu CSS).
 */
export const BLUR_BG = { downscale: 8, radius: 6, dim: 0.8, sigma: 52 };

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/**
 * Zone gardée dans l'image d'origine (pixels). posX / posY (0-100) placent le cadre
 * sur l'axe qui est rogné, comme object-position en CSS.
 */
export function cropRect(width, height, aspect, posX = 50, posY = 50) {
  const a = ASPECTS[aspect];
  if (!a) return { x: 0, y: 0, w: width, h: height };
  if (width / height > a.ratio) {
    const w = Math.min(width, even(height * a.ratio));
    return { x: Math.round(((width - w) * posX) / 100), y: 0, w, h: height };
  }
  const h = Math.min(height, even(width / a.ratio));
  return { x: 0, y: Math.round(((height - h) * posY) / 100), w: width, h };
}

/** Dimensions de la vidéo exportée. */
export function outputSize(width, height, aspect) {
  const a = ASPECTS[aspect];
  return a ? { width: a.width, height: a.height } : { width: even(width), height: even(height) };
}

// Même logique que server/frame.js : zone gardée et taille de sortie.
import type { Aspect } from './types';

export const ASPECTS: Record<Aspect, { label: string; ratio: number; width: number; height: number } | null> = {
  original: null,
  '9:16': { label: '9:16 vertical', ratio: 9 / 16, width: 1080, height: 1920 },
  '1:1': { label: '1:1 carré', ratio: 1, width: 1080, height: 1080 },
  '4:5': { label: '4:5 portrait', ratio: 4 / 5, width: 1080, height: 1350 },
};

/** Même valeurs que server/frame.js (fond flouté). */
export const BLUR_BG = { downscale: 8, radius: 6, dim: 0.8, sigma: 52 };

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function cropRect(width: number, height: number, aspect: Aspect, posX = 50, posY = 50): Rect {
  const a = ASPECTS[aspect];
  if (!a) return { x: 0, y: 0, w: width, h: height };
  if (width / height > a.ratio) {
    const w = Math.min(width, even(height * a.ratio));
    return { x: Math.round(((width - w) * posX) / 100), y: 0, w, h: height };
  }
  const h = Math.min(height, even(width / a.ratio));
  return { x: 0, y: Math.round(((height - h) * posY) / 100), w: width, h };
}

export function outputSize(width: number, height: number, aspect: Aspect) {
  const a = ASPECTS[aspect];
  return a ? { width: a.width, height: a.height } : { width: even(width), height: even(height) };
}

/** Axe rogné : 'x' (cadre déplaçable à gauche/droite), 'y' (haut/bas) ou null. */
export function cropAxis(width: number, height: number, aspect: Aspect): 'x' | 'y' | null {
  const r = cropRect(width, height, aspect);
  if (r.w < width) return 'x';
  if (r.h < height) return 'y';
  return null;
}

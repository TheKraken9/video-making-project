// Rendu des textes : UNE seule fonction de dessin, utilisée pour l'aperçu
// et pour l'export (image PNG envoyée au serveur). Ce qu'on voit = ce qu'on exporte.
import { cropRect, outputSize } from './frame';
import type { Media, Project, TextItem } from './types';

export const FONTS: { id: string; label: string; stack: string }[] = [
  { id: 'classic', label: 'Classique', stack: '"DejaVu Sans", Verdana, Arial, sans-serif' },
  { id: 'montserrat', label: 'Montserrat', stack: 'Montserrat, "Segoe UI", sans-serif' },
  { id: 'anton', label: 'Anton', stack: 'Anton, Impact, "Arial Narrow", sans-serif' },
  { id: 'bebas', label: 'Bebas Neue', stack: '"Bebas Neue", Impact, sans-serif' },
  { id: 'playfair', label: 'Playfair', stack: '"Playfair Display", Georgia, serif' },
  { id: 'pacifico', label: 'Pacifico', stack: 'Pacifico, "Brush Script MT", cursive' },
  { id: 'marker', label: 'Marker', stack: '"Permanent Marker", "Comic Sans MS", cursive' },
  { id: 'mono', label: 'Machine', stack: '"Courier New", Courier, monospace' },
];

export const COLOR_SWATCHES = ['#ffffff', '#000000', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#af52de', '#ff2d92'];

const fontStack = (id: string) => (FONTS.find((f) => f.id === id) ?? FONTS[0]).stack;

export function fontString(t: TextItem, px: number) {
  return `${t.italic ? 'italic ' : ''}${t.bold ? 700 : 400} ${px}px ${fontStack(t.font)}`;
}

export interface TextLayout {
  fontPx: number;
  lines: string[];
  lineH: number;
  /** taille de la boîte du texte (fond compris), en pixels de la vidéo finale, avant rotation */
  w: number;
  h: number;
  pad: number;
}

let measureCtx: CanvasRenderingContext2D | null = null;

/** Dimensions du texte pour une vidéo finale de frameH pixels de haut. */
export function layoutText(t: TextItem, frameH: number): TextLayout {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  const fontPx = Math.max(4, (t.size / 100) * frameH);
  measureCtx.font = fontString(t, fontPx);
  const lines = (t.text || ' ').split('\n');
  const textW = Math.max(1, ...lines.map((l) => measureCtx!.measureText(l).width));
  const lineH = fontPx * 1.2;
  const pad = t.background !== 'none' ? fontPx * 0.4 : fontPx * 0.12;
  return { fontPx, lines, lineH, w: textW + 2 * pad, h: lineH * lines.length + 2 * pad, pad };
}

function hexToRgba(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Dessine un texte sur un contexte dont l'échelle est en pixels de la vidéo finale. */
export function drawText(ctx: CanvasRenderingContext2D, t: TextItem, frameW: number, frameH: number) {
  const L = layoutText(t, frameH);
  ctx.save();
  ctx.globalAlpha = t.opacity;
  ctx.translate((t.x / 100) * frameW, (t.y / 100) * frameH);
  ctx.rotate((t.rotation * Math.PI) / 180);
  ctx.transform(1, 0, Math.tan((t.skew * Math.PI) / 180), 1, 0, 0);

  if (t.background !== 'none') {
    ctx.fillStyle = hexToRgba(t.backgroundColor, t.backgroundOpacity);
    ctx.beginPath();
    ctx.roundRect(-L.w / 2, -L.h / 2, L.w, L.h, t.background === 'pill' ? L.h / 2 : L.fontPx * 0.18);
    ctx.fill();
  }

  ctx.font = fontString(t, L.fontPx);
  ctx.textAlign = t.align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const x = t.align === 'left' ? -L.w / 2 + L.pad : t.align === 'right' ? L.w / 2 - L.pad : 0;
  const top = -L.h / 2 + L.pad;

  if (t.shadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = L.fontPx * 0.18;
    ctx.shadowOffsetY = L.fontPx * 0.06;
  }
  L.lines.forEach((line, i) => {
    const y = top + L.lineH * (i + 0.5);
    if (t.outline) {
      ctx.strokeStyle = t.outlineColor;
      ctx.lineWidth = L.fontPx * 0.14;
      ctx.strokeText(line, x, y);
      ctx.shadowColor = 'transparent'; // une seule ombre (sous le contour)
    }
    ctx.fillStyle = t.color;
    ctx.fillText(line, x, y);
  });
  ctx.restore();
}

/** Attend que les polices utilisées soient chargées (sinon le navigateur dessine avec une police de secours). */
export async function ensureFonts(texts: TextItem[]) {
  if (!document.fonts) return;
  await Promise.all(texts.map((t) => document.fonts.load(fontString(t, 40), t.text || 'A').catch(() => [])));
}

/** Image PNG transparente, à la taille de la vidéo finale, contenant le texte. */
export function renderTextPng(t: TextItem, frameW: number, frameH: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = frameW;
  canvas.height = frameH;
  drawText(canvas.getContext('2d')!, t, frameW, frameH);
  return canvas.toDataURL('image/png');
}

/** Position x/y (%) pour coller le texte à un bord ou au centre (grille 3x3). */
export function anchorPosition(t: TextItem, frameW: number, frameH: number, col: 0 | 1 | 2, row: 0 | 1 | 2) {
  const L = layoutText(t, frameH);
  const mx = 4; // marge en %
  const my = 5;
  const hw = (L.w / 2 / frameW) * 100;
  const hh = (L.h / 2 / frameH) * 100;
  const x = col === 0 ? hw + mx : col === 2 ? 100 - hw - mx : 50;
  const y = row === 0 ? hh + my : row === 2 ? 100 - hh - my : 50;
  return { x: Math.min(100, Math.max(0, x)), y: Math.min(100, Math.max(0, y)) };
}

export async function renderProjectTexts(video: Media, project: Project) {
  const crop = cropRect(video.width, video.height, project.edit.aspect);
  const frame = outputSize(crop.w, crop.h, project.edit.aspect);
  await ensureFonts(project.texts);
  return project.texts.filter((t) => t.text.trim()).map((t) => ({
    image: renderTextPng(t, frame.width, frame.height), start: t.start, end: t.end,
  }));
}

import { useEffect, useRef, useState, type RefObject } from 'react';
import type { CensorItem, Media } from '../types';
import { saturationFilter } from '../saturation';
import { isActive } from '../utils';

/**
 * Dessine l'aperçu des zones censurées à partir de l'image courante de la vidéo,
 * avec les mêmes paramètres que le rendu FFmpeg (flou, pixellisation, noir).
 */
export function CensorCanvas(props: {
  videoRef: RefObject<HTMLVideoElement | null>;
  video: Media;
  censors: CensorItem[];
  currentTime: number;
  /** effet appliqué à toute la vidéo (saturation globale), '' sinon */
  baseFilter: string;
}) {
  const { videoRef, video, censors, currentTime, baseFilter } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const smallRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ w: Math.round(width), h: Math.round(height) });
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const v = videoRef.current;
    if (!canvas || !v || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (v.readyState < 2) return;

    const vw = v.videoWidth || video.width;
    const vh = v.videoHeight || video.height;
    const scale = canvas.width / vw; // pixels vidéo -> pixels canvas

    for (const c of censors) {
      if (!isActive(c, currentTime)) continue;
      // même calcul que regionToPixels côté serveur
      const w = Math.max(16, Math.min(vw, (c.w / 100) * vw));
      const h = Math.max(16, Math.min(vh, (c.h / 100) * vh));
      const x = Math.max(0, Math.min(vw - w, (c.x / 100) * vw));
      const y = Math.max(0, Math.min(vh - h, (c.y / 100) * vh));
      const dx = x * scale;
      const dy = y * scale;
      const dw = w * scale;
      const dh = h * scale;

      ctx.save();
      ctx.beginPath();
      ctx.rect(dx, dy, dw, dh);
      ctx.clip();

      if (c.mode === 'saturate') {
        // équivalent du filtre hue=s=… de FFmpeg
        ctx.filter = `${baseFilter} ${saturationFilter(c.intensity)}`;
        ctx.drawImage(v, x, y, w, h, dx, dy, dw, dh);
      } else if (c.mode === 'black') {
        ctx.fillStyle = '#000';
        ctx.fillRect(dx, dy, dw, dh);
      } else if (c.mode === 'pixelate') {
        const block = Math.max(8, Math.round(Math.min(w, h) / 10));
        const pw = Math.max(1, Math.round(w / block));
        const ph = Math.max(1, Math.round(h / block));
        const small = (smallRef.current ??= document.createElement('canvas'));
        small.width = pw;
        small.height = ph;
        const sctx = small.getContext('2d')!;
        sctx.imageSmoothingQuality = 'high';
        sctx.filter = baseFilter || 'none';
        sctx.drawImage(v, x, y, w, h, 0, 0, pw, ph);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, 0, 0, pw, ph, dx, dy, dw, dh);
      } else {
        // flou : rayon équivalent au boxblur x3 de FFmpeg
        const radius = Math.max(1, Math.min(40, Math.floor(Math.min(w, h) / 2) - 1));
        const m = radius * 2; // marge pour éviter les bords transparents
        const sx = Math.max(0, x - m);
        const sy = Math.max(0, y - m);
        const sw = Math.min(vw, x + w + m) - sx;
        const sh = Math.min(vh, y + h + m) - sy;
        ctx.filter = `${baseFilter} blur(${radius * scale}px)`;
        ctx.drawImage(v, sx, sy, sw, sh, sx * scale, sy * scale, sw * scale, sh * scale);
      }
      ctx.restore();
    }
  }, [videoRef, video, censors, currentTime, size, baseFilter]);

  return <canvas ref={canvasRef} className="censor-canvas" />;
}

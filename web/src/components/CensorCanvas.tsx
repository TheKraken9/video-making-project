import { useEffect, useRef, useState, type RefObject } from 'react';
import { BLUR_BG, type Rect } from '../frame';
import type { CensorItem } from '../types';
import { saturationFilter } from '../saturation';
import { isActive } from '../utils';

/**
 * Aperçu de l'image finale, avec les mêmes paramètres que le rendu FFmpeg :
 *  - mode « recadrer » : la vidéo s'affiche elle-même, le canvas ne dessine que les zones ;
 *  - mode « fond flouté » : le canvas compose l'image entière (fond flouté + vidéo complète).
 * Les zones (saturation, flou, pixels, noir) sont calculées à partir de l'image composée.
 */
export function CensorCanvas(props: {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** recadrer : zone de la vidéo d'origine visible dans le cadre (pixels) ; null = fond flouté */
  crop: Rect | null;
  /** taille de la vidéo exportée */
  out: { width: number; height: number };
  censors: CensorItem[];
  currentTime: number;
  /** effet appliqué à toute l'image (saturation globale), '' sinon */
  baseFilter: string;
}) {
  const { videoRef, crop, out, censors, currentTime, baseFilter } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLCanvasElement | null>(null);
  const smallRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [loaded, setLoaded] = useState(0);
  const composite = crop === null;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ w: Math.round(width), h: Math.round(height) });
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  // Redessiner quand une nouvelle image est disponible (chargement, déplacement)
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const bump = () => setLoaded((n) => n + 1);
    v.addEventListener('loadeddata', bump);
    v.addEventListener('seeked', bump);
    return () => {
      v.removeEventListener('loadeddata', bump);
      v.removeEventListener('seeked', bump);
    };
  }, [videoRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const v = videoRef.current;
    if (!canvas || !v || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(size.w * dpr);
    const H = Math.round(size.h * dpr);
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);
    if (v.readyState < 2 || !v.videoWidth) return;

    const active = censors.filter((c) => isActive(c, currentTime));
    if (!composite && !active.length) return;

    const vw = v.videoWidth;
    const vh = v.videoHeight;
    const k = W / out.width; // pixels canvas par pixel de la vidéo exportée

    // ---------- Image finale (avant zones) dans un canvas hors écran ----------
    const frame = (frameRef.current ??= document.createElement('canvas'));
    frame.width = W;
    frame.height = H;
    const f = frame.getContext('2d')!;
    f.filter = baseFilter || 'none';
    if (composite) {
      // fond : vidéo agrandie pour couvrir, floutée et assombrie
      const cover = Math.max(W / vw, H / vh);
      f.filter = `${baseFilter} blur(${BLUR_BG.sigma * k}px) brightness(${BLUR_BG.dim})`;
      const bw = vw * cover;
      const bh = vh * cover;
      // marge pour éviter les bords transparents du flou
      const m = BLUR_BG.sigma * k * 2;
      f.drawImage(v, (W - bw) / 2 - m, (H - bh) / 2 - m, bw + 2 * m, bh + 2 * m);
      // premier plan : vidéo entière, centrée
      f.filter = baseFilter || 'none';
      const fit = Math.min(W / vw, H / vh);
      const fw = vw * fit;
      const fh = vh * fit;
      f.drawImage(v, (W - fw) / 2, (H - fh) / 2, fw, fh);
      ctx.drawImage(frame, 0, 0);
    } else {
      f.drawImage(v, crop.x, crop.y, crop.w, crop.h, 0, 0, W, H);
    }

    // ---------- Zones ----------
    for (const c of active) {
      // même calcul que regionToPixels côté serveur, en pixels de la vidéo exportée
      const ow = Math.max(16, Math.min(out.width, (c.w / 100) * out.width));
      const oh = Math.max(16, Math.min(out.height, (c.h / 100) * out.height));
      const ox = Math.max(0, Math.min(out.width - ow, (c.x / 100) * out.width));
      const oy = Math.max(0, Math.min(out.height - oh, (c.y / 100) * out.height));
      const [dx, dy, dw, dh] = [ox * k, oy * k, ow * k, oh * k];

      ctx.save();
      ctx.beginPath();
      ctx.rect(dx, dy, dw, dh);
      ctx.clip();

      if (c.mode === 'saturate') {
        ctx.filter = saturationFilter(c.intensity);
        ctx.drawImage(frame, dx, dy, dw, dh, dx, dy, dw, dh);
      } else if (c.mode === 'black') {
        ctx.fillStyle = '#000';
        ctx.fillRect(dx, dy, dw, dh);
      } else if (c.mode === 'pixelate') {
        const block = Math.max(8, Math.round(Math.min(ow, oh) / 10));
        const pw = Math.max(1, Math.round(ow / block));
        const ph = Math.max(1, Math.round(oh / block));
        const small = (smallRef.current ??= document.createElement('canvas'));
        small.width = pw;
        small.height = ph;
        const sctx = small.getContext('2d')!;
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(frame, dx, dy, dw, dh, 0, 0, pw, ph);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, 0, 0, pw, ph, dx, dy, dw, dh);
      } else {
        // flou : rayon équivalent au boxblur x3 de FFmpeg
        const radius = Math.max(1, Math.min(40, Math.floor(Math.min(ow, oh) / 2) - 1)) * k;
        ctx.filter = `blur(${radius}px)`;
        ctx.drawImage(frame, 0, 0);
      }
      ctx.restore();
    }
  }, [videoRef, crop?.x, crop?.y, crop?.w, crop?.h, composite, out.width, out.height, censors, currentTime, size, baseFilter, loaded]);

  return <canvas ref={canvasRef} className="censor-canvas" />;
}

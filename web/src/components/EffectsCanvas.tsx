import { useEffect, useRef } from 'react';
import { vignetteAlpha } from '../../../shared/filters.js';

/** Vignette (bords assombris) et grain : calques au-dessus de la vidéo, sous les textes. */
export function EffectsCanvas({ vignette, grain, ratio, currentTime }: { vignette: number; grain: number; ratio: number; currentTime: number }) {
  const vigRef = useRef<HTMLCanvasElement>(null);
  const grainRef = useRef<HTMLCanvasElement>(null);

  // Vignette : masque calculé en petite taille avec la même formule que FFmpeg, agrandi en douceur
  useEffect(() => {
    const c = vigRef.current!;
    const h = 96;
    const w = Math.max(8, Math.round(h * ratio));
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        img.data[(y * w + x) * 4 + 3] = Math.round(255 * vignetteAlpha(vignette, (x + 0.5) / w, (y + 0.5) / h));
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [vignette, ratio]);

  // Grain : bruit gris renouvelé à chaque image, mélangé en « incrustation »
  useEffect(() => {
    const c = grainRef.current!;
    if (grain <= 0) return;
    const size = 160;
    c.width = size;
    c.height = Math.round(size / ratio);
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(c.width, c.height);
    const amp = (grain / 40) * 110;
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (Math.random() - 0.5) * 2 * amp;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [grain, ratio, currentTime]);

  return (
    <>
      <canvas ref={vigRef} className="censor-canvas" style={{ display: vignette > 0 ? 'block' : 'none' }} />
      <canvas ref={grainRef} className="censor-canvas grain-canvas" style={{ display: grain > 0 ? 'block' : 'none' }} />
    </>
  );
}

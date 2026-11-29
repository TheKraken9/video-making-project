import { useEffect, useRef, useState } from 'react';
import { drawText } from '../textRender';
import type { TextItem } from '../types';
import { isActive } from '../utils';

/** Calque des textes dans l'aperçu : même dessin que l'image exportée. */
export function TextCanvas(props: { texts: TextItem[]; out: { width: number; height: number }; currentTime: number; selectedId: string | null }) {
  const { texts, out, currentTime, selectedId } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [fontsTick, setFontsTick] = useState(0);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(ref.current!);
    // redessiner quand une police web finit de se charger
    const onFonts = () => setFontsTick((n) => n + 1);
    document.fonts?.addEventListener('loadingdone', onFonts);
    return () => {
      ro.disconnect();
      document.fonts?.removeEventListener('loadingdone', onFonts);
    };
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(canvas.width / out.width, canvas.height / out.height);
    for (const t of texts) {
      const active = isActive(t, currentTime);
      if (!active && t.id !== selectedId) continue;
      // texte sélectionné hors de sa plage de temps : affiché en transparence
      drawText(ctx, active ? t : { ...t, opacity: t.opacity * 0.35 }, out.width, out.height);
    }
  }, [texts, out.width, out.height, currentTime, selectedId, size, fontsTick]);

  return <canvas ref={ref} className="censor-canvas" />;
}

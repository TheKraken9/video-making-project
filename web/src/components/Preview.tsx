import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from 'react';
import type { CensorItem, Media, Project, Selection, TextItem } from '../types';
import { clamp, isActive } from '../utils';
import { CensorCanvas } from './CensorCanvas';
import { saturationFilter } from '../saturation';
import { cropRect, outputSize } from '../frame';
import { colorOps, spatialEffects } from '../../../shared/filters.js';
import { EffectsCanvas } from './EffectsCanvas';
import { SvgFilterDef, SvgFilters } from './SvgFilter';
import { COLOR_SWATCHES, layoutText } from '../textRender';
import { TextCanvas } from './TextCanvas';

export type Tool = 'select' | 'censor';

type Drag =
  | { type: 'move-text'; id: string; px: number; py: number; orig: TextItem }
  | { type: 'resize-text'; id: string; cx: number; cy: number; dist: number; orig: TextItem }
  | { type: 'rotate-text'; id: string; cx: number; cy: number; angle: number; orig: TextItem }
  | { type: 'move-censor' | 'resize-censor'; id: string; px: number; py: number; orig: CensorItem }
  | { type: 'draw'; px: number; py: number; cur: { x: number; y: number } };

interface Props {
  video: Media;
  src: string;
  videoRef: RefObject<HTMLVideoElement | null>;
  project: Project;
  currentTime: number;
  selection: Selection;
  tool: Tool;
  onSelect: (s: Selection) => void;
  onUpdateText: (id: string, patch: Partial<TextItem>) => void;
  onDeleteText: (id: string) => void;
  onDuplicateText: (id: string) => void;
  onUpdateCensor: (id: string, patch: Partial<CensorItem>) => void;
  onDrawCensor: (rect: { x: number; y: number; w: number; h: number }) => void;
}

export function Preview(props: Props) {
  const { video, src, videoRef, project, currentTime, selection, tool } = props;
  const overlayRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // guides d'alignement affichés quand le texte s'aimante au centre
  const [guides, setGuides] = useState({ v: false, h: false });

  const toPct = (e: { clientX: number; clientY: number }) => {
    const r = overlayRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  };

  const begin = (e: RPointerEvent, d: Drag) => {
    e.stopPropagation();
    e.preventDefault();
    overlayRef.current!.setPointerCapture(e.pointerId);
    setDrag(d);
  };

  const onOverlayDown = (e: RPointerEvent) => {
    if (tool === 'censor') {
      const p = toPct(e);
      begin(e, { type: 'draw', px: p.x, py: p.y, cur: p });
    } else {
      props.onSelect(null);
    }
  };

  const onMove = (e: RPointerEvent) => {
    if (!drag) return;
    const p = toPct(e);
    const dx = 'px' in drag ? p.x - drag.px : 0;
    const dy = 'py' in drag ? p.y - drag.py : 0;
    if (drag.type === 'draw') setDrag({ ...drag, cur: { x: clamp(p.x, 0, 100), y: clamp(p.y, 0, 100) } });
    else if (drag.type === 'move-text') {
      // aimantation au centre (comme CapCut)
      let x = clamp(drag.orig.x + dx, 0, 100);
      let y = clamp(drag.orig.y + dy, 0, 100);
      const v = Math.abs(x - 50) < 1.5;
      const h = Math.abs(y - 50) < 1.2;
      if (v) x = 50;
      if (h) y = 50;
      setGuides((g) => (g.v === v && g.h === h ? g : { v, h }));
      props.onUpdateText(drag.id, { x, y });
    } else if (drag.type === 'resize-text') {
      const dist = Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy);
      props.onUpdateText(drag.id, { size: Math.round(clamp((drag.orig.size * dist) / drag.dist, 1, 40) * 10) / 10 });
    } else if (drag.type === 'rotate-text') {
      const angle = (Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx) * 180) / Math.PI;
      let rot = drag.orig.rotation + angle - drag.angle;
      rot = ((((rot + 180) % 360) + 360) % 360) - 180;
      // aimantation sur 0°, ±90°, 180°
      for (const snap of [-180, -90, 0, 90, 180]) if (Math.abs(rot - snap) < 4) rot = snap;
      props.onUpdateText(drag.id, { rotation: Math.round(rot) });
    }
    else if (drag.type === 'move-censor')
      props.onUpdateCensor(drag.id, { x: clamp(drag.orig.x + dx, 0, 100 - drag.orig.w), y: clamp(drag.orig.y + dy, 0, 100 - drag.orig.h) });
    else props.onUpdateCensor(drag.id, { w: clamp(drag.orig.w + dx, 2, 100 - drag.orig.x), h: clamp(drag.orig.h + dy, 2, 100 - drag.orig.y) });
  };

  const onUp = () => {
    if (drag?.type === 'draw') {
      const rect = drawnRect(drag);
      if (rect.w > 1.5 && rect.h > 1.5) props.onDrawCensor(rect);
    }
    setDrag(null);
    setGuides({ v: false, h: false });
  };

  /** Centre d'un texte en coordonnées écran (pour redimensionner / tourner). */
  const centerOf = (t: TextItem) => {
    const r = overlayRef.current!.getBoundingClientRect();
    return { cx: r.left + (t.x / 100) * r.width, cy: r.top + (t.y / 100) * r.height };
  };

  const isSel = (kind: string, id: string) => selection?.kind === kind && selection.id === id;

  const sat = project.saturation;
  // Taille affichée de l'aperçu (pour convertir le flou en pixels écran)
  const previewRef = useRef<HTMLDivElement>(null);
  const [displayH, setDisplayH] = useState(0);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setDisplayH(e.contentRect.height));
    ro.observe(previewRef.current!);
    return () => ro.disconnect();
  }, []);

  // filtre + réglages (SVG, mêmes calculs que FFmpeg), puis saturation : même ordre que le rendu
  const ops = colorOps(project.filter);
  const fx = spatialEffects(project.filter.adjust);
  const blurPx = (fx.blur * displayH) / 1080;
  const hasLook = ops.length > 0 || fx.sharpen > 0 || blurPx > 0;
  const colorFilter = hasLook ? 'url(#vf-main)' : '';
  const baseFilter = [colorFilter, sat.enabled && isActive(sat, currentTime) ? saturationFilter(sat.level) : ''].filter(Boolean).join(' ');
  const selectedText = selection?.kind === 'text' ? project.texts.find((t) => t.id === selection.id) : undefined;

  // Largeur maximale pour que la vidéo tienne dans la hauteur disponible
  const { aspect, posX, posY, fit } = project.edit;
  const blurFit = aspect !== 'original' && fit === 'blur';
  const crop = cropRect(video.width, video.height, aspect, posX, posY);
  const out = outputSize(crop.w, crop.h, aspect);
  const ratio = out.width / out.height || 16 / 9;

  // Textes qui dépassent du cadre (fréquent en vertical) : signalés dans l'aperçu
  const [overflowing, setOverflowing] = useState<string[]>([]);
  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const box = overlay.getBoundingClientRect();
    const ids = [...overlay.querySelectorAll<HTMLElement>('.text-overlay')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.left < box.left - 1 || r.right > box.right + 1;
      })
      .map((el) => el.dataset.id!);
    setOverflowing((cur) => (cur.join() === ids.join() ? cur : ids));
  });

  return (
    <div className="preview-wrap">
      {selectedText && (
        <div className="text-toolbar" role="toolbar" aria-label="Texte sélectionné">
          {COLOR_SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch ${selectedText.color === c ? 'on' : ''}`}
              style={{ background: c }}
              aria-label={`Couleur ${c}`}
              onClick={() => props.onUpdateText(selectedText.id, { color: c })}
            />
          ))}
          <span className="sep" />
          <button type="button" className="small" title="Réduire" onClick={() => props.onUpdateText(selectedText.id, { size: Math.max(1, selectedText.size - 0.5) })}>
            A−
          </button>
          <button type="button" className="small" title="Agrandir" onClick={() => props.onUpdateText(selectedText.id, { size: Math.min(40, selectedText.size + 0.5) })}>
            A+
          </button>
          <button type="button" className={`small ${selectedText.bold ? 'primary' : ''}`} title="Gras" onClick={() => props.onUpdateText(selectedText.id, { bold: !selectedText.bold })}>
            <b>B</b>
          </button>
          <button type="button" className={`small ${selectedText.italic ? 'primary' : ''}`} title="Italique" onClick={() => props.onUpdateText(selectedText.id, { italic: !selectedText.italic })}>
            <i>I</i>
          </button>
          <button type="button" className="small" title="Centrer dans la vidéo" onClick={() => props.onUpdateText(selectedText.id, { x: 50, y: 50 })}>
            ⊕
          </button>
          <button type="button" className="small" title="Remettre droit" onClick={() => props.onUpdateText(selectedText.id, { rotation: 0, skew: 0 })}>
            ⟲
          </button>
          <button type="button" className="small" title="Dupliquer" onClick={() => props.onDuplicateText(selectedText.id)}>
            ⧉
          </button>
          <button type="button" className="small danger" title="Supprimer" onClick={() => props.onDeleteText(selectedText.id)}>
            🗑
          </button>
        </div>
      )}
      {overflowing.length > 0 && (
        <div className="preview-warning">⚠ Un texte dépasse du cadre : réduis sa taille ou ajoute un retour à la ligne.</div>
      )}
      <SvgFilters>
        <SvgFilterDef id="vf-main" ops={ops} sharpen={fx.sharpen} blurPx={blurPx} />
      </SvgFilters>
      <div className="preview-box">
      <div ref={previewRef} className="preview" style={{ aspectRatio: String(ratio), width: `min(100cqw, calc(100cqh * ${ratio}))` }}>
        <video ref={videoRef} src={src} playsInline preload="auto" crossOrigin="anonymous" style={{
            filter: baseFilter || undefined,
            // recadrage : même zone que le crop FFmpeg ; fond flouté : l'image est composée dans le canvas
            objectFit: aspect === 'original' ? 'contain' : 'cover',
            objectPosition: `${posX}% ${posY}%`,
            opacity: blurFit ? 0 : 1,
          }}
        />
        <CensorCanvas videoRef={videoRef} crop={blurFit ? null : crop} out={out} censors={project.censors} currentTime={currentTime} baseFilter={baseFilter} />
        <EffectsCanvas vignette={fx.vignette} grain={fx.grain} ratio={ratio} currentTime={currentTime} />
        <TextCanvas texts={project.texts} out={out} currentTime={currentTime} selectedId={selectedText?.id ?? null} />
        <div
          ref={overlayRef}
          className={`overlay tool-${tool}`}
          onPointerDown={onOverlayDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          {project.censors.map((c) => {
            const active = isActive(c, currentTime);
            const sel = isSel('censor', c.id);
            if (!active && !sel) return null;
            return (
              <div
                key={c.id}
                className={`censor ${active ? '' : 'inactive'} ${sel ? 'selected' : ''}`}
                style={{ left: `${c.x}%`, top: `${c.y}%`, width: `${c.w}%`, height: `${c.h}%` }}
                onPointerDown={(e) => {
                  if (tool !== 'select') return;
                  props.onSelect({ kind: 'censor', id: c.id });
                  const p = toPct(e);
                  begin(e, { type: 'move-censor', id: c.id, px: p.x, py: p.y, orig: c });
                }}
              >
                {sel && (
                  <span
                    className="handle"
                    onPointerDown={(e) => {
                      const p = toPct(e);
                      begin(e, { type: 'resize-censor', id: c.id, px: p.x, py: p.y, orig: c });
                    }}
                  />
                )}
              </div>
            );
          })}

          {project.texts.map((t) => {
            const active = isActive(t, currentTime);
            const sel = isSel('text', t.id);
            if (!active && !sel) return null;
            // zone cliquable : même taille et même transformation que le texte dessiné
            const L = layoutText(t, out.height);
            return (
              <div
                key={t.id}
                data-id={t.id}
                className={`text-overlay ${overflowing.includes(t.id) ? 'overflow' : ''} ${sel ? 'selected' : ''}`}
                style={{
                  left: `${t.x}%`,
                  top: `${t.y}%`,
                  width: `${(L.w / out.width) * 100}%`,
                  height: `${(L.h / out.height) * 100}%`,
                  transform: `translate(-50%, -50%) rotate(${t.rotation}deg) skewX(${t.skew}deg)`,
                }}
                onPointerDown={(e) => {
                  if (tool !== 'select') return;
                  props.onSelect({ kind: 'text', id: t.id });
                  const p = toPct(e);
                  begin(e, { type: 'move-text', id: t.id, px: p.x, py: p.y, orig: t });
                }}
                onDoubleClick={() => props.onSelect({ kind: 'text', id: t.id })}
              >
                {sel && (
                  <>
                    <span
                      className="text-handle rotate"
                      title="Faire pivoter"
                      onPointerDown={(e) => {
                        const { cx, cy } = centerOf(t);
                        begin(e, { type: 'rotate-text', id: t.id, cx, cy, angle: (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI, orig: t });
                      }}
                    >
                      ⟳
                    </span>
                    <span
                      className="text-handle resize"
                      title="Agrandir / réduire"
                      onPointerDown={(e) => {
                        const { cx, cy } = centerOf(t);
                        begin(e, { type: 'resize-text', id: t.id, cx, cy, dist: Math.max(4, Math.hypot(e.clientX - cx, e.clientY - cy)), orig: t });
                      }}
                    >
                      ⤡
                    </span>
                  </>
                )}
              </div>
            );
          })}

          {guides.v && <div className="guide guide-v" />}
          {guides.h && <div className="guide guide-h" />}

          {drag?.type === 'draw' && (() => {
            const r = drawnRect(drag);
            return <div className="draw-rect" style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` }} />;
          })()}
        </div>
      </div>
      </div>
    </div>
  );
}

function drawnRect(d: Extract<Drag, { type: 'draw' }>) {
  const x = clamp(Math.min(d.px, d.cur.x), 0, 100);
  const y = clamp(Math.min(d.py, d.cur.y), 0, 100);
  return { x, y, w: Math.abs(d.cur.x - d.px), h: Math.abs(d.cur.y - d.py) };
}

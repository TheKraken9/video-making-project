import { useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from 'react';
import type { CensorItem, Media, Project, Selection, TextItem } from '../types';
import { clamp, isActive } from '../utils';
import { CensorCanvas } from './CensorCanvas';
import { saturationFilter } from '../saturation';
import { cropRect, outputSize } from '../frame';

export type Tool = 'select' | 'censor';

type Drag =
  | { type: 'move-text'; id: string; px: number; py: number; orig: TextItem }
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
  onUpdateCensor: (id: string, patch: Partial<CensorItem>) => void;
  onDrawCensor: (rect: { x: number; y: number; w: number; h: number }) => void;
}

export function Preview(props: Props) {
  const { video, src, videoRef, project, currentTime, selection, tool } = props;
  const overlayRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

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
    const dx = p.x - drag.px;
    const dy = p.y - drag.py;
    if (drag.type === 'draw') setDrag({ ...drag, cur: { x: clamp(p.x, 0, 100), y: clamp(p.y, 0, 100) } });
    else if (drag.type === 'move-text') props.onUpdateText(drag.id, { x: clamp(drag.orig.x + dx, 0, 100), y: clamp(drag.orig.y + dy, 0, 100) });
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
  };

  const isSel = (kind: string, id: string) => selection?.kind === kind && selection.id === id;

  const sat = project.saturation;
  const baseFilter = sat.enabled && isActive(sat, currentTime) ? saturationFilter(sat.level) : '';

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
      {overflowing.length > 0 && (
        <div className="preview-warning">⚠ Un texte dépasse du cadre : réduis sa taille ou ajoute un retour à la ligne.</div>
      )}
      <div className="preview" style={{ aspectRatio: String(ratio), width: `min(100%, calc(62vh * ${ratio}))` }}>
        <video ref={videoRef} src={src} playsInline preload="auto" crossOrigin="anonymous" style={{
            filter: baseFilter || undefined,
            // recadrage : même zone que le crop FFmpeg ; fond flouté : l'image est composée dans le canvas
            objectFit: aspect === 'original' ? 'contain' : 'cover',
            objectPosition: `${posX}% ${posY}%`,
            opacity: blurFit ? 0 : 1,
          }}
        />
        <CensorCanvas videoRef={videoRef} crop={blurFit ? null : crop} out={out} censors={project.censors} currentTime={currentTime} baseFilter={baseFilter} />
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
            return (
              <div
                key={t.id}
                data-id={t.id}
                className={`text-overlay ${overflowing.includes(t.id) ? 'overflow' : ''} ${t.box ? 'boxed' : ''} ${t.outline ? 'outlined' : ''} ${active ? '' : 'inactive'} ${sel ? 'selected' : ''}`}
                style={{ left: `${t.x}%`, top: `${t.y}%`, fontSize: `${t.size}cqh`, color: t.color }}
                onPointerDown={(e) => {
                  if (tool !== 'select') return;
                  props.onSelect({ kind: 'text', id: t.id });
                  const p = toPct(e);
                  begin(e, { type: 'move-text', id: t.id, px: p.x, py: p.y, orig: t });
                }}
              >
                {t.text || ' '}
              </div>
            );
          })}

          {drag?.type === 'draw' && (() => {
            const r = drawnRect(drag);
            return <div className="draw-rect" style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` }} />;
          })()}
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

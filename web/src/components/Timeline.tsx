import { useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Media, Project, Selection } from '../types';
import { clamp, formatTime } from '../utils';
import { outRanges, segmentIndexAt, toSrc } from '../segments';

type ItemKind = 'text' | 'censor' | 'bleep';
type ClipKind = ItemKind | 'music' | 'segment';
type Mode = 'move' | 'start' | 'end';

interface Clip {
  kind: ClipKind;
  id: string;
  start: number;
  end: number;
  title: string;
  /** bornes possibles pendant le glisser */
  min: number;
  max: number;
  canMove: boolean;
}

interface Drag {
  clip: Clip;
  mode: Mode;
  x0: number;
  /** secondes par pixel, figées au début du glisser */
  spp: number;
  moved: boolean;
}

interface Props {
  project: Project;
  video: Media;
  music: Media | null;
  duration: number;
  currentTime: number;
  playing: boolean;
  selection: Selection;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
  onSelect: (s: Selection) => void;
  onUpdateItem: (kind: ItemKind, id: string, range: { start: number; end: number }) => void;
  onUpdateMusic: (patch: { delay?: number; until?: number | null }) => void;
  /** morceau de vidéo rogné : décalages (en secondes de la vidéo finale) de son début et de sa fin */
  onTrimSegment: (id: string, deltaStart: number, deltaEnd: number) => void;
  onSplit: () => void;
  onDeleteSegment: (id: string) => void;
  onOpenTab: (tab: 'edit' | 'audio') => void;
}

const MIN_LEN = 0.1;
const SNAP_PX = 7;

/** Répartit des éléments qui se chevauchent sur plusieurs lignes. */
function lanes<T extends { start: number; end: number }>(items: T[]): { item: T; lane: number }[] {
  const ends: number[] = [];
  return [...items]
    .sort((a, b) => a.start - b.start)
    .map((item) => {
      let lane = ends.findIndex((e) => e <= item.start + 1e-6);
      if (lane === -1) lane = ends.length;
      ends[lane] = item.end;
      return { item, lane };
    });
}

export function Timeline(props: Props) {
  const { project, video, music, duration: D, currentTime, playing, selection } = props;
  const areaRef = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  // coupe de la vidéo en cours : appliquée au relâchement (l'échelle de la timeline en dépend)
  const [videoGhost, setVideoGhost] = useState<{ id: string; start: number; end: number } | null>(null);
  const [snapAt, setSnapAt] = useState<number | null>(null);

  const timeAt = (clientX: number) => {
    const r = areaRef.current!.getBoundingClientRect();
    return clamp(((clientX - r.left) / r.width) * D, 0, D);
  };
  const pct = (t: number) => `${(t / D) * 100}%`;

  // ---------- Pistes ----------
  const { edit } = project;
  // Morceaux de la vidéo ; chacun peut être rallongé jusqu'au morceau voisin (ou aux bords de la vidéo d'origine)
  const ranges = outRanges(edit);
  const videoClips: Clip[] = ranges.map((rg, i) => {
    const prevEnd = i > 0 ? edit.segments[i - 1].end : 0;
    const nextStart = i < ranges.length - 1 ? edit.segments[i + 1].start : video.duration;
    return {
      kind: 'segment',
      id: rg.id,
      start: rg.start,
      end: rg.end,
      title: `🎞 ${ranges.length > 1 ? `Morceau ${i + 1}` : video.name}${edit.speed !== 1 ? ` · ×${edit.speed}` : ''}`,
      min: rg.start - (rg.seg.start - prevEnd) / edit.speed,
      max: rg.end + (nextStart - rg.seg.end) / edit.speed,
      canMove: false,
    };
  });
  const canSplit = segmentIndexAt(edit, toSrc(edit, currentTime)) >= 0;
  const selectedSegment = selection?.kind === 'segment' ? selection.id : null;

  let musicClip: Clip | null = null;
  if (music) {
    const m = project.music;
    const segLen = ((m.end ?? music.duration) - m.offset) / m.speed;
    const natural = m.loop ? D : Math.min(D, m.delay + segLen);
    musicClip = {
      kind: 'music',
      id: 'music',
      start: m.delay,
      end: Math.min(m.until ?? natural, natural),
      title: `♪ ${music.name}`,
      min: 0,
      max: D,
      canMove: true,
    };
  }

  const itemClips = (kind: ItemKind, list: { id: string; start: number; end: number }[], title: (i: number, it: never) => string) =>
    list.map((it, i) => ({ kind, id: it.id, start: it.start, end: it.end, title: title(i, it as never), min: 0, max: D, canMove: true }) as Clip);

  const texts = itemClips('text', project.texts, (_i, t: { text: string }) => t.text.replace(/\n/g, ' ') || 'Texte');
  const censors = itemClips('censor', project.censors, (i) => `Zone ${i + 1}`);
  const bleeps = itemClips('bleep', project.bleeps, (i) => `${project.bleeps[i].mode === 'beep' ? 'Bip' : 'Silence'} ${i + 1}`);

  const tracks: { key: string; label: string; clips: { item: Clip; lane: number }[] }[] = [
    { key: 'video', label: 'Vidéo', clips: videoClips.map((item) => ({ item, lane: 0 })) },
    { key: 'text', label: 'Textes', clips: lanes(texts) },
    ...(musicClip ? [{ key: 'music', label: 'Musique', clips: [{ item: musicClip, lane: 0 }] }] : []),
    { key: 'censor', label: 'Censure', clips: lanes(censors) },
    { key: 'bleep', label: 'Bips', clips: lanes(bleeps) },
  ];

  // ---------- Glisser ----------
  const snapTargets = (except: Clip) => {
    const t = [0, D, currentTime];
    for (const c of [...texts, ...censors, ...bleeps, ...(musicClip ? [musicClip] : [])]) {
      if (c.kind === except.kind && c.id === except.id) continue;
      t.push(c.start, c.end);
    }
    return t;
  };

  const snap = (value: number, targets: number[], spp: number) => {
    let best: number | null = null;
    for (const t of targets) if (Math.abs(t - value) <= SNAP_PX * spp && (best === null || Math.abs(t - value) < Math.abs(best - value))) best = t;
    return best;
  };

  const beginDrag = (e: RPointerEvent, clip: Clip, mode: Mode) => {
    e.stopPropagation();
    e.preventDefault();
    areaRef.current!.setPointerCapture(e.pointerId);
    const r = areaRef.current!.getBoundingClientRect();
    setDrag({ clip, mode, x0: e.clientX, spp: D / r.width, moved: false });
    if (clip.kind !== 'music') props.onSelect({ kind: clip.kind, id: clip.id });
  };

  const onMove = (e: RPointerEvent) => {
    if (scrubbing.current) return props.onSeek(timeAt(e.clientX));
    if (!drag) return;
    const { clip, mode, spp } = drag;
    const dt = (e.clientX - drag.x0) * spp;
    if (!drag.moved && Math.abs(e.clientX - drag.x0) > 2) setDrag({ ...drag, moved: true });
    const targets = clip.kind === 'segment' ? [currentTime] : snapTargets(clip);
    let start = clip.start;
    let end = clip.end;
    let snapped: number | null = null;

    if (mode === 'move') {
      const len = clip.end - clip.start;
      start = clamp(clip.start + dt, clip.min, clip.max - len);
      const sStart = snap(start, targets, spp);
      const sEnd = snap(start + len, targets, spp);
      if (sStart !== null && (sEnd === null || Math.abs(sStart - start) <= Math.abs(sEnd - start - len))) {
        start = sStart;
        snapped = sStart;
      } else if (sEnd !== null) {
        start = sEnd - len;
        snapped = sEnd;
      }
      start = clamp(start, clip.min, clip.max - len);
      end = start + len;
    } else if (mode === 'start') {
      start = clamp(clip.start + dt, clip.min, clip.end - MIN_LEN);
      const s = snap(start, targets, spp);
      if (s !== null && s < clip.end - MIN_LEN) start = snapped = s;
    } else {
      end = clamp(clip.end + dt, clip.start + MIN_LEN, clip.max);
      const s = snap(end, targets, spp);
      if (s !== null && s > clip.start + MIN_LEN) end = snapped = s;
    }
    setSnapAt(snapped);

    if (clip.kind === 'segment') setVideoGhost({ id: clip.id, start, end });
    else if (clip.kind === 'music') props.onUpdateMusic(mode === 'start' ? { delay: start } : mode === 'end' ? { until: end } : { delay: start, until: project.music.until == null ? null : end });
    else props.onUpdateItem(clip.kind, clip.id, { start, end });
  };

  const onUp = () => {
    scrubbing.current = false;
    if (drag?.clip.kind === 'segment' && videoGhost) props.onTrimSegment(drag.clip.id, videoGhost.start - drag.clip.start, videoGhost.end - drag.clip.end);
    setDrag(null);
    setVideoGhost(null);
    setSnapAt(null);
  };

  const isSelected = (c: Clip) => selection?.kind === c.kind && selection.id === c.id;

  return (
    <div className="timeline">
      <div className="transport">
        <button type="button" className="play" onClick={props.onTogglePlay} aria-label={playing ? 'Pause' : 'Lecture'}>
          {playing ? '❚❚' : '▶'}
        </button>
        <span className="clock">
          {formatTime(currentTime)} <span className="muted">/ {formatTime(D)}</span>
        </span>
        <button type="button" className="small" disabled={!canSplit} onClick={props.onSplit} title="Couper la vidéo à la tête de lecture (S)">
          ✂ Couper
        </button>
        <button
          type="button"
          className="small danger"
          disabled={!selectedSegment || edit.segments.length < 2}
          onClick={() => selectedSegment && props.onDeleteSegment(selectedSegment)}
          title="Supprimer le morceau sélectionné (Suppr)"
        >
          🗑 Morceau
        </button>
        <span className="muted hint">Glisse un bloc pour le déplacer, ses bords pour le rallonger · S : couper · Espace : lecture</span>
      </div>

      <div className="tracks-scroll">
        <div className="tracks">
          <div className="track-labels">
            <div className="ruler-label" />
            {tracks.map((t) => {
              const n = Math.max(1, ...t.clips.map((c) => c.lane + 1));
              return (
                <div key={t.key} className="track-label" style={{ height: n * 28 + 4 }}>
                  {t.label}
                </div>
              );
            })}
          </div>
          <div
            ref={areaRef}
            className="track-area"
            onPointerDown={(e) => {
              scrubbing.current = true;
              areaRef.current!.setPointerCapture(e.pointerId);
              props.onSeek(timeAt(e.clientX));
            }}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            <div className="ruler">
              {Array.from({ length: 11 }, (_, i) => (
                <span key={i} style={{ left: `${i * 10}%` }}>
                  {D < 20 ? `${((D * i) / 10).toFixed(1)} s` : formatTime((D * i) / 10).replace(/\.\d$/, '')}
                </span>
              ))}
            </div>
            {tracks.map((t) => {
              const n = Math.max(1, ...t.clips.map((c) => c.lane + 1));
              return (
                <div key={t.key} className={`track track-${t.key}`} style={{ height: n * 28 + 4 }}>
                  {t.clips.map(({ item: c, lane }) => {
                    const ghost = c.kind === 'segment' && videoGhost?.id === c.id ? videoGhost : null;
                    const s = ghost ? ghost.start : c.start;
                    const en = ghost ? ghost.end : c.end;
                    const left = clamp(s, 0, D);
                    return (
                      <div
                        key={c.id}
                        className={`clip ${isSelected(c) ? 'selected' : ''} ${drag?.clip.id === c.id ? 'dragging' : ''}`}
                        style={{ left: pct(left), width: pct(clamp(en, 0, D) - left), top: lane * 28 + 3 }}
                        title={`${c.title} (${formatTime(c.start)} → ${formatTime(c.end)})`}
                        onPointerDown={(e) => (c.canMove ? beginDrag(e, c, 'move') : c.kind === 'segment' && props.onSelect({ kind: 'segment', id: c.id }))}
                        onDoubleClick={() => (c.kind === 'segment' ? props.onOpenTab('edit') : c.kind === 'music' ? props.onOpenTab('audio') : props.onSeek(c.start))}
                      >
                        <span className="clip-handle left" onPointerDown={(e) => beginDrag(e, c, 'start')} />
                        <span className="clip-title">{c.title}</span>
                        <span className="clip-handle right" onPointerDown={(e) => beginDrag(e, c, 'end')} />
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {snapAt !== null && <div className="snap-line" style={{ left: pct(snapAt) }} />}
            <div className="playhead" style={{ left: pct(currentTime) }} />
          </div>
        </div>
      </div>
    </div>
  );
}

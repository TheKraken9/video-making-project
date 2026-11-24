import { useRef, type PointerEvent as RPointerEvent } from 'react';
import type { Project, Selection } from '../types';
import { clamp, formatTime } from '../utils';

interface Props {
  project: Project;
  duration: number;
  currentTime: number;
  playing: boolean;
  selection: Selection;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
  onSelect: (s: Selection) => void;
}

export function Timeline({ project, duration, currentTime, playing, selection, onSeek, onTogglePlay, onSelect }: Props) {
  const areaRef = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);

  const timeAt = (e: { clientX: number }) => {
    const r = areaRef.current!.getBoundingClientRect();
    return clamp(((e.clientX - r.left) / r.width) * duration, 0, duration);
  };

  const onDown = (e: RPointerEvent) => {
    scrubbing.current = true;
    areaRef.current!.setPointerCapture(e.pointerId);
    onSeek(timeAt(e));
  };

  const pct = (t: number) => `${(t / duration) * 100}%`;
  const tracks = [
    { kind: 'text' as const, label: 'Textes', items: project.texts.map((t) => ({ id: t.id, start: t.start, end: t.end, title: t.text })) },
    {
      kind: 'censor' as const,
      label: 'Censure',
      items: project.censors.map((c, i) => ({ id: c.id, start: c.start, end: c.end, title: `Zone ${i + 1}` })),
    },
    {
      kind: 'bleep' as const,
      label: 'Bips',
      items: project.bleeps.map((b, i) => ({ id: b.id, start: b.start, end: b.end, title: `${b.mode === 'beep' ? 'Bip' : 'Muet'} ${i + 1}` })),
    },
  ];

  return (
    <div className="timeline">
      <div className="transport">
        <button type="button" className="play" onClick={onTogglePlay} aria-label={playing ? 'Pause' : 'Lecture'}>
          {playing ? '❚❚' : '▶'}
        </button>
        <span className="clock">
          {formatTime(currentTime)} <span className="muted">/ {formatTime(duration)}</span>
        </span>
        <span className="muted hint">Espace : lecture · ← → : ±1 s</span>
      </div>

      <div className="tracks">
        <div className="track-labels">
          <div className="ruler-label" />
          {tracks.map((t) => (
            <div key={t.kind} className="track-label">
              {t.label}
            </div>
          ))}
        </div>
        <div
          ref={areaRef}
          className="track-area"
          onPointerDown={onDown}
          onPointerMove={(e) => scrubbing.current && onSeek(timeAt(e))}
          onPointerUp={() => (scrubbing.current = false)}
        >
          <div className="ruler">
            {Array.from({ length: 11 }, (_, i) => (
              <span key={i} style={{ left: `${i * 10}%` }}>
                {duration < 20 ? `${((duration * i) / 10).toFixed(1)} s` : formatTime((duration * i) / 10).replace(/\.\d$/, '')}
              </span>
            ))}
          </div>
          {tracks.map((t) => (
            <div key={t.kind} className={`track track-${t.kind}`}>
              {t.items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  className={`clip ${selection?.kind === t.kind && selection.id === it.id ? 'selected' : ''}`}
                  style={{ left: pct(it.start), width: pct(it.end - it.start) }}
                  title={`${it.title} (${formatTime(it.start)} → ${formatTime(it.end)})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelect({ kind: t.kind, id: it.id });
                    onSeek(it.start);
                  }}
                >
                  {it.title}
                </button>
              ))}
            </div>
          ))}
          <div className="playhead" style={{ left: pct(currentTime) }} />
        </div>
      </div>
    </div>
  );
}

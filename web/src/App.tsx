import { useCallback, useEffect, useRef, useState } from 'react';
import { mediaUrl, uploadMedia } from './api';
import { ExportPanel } from './components/ExportPanel';
import { ThemeToggle } from './components/ThemeToggle';
import { FiltersPanel } from './components/FiltersPanel';
import { cropRect, outputSize } from './frame';
import { emptyAdjust } from '../../shared/filters.js';
import { outDuration, playbackTarget, segmentId, segmentIndexAt, toOut as segToOut, toSrc as segToSrc } from './segments';
import { AudioPanel, CensorPanel, EditPanel, TextPanel } from './components/Panels';
import { Preview, type Tool } from './components/Preview';
import { Timeline } from './components/Timeline';
import type { BleepItem, CensorItem, EditSettings, Media, Project, Selection, TextItem } from './types';
import { clamp, uid } from './utils';
import { usePreviewAudio } from './usePreviewAudio';

const emptyProject = (duration = 0): Project => ({
  edit: { segments: [{ id: segmentId(), start: 0, end: duration }], speed: 1, aspect: 'original', fit: 'crop', posX: 50, posY: 50 },
  filter: { preset: 'none', intensity: 1, adjust: emptyAdjust() },
  texts: [],
  censors: [],
  bleeps: [],
  music: { volume: 0.6, offset: 0, end: null, speed: 1, loop: true, fadeOut: 2, delay: 0, until: null },
  originalVolume: 1,
  beepVolume: 0.3,
  saturation: { enabled: false, level: 7, start: 0, end: duration },
});

type Tab = 'edit' | 'text' | 'filters' | 'censor' | 'audio' | 'export';
const TABS: { id: Tab; label: string }[] = [
  { id: 'edit', label: 'Montage' },
  { id: 'text', label: 'Textes' },
  { id: 'filters', label: 'Filtres' },
  { id: 'censor', label: 'Censure' },
  { id: 'audio', label: 'Musique' },
  { id: 'export', label: 'Exporter' },
];

export function App() {
  const [video, setVideo] = useState<Media | null>(null);
  const [music, setMusic] = useState<Media | null>(null);
  const [project, setProject] = useState<Project>(emptyProject);
  const [selection, setSelection] = useState<Selection>(null);
  const [tab, setTab] = useState<Tab>('text');
  const [tool, setTool] = useState<Tool>('select');
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Durée de la vidéo finale (après coupe et vitesse) : c'est l'échelle de la timeline
  const { speed } = project.edit;
  const duration = video ? outDuration(project.edit) : 0;
  const editRef = useRef(project.edit);
  editRef.current = project.edit;
  const toOut = (src: number) => segToOut(editRef.current, src);
  const toSrc = (out: number) => segToSrc(editRef.current, out);

  usePreviewAudio(videoRef, music ? mediaUrl(music.id) : null, project, currentTime, duration, video?.id ?? null);

  // Position de lecture fluide pendant la lecture
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const outNow = () => clamp(toOut(v.currentTime), 0, outDuration(editRef.current));
    const tick = () => {
      // parties supprimées sautées ; arrêt à la fin du dernier morceau
      const target = playbackTarget(editRef.current, v.currentTime);
      if (target === null) {
        const segs = editRef.current.segments;
        v.pause();
        v.currentTime = segs[segs.length - 1].end;
      } else if (target !== v.currentTime) {
        v.currentTime = target;
      }
      setCurrentTime(outNow());
      if (!v.paused) raf = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      const e = editRef.current;
      const segs = e.segments;
      if (v.currentTime >= segs[segs.length - 1].end - 0.05 || v.currentTime < segs[0].start) v.currentTime = segs[0].start;
      v.playbackRate = e.speed;
      setPlaying(true);
      tick();
    };
    const onPause = () => {
      setPlaying(false);
      setCurrentTime(outNow());
    };
    const onSeek = () => setCurrentTime(outNow());
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('seeked', onSeek);
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('seeked', onSeek);
    };
  }, [video]);

  const seek = useCallback(
    (t: number) => {
      const v = videoRef.current;
      if (!v) return;
      const out = clamp(t, 0, duration);
      v.currentTime = toSrc(out);
      setCurrentTime(out);
    },
    [duration],
  );

  // Vitesse de lecture de l'aperçu
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, video]);

  /**
   * Modifier le montage (morceaux, vitesse…). Chaque élément est recalé sur le même instant
   * du contenu : un texte reste sur la même image, même si on coupe ou supprime avant lui.
   */
  const setEdit = (change: Partial<EditSettings>) => {
    setProject((cur) => {
      const next = { ...cur.edit, ...change };
      const oldD = outDuration(cur.edit);
      const D = outDuration(next);
      const remap = (t: number) => clamp(segToOut(next, segToSrc(cur.edit, t)), 0, D);
      const fit = <T extends { start: number; end: number }>(it: T): T => {
        const end = it.end >= oldD - 0.01 ? D : remap(it.end); // « jusqu'à la fin » suit la nouvelle fin
        const start = remap(it.start);
        return { ...it, start: Math.min(start, Math.max(0, end - 0.1)), end: Math.max(end, Math.min(D, start + 0.1)) };
      };
      const m = cur.music;
      const delay = Math.min(remap(m.delay), Math.max(0, D - 0.1));
      const until = m.until == null || m.until >= oldD - 0.01 ? null : Math.max(remap(m.until), delay + 0.1);
      return {
        ...cur,
        edit: next,
        texts: cur.texts.map(fit),
        censors: cur.censors.map(fit),
        bleeps: cur.bleeps.map(fit),
        saturation: fit(cur.saturation),
        music: { ...m, delay, until: until != null && until >= D - 0.01 ? null : until },
      };
    });
    const v = videoRef.current;
    if (v && change.segments) {
      const t = playbackTarget({ ...project.edit, ...change }, v.currentTime);
      v.currentTime = t ?? change.segments[change.segments.length - 1].end;
    }
  };

  /** ✂ Coupe la vidéo à la tête de lecture : le morceau courant devient deux morceaux. */
  const splitAtPlayhead = () => {
    const src = toSrc(currentTime);
    const i = segmentIndexAt(project.edit, src);
    if (i < 0) return;
    const seg = project.edit.segments[i];
    const segments = [...project.edit.segments];
    segments.splice(i, 1, { ...seg, end: src }, { id: segmentId(), start: src, end: seg.end });
    setEdit({ segments });
  };

  /** Supprime un morceau : la suite se recolle (les éléments suivent le contenu). */
  const deleteSegment = (id: string) => {
    if (project.edit.segments.length < 2) return;
    setEdit({ segments: project.edit.segments.filter((s) => s.id !== id) });
    setSelection(null);
  };

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play();
    else v.pause();
  }, []);

  // Raccourcis clavier
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 's' || e.key === 'S') {
        splitAtPlayhead();
      } else if (e.key === 'ArrowLeft') seek(currentTime - (e.shiftKey ? 0.1 : 1));
      else if (e.key === 'ArrowRight') seek(currentTime + (e.shiftKey ? 0.1 : 1));
      else if (e.key === 'Escape') {
        setTool('select');
        setSelection(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selection) removeItem(selection);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // --------- Modifications du projet
  const patch = (p: Partial<Project>) => setProject((cur) => ({ ...cur, ...p }));
  const updateList = <K extends 'texts' | 'censors' | 'bleeps'>(key: K, id: string, change: Partial<Project[K][number]>) =>
    setProject((cur) => ({ ...cur, [key]: cur[key].map((it) => (it.id === id ? { ...it, ...change } : it)) }));
  const listKey = { text: 'texts', censor: 'censors', bleep: 'bleeps' } as const;
  function removeItem(s: NonNullable<Selection>) {
    if (s.kind === 'segment') return deleteSegment(s.id);
    const key = listKey[s.kind];
    setProject((cur) => ({ ...cur, [key]: (cur[key] as { id: string }[]).filter((it) => it.id !== s.id) }));
    setSelection(null);
  }

  const defaultRange = (len: number) => {
    const start = Math.min(currentTime, Math.max(0, duration - 0.5));
    return { start, end: Math.min(duration, start + len) };
  };

  const addText = (text = 'Mon texte') => {
    // taille par défaut plus petite sur une image étroite (vertical)
    const size = project.edit.aspect === 'original' && video!.width >= video!.height ? 7 : 4;
    const item: TextItem = {
      id: uid(),
      text,
      x: 50,
      y: 80,
      size,
      font: 'classic',
      bold: true,
      italic: false,
      align: 'center',
      outline: false,
      outlineColor: '#000000',
      background: 'none',
      backgroundColor: '#000000',
      backgroundOpacity: 0.6,
      shadow: false,
      rotation: 0,
      skew: 0,
      opacity: 1,
      color: '#ffffff',
      ...defaultRange(Math.max(3, duration)),
    };
    patch({ texts: [...project.texts, item] });
    setSelection({ kind: 'text', id: item.id });
  };

  const duplicateText = (id: string) => {
    const src = project.texts.find((t) => t.id === id);
    if (!src) return;
    const item = { ...src, id: uid(), x: Math.min(95, src.x + 4), y: Math.min(95, src.y + 4) };
    patch({ texts: [...project.texts, item] });
    setSelection({ kind: 'text', id: item.id });
  };

  // Taille de la vidéo finale (recadrage compris) : échelle des textes
  const frame = video ? outputSize(cropRect(video.width, video.height, project.edit.aspect).w, cropRect(video.width, video.height, project.edit.aspect).h, project.edit.aspect) : { width: 1, height: 1 };

  const addCensor = (rect: { x: number; y: number; w: number; h: number }) => {
    const item: CensorItem = { id: uid(), ...rect, mode: 'saturate', intensity: 7, ...defaultRange(5) };
    patch({ censors: [...project.censors, item] });
    setSelection({ kind: 'censor', id: item.id });
    setTool('select');
  };

  const addFullCensor = () => {
    const item: CensorItem = { id: uid(), x: 0, y: 0, w: 100, h: 100, mode: 'saturate', intensity: 7, start: 0, end: duration };
    patch({ censors: [...project.censors, item] });
    setSelection({ kind: 'censor', id: item.id });
    setTool('select');
  };

  const addBleep = () => {
    const item: BleepItem = { id: uid(), mode: 'beep', ...defaultRange(1) };
    patch({ bleeps: [...project.bleeps, item] });
    setSelection({ kind: 'bleep', id: item.id });
  };

  const select = (s: Selection) => {
    setSelection(s);
    if (s) setTab(s.kind === 'text' ? 'text' : s.kind === 'segment' ? 'edit' : 'censor');
  };

  if (!video) return <Welcome onVideo={(m) => (setVideo(m), setProject(emptyProject(m.duration)), setMusic(null))} />;

  const common = { project, duration, now: currentTime, selection, onSelect: select };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">🎬 Monteur Vidéo</div>
        <div className="file-info">
          <span>{video.name}</span>
          <span className="muted">
            {video.width}×{video.height}
          </span>
          <ThemeToggle />
          <button
            type="button"
            className="ghost small"
            onClick={() => confirm('Abandonner ce montage et changer de vidéo ?') && setVideo(null)}
          >
            Changer de vidéo
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="stage">
          <Preview
            video={video}
            src={mediaUrl(video.id)}
            videoRef={videoRef}
            project={project}
            currentTime={currentTime}
            selection={selection}
            tool={tool}
            onSelect={select}
            onUpdateText={(id, p) => updateList('texts', id, p)}
            onUpdateCensor={(id, p) => updateList('censors', id, p)}
            onDrawCensor={addCensor}
            onDeleteText={(id) => removeItem({ kind: 'text', id })}
            onDuplicateText={duplicateText}
          />
          <Timeline
            project={project}
            duration={duration}
            currentTime={currentTime}
            playing={playing}
            selection={selection}
            onSeek={seek}
            onTogglePlay={togglePlay}
            onSelect={select}
            video={video}
            music={music}
            onUpdateItem={(kind, id, range) => updateList(listKey[kind], id, range)}
            onUpdateMusic={(p) => patch({ music: { ...project.music, ...p } })}
            onTrimSegment={(id, dStart, dEnd) => {
              // décalages en secondes de la vidéo finale -> secondes de la vidéo d'origine
              const segs = project.edit.segments;
              const i = segs.findIndex((x) => x.id === id);
              if (i < 0) return;
              const prevEnd = i > 0 ? segs[i - 1].end : 0;
              const nextStart = i < segs.length - 1 ? segs[i + 1].start : video.duration;
              const start = clamp(segs[i].start + dStart * speed, prevEnd, segs[i].end - 0.1);
              const end = clamp(segs[i].end + dEnd * speed, start + 0.1, nextStart);
              setEdit({ segments: segs.map((x, k) => (k === i ? { ...x, start, end } : x)) });
            }}
            onSplit={splitAtPlayhead}
            onDeleteSegment={deleteSegment}
            onOpenTab={setTab}
          />
        </section>

        <aside className="sidebar">
          <nav className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          {tab === 'edit' && (
            <EditPanel
              video={video}
              edit={project.edit}
              sourceDuration={video.duration}
              sourceNow={toSrc(currentTime)}
              duration={duration}
              onChange={setEdit}
            />
          )}
          {tab === 'text' && (
            <TextPanel
              frame={frame}
              {...common}
              onAdd={addText}
              onUpdate={(id, p) => updateList('texts', id, p)}
              onDelete={(id) => removeItem({ kind: 'text', id })}
            />
          )}
          {tab === 'censor' && (
            <CensorPanel
              {...common}
              tool={tool}
              onTool={setTool}
              onUpdateCensor={(id, p) => updateList('censors', id, p)}
              onDeleteCensor={(id) => removeItem({ kind: 'censor', id })}
              onFullCensor={addFullCensor}
              onAddBleep={addBleep}
              onUpdateBleep={(id, p) => updateList('bleeps', id, p)}
              onDeleteBleep={(id) => removeItem({ kind: 'bleep', id })}
              onBeepVolume={(v) => patch({ beepVolume: v })}
              onSaturation={(s) => patch({ saturation: { ...project.saturation, ...s } })}
            />
          )}
          {tab === 'filters' && (
            <FiltersPanel
              videoRef={videoRef}
              filter={project.filter}
              currentTime={currentTime}
              onChange={(f) => patch({ filter: { ...project.filter, ...f } })}
            />
          )}
          {tab === 'audio' && <AudioPanel project={project} video={video} music={music} onMusic={setMusic} onChange={patch} />}
          {tab === 'export' && <ExportPanel video={video} music={music} project={project} />}
        </aside>
      </main>
    </div>
  );
}

function Welcome({ onVideo }: { onVideo: (m: Media) => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setProgress(0);
    try {
      const m = await uploadMedia(file, setProgress);
      if (m.kind !== 'video') throw new Error("Ce fichier n'est pas une vidéo.");
      onVideo(m);
    } catch (e) {
      setError((e as Error).message);
      setProgress(null);
    }
  };

  return (
    <div className="welcome">
      <ThemeToggle className="welcome-theme" />
      <h1>🎬 Monteur Vidéo</h1>
      <p className="muted">Ajoute une musique, des textes, floute ce qui doit l'être, et exporte une vidéo avec une nouvelle empreinte.</p>
      <div
        className={`dropzone ${over ? 'over' : ''}`}
        onClick={() => progress === null && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          pick(e.dataTransfer.files[0]);
        }}
      >
        <input ref={inputRef} type="file" accept="video/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
        {progress === null ? (
          <>
            <div className="drop-icon">⬆</div>
            <strong>Glisse une vidéo ici</strong>
            <span className="muted">ou clique pour choisir un fichier (MP4, MOV, WEBM… 2 Go max)</span>
          </>
        ) : (
          <>
            <strong>{progress < 1 ? `Envoi… ${Math.round(progress * 100)} %` : 'Analyse de la vidéo…'}</strong>
            <div className="progress">
              <div style={{ width: `${progress * 100}%` }} />
            </div>
          </>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

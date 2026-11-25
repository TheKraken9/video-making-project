import { useCallback, useEffect, useRef, useState } from 'react';
import { mediaUrl, uploadMedia } from './api';
import { ExportPanel } from './components/ExportPanel';
import { FiltersPanel } from './components/FiltersPanel';
import { cropRect, outputSize } from './frame';
import { emptyAdjust } from '../../shared/filters.js';
import { AudioPanel, CensorPanel, EditPanel, TextPanel } from './components/Panels';
import { Preview, type Tool } from './components/Preview';
import { Timeline } from './components/Timeline';
import type { BleepItem, CensorItem, EditSettings, Media, Project, Selection, TextItem } from './types';
import { clamp, uid } from './utils';
import { usePreviewAudio } from './usePreviewAudio';

const emptyProject = (duration = 0): Project => ({
  edit: { trimStart: 0, trimEnd: duration, speed: 1, aspect: 'original', fit: 'crop', posX: 50, posY: 50 },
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
  const { trimStart, trimEnd, speed } = project.edit;
  const duration = video ? (trimEnd - trimStart) / speed : 0;
  const editRef = useRef(project.edit);
  editRef.current = project.edit;
  const toOut = (src: number) => (src - editRef.current.trimStart) / editRef.current.speed;
  const toSrc = (out: number) => editRef.current.trimStart + out * editRef.current.speed;

  usePreviewAudio(videoRef, music ? mediaUrl(music.id) : null, project, currentTime, duration, video?.id ?? null);

  // Position de lecture fluide pendant la lecture
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const outNow = () => {
      const e = editRef.current;
      return clamp(toOut(v.currentTime), 0, (e.trimEnd - e.trimStart) / e.speed);
    };
    const tick = () => {
      // arrêt à la fin de la partie conservée
      if (v.currentTime >= editRef.current.trimEnd) {
        v.pause();
        v.currentTime = editRef.current.trimEnd;
      }
      setCurrentTime(outNow());
      if (!v.paused) raf = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      const e = editRef.current;
      if (v.currentTime >= e.trimEnd - 0.05 || v.currentTime < e.trimStart) v.currentTime = e.trimStart;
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

  // Modifier la coupe / la vitesse : les éléments sont recalés sur la nouvelle durée
  /** shift : décalage (s) appliqué aux éléments, pour qu'ils restent calés sur le contenu quand on coupe le début */
  const setEdit = (change: Partial<EditSettings>, shift = 0) => {
    setProject((cur) => {
      const next = { ...cur.edit, ...change };
      const oldD = (cur.edit.trimEnd - cur.edit.trimStart) / cur.edit.speed;
      const D = (next.trimEnd - next.trimStart) / next.speed;
      const fit = <T extends { start: number; end: number }>(it: T): T => {
        const s0 = Math.max(0, it.start + shift);
        const e0 = it.end >= oldD - 0.01 ? D : it.end + shift; // « jusqu'à la fin » suit la nouvelle fin
        const end = clamp(e0, Math.min(D, 0.1), D);
        return { ...it, end, start: Math.min(s0, Math.max(0, end - 0.1)) };
      };
      const m = cur.music;
      const delay = clamp(m.delay + shift, 0, Math.max(0, D - 0.1));
      const until = m.until == null || m.until >= oldD - 0.01 ? null : clamp(m.until + shift, delay + 0.1, D);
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
    if (v && (v.currentTime < (change.trimStart ?? trimStart) || v.currentTime > (change.trimEnd ?? trimEnd))) {
      v.currentTime = change.trimStart ?? trimStart;
    }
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
      outline: true,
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
    if (s) setTab(s.kind === 'text' ? 'text' : 'censor');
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
            onTrimVideo={(dStart, dEnd) => {
              // décalages en secondes de la vidéo finale -> secondes de la vidéo d'origine
              const ts = clamp(trimStart + dStart * speed, 0, trimEnd - 0.2);
              const te = clamp(trimEnd + dEnd * speed, ts + 0.2, video.duration);
              setEdit({ trimStart: ts, trimEnd: te }, -(ts - trimStart) / speed);
            }}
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

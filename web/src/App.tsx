import { useCallback, useEffect, useRef, useState } from 'react';
import { mediaUrl, uploadMedia } from './api';
import { ExportPanel } from './components/ExportPanel';
import { AudioPanel, CensorPanel, TextPanel } from './components/Panels';
import { Preview, type Tool } from './components/Preview';
import { Timeline } from './components/Timeline';
import type { BleepItem, CensorItem, Media, Project, Selection, TextItem } from './types';
import { clamp, uid } from './utils';
import { usePreviewAudio } from './usePreviewAudio';

const emptyProject = (duration = 0): Project => ({
  texts: [],
  censors: [],
  bleeps: [],
  music: { volume: 0.6, offset: 0, loop: true, fadeOut: 2 },
  originalVolume: 1,
  beepVolume: 0.3,
  saturation: { enabled: false, level: 7, start: 0, end: duration },
});

type Tab = 'text' | 'censor' | 'audio' | 'export';
const TABS: { id: Tab; label: string }[] = [
  { id: 'text', label: 'Textes' },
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

  const duration = video?.duration ?? 0;
  usePreviewAudio(videoRef, music ? mediaUrl(music.id) : null, project, currentTime, duration, video?.id ?? null);

  // Position de lecture fluide pendant la lecture
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      setCurrentTime(v.currentTime);
      if (!v.paused) raf = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      setPlaying(true);
      tick();
    };
    const onPause = () => {
      setPlaying(false);
      setCurrentTime(v.currentTime);
    };
    const onSeek = () => setCurrentTime(v.currentTime);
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
      v.currentTime = clamp(t, 0, duration);
      setCurrentTime(v.currentTime);
    },
    [duration],
  );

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

  const addText = () => {
    const item: TextItem = { id: uid(), text: 'Mon texte', x: 50, y: 85, size: 7, color: '#ffffff', box: false, outline: true, ...defaultRange(Math.max(3, duration)) };
    patch({ texts: [...project.texts, item] });
    setSelection({ kind: 'text', id: item.id });
  };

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
          {tab === 'text' && (
            <TextPanel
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

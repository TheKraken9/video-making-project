import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { mediaUrl, previewUrl, uploadMedia } from './api';
import { VariantDetails, type VariantResult } from './components/VariantResults';
import { ProgressBar } from './components/ProgressBar';
import { GenerationHistory, type ArchivePreview } from './components/GenerationHistory';
import { BatchWorkspace, type ProjectImportMode } from './components/BatchWorkspace';
import { emptyProject, newText } from './projectDefaults';
import { ExportPanel } from './components/ExportPanel';
import { ThemeToggle } from './components/ThemeToggle';
import { FiltersPanel } from './components/FiltersPanel';
import { cropRect, outputSize } from './frame';
import { outDuration, playbackTarget, segmentId, segmentIndexAt, toOut as segToOut, toSrc as segToSrc } from './segments';
import { AudioPanel, CensorPanel, EditPanel, TextPanel } from './components/Panels';
import { Preview, type Tool } from './components/Preview';
import { Timeline } from './components/Timeline';
import type { BleepItem, CensorItem, EditSettings, Media, Project, Selection } from './types';
import { clamp, uid } from './utils';
import { usePreviewAudio } from './usePreviewAudio';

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
  const [screen, setScreen] = useState<'editor' | 'library' | 'history'>('editor');
  const [importMode, setImportMode] = useState<ProjectImportMode | null>(null);
  const [editing, setEditing] = useState<{ video: Media; tracks: Media[] } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [mountSidebar, setMountSidebar] = useState<HTMLDivElement | null>(null);
  const [mountSettings, setMountSettings] = useState<HTMLDivElement | null>(null);
  const [manualHost, setManualHost] = useState<HTMLDivElement | null>(null);
  const [manual, setManual] = useState(false);
  const [variant, setVariant] = useState<VariantResult | null>(null);
  const [archivePreview, setArchivePreview] = useState<ArchivePreview | null>(null);
  const currentPreview = archivePreview ?? (variant?.job ? {
    url: previewUrl(variant.job.id), title: `Variante ${variant.variant}`, source: variant.video.name,
  } : null);
  const editingVisible = screen === 'editor' && editing !== null && !currentPreview;
  const showManual = manual && editingVisible;

  function selectVariant(result: VariantResult | null) {
    setArchivePreview(null);
    setVariant(result);
    setManual(false);
  }

  function openLibrary(mode: ProjectImportMode | null = null) {
    setImportMode(mode);
    setScreen('library');
  }

  function openEditor(video: Media, tracks: Media[]) {
    if (progress !== null) return;
    if (editing && editing.video.id !== video.id && !confirm('Ouvrir une autre vidéo et quitter le montage actuel ?')) return;
    setEditing({ video, tracks });
    setArchivePreview(null);
    setVariant(null);
    setManual(true);
    setScreen('editor');
  }

  async function openVideo(file: File) {
    if (progress !== null) return;
    if (editing && !confirm('Ouvrir une autre vidéo et quitter le montage actuel ?')) return;
    setError('');
    setProgress(0);
    try {
      const video = await uploadMedia(file, setProgress);
      if (video.kind !== 'video') throw new Error('Choisis un fichier vidéo.');
      setEditing({ video, tracks: [] });
      setArchivePreview(null);
      setVariant(null);
      setManual(true);
      setScreen('editor');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className={screen === 'editor' ? 'app-shell editing' : 'app-shell'}>
      <aside className="studio-rail">
        <div className="studio-brand"><span className="studio-mark" aria-hidden="true" /><strong>Monteur Vidéo</strong></div>
        <nav aria-label="Navigation principale" className="studio-nav">
          <button type="button" aria-current={screen === 'editor' ? 'page' : undefined}
            onClick={() => setScreen('editor')}><span className="studio-icon icon-montage" aria-hidden="true" />Montage</button>
          <button type="button" aria-current={screen === 'library' ? 'page' : undefined}
            onClick={() => openLibrary()}><span className="studio-icon icon-library" aria-hidden="true" />Bibliothèque</button>
          <button type="button" aria-current={screen === 'history' ? 'page' : undefined}
            onClick={() => { setImportMode(null); setScreen('history'); }}><span className="studio-icon icon-history" aria-hidden="true" />Historique</button>
        </nav>
        <ThemeToggle className="studio-theme" />
      </aside>
      <div className="studio-main">
        <header className="app-toolbar">
          <div className="toolbar-actions">
            <button type="button" className={screen === 'library' ? 'primary' : 'ghost'} onClick={() => openLibrary('files')}>Importer des fichiers</button>
            <button type="button" className="ghost" onClick={() => openLibrary('directory')}>Importer un dossier</button>
            <button type="button" className={screen === 'editor' ? 'primary' : ''}
              disabled={progress !== null} onClick={() => fileInput.current?.click()}>Ouvrir une vidéo</button>
          </div>
        </header>
        <input ref={fileInput} hidden type="file" accept="video/*" onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void openVideo(file);
        }} />
        {(progress !== null || error) && <div className="direct-import-status">
          {error ? <span className="error" role="alert">{error}</span> : (
            <ProgressBar label={progress === 1 ? 'Analyse de la vidéo…' : 'Import de la vidéo'}
              value={progress === 1 ? undefined : progress ?? undefined} />
          )}
        </div>}
        <div hidden={screen !== 'library'}>
          <BatchWorkspace onEdit={openEditor} importMode={importMode} onCloseImport={() => setImportMode(null)}
            montage={{ sidebar: mountSidebar, settings: mountSettings, activeVariantId: variant?.job?.id, onPreview: selectVariant }} />
        </div>
        <div hidden={screen !== 'history'}><GenerationHistory visible={screen === 'history'} onPreview={(preview) => {
          setVariant(null);
          setArchivePreview(preview);
          setManual(false);
          setScreen('editor');
        }} /></div>
        <main className="montage-workbench" hidden={screen !== 'editor'}>
          <aside className="montage-rail" aria-label="Sources et variantes"><div ref={setMountSidebar} /></aside>
          <div className="montage-center">
            {screen === 'editor' && currentPreview && <section className="montage-preview-card" aria-label="Aperçu de la variante">
              <header>
                <div><h2>{currentPreview.title}</h2><p>{currentPreview.source}</p></div>
                <button type="button" className="ghost" onClick={() => { setArchivePreview(null); setVariant(null); setManual(Boolean(editing)); }}>
                  {editing ? 'Revenir au montage' : 'Fermer l’aperçu'}
                </button>
              </header>
              <video key={currentPreview.url} controls autoPlay src={currentPreview.url} />
            </section>}
            {editing && <div className="montage-editor" hidden={!editingVisible}>
              <Editor key={editing.video.id} {...editing} active={editingVisible} settingsHost={manualHost} />
            </div>}
            {!editing && !currentPreview && (
              <div className="studio-welcome">
                <section className="welcome-card" aria-labelledby="welcome-title">
                  <div className="welcome-copy">
                    <h1 id="welcome-title">Monter une vidéo</h1>
                    <p>Coupe tes plans, ajoute des textes et règle le son sur la timeline.</p>
                    <button type="button" className="ghost" onClick={() => openLibrary()}>Ouvrir la bibliothèque <span aria-hidden="true">→</span></button>
                  </div>
                  <button type="button" className={`studio-dropzone ${dragging ? 'over' : ''}`}
                    aria-disabled={progress !== null} onClick={() => progress === null && fileInput.current?.click()}
                    onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDragging(false);
                      const file = event.dataTransfer.files[0];
                      if (file) void openVideo(file);
                    }}>
                    <span className="studio-drop-icon" aria-hidden="true">↑</span>
                    <strong>Glisse une vidéo ici</strong>
                    <span>ou clique pour choisir un fichier</span>
                    <small>MP4 · MOV · WebM</small>
                  </button>
                </section>
              </div>
            )}
          </div>
          <aside className="montage-inspector" aria-label="Réglages du montage">
            {editing && <nav className="montage-inspector-tabs" aria-label="Mode de réglages">
              <button type="button" aria-pressed={!showManual} onClick={() => setManual(false)}>Génération</button>
              <button type="button" aria-pressed={showManual} onClick={() => { setArchivePreview(null); setVariant(null); setManual(true); }}>Montage manuel</button>
            </nav>}
            <div ref={setManualHost} hidden={!showManual} />
            <div hidden={showManual}>
              {variant && <VariantDetails result={variant} />}
              {archivePreview && <section className="montage-card variant-details">
                <h2>{archivePreview.title}</h2>
                <p className="muted">{archivePreview.source}</p>
                <a className="button" href={archivePreview.download} download>Télécharger</a>
              </section>}
              <div ref={setMountSettings} />
            </div>
          </aside>
        </main>
      </div>
    </div>
  );
}

function Editor({ video, tracks, active, settingsHost }: { video: Media; tracks: Media[]; active: boolean; settingsHost: HTMLElement | null }) {
  const [music, setMusic] = useState<Media | null>(null);
  const [project, setProject] = useState<Project>(() => emptyProject(video.duration));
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

  useEffect(() => {
    if (!active) videoRef.current?.pause();
  }, [active]);

  // Raccourcis clavier
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]')) return;
      if (e.code === 'Space' && el.closest('button, a[href]')) return;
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
    const item = newText(text, size, defaultRange(Math.max(3, duration)));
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

  const common = { project, duration, now: currentTime, selection, onSelect: select };

  return (
    <div className="montage-manual">
      <div className="editor-file" aria-label="Vidéo ouverte">
        <strong>{video.name}</strong>
        <span className="muted">{video.width} × {video.height}</span>
      </div>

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

        {settingsHost && createPortal(<div className="sidebar montage-manual-settings">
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
          {tab === 'audio' && <AudioPanel project={project} video={video} music={music} projectTracks={tracks} onMusic={setMusic} onChange={patch} />}
          {tab === 'export' && <ExportPanel video={video} music={music} project={project} />}
        </div>, settingsHost)}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { FILTER_PRESETS } from '../../../shared/filters.js';
import { createGeneration, createMediaFolder, getJobStatuses, listMediaFolders, listProjectMedia, listProjects, moveProjectMedia, startRender, uploadMedia } from '../api';
import { emptyProject, newText } from '../projectDefaults';
import { renderProjectTexts } from '../textRender';
import { ProjectExplorer, type ExplorerLocation } from './ProjectExplorer';
import { ProjectImportDialog, type ProjectImportMode } from './ProjectImportDialog';
import { VariantResults, type VariantResult } from './VariantResults';
import type { BatchProject, Media, MediaFolder, ProjectFolder } from '../types';

const filters = FILTER_PRESETS.filter((preset) => preset.id !== 'none');
function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export type { ProjectImportMode } from './ProjectImportDialog';

interface ProjectImportProps {
  importMode: ProjectImportMode | null;
  onCloseImport: () => void;
}

export function BatchWorkspace({ onEdit, importMode, onCloseImport }: ProjectImportProps & {
  onEdit: (video: Media, tracks: Media[]) => void;
}) {
  const [projects, setProjects] = useState<BatchProject[]>([]);
  const [active, setActive] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    setBusy(true);
    setError('');
    listProjects().then((items) => {
      if (!current) return;
      setProjects(items);
      setActive((id) => id || 'bibliotheque');
    }).catch((e: Error) => {
      if (current) setError(e.message);
    }).finally(() => {
      if (current) setBusy(false);
    });
    return () => { current = false; };
  }, [retry]);

  return (
    <main className="batch">
      <header className="library-heading">
        <h1>Bibliothèque</h1>
        {projects.length > 1 && <label>Collection
          <select value={active} disabled={busy} onChange={(event) => setActive(event.target.value)}>
            {projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
      </header>
      {busy && <p role="status">Chargement de la bibliothèque…</p>}
      {error && <p className="error" role="alert">{error} <button onClick={() => setRetry((n) => n + 1)}>Actualiser</button></p>}
      {projects.map((item) => (
        <div hidden={active !== item.id} key={item.id}>
          <ProjectBatch id={item.id} active={active === item.id} onEdit={onEdit}
            importMode={active === item.id ? importMode : null} onCloseImport={onCloseImport} />
        </div>
      ))}
    </main>
  );
}

function ProjectBatch({ id, active, onEdit, importMode, onCloseImport }: ProjectImportProps & {
  id: string;
  active: boolean;
  onEdit: (video: Media, tracks: Media[]) => void;
}) {
  const [localImport, setLocalImport] = useState(false);
  const [mediaFolders, setMediaFolders] = useState<MediaFolder[]>([]);
  const [location, setLocation] = useState<ExplorerLocation>({ category: 'sources', path: '' });
  const [media, setMedia] = useState<Media[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [count, setCount] = useState('5');
  const [captions, setCaptions] = useState('');
  const [endingBefore, setEndingBefore] = useState(false);
  const [keepSourceAudio, setKeepSourceAudio] = useState(true);
  const [keepEndingAudio, setKeepEndingAudio] = useState(true);
  const [sourceTrack, setSourceTrack] = useState('rotate');
  const [endingTrack, setEndingTrack] = useState('');
  const [importing, setImporting] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<VariantResult[]>([]);
  const [archivePath, setArchivePath] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [loadRetry, setLoadRetry] = useState(0);
  const [pollError, setPollError] = useState('');

  const sources = media?.filter((item) => item.folder === 'sources') ?? [];
  const endings = media?.filter((item) => item.folder === 'endings') ?? [];
  const tracks = media?.filter((item) => item.folder === 'music') ?? [];
  const variants = Number(count);
  const validCount = Number.isInteger(variants) && variants >= 1 && variants <= filters.length;
  const busy = importing !== '' || submitting;
  const running = results.some((item) => item.job?.status === 'queued' || item.job?.status === 'running');

  useEffect(() => {
    if (!active || media) return;
    let current = true;
    Promise.all([listProjectMedia(id), listMediaFolders(id)]).then(([items, paths]) => {
      if (!current) return;
      setMediaFolders(paths);
      setMedia(items);
      setSelected(items.filter((item) => item.folder === 'sources').map((item) => item.id));
    }).catch((e: Error) => {
      if (current) setErrors([e.message]);
    });
    return () => { current = false; };
  }, [id, active, media, loadRetry]);

  useEffect(() => {
    if (!running || submitting) return;
    let current = true;
    const waiting = results.filter((item) => item.job?.status === 'queued' || item.job?.status === 'running');
    const timer = window.setTimeout(async () => {
      try {
        const ids = waiting.map(({ job }) => job!.id);
        const updates = await getJobStatuses(ids);
        if (!current) return;
        setPollError('');
        const byId = new Map(ids.map((id, index) => [id, updates[index]]));
        setResults((items) => items.map((item) => {
          if (!item.job || !byId.has(item.job.id)) return item;
          const job = byId.get(item.job.id);
          return job ? { ...item, job } : { ...item, job: undefined, error: 'Ce rendu n’est plus disponible.' };
        }));
      } catch {
        if (!current) return;
        setPollError('Suivi des rendus indisponible. Nouvelle tentative en cours.');
        setResults((items) => [...items]);
      }
    }, 900);
    return () => { current = false; window.clearTimeout(timer); };
  }, [results, running, submitting]);

  async function ensureFolder(category: ProjectFolder, path: string) {
    const created = await createMediaFolder(id, category, path);
    setMediaFolders((previous) => [
      ...previous.filter((item) => !created.some((folder) => folder.category === item.category && folder.path === item.path)),
      ...created,
    ]);
  }

  async function addFolder(value: string) {
    const { category, path: parent } = location;
    const name = value.trim();
    if (!name || /[\\/]/.test(name)) return 'Donne un nom de dossier sans barre oblique.';
    const path = parent ? `${parent}/${name}` : name;
    setImporting('Création du dossier…');
    setErrors([]);
    try {
      await ensureFolder(category, path);
      return null;
    } catch (e) {
      return (e as Error).message;
    } finally {
      setImporting('');
    }
  }

  async function moveFile(item: Media, destination: string) {
    setImporting('Déplacement du fichier…');
    setErrors([]);
    try {
      const updated = await moveProjectMedia(id, item.id, destination);
      setMedia((items) => items?.map((media) => media.id === item.id ? updated : media) ?? null);
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setImporting('');
    }
  }

  async function importFiles(files: File[], folder: ProjectFolder, destination: string, directory: boolean) {
    setErrors([]);
    const failures: string[] = [];
    const created = new Set<string>();
    let importedRoot: string | undefined;
    for (const [index, file] of files.entries()) {
      const label = `Import ${index + 1}/${files.length} · ${file.name}`;
      setImporting(label);
      try {
        const directories = directory ? file.webkitRelativePath.split('/').slice(0, -1) : [];
        const folderPath = [destination, ...directories].filter(Boolean).join('/');
        if (directories.length && !created.has(folderPath)) {
          await ensureFolder(folder, folderPath);
          created.add(folderPath);
          importedRoot ??= [destination, directories[0]].filter(Boolean).join('/');
        }
        const item = await uploadMedia(file, (p) => setImporting(`${label} · ${Math.round(p * 100)} %`), { projectId: id, folder, folderPath });
        setMedia((items) => [...(items ?? []), item]);
        if (folder === 'sources') setSelected((ids) => [...ids, item.id]);
      } catch (e) {
        failures.push(`${file.name} · ${(e as Error).message}`);
      }
    }
    setImporting('');
    setErrors(failures);
    setLocation({ category: folder, path: importedRoot ?? destination });
  }

  async function generate() {
    setSubmitting(true);
    setResults([]);
    setPollError('');
    setErrors([]);
    setArchivePath('');
    const selectedSources = sources.filter((item) => selected.includes(item.id));
    let generation;
    try {
      generation = await createGeneration(selectedSources.map((item) => item.id), variants);
      setArchivePath(`${generation.day} / ${generation.name}`);
    } catch (e) {
      setErrors([(e as Error).message]);
      setSubmitting(false);
      return;
    }
    const lines = captions.split('\n').map((line) => line.trim()).filter(Boolean);

    function chooseTrack(choice: string, index: number) {
      return choice === 'rotate' && tracks.length
        ? tracks[index % tracks.length]
        : tracks.find((track) => track.id === choice);
    }

    for (const video of selectedSources) {
      let shuffled: Media[] = [];
      for (let index = 0; index < variants; index++) {
        if (endings.length && index % endings.length === 0) shuffled = shuffle(endings);
        const ending = shuffled.length ? shuffled[index % shuffled.length] : undefined;
        const track = chooseTrack(sourceTrack, index);
        const alternateTrack = ending ? chooseTrack(endingTrack, index) : undefined;
        const variant = index + 1;
        const caption = lines[index] ?? `${video.name.replace(/\.[^.]+$/, '')} · Variante ${variant}`;
        const project = emptyProject(video.duration);
        project.filter.preset = filters[index].id;
        project.originalVolume = keepSourceAudio ? 1 : 0;
        project.texts = [newText(caption, video.width >= video.height ? 7 : 4, { start: 0, end: video.duration })];
        const result: VariantResult = { video, ending, endingBefore, variant, track, endingTrack: alternateTrack, caption, filter: filters[index].label };
        try {
          const images = await renderProjectTexts(video, project);
          result.job = await startRender(video.id, track?.id ?? null, project, images, ending ? {
            endingId: ending.id, endingBefore, keepEndingAudio, endingMusicId: alternateTrack?.id,
          } : undefined, { generationId: generation.id, variant });
        } catch (e) {
          result.error = (e as Error).message;
        }
        setResults((items) => [...items, result]);
      }
    }
    setSubmitting(false);
  }

  if (!media) return (
    <section className="batch-card">
      {errors.length ? <p className="error" role="alert">{errors[0]} <button onClick={() => { setErrors([]); setLoadRetry((n) => n + 1); }}>Réessayer</button></p> : <p>Chargement des médias…</p>}
    </section>
  );

  return (
    <>
      {(importMode || localImport) && !busy && (
        <ProjectImportDialog key={importMode ?? 'local'} initialMode={importMode ?? 'files'} location={location} folders={mediaFolders}
          onClose={() => { setLocalImport(false); onCloseImport(); }}
          onImport={(files, category, path, directory) => void importFiles(files, category, path, directory)} />
      )}
      <ProjectExplorer location={location} folders={mediaFolders} media={media} selected={selected} busy={busy}
        onNavigate={setLocation} onCreate={addFolder}
        onOpenImport={() => setLocalImport(true)} status={importing}
        onMove={(item, destination) => void moveFile(item, destination)}
        onEdit={(item) => onEdit(item, tracks)}
        onSelect={(ids, checked) => setSelected((previous) => checked
          ? [...new Set([...previous, ...ids])]
          : previous.filter((id) => !ids.includes(id)))} />
      {errors.length > 0 && <ul className="error" role="alert">{errors.map((message, index) => <li key={index}>{message}</li>)}</ul>}
      <section className="batch-card generation-panel">
        <h2>Générer les variantes</h2>
        <div className="generation-settings">
          <div className="generation-text">
            <label>Nombre de variantes par vidéo
              <input type="number" min={1} max={filters.length} value={count} disabled={busy} onChange={(e) => setCount(e.target.value)} />
            </label>
            <label>Textes à afficher (facultatif, un par variante)
              <textarea rows={4} value={captions} disabled={busy} onChange={(e) => setCaptions(e.target.value)} />
            </label>
            <p className="hint">Les textes manquants sont générés à partir du nom de la vidéo. Chaque variante reçoit un filtre différent.</p>
          </div>
          <div className="generation-media">
            <fieldset className="variant-join" disabled={busy || !endings.length}>
              <legend>Ordre des clips</legend>
              <label><input type="radio" name={`join-${id}`} checked={!endingBefore} onChange={() => setEndingBefore(false)} /> Source → Vidéo associée</label>
              <label><input type="radio" name={`join-${id}`} checked={endingBefore} onChange={() => setEndingBefore(true)} /> Vidéo associée → Source</label>
            </fieldset>
            {endings.length === 0 && <p className="hint">Importe une vidéo dans « Vidéos de fin » pour l’associer aux variantes.</p>}
            <div className="variant-audio-grid">
              <ClipAudio title="Audio de la source" keepAudio={keepSourceAudio} onKeepAudio={setKeepSourceAudio}
                track={sourceTrack} onTrack={setSourceTrack} tracks={tracks} disabled={busy} />
              <ClipAudio title="Audio de la vidéo associée" keepAudio={keepEndingAudio} onKeepAudio={setKeepEndingAudio}
                track={endingTrack} onTrack={setEndingTrack} tracks={tracks} disabled={busy || !endings.length} />
            </div>
            {validCount && tracks.length > 0 && tracks.length < variants &&
              (sourceTrack === 'rotate' || Boolean(endings.length && endingTrack === 'rotate')) &&
              <p className="hint">Les pistes sont réutilisées quand il y a plus de variantes que de musiques.</p>}
          </div>
        </div>
        <footer className="generation-actions">
          <span className="muted">{selected.length ? `${selected.length} vidéo(s) sélectionnée(s)` : 'Sélectionne les vidéos sources à traiter.'}</span>
          <button className="primary" disabled={busy || running || !selected.length || !validCount} onClick={() => void generate()}>
            {submitting ? 'Envoi des variantes…' : running ? 'Rendus en cours…' : `Générer ${validCount ? selected.length * variants : ''} exports`}
          </button>
        </footer>
      </section>
      {archivePath && <p className="generation-path">Dossier d’export <strong>{archivePath}</strong></p>}
      {results.length > 0 && <VariantResults results={results} pollError={pollError} />}
    </>
  );
}

function ClipAudio({ title, keepAudio, onKeepAudio, track, onTrack, tracks, disabled }: {
  title: string;
  keepAudio: boolean;
  onKeepAudio: (value: boolean) => void;
  track: string;
  onTrack: (value: string) => void;
  tracks: Media[];
  disabled: boolean;
}) {
  return <fieldset className="variant-audio" disabled={disabled}>
    <legend>{title}</legend>
    <label><input type="checkbox" checked={keepAudio} onChange={(event) => onKeepAudio(event.target.checked)} /> Garder l’audio d’origine</label>
    <label>Musique ajoutée
      <select value={tracks.length ? track : ''} disabled={!tracks.length} onChange={(event) => onTrack(event.target.value)}>
        <option value="">Aucune</option>
        <option value="rotate">Alterner les pistes par variante</option>
        {tracks.map((item) => <option key={item.id} value={item.id}>
          {item.folderPath ? `${item.folderPath} / ${item.name}` : item.name}
        </option>)}
      </select>
    </label>
  </fieldset>;
}

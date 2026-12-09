import { ProgressBar } from './ProgressBar';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FILTER_PRESETS } from '../../../shared/filters.js';
import { createGeneration, createMediaFolder, getJobStatuses, listMediaFolders, listProjectMedia, listProjects, mediaUrl, moveProjectMedia, renameMediaFolder, renameProjectMedia, startRender, uploadMedia } from '../api';
import { emptyProject, newText } from '../projectDefaults';
import { renderProjectTexts } from '../textRender';
import { createPublicationRun, parseTextMedia, type PublicationBank } from '../../../shared/publications.js';
import { ProjectExplorer, type ExplorerLocation } from './ProjectExplorer';
import { ProjectImportDialog, type ProjectImportMode } from './ProjectImportDialog';
import { MontageSources } from './MontageSources';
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

// Chaque ressource est utilisée une fois par tirage avant de remélanger le lot.
function* drawMedia(items: Media[]): Generator<Media, undefined, unknown> {
  let previous: Media | undefined;
  while (items.length) {
    const cycle = shuffle(items);
    if (cycle.length > 1 && cycle[0] === previous) [cycle[0], cycle[1]] = [cycle[1], cycle[0]];
    for (const item of cycle) {
      previous = item;
      yield item;
    }
  }
}

export type { ProjectImportMode } from './ProjectImportDialog';

interface ProjectImportProps {
  importMode: ProjectImportMode | null;
  onCloseImport: () => void;
}

interface MontageSlots {
  sidebar: HTMLElement | null;
  settings: HTMLElement | null;
  activeVariantId?: string;
  onPreview: (result: VariantResult | null) => void;
}

function* drawPublications(banks: PublicationBank[]): Generator<string, undefined, unknown> {
  while (banks.length) {
    const runs = banks.map((bank) => createPublicationRun(bank, 'random'));
    while (runs.length) {
      const index = Math.floor(Math.random() * runs.length);
      const run = runs[index];
      const publication = run.next();
      if (!run.remaining) runs.splice(index, 1);
      if (publication) yield publication.text;
    }
  }
}

export function BatchWorkspace({ onEdit, importMode, onCloseImport, montage }: ProjectImportProps & {
  montage: MontageSlots;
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
          <ProjectBatch id={item.id} active={active === item.id} onEdit={onEdit} montage={montage}
            importMode={active === item.id ? importMode : null} onCloseImport={onCloseImport} />
        </div>
      ))}
    </main>
  );
}

function ProjectBatch({ id, active, onEdit, importMode, onCloseImport, montage }: ProjectImportProps & {
  id: string;
  active: boolean;
  montage: MontageSlots;
  onEdit: (video: Media, tracks: Media[]) => void;
}) {
  const [localImport, setLocalImport] = useState(false);
  const [mediaFolders, setMediaFolders] = useState<MediaFolder[]>([]);
  const [location, setLocation] = useState<ExplorerLocation>({ category: 'sources', path: '' });
  const [media, setMedia] = useState<Media[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [count, setCount] = useState('5');
  const [endingBefore, setEndingBefore] = useState(false);
  const [keepSourceAudio, setKeepSourceAudio] = useState(true);
  const [keepEndingAudio, setKeepEndingAudio] = useState(true);
  const [importing, setImporting] = useState('');
  const [importProgress, setImportProgress] = useState<number>();
  const [batchTotal, setBatchTotal] = useState(0);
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
  const texts = media?.filter((item) => item.folder === 'texts') ?? [];
  const exportCount = validCount ? selected.length * variants : 0;
  const busy = importing !== '' || submitting;
  const running = results.some((item) => item.job?.status === 'queued' || item.job?.status === 'running');

  const settled = results.filter(({ job, error }) => error || job?.status === 'done' || job?.status === 'error').length;
  const failed = results.filter(({ job, error }) => error || job?.status === 'error').length;
  const batchProgress = batchTotal ? (settled + results.reduce((sum, { job }) =>
    sum + (job?.status === 'running' ? job.progress : 0), 0)) / batchTotal : 0;

  useEffect(() => {
    if (!active || media) return;
    let current = true;
    Promise.all([listProjectMedia(id), listMediaFolders(id)]).then(([items, paths]) => {
      if (!current) return;
      setMediaFolders(paths);
      setMedia(items);
    }).catch((e: Error) => {
      if (current) setErrors([e.message]);
    });
    return () => { current = false; };
  }, [id, active, media, loadRetry]);

  useEffect(() => {
    if (!running) return;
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

  async function renameItem(target: { item: Media } | { path: string }, name: string) {
    setImporting('Renommage…');
    try {
      if ('item' in target) {
        const updated = await renameProjectMedia(id, target.item.id, name);
        setMedia((items) => items?.map((item) => item.id === updated.id ? updated : item) ?? null);
      } else {
        const { path, folders } = await renameMediaFolder(id, location.category, target.path, name);
        setMediaFolders(folders);
        setMedia((items) => items?.map((item) => {
          const oldPath = item.folderPath ?? '';
          if (item.folder !== location.category || (oldPath !== target.path && !oldPath.startsWith(`${target.path}/`))) return item;
          return { ...item, folderPath: path + oldPath.slice(target.path.length) };
        }) ?? null);
      }
      return null;
    } catch (err) {
      return (err as Error).message;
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
      setImportProgress(index / files.length);
      try {
        const directories = directory ? file.webkitRelativePath.split('/').slice(0, -1) : [];
        const folderPath = [destination, ...directories].filter(Boolean).join('/');
        if (directories.length && !created.has(folderPath)) {
          await ensureFolder(folder, folderPath);
          created.add(folderPath);
          importedRoot ??= [destination, directories[0]].filter(Boolean).join('/');
        }
        const item = await uploadMedia(file, (p) => setImportProgress(Math.min(0.99, (index + p) / files.length)), { projectId: id, folder, folderPath });
        setMedia((items) => [...(items ?? []), item]);
      } catch (e) {
        failures.push(`${file.name} · ${(e as Error).message}`);
      }
    }
    setImportProgress(undefined);
    setImporting('');
    setErrors(failures);
    setLocation({ category: folder, path: importedRoot ?? destination });
  }

  async function generate(selectedSources: Media[]) {
    if (!validCount || !selectedSources.length || busy || running) return;
    montage.onPreview(null);
    setSubmitting(true);
    setBatchTotal(selectedSources.length * variants);
    setResults([]);
    setPollError('');
    setErrors([]);
    setArchivePath('');
    let generation;
    let publicationRun;
    try {
      const banks = [];
      for (const file of texts) {
        const response = await fetch(mediaUrl(file.id));
        if (!response.ok) throw new Error(`Impossible de lire « ${file.name} ».`);
        banks.push(...parseTextMedia(await response.text(), file.name, file.textFormat ?? 'txt'));
      }
      publicationRun = drawPublications(banks);
      generation = await createGeneration(selectedSources.map((item) => item.id), variants);
      setArchivePath(`${generation.day} / ${generation.name}`);
    } catch (e) {
      setErrors([(e as Error).message]);
      setBatchTotal(0);
      setSubmitting(false);
      return;
    }
    const drawTrack = drawMedia(tracks);

    for (const video of selectedSources) {
      const drawEnding = drawMedia(endings);
      for (let index = 0; index < variants; index++) {
        const ending: Media | undefined = drawEnding.next().value;
        const track = drawTrack.next().value;
        const variant = index + 1;
        const caption = publicationRun.next().value ?? `${video.name.replace(/\.[^.]+$/, '')} · Variante ${variant}`;
        const project = emptyProject(video.duration);
        project.filter.preset = filters[index].id;
        project.originalVolume = keepSourceAudio ? 1 : 0;
        project.texts = [newText(caption, video.width >= video.height ? 7 : 4, { start: 0, end: video.duration })];
        const result: VariantResult = { video, ending, endingBefore, variant, track, caption, filter: filters[index].label };
        try {
          const images = await renderProjectTexts(video, project);
          result.job = await startRender(video.id, track?.id ?? null, project, images, ending ? {
            endingId: ending.id, endingBefore, keepEndingAudio,
          } : undefined, { generationId: generation.id, variant });
        } catch (e) {
          result.error = (e as Error).message;
        }
        setResults((items) => [...items, result]);
      }
    }
    setSubmitting(false);
  }

  if (!media) {
    const status = <section className="batch-card">
      {errors.length ? <p className="error" role="alert">{errors[0]} <button onClick={() => { setErrors([]); setLoadRetry((n) => n + 1); }}>Réessayer</button></p> : <p role="status">Chargement des médias…</p>}
    </section>;
    return <>{status}{active && montage.sidebar && createPortal(status, montage.sidebar)}</>;
  }

  return (
    <>
      {(importMode || localImport) && !busy && (
        <ProjectImportDialog key={importMode ?? 'local'} initialMode={importMode ?? 'files'} location={location} folders={mediaFolders}
          onClose={() => { setLocalImport(false); onCloseImport(); }}
          onImport={(files, category, path, directory) => void importFiles(files, category, path, directory)} />
      )}
      <ProjectExplorer location={location} folders={mediaFolders} media={media} busy={busy}
        onNavigate={setLocation} onCreate={addFolder} onRename={renameItem}
        onOpenImport={() => setLocalImport(true)} status={importProgress === undefined ? importing : <ProgressBar label={importing} value={importProgress} />}
        onMove={(item, destination) => void moveFile(item, destination)} />
      {errors.length > 0 && <ul className="error" role="alert">{errors.map((message, index) => <li key={index}>{message}</li>)}</ul>}

      {active && montage.sidebar && createPortal(<>
        <VariantResults results={results} pollError={pollError} activeId={montage.activeVariantId} onPreview={montage.onPreview} />
        <MontageSources sources={sources} folders={mediaFolders} selected={selected} busy={busy || running}
          onEdit={(source) => onEdit(source, tracks)} onRegenerate={(items) => void generate(items)}
          onSelect={(ids, checked) => setSelected((previous) => checked
            ? [...new Set([...previous, ...ids])] : previous.filter((id) => !ids.includes(id)))} />
      </>, montage.sidebar)}
      {active && montage.settings && createPortal(
        <section className="montage-card montage-generation" aria-label="Génération de variantes">
          <header><h2>Générer les variantes</h2></header>
          <label>Nombre de variantes par vidéo
            <input type="number" min={1} max={filters.length} value={count} disabled={busy || running} aria-invalid={!validCount}
              onChange={(event) => setCount(event.target.value)} />
          </label>
          <dl className="montage-library-summary">
            <dt>Musiques</dt><dd>{tracks.length ? `${tracks.length} · tirage automatique` : 'Aucune piste ajoutée'}</dd>
            <dt>Textes</dt><dd>{texts.length ? `${texts.length} fichiers · tirage automatique` : 'D’après le nom de la source'}</dd>
            <dt>Vidéos de fin</dt><dd>{endings.length ? `${endings.length} · tirage automatique` : 'Aucun clip associé'}</dd>
          </dl>
          <details className="generation-advanced">
            <summary>Options avancées</summary>
            <fieldset className="variant-join" disabled={busy || running || !endings.length}>
              <legend>Ordre des clips</legend>
              <label><input type="radio" name={`join-${id}`} checked={!endingBefore} onChange={() => setEndingBefore(false)} /> Source puis clip associé</label>
              <label><input type="radio" name={`join-${id}`} checked={endingBefore} onChange={() => setEndingBefore(true)} /> Clip associé puis source</label>
            </fieldset>
            <label className="montage-check"><input type="checkbox" checked={keepSourceAudio} disabled={busy || running}
              onChange={(event) => setKeepSourceAudio(event.target.checked)} /> Garder le son de la source</label>
            <label className="montage-check"><input type="checkbox" checked={keepEndingAudio} disabled={busy || running || !endings.length}
              onChange={(event) => setKeepEndingAudio(event.target.checked)} /> Garder le son du clip associé</label>
          </details>
          {errors.length > 0 && <ul className="error" role="alert">{errors.map((message, index) => <li key={index}>{message}</li>)}</ul>}
          {archivePath && <p className="hint">Export · {archivePath}</p>}
          {batchTotal > 0 && <ProgressBar label={`${settled} / ${batchTotal} traitées${failed ? ` · ${failed} en échec` : ''}`} value={batchProgress} />}
          <button className="primary" disabled={busy || running || !exportCount} onClick={() => void generate(sources.filter((item) => selected.includes(item.id)))}>
            {submitting ? 'Préparation du lot…' : running ? 'Rendus en cours…' : exportCount ? `Générer ${exportCount} export${exportCount === 1 ? '' : 's'}` : 'Générer les variantes'}
          </button>
        </section>,
        montage.settings,
      )}
    </>
  );
}

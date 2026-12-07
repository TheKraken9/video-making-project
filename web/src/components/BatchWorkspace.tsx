import { useEffect, useId, useRef, useState } from 'react';
import { FILTER_PRESETS } from '../../../shared/filters.js';
import { createGeneration, createMediaFolder, getJobStatuses, listMediaFolders, listProjectMedia, listProjects, moveProjectMedia, renameMediaFolder, renameProjectMedia, startRender, uploadMedia } from '../api';
import { emptyProject, newText } from '../projectDefaults';
import { renderProjectTexts } from '../textRender';
import { createPublicationRun, parsePublicationBanks, type PublicationBank } from '../publications.js';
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
  const [banks, setBanks] = useState<PublicationBank[]>([]);
  const [bankIndex, setBankIndex] = useState(0);
  const [bankError, setBankError] = useState('');
  const [readingBank, setReadingBank] = useState(false);
  const bankInput = useRef<HTMLInputElement>(null);
  const resultsId = useId();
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
  const folderSources = location.category === 'sources' && location.path
    ? sources.filter((item) => item.folderPath === location.path || item.folderPath?.startsWith(`${location.path}/`))
    : [];
  const endings = media?.filter((item) => item.folder === 'endings') ?? [];
  const tracks = media?.filter((item) => item.folder === 'music') ?? [];
  const variants = Number(count);
  const validCount = Number.isInteger(variants) && variants >= 1 && variants <= filters.length;
  const bank = banks[bankIndex];
  const exportCount = validCount ? selected.length * variants : 0;
  const enoughCaptions = !bank || bank.total >= BigInt(exportCount);
  const busy = importing !== '' || submitting || readingBank;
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

  async function importBank(file: File) {
    setReadingBank(true);
    setBankError('');
    try {
      setBanks(parsePublicationBanks(await file.text(), file.name));
      setBankIndex(0);
    } catch (err) {
      setBankError((err as Error).message);
    } finally {
      setReadingBank(false);
    }
  }

  async function generate(selectedSources: Media[]) {
    if (!validCount || !selectedSources.length || busy || running) return;
    const total = selectedSources.length * variants;
    if (bank && bank.total < BigInt(total)) {
      setErrors([`La banque JSON doit contenir au moins ${total.toLocaleString('fr-FR')} combinaisons pour ce lot.`]);
      return;
    }
    setSubmitting(true);
    setResults([]);
    setPollError('');
    setErrors([]);
    setArchivePath('');
    let generation;
    let publicationRun;
    try {
      publicationRun = bank ? createPublicationRun(bank, 'random') : undefined;
      generation = await createGeneration(selectedSources.map((item) => item.id), variants);
      setArchivePath(`${generation.day} / ${generation.name}`);
    } catch (e) {
      setErrors([(e as Error).message]);
      setSubmitting(false);
      return;
    }
    const lines = captions.split('\n').map((line) => line.trim()).filter(Boolean);

    function trackPicker(choice: string) {
      const draw = drawMedia(tracks);
      const fixed = tracks.find((track) => track.id === choice);
      return () => choice === 'rotate' ? draw.next().value : fixed;
    }

    for (const video of selectedSources) {
      const drawEnding = drawMedia(endings);
      const drawSourceTrack = trackPicker(sourceTrack);
      const drawEndingTrack = trackPicker(endingTrack);
      for (let index = 0; index < variants; index++) {
        const ending: Media | undefined = drawEnding.next().value;
        const track = drawSourceTrack();
        const alternateTrack = ending ? drawEndingTrack() : undefined;
        const variant = index + 1;
        const caption = publicationRun?.next()?.text ?? lines[index] ?? `${video.name.replace(/\.[^.]+$/, '')} · Variante ${variant}`;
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
        onNavigate={setLocation} onCreate={addFolder} onRename={renameItem}
        folderSourceCount={folderSources.length} canRegenerate={validCount && !running}
        onRegenerate={() => void generate(folderSources)}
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
          <label>Nombre de variantes par vidéo
            <input type="number" min={1} max={filters.length} value={count} disabled={busy} aria-invalid={!validCount}
              onChange={(event) => setCount(event.target.value)} />
            {!validCount && <span className="error">Entre un nombre entier entre 1 et {filters.length}.</span>}
          </label>
          <div className="generation-bank">
            <span className="generation-label">Textes des variantes <span className="muted">(facultatif)</span></span>
            <div className="generation-bank-actions">
              <button type="button" disabled={busy} onClick={() => bankInput.current?.click()}>
                {readingBank ? 'Lecture du fichier…' : bank ? 'Changer le fichier JSON' : 'Importer un JSON'}
              </button>
              {bank && <button type="button" className="ghost" disabled={busy} onClick={() => { setBanks([]); setBankIndex(0); setBankError(''); }}>Retirer</button>}
            </div>
            <input ref={bankInput} type="file" accept=".json,application/json" hidden onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void importBank(file);
            }} />
            {banks.length > 1 && <label>Banque de textes
              <select value={bankIndex} disabled={busy} onChange={(event) => setBankIndex(Number(event.target.value))}>
                {banks.map((item, index) => <option key={index} value={index}>{item.name}</option>)}
              </select>
            </label>}
            {bank && <p className="hint">{bank.name} · {bank.total.toLocaleString('fr-FR')} combinaisons disponibles</p>}
            {bankError && <p className="error" role="alert">{bankError}</p>}
            {!enoughCaptions && <p className="error" role="alert">Il faut au moins {exportCount.toLocaleString('fr-FR')} combinaisons pour effectuer le tirage de ce lot sans répétition.</p>}
          </div>
        </div>
        <div className="generation-automatic">
          <span><strong>Musique</strong> {sourceTrack === 'rotate' ? (tracks.length ? 'Tirée au hasard' : keepSourceAudio ? 'Audio d’origine' : 'Silence') : sourceTrack ? 'Piste choisie' : 'Aucune piste ajoutée'}</span>
          <span><strong>Raccord</strong> {endings.length ? (endingBefore ? 'Vidéo associée au début' : 'Vidéo associée à la fin') : 'Vidéo source seule'}</span>
          <span><strong>Textes</strong> {bank ? 'Tirés dans la banque JSON' : captions.trim() ? 'Saisie manuelle' : 'Générés depuis le nom de la source'}</span>
        </div>
        <details className="generation-advanced">
          <summary>Options avancées</summary>
          <div className="generation-media">
            <label>Textes saisis à la main (un par variante)
              <textarea rows={3} value={captions} disabled={busy || Boolean(bank)} onChange={(event) => setCaptions(event.target.value)} />
            </label>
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
        </details>
        <footer className="generation-actions">
          <span className="muted">{selected.length ? `${selected.length} vidéo${selected.length === 1 ? ' sélectionnée' : 's sélectionnées'}` : 'Sélectionne les vidéos sources à traiter.'}</span>
          <div className="generation-bank-actions">
            {results.some((item) => item.job?.status === 'done') && <a className="button" href={`#${resultsId}`}>Voir les variantes</a>}
            <button className="primary" disabled={busy || running || !exportCount || !enoughCaptions} onClick={() => void generate(sources.filter((item) => selected.includes(item.id)))}>
              {submitting ? 'Envoi des variantes…' : running ? 'Rendus en cours…' : exportCount ? `Générer ${exportCount} export${exportCount === 1 ? '' : 's'}` : 'Générer les variantes'}
            </button>
          </div>
        </footer>
      </section>
      {archivePath && <p className="generation-path">Dossier d’export <strong>{archivePath}</strong></p>}
      {results.length > 0 && <VariantResults id={resultsId} results={results} pollError={pollError} />}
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
        <option value="rotate">Tirer une piste au hasard</option>
        {tracks.map((item) => <option key={item.id} value={item.id}>
          {item.folderPath ? `${item.folderPath} / ${item.name}` : item.name}
        </option>)}
      </select>
    </label>
  </fieldset>;
}

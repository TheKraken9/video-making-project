import { useEffect, useState } from 'react';
import { FILTER_PRESETS } from '../../../shared/filters.js';
import { createMediaFolder, createProject, downloadUrl, getJobStatuses, listMediaFolders, listProjectMedia, listProjects, moveProjectMedia, startRender, uploadMedia } from '../api';
import { emptyProject, newText } from '../projectDefaults';
import { renderProjectTexts } from '../textRender';
import type { BatchProject, Job, Media, MediaFolder, ProjectFolder } from '../types';

const filters = FILTER_PRESETS.filter((preset) => preset.id !== 'none');
const categories: { id: ProjectFolder; label: string; accept: string }[] = [
  { id: 'sources', label: 'Vidéos sources', accept: 'video/*' },
  { id: 'endings', label: 'Vidéos de fin', accept: 'video/*' },
  { id: 'music', label: 'Musiques', accept: 'audio/*' },
];

interface Result {
  video: Media;
  ending?: Media;
  variant: number;
  job?: Job;
  error?: string;
}

function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export type ProjectImportMode = 'files' | 'directory';

interface ProjectImportProps {
  importMode: ProjectImportMode | null;
  onCloseImport: () => void;
}

export function BatchWorkspace({ onEdit, importMode, onCloseImport }: ProjectImportProps & {
  onEdit: (video: Media, tracks: Media[]) => void;
}) {
  const [projects, setProjects] = useState<BatchProject[]>([]);
  const [active, setActive] = useState('');
  const [name, setName] = useState('');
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
      setActive((id) => id || items[0]?.id || '');
    }).catch((e: Error) => {
      if (current) setError(e.message);
    }).finally(() => {
      if (current) setBusy(false);
    });
    return () => { current = false; };
  }, [retry]);

  async function create() {
    setBusy(true);
    setError('');
    try {
      const item = await createProject(name);
      setProjects((items) => [...items, item]);
      setActive(item.id);
      setName('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="batch">
      <h1>Projets</h1>
      <section className="batch-card">
        <h2>Ouvrir ou créer un projet</h2>
        <form className="batch-row" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <label>Nom du nouveau projet
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
          </label>
          <button className="primary" disabled={busy || !name.trim()}>Créer le projet</button>
          {projects.length > 0 && <label>Projet ouvert
            <select value={active} disabled={busy} onChange={(e) => setActive(e.target.value)}>
              {projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
        </form>
        {importMode && !active && !busy && <p className="muted">Crée un projet pour choisir la destination de l’import.</p>}
        {error && <p className="error" role="alert">{error} <button onClick={() => setRetry((n) => n + 1)}>Actualiser</button></p>}
      </section>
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
  const [importCategory, setImportCategory] = useState<ProjectFolder>('sources');
  const [importDestination, setImportDestination] = useState('');
  const [mediaFolders, setMediaFolders] = useState<MediaFolder[]>([]);
  const [openFolders, setOpenFolders] = useState<Partial<Record<ProjectFolder, string>>>({});
  const [folderName, setFolderName] = useState<Partial<Record<ProjectFolder, string>>>({});
  const [media, setMedia] = useState<Media[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [count, setCount] = useState('5');
  const [captions, setCaptions] = useState('');
  const [importing, setImporting] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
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

  async function addFolder(category: ProjectFolder, parent: string) {
    const name = folderName[category]?.trim();
    if (!name || /[\\/]/.test(name)) {
      setErrors(['Donne un nom de dossier sans barre oblique.']);
      return;
    }
    const path = parent ? `${parent}/${name}` : name;
    setImporting('Création du dossier…');
    setErrors([]);
    try {
      await ensureFolder(category, path);
      setOpenFolders((previous) => ({ ...previous, [category]: path }));
      setFolderName((previous) => ({ ...previous, [category]: '' }));
    } catch (e) {
      setErrors([(e as Error).message]);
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
    if (importedRoot) setOpenFolders((previous) => ({ ...previous, [folder]: importedRoot }));
  }

  async function generate() {
    setSubmitting(true);
    setResults([]);
    setPollError('');
    const lines = captions.split('\n').map((line) => line.trim()).filter(Boolean);

    for (const video of sources.filter((item) => selected.includes(item.id))) {
      let shuffled: Media[] = [];
      for (let index = 0; index < variants; index++) {
        if (endings.length && index % endings.length === 0) shuffled = shuffle(endings);
        const ending = shuffled.length ? shuffled[index % shuffled.length] : undefined;
        const track = tracks.length ? tracks[index % tracks.length] : undefined;
        const variant = index + 1;
        const caption = lines[index] ?? `${video.name.replace(/\.[^.]+$/, '')} · Variante ${variant}`;
        const project = emptyProject(video.duration);
        project.filter.preset = filters[index].id;
        project.texts = [newText(caption, video.width >= video.height ? 7 : 4, { start: 0, end: video.duration })];
        const result: Result = { video, ending, variant };
        try {
          const images = await renderProjectTexts(video, project);
          result.job = await startRender(video.id, track?.id ?? null, project, images, ending?.id);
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
      {importMode && <section className="batch-card toolbar-import" aria-label="Import dans le projet">
        <div className="batch-header">
          <h2>{importMode === 'files' ? 'Importer des fichiers' : 'Importer un dossier'}</h2>
          <button type="button" className="ghost" onClick={onCloseImport}>Fermer</button>
        </div>
        <div className="batch-row">
          <label>Type de média
            <select value={importCategory} disabled={busy} onChange={(event) => {
              setImportCategory(event.target.value as ProjectFolder);
              setImportDestination('');
            }}>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
            </select>
          </label>
          <label>Destination
            <select value={importDestination} disabled={busy} onChange={(event) => setImportDestination(event.target.value)}>
              <option value="">Racine (sans dossier)</option>
              {mediaFolders.filter((folder) => folder.category === importCategory).map((folder) => (
                <option key={folder.path} value={folder.path}>{folder.path}</option>
              ))}
            </select>
          </label>
          <label>{importMode === 'files' ? 'Choisir les fichiers' : 'Choisir le dossier'}
            <input key={importMode} type="file" multiple disabled={busy}
              {...(importMode === 'directory' ? { webkitdirectory: '' } : { accept: categories.find((category) => category.id === importCategory)?.accept })}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = '';
                if (files.length) void importFiles(files, importCategory, importDestination, importMode === 'directory');
              }} />
          </label>
        </div>
      </section>}
      <div className="batch-folders">
        {categories.map((category) => {
          const paths = mediaFolders.filter((folder) => folder.category === category.id)
            .map((folder) => folder.path).sort((left, right) => left.localeCompare(right, 'fr'));
          const opened = openFolders[category.id];
          const destination = opened ?? '';
          const items = media.filter((item) => item.folder === category.id &&
            (opened === undefined || (item.folderPath ?? '') === opened));
          const folderOptions = <>
            <option value="">Racine (sans dossier)</option>
            {paths.map((path) => <option key={path} value={path}>{path}</option>)}
          </>;
          return (
            <section className="batch-card" key={category.id}>
              <h2>{category.label}</h2>
              <label>Dossier ouvert
                <select value={opened ?? '/'} disabled={busy} onChange={(event) => {
                  const path = event.target.value;
                  setOpenFolders((previous) => ({ ...previous, [category.id]: path === '/' ? undefined : path }));
                }}>
                  <option value="/">Tous les dossiers</option>
                  {folderOptions}
                </select>
              </label>
              <form className="batch-row folder-create" onSubmit={(event) => { event.preventDefault(); void addFolder(category.id, destination); }}>
                <label>Nom du nouveau dossier
                  <input value={folderName[category.id] ?? ''} maxLength={255} disabled={busy}
                    onChange={(event) => setFolderName((previous) => ({ ...previous, [category.id]: event.target.value }))} />
                </label>
                <button disabled={busy || !folderName[category.id]?.trim()}>Créer le dossier</button>
              </form>
              <p className="muted">Destination des imports · {destination || 'Racine'}</p>
              <label className="batch-upload">Importer des fichiers
                <input type="file" multiple accept={category.accept} disabled={busy} onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = '';
                  if (files.length) void importFiles(files, category.id, destination, false);
                }} />
              </label>
              <label className="batch-upload">Importer un dossier
                <input type="file" {...{ webkitdirectory: '' }} multiple disabled={busy} onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = '';
                  if (files.length) void importFiles(files, category.id, destination, true);
                }} />
              </label>
              {category.id === 'sources' && items.length > 0 && <div className="batch-row">
                <button disabled={busy} onClick={() => setSelected((ids) => [...new Set([...ids, ...items.map((item) => item.id)])])}>Sélectionner les vidéos affichées</button>
                <button disabled={busy} onClick={() => setSelected((ids) => ids.filter((id) => !items.some((item) => item.id === id)))}>Désélectionner les vidéos affichées</button>
              </div>}
              <ul className="batch-files project-media-files">
                {items.map((item) => (
                  <li key={item.id}>
                    <div className="batch-row">
                      {category.id === 'sources' ? <>
                        <label><input type="checkbox" checked={selected.includes(item.id)} disabled={busy}
                          onChange={(event) => setSelected(event.target.checked ? [...selected, item.id] : selected.filter((value) => value !== item.id))} /> {item.name}</label>
                        <button type="button" onClick={() => onEdit(item, tracks)}>Monter</button>
                      </> : <span>{item.name}</span>}
                    </div>
                    <label>Déplacer le fichier
                      <select value={item.folderPath ?? ''} disabled={busy}
                        aria-label={`Déplacer ${item.name}`}
                        onChange={(event) => void moveFile(item, event.target.value)}>
                        {folderOptions}
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {importing && <p role="status">{importing}</p>}
      {errors.length > 0 && <ul className="error" role="alert">{errors.map((message, index) => <li key={index}>{message}</li>)}</ul>}
      <section className="batch-card">
        <h2>Générer les variantes</h2>
        <p className="muted">{selected.length} source(s) sélectionnée(s) · {tracks.length} musique(s) · {endings.length} vidéo(s) de fin dans le projet</p>
        <label>Nombre de variantes par vidéo
          <input type="number" min={1} max={filters.length} value={count} disabled={busy} onChange={(e) => setCount(e.target.value)} />
        </label>
        <label>Textes à afficher (facultatif, un par variante)
          <textarea rows={4} value={captions} disabled={busy} onChange={(e) => setCaptions(e.target.value)} />
        </label>
        <p className="muted">Les textes manquants sont générés à partir du nom de la vidéo. Chaque variante reçoit un filtre différent.</p>
        {validCount && tracks.length < variants && <p className="muted">
          {tracks.length ? 'Les musiques se répètent si elles sont moins nombreuses que les variantes.' : 'Importe des musiques pour en ajouter aux variantes.'}
        </p>}
        {endings.length === 0 && <p className="muted">Importe des vidéos de fin pour en tirer une au hasard par export.</p>}
        <button className="primary" disabled={busy || running || !selected.length || !validCount} onClick={() => void generate()}>
          {submitting ? 'Envoi des variantes…' : running ? 'Rendus en cours…' : `Générer ${validCount ? selected.length * variants : ''} exports`}
        </button>
      </section>
      {results.length > 0 && <section className="batch-card">
        <h2>Exports</h2>
        <p role="status">{results.filter(({ job }) => job?.status === 'done').length} terminés sur {results.length}</p>
        {pollError && <p className="error">{pollError}</p>}
        <ul className="batch-files">
          {results.map(({ video, ending, variant, job, error }) => (
            <li key={`${video.id}-${variant}`}>
              <span>{video.name} · Variante {variant}{ending && <small>Fin sélectionnée · {ending.name}</small>}</span>
              {error || job?.status === 'error' ? <span className="error">{error ?? job?.error}</span>
                : job?.status === 'done' ? <a className="button" href={downloadUrl(job.id)} download>Télécharger</a>
                  : <span>{job?.status === 'running' ? `${Math.round(job.progress * 100)} %` : 'En attente'}</span>}
            </li>
          ))}
        </ul>
      </section>}
    </>
  );
}

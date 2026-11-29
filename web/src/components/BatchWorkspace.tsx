import { useEffect, useState } from 'react';
import { FILTER_PRESETS } from '../../../shared/filters.js';
import { createProject, downloadUrl, getJobStatuses, listProjectMedia, listProjects, startRender, uploadMedia } from '../api';
import { emptyProject, newText } from '../projectDefaults';
import { renderProjectTexts } from '../textRender';
import type { BatchProject, Job, Media, ProjectFolder } from '../types';
import { ThemeToggle } from './ThemeToggle';

const filters = FILTER_PRESETS.filter((preset) => preset.id !== 'none');
const folders: { id: ProjectFolder; label: string; accept: string }[] = [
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

export function BatchWorkspace({ onEdit }: { onEdit: (video: Media) => void }) {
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
      <header className="batch-header"><h1>Monteur Vidéo</h1><ThemeToggle /></header>
      <section className="batch-card">
        <h2>Projets</h2>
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
        {error && <p className="error" role="alert">{error} <button onClick={() => setRetry((n) => n + 1)}>Actualiser</button></p>}
      </section>
      {projects.map((item) => (
        <div hidden={active !== item.id} key={item.id}>
          <ProjectBatch id={item.id} active={active === item.id} onEdit={onEdit} />
        </div>
      ))}
    </main>
  );
}

function ProjectBatch({ id, active, onEdit }: { id: string; active: boolean; onEdit: (video: Media) => void }) {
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
    listProjectMedia(id).then((items) => {
      if (!current) return;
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

  async function importFiles(files: File[], folder: ProjectFolder) {
    setErrors([]);
    const failures: string[] = [];
    for (const [index, file] of files.entries()) {
      const label = `Import ${index + 1}/${files.length} · ${file.name}`;
      setImporting(label);
      try {
        const item = await uploadMedia(file, (p) => setImporting(`${label} · ${Math.round(p * 100)} %`), { projectId: id, folder });
        setMedia((items) => [...(items ?? []), item]);
        if (folder === 'sources') setSelected((ids) => [...ids, item.id]);
      } catch (e) {
        failures.push(`${file.name} · ${(e as Error).message}`);
      }
    }
    setImporting('');
    setErrors(failures);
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
      <div className="batch-folders">
        {folders.map((folder) => {
          const items = media.filter((item) => item.folder === folder.id);
          return (
            <section className="batch-card" key={folder.id}>
              <h2>{folder.label}</h2>
              <label className="batch-upload">Importer des fichiers
                <input type="file" multiple accept={folder.accept} disabled={busy} onChange={(e) => {
                  const files = Array.from(e.currentTarget.files ?? []);
                  e.currentTarget.value = '';
                  if (files.length) void importFiles(files, folder.id);
                }} />
              </label>
              {folder.id === 'sources' && items.length > 0 && <div className="batch-row">
                <button disabled={busy} onClick={() => setSelected(items.map((item) => item.id))}>Tout sélectionner</button>
                <button disabled={busy} onClick={() => setSelected([])}>Désélectionner</button>
              </div>}
              <ul className="batch-files">
                {items.map((item) => (
                  <li key={item.id}>
                    {folder.id === 'sources' ? <>
                      <label><input type="checkbox" checked={selected.includes(item.id)} disabled={busy}
                        onChange={(e) => setSelected(e.target.checked ? [...selected, item.id] : selected.filter((value) => value !== item.id))} /> {item.name}</label>
                      <button onClick={() => onEdit(item)}>Monter</button>
                    </> : item.name}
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

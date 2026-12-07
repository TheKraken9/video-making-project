import { useState } from 'react';
import { ProjectDialog } from './ProjectDialog';
import { formatTime } from '../utils';
import type { Media, MediaFolder, ProjectFolder } from '../types';

export const mediaCategories: { id: ProjectFolder; label: string; accept: string }[] = [
  { id: 'sources', label: 'Vidéos sources', accept: 'video/*' },
  { id: 'endings', label: 'Vidéos de fin', accept: 'video/*' },
  { id: 'music', label: 'Musiques', accept: 'audio/*' },
];

export interface ExplorerLocation {
  category: ProjectFolder;
  path: string;
}

interface Props {
  location: ExplorerLocation;
  folders: MediaFolder[];
  media: Media[];
  selected: string[];
  busy: boolean;
  onNavigate: (location: ExplorerLocation) => void;
  onCreate: (name: string) => Promise<string | null>;
  onRename: (target: { item: Media } | { path: string }, name: string) => Promise<string | null>;
  folderSourceCount: number;
  canRegenerate: boolean;
  onRegenerate: () => void;
  onOpenImport: () => void;
  status: string;
  onSelect: (ids: string[], checked: boolean) => void;
  onMove: (item: Media, path: string) => void;
  onEdit: (item: Media) => void;
}

const folderName = (path: string) => path.split('/').at(-1) ?? '';
const parentPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const byName = (left: string, right: string) => left.localeCompare(right, 'fr', { numeric: true });

export function ProjectExplorer({ location, folders, media, selected, busy, onNavigate, onCreate, onRename, folderSourceCount, canRegenerate, onRegenerate, onOpenImport, status, onSelect, onMove, onEdit }: Props) {
  const [naming, setNaming] = useState<'create' | { item: Media } | { path: string } | null>(null);
  const [sort, setSort] = useState('name-asc');
  const [name, setName] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);
  const [moving, setMoving] = useState<Media | null>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const category = mediaCategories.find((entry) => entry.id === location.category)!;
  const paths = folders.filter((folder) => folder.category === category.id).map((folder) => folder.path).sort(byName);
  const pathsByParent = new Map<string, string[]>();
  for (const path of paths) {
    const parent = parentPath(path);
    const siblings = pathsByParent.get(parent) ?? [];
    siblings.push(path);
    pathsByParent.set(parent, siblings);
  }
  const children = [...(pathsByParent.get(location.path) ?? [])];
  if (sort === 'name-desc') children.reverse();

  function treePaths(parent: string): string[] {
    return (pathsByParent.get(parent) ?? []).flatMap((path) => [path, ...treePaths(path)]);
  }
  const items = media.filter((item) => item.folder === category.id && (item.folderPath ?? '') === location.path)
    .sort((left, right) => {
      if (sort === 'duration-asc') return left.duration - right.duration || byName(left.name, right.name);
      if (sort === 'duration-desc') return right.duration - left.duration || byName(left.name, right.name);
      return sort === 'name-desc' ? byName(right.name, left.name) : byName(left.name, right.name);
    });
  const isSource = category.id === 'sources';
  const selectedIds = new Set(selected);
  const parts = location.path ? location.path.split('/') : [];
  const allSelected = items.length > 0 && items.every((item) => selectedIds.has(item.id));

  function navigate(path: string) {
    setNaming(null);
    setName('');
    onNavigate({ category: category.id, path });
  }

  return (
    <section className="project-explorer" aria-label="Explorateur de médias">
      {naming && <ProjectDialog title={naming === 'create' ? 'Nouveau dossier' : 'Renommer'}
        subtitle={naming === 'create' ? [category.label, location.path].filter(Boolean).join(' / ') : undefined}
        onClose={() => { if (!busy) { setNaming(null); setName(''); } }}>
        <form onSubmit={async (event) => {
          event.preventDefault();
          const error = await (naming === 'create' ? onCreate(name) : onRename(naming, name));
          setFolderError(error);
          if (!error) { setNaming(null); setName(''); }
        }}>
          <div className="project-dialog-body">
            <label>{naming !== 'create' && 'item' in naming ? 'Nom du fichier' : 'Nom du dossier'}
              <input type="text" value={name} disabled={busy} maxLength={255} autoFocus required
                aria-invalid={Boolean(folderError)} onChange={(event) => { setName(event.target.value); setFolderError(null); }} />
            </label>
            {folderError && <p className="error" role="alert">{folderError}</p>}
          </div>
          <footer className="project-dialog-footer">
            <button type="button" className="ghost" disabled={busy} onClick={() => { setNaming(null); setName(''); }}>Annuler</button>
            <button type="submit" className="primary" disabled={busy || !name.trim()}>{naming === 'create' ? 'Créer le dossier' : 'Enregistrer'}</button>
          </footer>
        </form>
      </ProjectDialog>}
      {moving && <ProjectDialog title="Déplacer le fichier" subtitle={moving.name} onClose={() => setMoving(null)}>
        <form onSubmit={(event) => {
          event.preventDefault();
          if (destination === null) return;
          onMove(moving, destination);
          setMoving(null);
        }}>
          <div className="project-dialog-body">
            <label>Dossier de destination
              <select value={destination ?? '/'} onChange={(event) => setDestination(event.target.value === '/' ? null : event.target.value)}>
                <option value="/" disabled>Choisir un dossier</option>
                {location.path && <option value="">Racine</option>}
                {paths.filter((path) => path !== location.path).map((path) => <option key={path} value={path}>{path}</option>)}
              </select>
            </label>
          </div>
          <footer className="project-dialog-footer">
            <button type="button" className="ghost" onClick={() => setMoving(null)}>Annuler</button>
            <button type="submit" className="primary" disabled={destination === null}>Déplacer</button>
          </footer>
        </form>
      </ProjectDialog>}
      <div className="explorer-commands">
        <h2>Médias</h2>
        <div className="explorer-toolbar-actions">
          <button type="button" disabled={busy} onClick={() => { setFolderError(null); setName(''); setNaming('create'); }}>＋ Nouveau dossier</button>
          <button type="button" className="primary" disabled={busy} onClick={onOpenImport}>Importer…</button>
          {folderSourceCount > 0 && <button type="button" disabled={busy || !canRegenerate}
            title={`${folderSourceCount} vidéo(s) dans ce dossier et ses sous-dossiers`} onClick={onRegenerate}>Régénérer ce dossier</button>}
        </div>
      </div>
      <nav className="explorer-address" aria-label="Emplacement du dossier">
        <button type="button" className="ghost" disabled={busy || !location.path} onClick={() => navigate(parentPath(location.path))}
          aria-label="Dossier parent" title="Dossier parent">↑</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => navigate('')}
          aria-current={!location.path ? 'location' : undefined}>{category.label}</button>
        {parts.map((part, index) => (
          <span key={index}>
            <span aria-hidden="true" className="muted">›</span>
            <button type="button" className="ghost" disabled={busy} onClick={() => navigate(parts.slice(0, index + 1).join('/'))}
              aria-current={index === parts.length - 1 ? 'location' : undefined}>{part}</button>
          </span>
        ))}
        <label className="explorer-sort">Trier par
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="name-asc">Nom · A–Z</option>
            <option value="name-desc">Nom · Z–A</option>
            <option value="duration-asc">Durée croissante</option>
            <option value="duration-desc">Durée décroissante</option>
          </select>
        </label>
      </nav>
      <div className="explorer-body">
        <nav className="explorer-tree" aria-label="Dossiers de médias">
          {mediaCategories.map((entry) => {
            const active = entry.id === category.id;
            return <div className="explorer-branch" key={entry.id}>
              <button type="button" className="ghost explorer-tree-item" disabled={busy} aria-current={active && !location.path ? 'location' : undefined}
                onClick={() => { setNaming(null); setName(''); onNavigate({ category: entry.id, path: '' }); }}>
                <span aria-hidden="true">{active ? '⌄' : '›'}</span>{entry.label}
              </button>
              {active && treePaths('').map((path) => (
                <button type="button" className="ghost explorer-tree-item" key={path} disabled={busy} title={path}
                  style={{ paddingInlineStart: 12 + 12 * Math.min(path.split('/').length, 8) }}
                  aria-current={location.path === path ? 'location' : undefined} onClick={() => navigate(path)}>
                  <span className="explorer-folder-icon" aria-hidden="true" /><span>{folderName(path)}</span>
                </button>
              ))}
            </div>;
          })}
        </nav>
        <div className="explorer-content">
          {children.length || items.length ? (
            <table className="explorer-table" aria-label="Contenu du dossier">
              <thead><tr>
                <th scope="col">{isSource && items.length > 0 && <input type="checkbox" checked={allSelected} disabled={busy}
                  aria-label="Sélectionner toutes les vidéos de ce dossier" onChange={(event) => onSelect(items.map((item) => item.id), event.target.checked)} />} Nom</th>
                <th scope="col">Type</th>
                <th scope="col">Durée</th>
                <th scope="col">Actions</th>
              </tr></thead>
              <tbody>
                {children.map((path) => <tr key={path} className="explorer-folder-row">
                  <td><button type="button" className="explorer-name" disabled={busy} onClick={() => navigate(path)}>
                    <span className="explorer-folder-icon" aria-hidden="true" /><span>{folderName(path)}</span>
                  </button></td>
                  <td>Dossier</td><td>—</td>
                  <td><button type="button" className="ghost small" aria-label={`Renommer le dossier ${folderName(path)}`} disabled={busy}
                    onClick={() => { setFolderError(null); setName(folderName(path)); setNaming({ path }); }}>Renommer</button></td>
                </tr>)}
                {items.map((item) => <tr key={item.id}>
                  <td><label className="explorer-name">{isSource && <input type="checkbox" checked={selectedIds.has(item.id)} disabled={busy}
                    onChange={(event) => onSelect([item.id], event.target.checked)} />}{item.name}</label></td>
                  <td>{item.kind === 'audio' ? 'Audio' : 'Vidéo'}</td>
                  <td>{formatTime(item.duration)}</td>
                  <td><div className="explorer-file-actions">
                    {isSource && <button type="button" className="ghost" onClick={() => onEdit(item)}>Monter</button>}
                    <button type="button" className="ghost small" aria-label={`Renommer ${item.name}`} disabled={busy}
                      onClick={() => { setFolderError(null); setName(item.name); setNaming({ item }); }}>Renommer</button>
                    <button type="button" className="ghost small" aria-label={`Déplacer ${item.name}`}
                      disabled={busy || !paths.length} onClick={() => { setDestination(null); setMoving(item); }}>Déplacer</button>
                  </div></td>
                </tr>)}
              </tbody>
            </table>
          ) : <p className="explorer-empty">Ce dossier est vide.</p>}
        </div>
      </div>
      <footer className="explorer-status"><span role="status">{status || `${children.length + items.length} élément${children.length + items.length === 1 ? '' : 's'}`}</span>

        {selected.length > 0 && <span>{selected.length} source{selected.length === 1 ? '' : 's'} sélectionnée{selected.length === 1 ? '' : 's'} dans la collection</span>}
      </footer>
    </section>
  );
}

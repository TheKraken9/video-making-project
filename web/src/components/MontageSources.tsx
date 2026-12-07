import { useState } from 'react';
import type { Media, MediaFolder } from '../types';

export function MontageSources({ sources, folders, selected, busy, onSelect, onEdit, onRegenerate }: {
  sources: Media[];
  folders: MediaFolder[];
  selected: string[];
  busy: boolean;
  onSelect: (ids: string[], checked: boolean) => void;
  onEdit: (source: Media) => void;
  onRegenerate: (sources: Media[]) => void;
}) {
  const [path, setPath] = useState('');
  const paths = folders.filter((folder) => folder.category === 'sources').map((folder) => folder.path).sort((a, b) => a.localeCompare(b, 'fr'));
  const current = paths.includes(path) ? path : '';
  const inScope = sources.filter((source) => !current || source.folderPath === current || source.folderPath?.startsWith(`${current}/`));
  const all = inScope.length > 0 && inScope.every((source) => selected.includes(source.id));

  return <section className="montage-card montage-sources" aria-label="Choisir les vidéos sources">
    <header><h2>Vidéos sources</h2><span>{selected.length} sélectionnée{selected.length === 1 ? '' : 's'}</span></header>
    {sources.length === 0 ? <p className="hint">Importe des vidéos dans la Bibliothèque pour créer des variantes.</p> : <>
      <label className="montage-folder">Dossier
        <select value={current} onChange={(event) => setPath(event.target.value)}>
          <option value="">Tous les dossiers</option>
          {paths.map((folder) => <option key={folder} value={folder}>{folder}</option>)}
        </select>
      </label>
      {inScope.length > 0 && <label className="montage-check montage-check-all">
        <input type="checkbox" disabled={busy} checked={all} onChange={(event) => onSelect(inScope.map((source) => source.id), event.target.checked)} />
        Sélectionner les vidéos affichées
      </label>}
      <ul className="montage-source-list">
        {inScope.map((source) => <li key={source.id}>
          <label className="montage-check">
            <input type="checkbox" disabled={busy} checked={selected.includes(source.id)}
              onChange={(event) => onSelect([source.id], event.target.checked)} />
            <span title={source.name}>{source.name}</span>
          </label>
          <button type="button" className="ghost small" aria-label={`Monter ${source.name}`} onClick={() => onEdit(source)}>Monter</button>
        </li>)}
      </ul>
      {current && <button type="button" disabled={busy || !inScope.length}
        onClick={() => onRegenerate(inScope)}>Régénérer ce dossier</button>}
    </>}
  </section>;
}

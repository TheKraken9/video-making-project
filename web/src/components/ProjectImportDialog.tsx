import { useRef, useState } from 'react';
import type { MediaFolder, ProjectFolder } from '../types';
import { mediaCategories, type ExplorerLocation } from './ProjectExplorer';
import { ProjectDialog } from './ProjectDialog';

export type ProjectImportMode = 'files' | 'directory';

export function ProjectImportDialog({ initialMode, location, folders, onClose, onImport }: {
  initialMode: ProjectImportMode;
  location: ExplorerLocation;
  folders: MediaFolder[];
  onClose: () => void;
  onImport: (files: File[], category: ProjectFolder, path: string, directory: boolean) => void;
}) {
  const [mode, setMode] = useState(initialMode);
  const [category, setCategory] = useState(location.category);
  const [path, setPath] = useState(location.path);
  const input = useRef<HTMLInputElement>(null);
  const wholeFolder = mode === 'directory';

  return (
    <ProjectDialog title="Importer des médias" onClose={onClose}>
      <div className="project-dialog-body">
        <div className="import-mode" role="group" aria-label="Mode d’import">
          <button type="button" aria-pressed={!wholeFolder} onClick={() => setMode('files')}>Fichiers</button>
          <button type="button" aria-pressed={wholeFolder} onClick={() => setMode('directory')}>Dossier entier</button>
        </div>
        <div className="import-fields">
          <label>Type de média
            <select value={category} onChange={(event) => {
              const next = event.target.value as ProjectFolder;
              setCategory(next);
              setPath(next === location.category ? location.path : '');
            }}>
              {mediaCategories.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
            </select>
          </label>
          <label>Destination
            <select value={path} onChange={(event) => setPath(event.target.value)}>
              <option value="">Racine</option>
              {folders.filter((folder) => folder.category === category).map((folder) => (
                <option key={folder.path} value={folder.path}>{folder.path}</option>
              ))}
            </select>
          </label>
        </div>
        {wholeFolder && <p className="hint">L’arborescence du dossier sera conservée.</p>}
        <input ref={input} key={mode} hidden type="file" multiple
          {...(wholeFolder ? { webkitdirectory: '' } : { accept: mediaCategories.find((entry) => entry.id === category)?.accept })}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            if (files.length) {
              onClose();
              onImport(files, category, path, wholeFolder);
            }
          }} />
      </div>
      <footer className="project-dialog-footer">
        <button type="button" className="ghost" onClick={onClose}>Annuler</button>
        <button type="button" className="primary" onClick={() => input.current?.click()}>
          {wholeFolder ? 'Choisir le dossier' : 'Choisir les fichiers'}
        </button>
      </footer>
    </ProjectDialog>
  );
}

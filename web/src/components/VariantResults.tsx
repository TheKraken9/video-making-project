import { ProgressBar } from './ProgressBar';
import { downloadUrl } from '../api';
import type { Job, Media } from '../types';

export interface VariantResult {
  video: Media;
  ending?: Media;
  endingBefore: boolean;
  track?: Media;
  caption: string;
  filter: string;
  variant: number;
  job?: Job;
  error?: string;
}

export function VariantResults({ results, pollError, activeId, onPreview }: {
  results: VariantResult[];
  pollError: string;
  activeId?: string;
  onPreview: (result: VariantResult) => void;
}) {
  const groups = new Map<string, VariantResult[]>();
  for (const result of results) {
    const group = groups.get(result.video.id) ?? [];
    group.push(result);
    groups.set(result.video.id, group);
  }
  const ready = results.filter(({ job }) => job?.status === 'done').length;

  return <section className="montage-card montage-variants" aria-label="Variantes par vidéo">
    <header><h2>Variantes</h2>{results.length > 0 && <span role="status">{ready} sur {results.length} prêtes</span>}</header>
    {!results.length && <p className="hint">Les vidéos générées apparaîtront ici.</p>}
    {pollError && <p className="error">{pollError}</p>}
    {[...groups.values()].map((group) => (
      <details key={group[0].video.id} className="montage-variant-group" open>
        <summary title={group[0].video.name}>{group[0].video.name}</summary>
        <ul>
          {group.map((result) => {
            const { variant, job, error } = result;
            const status = error || job?.status === 'error' ? 'Échec'
              : job?.status === 'done' ? 'Prête'
                : job?.status === 'running' ? 'Rendu' : 'En attente';
            return <li key={variant}>
              <button type="button" className="montage-variant-item" disabled={job?.status !== 'done'}
                aria-current={job && job.id === activeId ? 'true' : undefined}
                onClick={() => onPreview(result)}>
                <strong>Variante {variant}</strong><span>{status}</span>
              </button>
              {job?.status === 'running' && <ProgressBar label={`Rendu de la variante ${variant}`} value={job.progress} compact />}
              {(error || job?.error) && <p className="error">{error ?? job?.error}</p>}
            </li>;
          })}
        </ul>
      </details>
    ))}
  </section>;
}

export function VariantDetails({ result }: { result: VariantResult }) {
  return <section className="montage-card variant-details" aria-label="Réglages de la variante">
    <header><h2>Variante {result.variant}</h2></header>
    <dl>
      <dt>Source</dt><dd>{result.video.name}</dd>
      <dt>Texte</dt><dd>{result.caption}</dd>
      <dt>Filtre</dt><dd>{result.filter}</dd>
      <dt>Musique</dt><dd>{result.track?.name ?? 'Aucune piste ajoutée'}</dd>
      {result.ending && <><dt>Clip associé</dt><dd>{result.ending.name} · {result.endingBefore ? 'au début' : 'à la fin'}</dd></>}
    </dl>
    {result.job && <a className="button primary" href={downloadUrl(result.job.id)} download>Télécharger</a>}
  </section>;
}

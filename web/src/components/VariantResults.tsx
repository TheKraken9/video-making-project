import { useState } from 'react';
import { downloadUrl, previewUrl } from '../api';
import type { Job, Media } from '../types';

export interface VariantResult {
  video: Media;
  ending?: Media;
  endingBefore: boolean;
  track?: Media;
  endingTrack?: Media;
  caption: string;
  filter: string;
  variant: number;
  job?: Job;
  error?: string;
}

export function VariantResults({ id, results, pollError }: { id: string; results: VariantResult[]; pollError: string }) {
  const [preview, setPreview] = useState<string | null>(null);
  const groups = new Map<string, VariantResult[]>();
  for (const result of results) {
    const group = groups.get(result.video.id) ?? [];
    group.push(result);
    groups.set(result.video.id, group);
  }

  return (
    <section id={id} className="batch-card variant-results" tabIndex={-1} aria-label="Variantes par vidéo">
      <div className="variant-section-heading">
        <h2>Variantes par vidéo</h2>
        <span className="muted" role="status">{results.filter(({ job }) => job?.status === 'done').length} sur {results.length} prêtes</span>
      </div>
      {pollError && <p className="error">{pollError}</p>}
      {[...groups.values()].map((group) => (
        <details key={group[0].video.id} className="variant-group" open>
          <summary>
            <strong>{group[0].video.name}</strong>
            <span className="muted">{group.length} variante{group.length === 1 ? '' : 's'}</span>
          </summary>
          <div className="variant-grid">
            {group.map(({ video, ending, endingBefore, track, endingTrack, variant, job, error, caption, filter }) => {
              const active = job?.id === preview;
              const status = error || job?.status === 'error' ? 'Échec'
                : job?.status === 'done' ? 'Prête'
                  : job?.status === 'running' ? `${Math.round(job.progress * 100)} %` : 'En attente';
              return <article className="variant-card" key={variant}>
                <header><h3>Variante {variant}</h3><span className={status === 'Échec' ? 'error' : 'muted'}>{status}</span></header>
                <p className="variant-caption">{caption}</p>
                <dl>
                  <div><dt>Filtre</dt><dd>{filter}</dd></div>
                  {ending && <div><dt>Ordre</dt><dd>{endingBefore
                    ? `${ending.name} → ${video.name}`
                    : `${video.name} → ${ending.name}`}</dd></div>}
                  {track && <div><dt>Musique source</dt><dd>{track.name}</dd></div>}
                  {endingTrack && <div><dt>Musique associée</dt><dd>{endingTrack.name}</dd></div>}
                </dl>
                {(error || job?.error) && <p className="error">{error ?? job?.error}</p>}
                {job?.status === 'done' && <>
                  {active && <video className="variant-player" controls autoPlay preload="metadata" src={previewUrl(job.id)}
                    aria-label={`Aperçu de ${video.name}, variante ${variant}`} />}
                  <div className="variant-actions">
                    <button type="button" aria-expanded={active} onClick={() => setPreview(active ? null : job.id)}>
                      {active ? 'Fermer l’aperçu' : 'Voir la vidéo'}
                    </button>
                    <a className="button primary" href={downloadUrl(job.id)} download>Télécharger</a>
                  </div>
                </>}
              </article>;
            })}
          </div>
        </details>
      ))}
    </section>
  );
}

import { useEffect, useState } from 'react';
import { downloadUrl, getJob, startRender } from '../api';
import { cropRect, outputSize } from '../frame';
import { ensureFonts, renderTextPng } from '../textRender';
import type { Job, Media, Project } from '../types';

function Hash({ label, value }: { label: string; value: string }) {
  return (
    <div className="hash">
      <span className="field-label">{label}</span>
      <code title={value}>
        {value.slice(0, 16)}…{value.slice(-8)}
      </code>
    </div>
  );
}

export function ExportPanel({ video, music, project }: { video: Media; music: Media | null; project: Project }) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = job?.status === 'queued' || job?.status === 'running';

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(async () => {
      try {
        setJob(await getJob(job!.id));
      } catch (e) {
        setError((e as Error).message);
        setJob(null);
      }
    }, 600);
    return () => clearInterval(timer);
  }, [busy, job?.id]);

  const render = async () => {
    setError(null);
    try {
      // Textes rendus en images à la taille de la vidéo finale : identiques à l'aperçu
      const crop = cropRect(video.width, video.height, project.edit.aspect);
      const frame = outputSize(crop.w, crop.h, project.edit.aspect);
      await ensureFonts(project.texts);
      const images = project.texts
        .filter((t) => t.text.trim())
        .map((t) => ({ image: renderTextPng(t, frame.width, frame.height), start: t.start, end: t.end }));
      setJob(await startRender(video.id, music?.id ?? null, project, images));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const { segments, speed } = project.edit;
  const trimStart = segments[0].start;
  const trimEnd = segments[segments.length - 1].end;
  const summary = [
    ...(speed !== 1 ? [`vitesse ×${speed}`] : []),
    ...(segments.length > 1 ? [`${segments.length} morceaux`] : trimStart > 0.01 || trimEnd < video.duration - 0.01 ? ['vidéo coupée'] : []),
    ...(project.filter.preset !== 'none' ? [`filtre « ${project.filter.preset} »`] : []),
    `${project.texts.length} texte(s)`,
    project.saturation.enabled ? `saturation ${project.saturation.level}/10` : 'sans saturation',
    `${project.censors.length} zone(s)`,
    `${project.bleeps.length} bip(s)`,
    music ? 'musique' : 'sans musique',
  ].join(' · ');

  return (
    <div className="panel">
      <p className="muted">{summary}</p>
      <p className="hint">
        Chaque export est réencodé, sans les métadonnées d'origine, avec un identifiant unique : le fichier obtenu a toujours une
        empreinte (SHA-256) différente.
      </p>
      <button type="button" className="primary block big" disabled={busy} onClick={render}>
        {busy ? 'Rendu en cours…' : '⬇ Générer la vidéo'}
      </button>

      {busy && (
        <div className="progress" role="progressbar" aria-valuenow={Math.round(job!.progress * 100)}>
          <div style={{ width: `${Math.max(2, job!.progress * 100)}%` }} />
          <span>{job!.status === 'queued' ? 'En attente…' : `${Math.round(job!.progress * 100)} %`}</span>
        </div>
      )}

      {(error || job?.status === 'error') && <p className="error">Échec du rendu : {error || job?.error}</p>}

      {job?.status === 'done' && job.output && (
        <div className="result">
          <a className="button primary block" href={downloadUrl(job.id)} download>
            Télécharger la vidéo (MP4)
          </a>
          <Hash label="Empreinte d'origine" value={job.sourceSha256} />
          <Hash label="Nouvelle empreinte" value={job.output.sha256} />
          <div className="hash">
            <span className="field-label">Identifiant unique</span>
            <code>{job.output.fingerprintId}</code>
          </div>
        </div>
      )}
    </div>
  );
}

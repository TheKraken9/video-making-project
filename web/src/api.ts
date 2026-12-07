import type { BatchProject, Generation, Job, Media, MediaFolder, Project, ProjectFolder } from './types';

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Erreur ${res.status}`);
  return body as T;
}

/** Envoie un fichier avec suivi de progression (0..1). */
export function uploadMedia(file: File, onProgress: (p: number) => void, target?: { projectId: string; folder: ProjectFolder; folderPath?: string }): Promise<Media> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', target ? `/api/projects/${target.projectId}/media/${target.folder}?path=${encodeURIComponent(target.folderPath ?? '')}` : '/api/media');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let body: any = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* réponse non JSON */
      }
      if (xhr.status === 200) resolve(body);
      else reject(new Error(body.error || `Erreur ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('Connexion au serveur impossible.'));
    const form = new FormData();
    form.append('displayName', file.name);
    form.append('file', file);
    xhr.send(form);
  });
}

export async function listProjects(): Promise<BatchProject[]> {
  return json(await fetch('/api/projects'));
}

const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export async function createGeneration(videoIds: string[], variantCount: number): Promise<Generation> {
  return json(await fetch('/api/generations', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ videoIds, variantCount, timeZone: localTimeZone() }),
  }));
}

export async function listGenerations(): Promise<Generation[]> {
  return json(await fetch('/api/generations', { cache: 'no-store' }));
}

export const generationFileUrl = (generationId: string, source: string, filename: string, download = false) =>
  `/api/generations/${generationId}/${source}/${encodeURIComponent(filename)}${download ? '?download=1' : ''}`;

export async function listProjectMedia(id: string): Promise<Media[]> {
  return json(await fetch(`/api/projects/${id}/media`));
}

export async function listMediaFolders(id: string): Promise<MediaFolder[]> {
  return json(await fetch(`/api/projects/${id}/folders`));
}

export async function createMediaFolder(id: string, category: ProjectFolder, path: string): Promise<MediaFolder[]> {
  return json(await fetch(`/api/projects/${id}/folders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ category, path }),
  }));
}

export async function moveProjectMedia(id: string, mediaId: string, folderPath: string): Promise<Media> {
  return json(await fetch(`/api/projects/${id}/media/${mediaId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ folderPath }),
  }));
}

export async function renameProjectMedia(id: string, mediaId: string, name: string): Promise<Media> {
  return json(await fetch(`/api/projects/${id}/media/${mediaId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  }));
}

export async function renameMediaFolder(id: string, category: ProjectFolder, path: string, name: string): Promise<{ path: string; folders: MediaFolder[] }> {
  return json(await fetch(`/api/projects/${id}/folders`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ category, path, name }),
  }));
}

export const mediaUrl = (id: string) => `/api/media/${id}`;
export const previewUrl = (jobId: string) => `/api/jobs/${jobId}/preview`;
export const downloadUrl = (jobId: string) => `/api/jobs/${jobId}/download`;

/** Les textes sont envoyés sous forme d'images PNG (rendues par le navigateur). */
export async function startRender(
  videoId: string,
  musicId: string | null,
  project: Project,
  textImages: { image: string; start: number; end: number }[],
  join?: { endingId: string; endingBefore: boolean; keepEndingAudio: boolean; endingMusicId?: string },
  archive?: { generationId: string; variant: number },
): Promise<Job> {
  const res = await fetch('/api/render', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ videoId, ...join, ...project, ...(archive ?? { archiveExport: true, timeZone: localTimeZone() }), texts: textImages, music: { ...project.music, id: musicId } }),
  });
  return json<Job>(res);
}

export async function getJob(id: string): Promise<Job> {
  return json<Job>(await fetch(`/api/jobs/${id}`));
}

export async function getJobStatuses(ids: string[]): Promise<(Job | null)[]> {
  return json(await fetch('/api/jobs/status', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ids }),
  }));
}

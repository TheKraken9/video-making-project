// Outils FFmpeg : analyse d'un fichier, police, empreinte SHA-256.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';

export const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args);
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => reject(new Error(`Impossible de lancer ${cmd} : ${e.message}`)));
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim().split('\n').pop() || `${cmd} a échoué`))));
  });
}

/** Retourne { kind, duration, width, height, hasAudio, hasVideo }. */
export async function probe(filePath) {
  const json = JSON.parse(
    await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath]),
  );
  const streams = json.streams ?? [];
  // Les pochettes d'album (attached_pic) ne comptent pas comme vidéo
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const a = streams.find((s) => s.codec_type === 'audio');
  const duration = Number(json.format?.duration ?? v?.duration ?? a?.duration ?? 0);

  let width = v?.width ?? 0;
  let height = v?.height ?? 0;
  // Vidéos de téléphone tournées : on échange largeur/hauteur
  const rotation = Math.abs(
    Number(v?.side_data_list?.find((d) => d.rotation != null)?.rotation ?? v?.tags?.rotate ?? 0),
  );
  if (rotation === 90 || rotation === 270) [width, height] = [height, width];

  const [fn, fd] = String(v?.avg_frame_rate || v?.r_frame_rate || '0/1').split('/').map(Number);
  const fps = fd ? fn / fd : 0;

  return {
    kind: v ? 'video' : a ? 'audio' : 'unknown',
    fps: Number.isFinite(fps) ? Math.round(fps * 100) / 100 : 0,
    duration: Number.isFinite(duration) ? duration : 0,
    width,
    height,
    hasVideo: Boolean(v),
    hasAudio: Boolean(a),
  };
}

const FONT_CANDIDATES = [
  process.env.FONT_FILE,
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
  '/Library/Fonts/Arial Bold.ttf',
  'C:/Windows/Fonts/arialbd.ttf',
];

/** Première police trouvée, sinon null (FFmpeg utilisera fontconfig). */
export function findFont() {
  return FONT_CANDIDATES.find((f) => f && existsSync(f)) ?? null;
}

export function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(filePath)
      .on('data', (d) => hash.update(d))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

// Morceaux gardés de la vidéo d'origine et conversion des temps :
// « source » = temps dans la vidéo d'origine, « sortie » = temps dans la vidéo finale.
import type { EditSettings, Segment } from './types';

export const keptLength = (segs: Segment[]) => segs.reduce((t, s) => t + (s.end - s.start), 0);

export const outDuration = (edit: EditSettings) => keptLength(edit.segments) / edit.speed;

/** Morceaux en temps de sortie. */
export function outRanges(edit: EditSettings) {
  let acc = 0;
  return edit.segments.map((s) => {
    const start = acc;
    acc += (s.end - s.start) / edit.speed;
    return { id: s.id, start, end: acc, seg: s };
  });
}

/**
 * Temps source -> temps de sortie. Un instant tombé dans une partie supprimée est ramené
 * au début du morceau suivant (ou à la fin de la vidéo).
 */
export function toOut(edit: EditSettings, src: number): number {
  let acc = 0;
  for (const s of edit.segments) {
    if (src < s.start) return acc / edit.speed;
    if (src <= s.end) return (acc + (src - s.start)) / edit.speed;
    acc += s.end - s.start;
  }
  return acc / edit.speed;
}

/** Temps de sortie -> temps source. */
export function toSrc(edit: EditSettings, out: number): number {
  let rest = Math.max(0, out * edit.speed);
  for (const s of edit.segments) {
    const len = s.end - s.start;
    if (rest <= len) return s.start + rest;
    rest -= len;
  }
  const last = edit.segments[edit.segments.length - 1];
  return last ? last.end : 0;
}

/** Pendant la lecture : où doit être la vidéo (saute les parties supprimées), null = fin. */
export function playbackTarget(edit: EditSettings, src: number): number | null {
  for (const s of edit.segments) {
    if (src < s.start - 0.02) return s.start; // dans une partie supprimée : on saute au morceau suivant
    if (src < s.end) return src;
  }
  return null;
}

/** Index du morceau qui contient l'instant source (ou -1). */
export function segmentIndexAt(edit: EditSettings, src: number) {
  return edit.segments.findIndex((s) => src > s.start + 0.05 && src < s.end - 0.05);
}

let n = 0;
export const segmentId = () => `seg-${Date.now().toString(36)}-${n++}`;

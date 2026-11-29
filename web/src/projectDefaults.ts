import { emptyAdjust } from '../../shared/filters.js';
import { segmentId } from './segments';
import type { Project, TextItem } from './types';
import { uid } from './utils';

export const emptyProject = (duration = 0): Project => ({
  edit: { segments: [{ id: segmentId(), start: 0, end: duration }], speed: 1, aspect: 'original', fit: 'crop', posX: 50, posY: 50 },
  filter: { preset: 'none', intensity: 1, adjust: emptyAdjust() },
  texts: [],
  censors: [],
  bleeps: [],
  music: { volume: 0.6, offset: 0, end: null, speed: 1, loop: true, fadeOut: 2, delay: 0, until: null },
  originalVolume: 1,
  beepVolume: 0.3,
  saturation: { enabled: false, level: 7, start: 0, end: duration },
});

export function newText(text: string, size: number, range: { start: number; end: number }): TextItem {
  return {
    id: uid(),
    text,
    x: 50,
    y: 80,
    size,
    font: 'classic',
    bold: true,
    italic: false,
    align: 'center',
    outline: false,
    outlineColor: '#000000',
    background: 'none',
    backgroundColor: '#000000',
    backgroundOpacity: 0.6,
    shadow: false,
    rotation: 0,
    skew: 0,
    opacity: 1,
    color: '#ffffff',
    ...range,
  };
}

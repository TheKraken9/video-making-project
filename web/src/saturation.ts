/** Même formule que server/saturation.js, en filtre CSS pour l'aperçu. */
export function saturationFilter(level: number): string {
  const l = Math.min(10, Math.max(1, level));
  return `brightness(${1 + 0.012 * l}) contrast(${1 + 0.045 * l}) saturate(${1 + 0.8 * l})`;
}

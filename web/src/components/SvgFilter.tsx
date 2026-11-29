import type { ReactNode } from 'react';
import { svgMatrixValues } from '../../../shared/filters.js';

type Op = [string, number];

/**
 * Filtre SVG (invisible) appliqué à la vidéo par `filter: url(#id)`.
 * Même chaîne d'opérations que la table de couleurs FFmpeg, en espace sRGB.
 */
export function SvgFilterDef({ id, ops, sharpen = 0, blurPx = 0 }: { id: string; ops: Op[]; sharpen?: number; blurPx?: number }) {
  const a = sharpen * 0.3;
  return (
    <filter id={id} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
      {ops.map(([name, v], i) => (
        <feColorMatrix key={i} type="matrix" values={svgMatrixValues(name as never, v)} />
      ))}
      {sharpen > 0 && (
        <feConvolveMatrix order="3" preserveAlpha="true" edgeMode="duplicate" kernelMatrix={`0 ${-a} 0 ${-a} ${1 + 4 * a} ${-a} 0 ${-a} 0`} />
      )}
      {blurPx > 0 && <feGaussianBlur stdDeviation={blurPx} edgeMode="duplicate" />}
      {/* filtre vide : passe-plat */}
      {!ops.length && !sharpen && !blurPx && <feOffset dx="0" dy="0" />}
    </filter>
  );
}

export function SvgFilters({ children }: { children: ReactNode }) {
  return (
    <svg width="0" height="0" style={{ position: 'absolute', pointerEvents: 'none' }} aria-hidden="true">
      <defs>{children}</defs>
    </svg>
  );
}

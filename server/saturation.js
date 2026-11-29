// Effet « saturé » : couleurs poussées jusqu'à l'écrêtage, blancs brûlés,
// contenu toujours visible. Même formule que les filtres CSS
// brightness() contrast() saturate() utilisés pour l'aperçu dans le navigateur.

/** Paramètres de l'effet pour un niveau de 1 à 10. */
export function saturationLook(level) {
  const l = Math.min(10, Math.max(1, Number(level) || 1));
  return {
    brightness: 1 + 0.012 * l,
    contrast: 1 + 0.045 * l,
    saturate: 1 + 0.8 * l,
  };
}

/** Table de couleurs 3D (.cube) appliquée par le filtre FFmpeg lut3d. */
export function saturationLut(level, size = 33) {
  const { brightness: b, contrast: c, saturate: s } = saturationLook(level);
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const lines = [`LUT_3D_SIZE ${size}`];
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        // luminosité puis contraste, écrêtés à chaque étape comme dans le navigateur
        const [r, g, bl] = [ri, gi, bi].map((i) => clamp((clamp((i / (size - 1)) * b) - 0.5) * c + 0.5));
        // saturation (matrice CSS saturate)
        const R = (0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * bl;
        const G = (0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * bl;
        const B = (0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * bl;
        lines.push(`${clamp(R).toFixed(4)} ${clamp(G).toFixed(4)} ${clamp(B).toFixed(4)}`);
      }
    }
  }
  return lines.join('\n') + '\n';
}

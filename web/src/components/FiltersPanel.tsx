import { useEffect, useState, type RefObject } from 'react';
import { cssFilter, filterOps, FILTER_PRESETS } from '../../../shared/filters.js';
import type { FilterSettings } from '../types';
import { Slider } from './fields';

/** Filtres couleur avec vignettes de l'image en cours (comme Messenger / Instagram). */
export function FiltersPanel(props: {
  videoRef: RefObject<HTMLVideoElement | null>;
  filter: FilterSettings;
  currentTime: number;
  onChange: (patch: Partial<FilterSettings>) => void;
}) {
  const { videoRef, filter, currentTime, onChange } = props;
  const [thumb, setThumb] = useState<string | null>(null);

  // Vignette : capture de l'image affichée (mise à jour quand on se déplace dans la vidéo)
  useEffect(() => {
    const v = videoRef.current;
    if (!v || v.readyState < 2 || !v.videoWidth) return;
    const timer = setTimeout(() => {
      const c = document.createElement('canvas');
      const h = 120;
      c.height = h;
      c.width = Math.round((v.videoWidth / v.videoHeight) * h);
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      try {
        setThumb(c.toDataURL('image/jpeg', 0.8));
      } catch {
        setThumb(null);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [videoRef, Math.round(currentTime * 2)]);

  return (
    <div className="panel">
      <h3>Filtres</h3>
      <div className="filter-grid">
        {FILTER_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`filter-tile ${filter.preset === p.id ? 'on' : ''}`}
            onClick={() => onChange({ preset: p.id, intensity: filter.preset === p.id ? filter.intensity : 1 })}
          >
            <span className="filter-thumb" style={{ filter: cssFilter(filterOps(p.id, 1)) || undefined }}>
              {thumb ? <img src={thumb} alt="" /> : <span className="filter-placeholder" />}
            </span>
            <small>{p.label}</small>
          </button>
        ))}
      </div>
      {filter.preset !== 'none' && (
        <Slider label="Intensité du filtre" value={filter.intensity} min={0} max={1} onChange={(intensity) => onChange({ intensity })} />
      )}
      <p className="hint">Le filtre s'applique à toute la vidéo, avant la saturation et la censure. Les textes ne sont pas filtrés.</p>
    </div>
  );
}

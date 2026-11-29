import { useEffect, useState, type RefObject } from 'react';
import { ADJUSTMENTS, emptyAdjust, FILTER_CATEGORIES, FILTER_PRESETS, filterOps } from '../../../shared/filters.js';
import type { FilterSettings } from '../types';
import { Slider } from './fields';
import { SvgFilterDef, SvgFilters } from './SvgFilter';

const GROUPS = ['Lumière', 'Couleur', 'Effets'];

/** Filtres (par catégorie, avec vignettes et intensité) + réglages manuels. */
export function FiltersPanel(props: {
  videoRef: RefObject<HTMLVideoElement | null>;
  filter: FilterSettings;
  currentTime: number;
  onChange: (patch: Partial<FilterSettings>) => void;
}) {
  const { videoRef, filter, currentTime, onChange } = props;
  const [thumb, setThumb] = useState<string | null>(null);
  const [category, setCategory] = useState('all');
  const adjust = { ...emptyAdjust(), ...filter.adjust };
  const changed = ADJUSTMENTS.filter((a) => adjust[a.id] !== 0).length;

  // Vignette : capture de l'image affichée (mise à jour quand on se déplace dans la vidéo)
  useEffect(() => {
    const v = videoRef.current;
    if (!v || v.readyState < 2 || !v.videoWidth) return;
    const timer = setTimeout(() => {
      const c = document.createElement('canvas');
      c.height = 120;
      c.width = Math.round((v.videoWidth / v.videoHeight) * 120);
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      try {
        setThumb(c.toDataURL('image/jpeg', 0.8));
      } catch {
        setThumb(null);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [videoRef, Math.round(currentTime * 2)]);

  const presets = FILTER_PRESETS.filter((p) => category === 'all' || p.category === category || p.id === 'none');
  const setAdjust = (id: string, v: number) => onChange({ adjust: { ...adjust, [id]: v } });

  return (
    <div className="panel">
      <SvgFilters>
        {FILTER_PRESETS.map((p) => (
          <SvgFilterDef key={p.id} id={`vf-thumb-${p.id}`} ops={filterOps(p.id, 1)} />
        ))}
      </SvgFilters>

      <h3>Filtres ({FILTER_PRESETS.length - 1})</h3>
      <div className="chips">
        {FILTER_CATEGORIES.map((c) => (
          <button key={c.id} type="button" className={`chip ${category === c.id ? 'on' : ''}`} onClick={() => setCategory(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      <div className="filter-grid">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`filter-tile ${filter.preset === p.id ? 'on' : ''}`}
            onClick={() => onChange({ preset: p.id, intensity: filter.preset === p.id ? filter.intensity : 1 })}
          >
            <span className="filter-thumb" style={{ filter: p.ops.length ? `url(#vf-thumb-${p.id})` : undefined }}>
              {thumb ? <img src={thumb} alt="" /> : <span className="filter-placeholder" />}
            </span>
            <small>{p.label}</small>
          </button>
        ))}
      </div>
      {filter.preset !== 'none' && (
        <Slider
          label="Intensité du filtre"
          value={filter.intensity}
          min={0}
          max={1}
          onChange={(intensity) => onChange({ intensity })}
        />
      )}

      <div className="adjust-head">
        <h3>Réglages {changed > 0 && <span className="badge">{changed}</span>}</h3>
        {changed > 0 && (
          <button type="button" className="ghost small" onClick={() => onChange({ adjust: emptyAdjust() })}>
            ↺ Tout réinitialiser
          </button>
        )}
      </div>
      {GROUPS.map((g) => (
        <div key={g} className="adjust-group">
          <span className="group-label">{g}</span>
          {ADJUSTMENTS.filter((a) => a.group === g).map((a) => (
            <div key={a.id} className="adjust-row" onDoubleClick={() => setAdjust(a.id, 0)} title="Double-clic : remettre à 0">
              <Slider
                label={a.label}
                value={adjust[a.id]}
                min={a.min}
                max={a.max}
                step={1}
                format={(v) => (v > 0 && a.min < 0 ? `+${v}` : `${v}`)}
                onChange={(v) => setAdjust(a.id, v)}
              />
            </div>
          ))}
        </div>
      ))}
      <p className="hint">
        Les réglages s'ajoutent au filtre choisi. Double-clic sur un réglage pour le remettre à 0. Les textes ne sont pas filtrés.
      </p>
    </div>
  );
}

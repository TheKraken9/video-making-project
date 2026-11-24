import type { ReactNode } from 'react';
import { clamp, formatTime } from '../utils';

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const { label, value, min, max, step = 0.01, format = (v) => `${Math.round(v * 100)} %`, onChange } = props;
  return (
    <label className="field">
      <span className="field-label">
        {label} <output>{format(value)}</output>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

function TimeInput(props: { label: string; value: number; max: number; now: number; onChange: (v: number) => void }) {
  const { label, value, max, now, onChange } = props;
  return (
    <div className="time-input">
      <span className="field-label">{label}</span>
      <div className="time-input-row">
        <input
          type="number"
          min={0}
          max={max}
          step={0.1}
          value={Number(value.toFixed(2))}
          onChange={(e) => onChange(clamp(Number(e.target.value) || 0, 0, max))}
        />
        <button type="button" className="ghost small" title={`Utiliser la position actuelle (${formatTime(now)})`} onClick={() => onChange(now)}>
          ⏱ ici
        </button>
      </div>
    </div>
  );
}

/** Début / fin d'un élément, avec boutons « position actuelle ». */
export function TimeRange(props: {
  start: number;
  end: number;
  duration: number;
  now: number;
  onChange: (range: { start: number; end: number }) => void;
}) {
  const { start, end, duration, now, onChange } = props;
  return (
    <div className="time-range">
      <TimeInput label="Début (s)" value={start} max={duration} now={now} onChange={(v) => onChange({ start: v, end: Math.max(end, v + 0.1) })} />
      <TimeInput label="Fin (s)" value={end} max={duration} now={now} onChange={(v) => onChange({ start: Math.min(start, Math.max(0, v - 0.1)), end: v })} />
    </div>
  );
}

export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={props.value === o.value}
          className={props.value === o.value ? 'on' : ''}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

import { useRef, useState, type ReactNode } from 'react';
import { uploadMedia } from '../api';
import type { BleepItem, CensorItem, Media, Project, SaturationSettings, Selection, TextItem } from '../types';
import { formatTime } from '../utils';
import { Field, Segmented, Slider, TimeRange, Toggle } from './fields';
import type { Tool } from './Preview';

interface Common {
  project: Project;
  duration: number;
  now: number;
  selection: Selection;
  onSelect: (s: Selection) => void;
}

function Card(props: { title: string; subtitle: string; selected: boolean; onSelect: () => void; onDelete: () => void; children: ReactNode }) {
  return (
    <div className={`card ${props.selected ? 'open' : ''}`}>
      <div className="card-head" onClick={props.onSelect}>
        <div>
          <div className="card-title">{props.title}</div>
          <div className="card-sub">{props.subtitle}</div>
        </div>
        <button
          type="button"
          className="ghost small danger"
          aria-label="Supprimer"
          onClick={(e) => {
            e.stopPropagation();
            props.onDelete();
          }}
        >
          ✕
        </button>
      </div>
      {props.selected && <div className="card-body">{props.children}</div>}
    </div>
  );
}

const span = (it: { start: number; end: number }) => `${formatTime(it.start)} → ${formatTime(it.end)}`;

// ---------------------------------------------------------------- Textes

export function TextPanel(props: Common & {
  onAdd: () => void;
  onUpdate: (id: string, patch: Partial<TextItem>) => void;
  onDelete: (id: string) => void;
}) {
  const { project, duration, now, selection } = props;
  return (
    <div className="panel">
      <button type="button" className="primary block" onClick={props.onAdd}>
        + Ajouter un texte
      </button>
      {project.texts.length === 0 && <p className="empty">Ajoute un texte, puis fais-le glisser sur la vidéo pour le placer.</p>}
      {project.texts.map((t) => (
        <Card
          key={t.id}
          title={t.text.split('\n')[0] || 'Texte vide'}
          subtitle={span(t)}
          selected={selection?.kind === 'text' && selection.id === t.id}
          onSelect={() => props.onSelect({ kind: 'text', id: t.id })}
          onDelete={() => props.onDelete(t.id)}
        >
          <Field label="Texte">
            <textarea rows={2} value={t.text} maxLength={500} onChange={(e) => props.onUpdate(t.id, { text: e.target.value })} autoFocus />
          </Field>
          {/\p{Extended_Pictographic}/u.test(t.text) && <p className="hint">Les emojis ne peuvent pas être incrustés : ils seront retirés à l'export.</p>}
          <div className="row">
            <Field label="Couleur">
              <input type="color" value={t.color} onChange={(e) => props.onUpdate(t.id, { color: e.target.value })} />
            </Field>
            <Slider label="Taille" value={t.size} min={2} max={20} step={0.5} format={(v) => `${v} %`} onChange={(v) => props.onUpdate(t.id, { size: v })} />
          </div>
          <div className="row">
            <Toggle label="Contour" checked={t.outline} onChange={(v) => props.onUpdate(t.id, { outline: v })} />
            <Toggle label="Fond sombre" checked={t.box} onChange={(v) => props.onUpdate(t.id, { box: v })} />
          </div>
          <TimeRange start={t.start} end={t.end} duration={duration} now={now} onChange={(r) => props.onUpdate(t.id, r)} />
        </Card>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Censure

const CENSOR_MODES = [
  { value: 'saturate' as const, label: 'Saturation' },
  { value: 'blur' as const, label: 'Flou' },
  { value: 'pixelate' as const, label: 'Pixels' },
  { value: 'black' as const, label: 'Noir' },
];

export function CensorPanel(props: Common & {
  tool: Tool;
  onTool: (t: Tool) => void;
  onUpdateCensor: (id: string, patch: Partial<CensorItem>) => void;
  onDeleteCensor: (id: string) => void;
  onFullCensor: () => void;
  onAddBleep: () => void;
  onUpdateBleep: (id: string, patch: Partial<BleepItem>) => void;
  onDeleteBleep: (id: string) => void;
  onBeepVolume: (v: number) => void;
  onSaturation: (patch: Partial<SaturationSettings>) => void;
}) {
  const { project, duration, now, selection } = props;
  return (
    <div className="panel">
      <h3>Saturation de la vidéo</h3>
      <div className={`card ${project.saturation.enabled ? 'open' : ''}`}>
        <div className="card-head" onClick={() => props.onSaturation({ enabled: !project.saturation.enabled })}>
          <div>
            <div className="card-title">{project.saturation.enabled ? 'Effet saturé activé' : 'Effet saturé désactivé'}</div>
            <div className="card-sub">Couleurs poussées à fond, le contenu reste visible</div>
          </div>
          <input
            type="checkbox"
            className="switch"
            aria-label="Activer la saturation"
            checked={project.saturation.enabled}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => props.onSaturation({ enabled: e.target.checked })}
          />
        </div>
        {project.saturation.enabled && (
          <div className="card-body">
            <Slider
              label="Intensité"
              value={project.saturation.level}
              min={1}
              max={10}
              step={0.5}
              format={(v) => `${v} / 10`}
              onChange={(v) => props.onSaturation({ level: v })}
            />
            <TimeRange
              start={project.saturation.start}
              end={project.saturation.end}
              duration={duration}
              now={now}
              onChange={(r) => props.onSaturation(r)}
            />
            <button type="button" className="ghost small" onClick={() => props.onSaturation({ start: 0, end: duration })}>
              ↔ Toute la durée
            </button>
          </div>
        )}
      </div>

      <h3>Zones (optionnel)</h3>
      <button
        type="button"
        className={`block ${props.tool === 'censor' ? 'primary' : ''}`}
        onClick={() => props.onTool(props.tool === 'censor' ? 'select' : 'censor')}
      >
        {props.tool === 'censor' ? '✓ Dessine un rectangle sur la vidéo…' : '▭ Dessiner une zone'}
      </button>
      <button type="button" className="block" onClick={props.onFullCensor}>
        ▣ Toute la vidéo
      </button>
      {project.censors.length === 0 && <p className="empty">Pour ne traiter qu'une partie de l'image : dessine une zone (saturée par défaut, ou floutée, pixellisée, noire).</p>}
      {project.censors.map((c, i) => (
        <Card
          key={c.id}
          title={`Zone ${i + 1} · ${CENSOR_MODES.find((m) => m.value === c.mode)!.label}`}
          subtitle={span(c)}
          selected={selection?.kind === 'censor' && selection.id === c.id}
          onSelect={() => props.onSelect({ kind: 'censor', id: c.id })}
          onDelete={() => props.onDeleteCensor(c.id)}
        >
          <Segmented value={c.mode} options={CENSOR_MODES} onChange={(mode) => props.onUpdateCensor(c.id, { mode })} />
          {c.mode === 'saturate' && (
            <Slider
              label="Intensité de la saturation"
              value={c.intensity}
              min={1}
              max={10}
              step={0.5}
              format={(v) => `${v} / 10`}
              onChange={(v) => props.onUpdateCensor(c.id, { intensity: v })}
            />
          )}
          <TimeRange start={c.start} end={c.end} duration={duration} now={now} onChange={(r) => props.onUpdateCensor(c.id, r)} />
          <p className="hint">Déplace la zone sur la vidéo, redimensionne-la avec la poignée en bas à droite.</p>
        </Card>
      ))}

      <h3>Son censuré</h3>
      <button type="button" className="block" onClick={props.onAddBleep}>
        + Bip à la position actuelle
      </button>
      {project.bleeps.map((b, i) => (
        <Card
          key={b.id}
          title={`${b.mode === 'beep' ? 'Bip' : 'Silence'} ${i + 1}`}
          subtitle={span(b)}
          selected={selection?.kind === 'bleep' && selection.id === b.id}
          onSelect={() => props.onSelect({ kind: 'bleep', id: b.id })}
          onDelete={() => props.onDeleteBleep(b.id)}
        >
          <Segmented
            value={b.mode}
            options={[
              { value: 'beep', label: 'Bip' },
              { value: 'mute', label: 'Silence' },
            ]}
            onChange={(mode) => props.onUpdateBleep(b.id, { mode })}
          />
          <TimeRange start={b.start} end={b.end} duration={duration} now={now} onChange={(r) => props.onUpdateBleep(b.id, r)} />
        </Card>
      ))}
      {project.bleeps.some((b) => b.mode === 'beep') && (
        <Slider label="Volume du bip" value={project.beepVolume} min={0} max={1} onChange={props.onBeepVolume} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Audio

export function AudioPanel(props: {
  project: Project;
  video: Media;
  music: Media | null;
  onMusic: (m: Media | null) => void;
  onChange: (patch: Partial<Project>) => void;
}) {
  const { project, video, music } = props;
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const setMusic = (patch: Partial<Project['music']>) => props.onChange({ music: { ...project.music, ...patch } });

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setProgress(0);
    try {
      const m = await uploadMedia(file, setProgress);
      if (!m.hasAudio) throw new Error('Ce fichier ne contient pas de son.');
      props.onMusic(m);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="panel">
      <h3>Son de la vidéo</h3>
      {video.hasAudio ? (
        <Slider label="Volume d'origine" value={project.originalVolume} min={0} max={2} onChange={(v) => props.onChange({ originalVolume: v })} />
      ) : (
        <p className="empty">Cette vidéo n'a pas de piste audio.</p>
      )}

      <h3>Musique de fond</h3>
      <input ref={inputRef} type="file" accept="audio/*,video/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      {music ? (
        <div className="file-chip">
          <span>♪ {music.name}</span>
          <span className="muted">{formatTime(music.duration)}</span>
          <button type="button" className="ghost small danger" onClick={() => props.onMusic(null)} aria-label="Retirer la musique">
            ✕
          </button>
        </div>
      ) : (
        <button type="button" className="block" disabled={progress !== null} onClick={() => inputRef.current?.click()}>
          {progress !== null ? `Envoi… ${Math.round(progress * 100)} %` : '♪ Choisir une musique (MP3, WAV, M4A…)'}
        </button>
      )}
      {error && <p className="error">{error}</p>}

      {music && (
        <>
          <Slider label="Volume de la musique" value={project.music.volume} min={0} max={2} onChange={(v) => setMusic({ volume: v })} />
          <Field label="Commencer la musique à (s)">
            <input
              type="number"
              min={0}
              max={Math.floor(music.duration)}
              step={0.5}
              value={project.music.offset}
              onChange={(e) => setMusic({ offset: Math.max(0, Number(e.target.value) || 0) })}
            />
          </Field>
          <Slider label="Fondu de fin" value={project.music.fadeOut} min={0} max={10} step={0.5} format={(v) => `${v} s`} onChange={(v) => setMusic({ fadeOut: v })} />
          <Toggle label="Répéter la musique si elle est plus courte que la vidéo" checked={project.music.loop} onChange={(v) => setMusic({ loop: v })} />
        </>
      )}
    </div>
  );
}

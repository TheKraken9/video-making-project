import { ProgressBar } from './ProgressBar';
import { PublicationPicker } from './PublicationPicker';
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { uploadMedia } from '../api';
import type { BleepItem, CensorItem, EditSettings, Media, Project, SaturationSettings, Selection, TextItem } from '../types';
import { cropAxis, outputSize } from '../frame';
import { anchorPosition, COLOR_SWATCHES, FONTS } from '../textRender';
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

// ---------------------------------------------------------------- Montage

const SPEED_PRESETS = [0.5, 1, 1.5, 2, 3];

function SpeedControl({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <>
      <Slider label={label} value={value} min={0.25} max={4} step={0.05} format={(v) => `×${Number(v.toFixed(2))}`} onChange={onChange} />
      <div className="presets">
        {SPEED_PRESETS.map((p) => (
          <button key={p} type="button" className={`small ${Math.abs(value - p) < 0.01 ? 'primary' : ''}`} onClick={() => onChange(p)}>
            ×{p}
          </button>
        ))}
      </div>
    </>
  );
}

const ASPECT_OPTIONS = [
  { value: 'original' as const, label: 'Origine' },
  { value: '9:16' as const, label: '9:16' },
  { value: '1:1' as const, label: '1:1' },
  { value: '4:5' as const, label: '4:5' },
];

export function EditPanel(props: {
  video: Media;
  edit: EditSettings;
  sourceDuration: number;
  /** position actuelle dans la vidéo d'origine */
  sourceNow: number;
  duration: number;
  onChange: (patch: Partial<EditSettings>) => void;
}) {
  const { video, edit, sourceDuration, sourceNow, duration, onChange } = props;
  const segs = edit.segments;
  const first = segs[0];
  const last = segs[segs.length - 1];
  const trimmed = segs.length > 1 || first.start > 0.01 || last.end < sourceDuration - 0.01;
  const blurFit = edit.aspect !== 'original' && edit.fit === 'blur';
  const axis = blurFit ? null : cropAxis(video.width, video.height, edit.aspect);
  const out = outputSize(video.width, video.height, edit.aspect);
  return (
    <div className="panel">
      <h3>Format</h3>
      <Segmented value={edit.aspect} options={ASPECT_OPTIONS} onChange={(aspect) => onChange({ aspect })} />
      {edit.aspect !== 'original' && (
        <Segmented
          value={edit.fit}
          options={[
            { value: 'crop', label: '✂ Recadrer' },
            { value: 'blur', label: '▣ Fond flouté' },
          ]}
          onChange={(f) => onChange({ fit: f })}
        />
      )}
      {axis && (
        <>
          <Slider
            label={axis === 'x' ? 'Position du cadre (gauche ↔ droite)' : 'Position du cadre (haut ↕ bas)'}
            value={axis === 'x' ? edit.posX : edit.posY}
            min={0}
            max={100}
            step={1}
            format={(v) => (v === 50 ? 'centré' : `${Math.round(v)} %`)}
            onChange={(v) => onChange(axis === 'x' ? { posX: v } : { posY: v })}
          />
          <button type="button" className="ghost small" onClick={() => onChange({ posX: 50, posY: 50 })}>
            ⊙ Centrer
          </button>
        </>
      )}
      <p className="hint">
        Export en {out.width}×{out.height}.{' '}
        {blurFit && 'Toute la vidéo reste visible, centrée sur un fond flouté. '}
        {edit.aspect !== 'original' && 'Les textes et les zones se placent sur l\'image finale.'}
      </p>

      <h3>Vitesse de la vidéo</h3>
      <SpeedControl label="Vitesse (image + son d'origine)" value={edit.speed} onChange={(v) => onChange({ speed: v })} />
      <p className="hint">Le son garde sa hauteur normale, il est seulement accéléré ou ralenti.</p>

      <h3>Couper la vidéo</h3>
      <p className="hint">
        Dans la timeline : <b>✂ Couper</b> (ou touche <b>S</b>) découpe la vidéo à la tête de lecture. Clique sur un morceau puis
        🗑 (ou Suppr) pour l'enlever : la suite se recolle. Tire les bords d'un morceau pour l'allonger ou le raccourcir.
      </p>
      <span className="field-label">Début et fin de la vidéo (temps d'origine)</span>
      <TimeRange
        start={first.start}
        end={last.end}
        duration={sourceDuration}
        now={sourceNow}
        onChange={(r) => {
          const start = Math.min(r.start, first.end - 0.1);
          const end = Math.max(r.end, last.start + 0.1);
          onChange({
            segments: segs.map((x, i) => ({
              ...x,
              ...(i === 0 ? { start } : {}),
              ...(i === segs.length - 1 ? { end } : {}),
            })),
          });
        }}
      />
      {segs.length > 1 && (
        <ul className="segment-list">
          {segs.map((x, i) => (
            <li key={x.id}>
              <span>Morceau {i + 1}</span>
              <span className="muted">
                {formatTime(x.start)} → {formatTime(x.end)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {trimmed && (
        <button type="button" className="ghost small" onClick={() => onChange({ segments: [{ id: first.id, start: 0, end: sourceDuration }] })}>
          ↺ Garder toute la vidéo
        </button>
      )}

      <div className="summary-box">
        <span className="field-label">Durée finale</span>
        <strong>{formatTime(duration)}</strong>
        <span className="muted">
          {' '}
          (origine {formatTime(sourceDuration)})
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Textes

const PHRASES_KEY = 'monteur.phrases';

function loadPhrases(): string[] {
  try {
    const raw = localStorage.getItem(PHRASES_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

/** Liste de phrases importée par l'utilisateur + tirage au hasard. */
function PhrasePicker({ onPick }: { onPick: (text: string) => void }) {
  const [phrases, setPhrases] = useState<string[]>(loadPhrases);
  const inputRef = useRef<HTMLInputElement>(null);

  const save = (list: string[]) => {
    setPhrases(list);
    try {
      localStorage.setItem(PHRASES_KEY, JSON.stringify(list));
    } catch {
      /* liste trop grande ou stockage indisponible : gardée pour cette session */
    }
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const lines = (await file.text())
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/\\n/g, '\n'))
      .filter(Boolean);
    save([...new Set([...phrases, ...lines])].slice(0, 100000));
  };

  return (
    <div className="phrase-picker">
      <input ref={inputRef} type="file" accept=".txt,.csv,text/plain" hidden onChange={(e) => importFile(e.target.files?.[0])} />
      <div className="row">
        <button
          type="button"
          className="block"
          disabled={!phrases.length}
          onClick={() => onPick(phrases[Math.floor(Math.random() * phrases.length)])}
          title="Remplace le texte sélectionné, ou ajoute un nouveau texte"
        >
          🎲 Phrase au hasard
        </button>
        <button type="button" className="block" onClick={() => inputRef.current?.click()}>
          📄 Importer
        </button>
      </div>
      <p className="hint">
        {phrases.length
          ? `${phrases.length.toLocaleString('fr-FR')} phrase(s) dans ta liste. `
          : 'Importe un fichier .txt avec une phrase par ligne (\\n pour un retour à la ligne). '}
        {phrases.length > 0 && (
          <button type="button" className="link" onClick={() => confirm('Vider la liste de phrases ?') && save([])}>
            Vider
          </button>
        )}
      </p>
    </div>
  );
}

/** Styles prêts à l'emploi (comme dans CapCut) : un clic applique police, couleurs et fond. */
const TEXT_STYLES: { label: string; patch: Partial<TextItem>; preview: CSSProperties }[] = [
  { label: 'Classique', patch: { font: 'classic', bold: true, italic: false, color: '#ffffff', outline: true, outlineColor: '#000000', background: 'none', shadow: false }, preview: { color: '#fff', WebkitTextStroke: '1px #000', fontWeight: 700 } },
  { label: 'Sous-titre', patch: { font: 'montserrat', bold: true, italic: false, color: '#ffffff', outline: false, background: 'box', backgroundColor: '#000000', backgroundOpacity: 0.6, shadow: false }, preview: { color: '#fff', background: 'rgba(0,0,0,.6)', fontWeight: 700 } },
  { label: 'Bulle', patch: { font: 'montserrat', bold: true, italic: false, color: '#111111', outline: false, background: 'pill', backgroundColor: '#ffffff', backgroundOpacity: 1, shadow: false }, preview: { color: '#111', background: '#fff', borderRadius: 99, fontWeight: 700 } },
  { label: 'Titre', patch: { font: 'anton', bold: false, italic: false, color: '#ffffff', outline: true, outlineColor: '#000000', background: 'none', shadow: true }, preview: { color: '#fff', fontFamily: 'Anton, Impact', textShadow: '0 2px 4px #000' } },
  { label: 'Néon', patch: { font: 'marker', bold: false, italic: false, color: '#ff2d92', outline: true, outlineColor: '#ffffff', background: 'none', shadow: true }, preview: { color: '#ff2d92', fontFamily: '"Permanent Marker"', textShadow: '0 0 6px #ff2d92' } },
  { label: 'Élégant', patch: { font: 'playfair', bold: true, italic: true, color: '#ffffff', outline: false, background: 'none', shadow: true }, preview: { color: '#fff', fontFamily: '"Playfair Display", Georgia', fontStyle: 'italic', textShadow: '0 2px 4px #000' } },
  { label: 'Étiquette', patch: { font: 'mono', bold: true, italic: false, color: '#111111', outline: false, background: 'box', backgroundColor: '#ffcc00', backgroundOpacity: 1, shadow: false }, preview: { color: '#111', background: '#ffcc00', fontFamily: '"Courier New"', fontWeight: 700 } },
  { label: 'Script', patch: { font: 'pacifico', bold: false, italic: false, color: '#ffffff', outline: false, background: 'none', shadow: true }, preview: { color: '#fff', fontFamily: 'Pacifico', textShadow: '0 2px 4px #000' } },
];

function ColorRow({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="color-row">
      {COLOR_SWATCHES.map((c) => (
        <button key={c} type="button" className={`swatch ${value === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Couleur ${c}`} onClick={() => onChange(c)} />
      ))}
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Autre couleur" />
    </div>
  );
}

function TextEditor({ t, frame, duration, now, onUpdate }: {
  t: TextItem;
  frame: { width: number; height: number };
  duration: number;
  now: number;
  onUpdate: (patch: Partial<TextItem>) => void;
}) {
  return (
    <>
      <Field label="Texte">
        <textarea rows={3} value={t.text} maxLength={1000} onChange={(e) => onUpdate({ text: e.target.value })} autoFocus />
      </Field>

      <span className="field-label">Style rapide</span>
      <div className="style-grid">
        {TEXT_STYLES.map((st) => (
          <button key={st.label} type="button" className="style-tile" onClick={() => onUpdate(st.patch)}>
            <span style={st.preview}>Aa</span>
            <small>{st.label}</small>
          </button>
        ))}
      </div>

      <Field label="Police">
        <select value={t.font} onChange={(e) => onUpdate({ font: e.target.value })}>
          {FONTS.map((f) => (
            <option key={f.id} value={f.id} style={{ fontFamily: f.stack }}>
              {f.label}
            </option>
          ))}
        </select>
      </Field>

      <span className="field-label">Couleur du texte</span>
      <ColorRow value={t.color} onChange={(color) => onUpdate({ color })} />

      <Slider label="Taille" value={t.size} min={1} max={30} step={0.5} format={(v) => `${v} %`} onChange={(size) => onUpdate({ size })} />

      <div className="btn-row">
        <button type="button" className={`small ${t.bold ? 'primary' : ''}`} onClick={() => onUpdate({ bold: !t.bold })} title="Gras"><b>B</b></button>
        <button type="button" className={`small ${t.italic ? 'primary' : ''}`} onClick={() => onUpdate({ italic: !t.italic })} title="Italique"><i>I</i></button>
        <span className="sep" />
        {(['left', 'center', 'right'] as const).map((a) => (
          <button key={a} type="button" className={`small ${t.align === a ? 'primary' : ''}`} onClick={() => onUpdate({ align: a })} title={{ left: 'Aligner à gauche', center: 'Centrer les lignes', right: 'Aligner à droite' }[a]}>
            {{ left: '⫷', center: '☰', right: '⫸' }[a]}
          </button>
        ))}
      </div>

      <span className="field-label">Position dans la vidéo</span>
      <div className="position-grid">
        {([0, 1, 2] as const).flatMap((row) =>
          ([0, 1, 2] as const).map((col) => (
            <button
              key={`${row}${col}`}
              type="button"
              title={`${['Haut', 'Milieu', 'Bas'][row]} ${['gauche', 'centre', 'droite'][col]}`}
              onClick={() => onUpdate(anchorPosition(t, frame.width, frame.height, col, row))}
            >
              <span className="dot" />
            </button>
          )),
        )}
      </div>

      <Slider label="Rotation" value={t.rotation} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(rotation) => onUpdate({ rotation })} />
      <Slider label="Inclinaison" value={t.skew} min={-40} max={40} step={1} format={(v) => `${v}°`} onChange={(skew) => onUpdate({ skew })} />
      <div className="btn-row">
        {[-15, -5, 0, 5, 15].map((r) => (
          <button key={r} type="button" className="small" onClick={() => onUpdate({ rotation: r })}>
            {r > 0 ? `+${r}` : r}°
          </button>
        ))}
      </div>

      <Toggle label="Contour" checked={t.outline} onChange={(outline) => onUpdate({ outline })} />
      {t.outline && <ColorRow value={t.outlineColor} onChange={(outlineColor) => onUpdate({ outlineColor })} />}

      <span className="field-label">Fond</span>
      <Segmented
        value={t.background}
        options={[
          { value: 'none', label: 'Aucun' },
          { value: 'box', label: 'Rectangle' },
          { value: 'pill', label: 'Bulle' },
        ]}
        onChange={(background) => onUpdate({ background })}
      />
      {t.background !== 'none' && (
        <>
          <ColorRow value={t.backgroundColor} onChange={(backgroundColor) => onUpdate({ backgroundColor })} />
          <Slider label="Opacité du fond" value={t.backgroundOpacity} min={0.1} max={1} onChange={(backgroundOpacity) => onUpdate({ backgroundOpacity })} />
        </>
      )}

      <Toggle label="Ombre portée" checked={t.shadow} onChange={(shadow) => onUpdate({ shadow })} />
      <Slider label="Opacité du texte" value={t.opacity} min={0.1} max={1} onChange={(opacity) => onUpdate({ opacity })} />

      <TimeRange start={t.start} end={t.end} duration={duration} now={now} onChange={(r) => onUpdate(r)} />
    </>
  );
}

export function TextPanel(props: Common & {
  frame: { width: number; height: number };
  onAdd: (text?: string) => void;
  onUpdate: (id: string, patch: Partial<TextItem>) => void;
  onDelete: (id: string) => void;
}) {
  const { project, duration, now, selection } = props;
  const pickText = (text: string) => selection?.kind === 'text' ? props.onUpdate(selection.id, { text }) : props.onAdd(text);
  return (
    <div className="panel">
      <button type="button" className="primary block" onClick={() => props.onAdd()}>
        + Ajouter un texte
      </button>
      <PhrasePicker onPick={pickText} />
      <PublicationPicker onPick={pickText} />
      {project.texts.length === 0 && (
        <p className="empty">Ajoute un texte : déplace-le sur la vidéo, agrandis-le avec la poignée ⤡, fais-le pivoter avec ⟳.</p>
      )}
      {project.texts.map((t) => (
        <Card
          key={t.id}
          title={t.text.split('\n')[0] || 'Texte vide'}
          subtitle={span(t)}
          selected={selection?.kind === 'text' && selection.id === t.id}
          onSelect={() => props.onSelect({ kind: 'text', id: t.id })}
          onDelete={() => props.onDelete(t.id)}
        >
          <TextEditor t={t} frame={props.frame} duration={duration} now={now} onUpdate={(patch) => props.onUpdate(t.id, patch)} />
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
  projectTracks: Media[];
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
      {props.projectTracks.length > 0 && (
        <Field label="Musiques du projet">
          <select value={props.projectTracks.some((track) => track.id === music?.id) ? music?.id : ''}
            onChange={(event) => props.onMusic(props.projectTracks.find((track) => track.id === event.target.value) ?? null)}>
            <option value="" disabled>Choisir une musique du projet</option>
            {props.projectTracks.map((track) => <option key={track.id} value={track.id}>
              {track.folderPath ? `${track.folderPath} / ${track.name}` : track.name}
            </option>)}
          </select>
        </Field>
      )}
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
          {progress !== null ? 'Import en cours…' : '♪ Choisir une musique (MP3, WAV, M4A…)'}
        </button>
      )}
      {progress !== null && <ProgressBar label={progress === 1 ? 'Analyse de la musique…' : 'Import de la musique'}
        value={progress === 1 ? undefined : progress} />}
      {error && <p className="error">{error}</p>}

      {music && (
        <>
          <Slider label="Volume de la musique" value={project.music.volume} min={0} max={2} onChange={(v) => setMusic({ volume: v })} />
          <SpeedControl label="Vitesse de la musique" value={project.music.speed} onChange={(v) => setMusic({ speed: v })} />
          <h3>Couper la musique</h3>
          <div className="time-range">
            <Field label="Début de l'extrait (s)">
              <input
                type="number"
                min={0}
                max={Math.floor(music.duration)}
                step={0.5}
                value={project.music.offset}
                onChange={(e) => setMusic({ offset: Math.min(Math.max(0, Number(e.target.value) || 0), music.duration - 0.5) })}
              />
            </Field>
            <Field label="Fin de l'extrait (s)">
              <input
                type="number"
                min={0}
                max={music.duration}
                step={0.5}
                placeholder={`${music.duration.toFixed(1)} (fin)`}
                value={project.music.end ?? ''}
                onChange={(e) =>
                  setMusic({ end: e.target.value === '' ? null : Math.min(music.duration, Math.max(0, Number(e.target.value))) })
                }
              />
            </Field>
          </div>
          <Slider label="Fondu de fin" value={project.music.fadeOut} min={0} max={10} step={0.5} format={(v) => `${v} s`} onChange={(v) => setMusic({ fadeOut: v })} />
          <Toggle label="Répéter la musique si elle est plus courte que la vidéo" checked={project.music.loop} onChange={(v) => setMusic({ loop: v })} />
        </>
      )}
    </div>
  );
}

export type ProjectFolder = 'sources' | 'endings' | 'music' | 'texts';

export interface MediaFolder {
  category: ProjectFolder;
  path: string;
}

export interface BatchProject {
  id: string;
  name: string;
}

export interface Media {
  folder?: ProjectFolder;
  folderPath?: string;
  id: string;
  name: string;
  kind: 'video' | 'audio' | 'text';
  textFormat?: 'txt' | 'json';
  sha256: string;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  hasVideo: boolean;
}

interface Timed {
  id: string;
  start: number;
  end: number;
}

export type TextBackground = 'none' | 'box' | 'pill';

export interface TextItem extends Timed {
  text: string;
  /** position du centre, en % de la largeur / hauteur de la vidéo finale */
  x: number;
  y: number;
  /** taille de la police en % de la hauteur de la vidéo */
  size: number;
  font: string;
  color: string;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  outline: boolean;
  outlineColor: string;
  background: TextBackground;
  backgroundColor: string;
  /** opacité du fond, 0-1 */
  backgroundOpacity: number;
  shadow: boolean;
  /** rotation en degrés (sens horaire) */
  rotation: number;
  /** inclinaison horizontale en degrés */
  skew: number;
  /** opacité du texte, 0-1 */
  opacity: number;
}

export interface FilterSettings {
  preset: string;
  /** 0 = aucun effet, 1 = filtre complet */
  intensity: number;
  /** réglages manuels (exposure, contrast, temperature, vignette…), -100 à 100 */
  adjust: Record<string, number>;
}

export type CensorMode = 'saturate' | 'blur' | 'pixelate' | 'black';

export interface CensorItem extends Timed {
  /** coin haut-gauche et dimensions, en % */
  x: number;
  y: number;
  w: number;
  h: number;
  mode: CensorMode;
  /** force de la saturation (1 = normal, 10 = maximum) */
  intensity: number;
}

export interface BleepItem extends Timed {
  mode: 'beep' | 'mute';
}

export interface MusicSettings {
  volume: number;
  /** début de l'extrait dans le fichier musique (s) */
  offset: number;
  /** fin de l'extrait (s), null = jusqu'à la fin du fichier */
  end: number | null;
  speed: number;
  loop: boolean;
  /** début de la musique dans la vidéo finale (s) */
  delay: number;
  /** fin de la musique dans la vidéo finale (s), null = jusqu'au bout */
  until: number | null;
  fadeOut: number;
}

export interface SaturationSettings {
  enabled: boolean;
  /** 1 = léger, 10 = maximum */
  level: number;
  start: number;
  end: number;
}

/** Coupe (temps de la vidéo d'origine) et vitesse de lecture. */
export type Aspect = 'original' | '9:16' | '1:1' | '4:5';

/** Morceau gardé de la vidéo d'origine (temps source, en secondes). */
export interface Segment {
  id: string;
  start: number;
  end: number;
}

export interface EditSettings {
  /** morceaux gardés, dans l'ordre (coupes au milieu possibles) */
  segments: Segment[];
  speed: number;
  /** format de sortie (recadrage) */
  aspect: Aspect;
  /** crop = recadrer (rogner) ; blur = vidéo entière sur fond flouté */
  fit: 'crop' | 'blur';
  /** position du cadre sur l'axe rogné, en % (50 = centré) */
  posX: number;
  posY: number;
}

export interface Project {
  edit: EditSettings;
  filter: FilterSettings;
  texts: TextItem[];
  censors: CensorItem[];
  bleeps: BleepItem[];
  music: MusicSettings;
  originalVolume: number;
  beepVolume: number;
  saturation: SaturationSettings;
}

export interface Job {
  id: string;
  status: 'queued' | 'running' | 'done' | 'error';
  progress: number;
  error: string | null;
  sourceSha256: string;
  output: { fingerprintId: string; sha256: string } | null;
}

export type Selection = { kind: 'text' | 'censor' | 'bleep' | 'segment'; id: string } | null;

export interface GenerationSource {
  id: string;
  name: string;
  folder: string;
  original: string;
  variants: number[];
}

export interface Generation {
  id: string;
  day: string;
  name: string;
  createdAt: string;
  variantCount: number;
  sources: GenerationSource[];
}

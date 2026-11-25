export interface Media {
  id: string;
  name: string;
  kind: 'video' | 'audio';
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

export interface TextItem extends Timed {
  text: string;
  /** position du centre, en % de la largeur / hauteur */
  x: number;
  y: number;
  /** taille en % de la hauteur de la vidéo */
  size: number;
  color: string;
  box: boolean;
  outline: boolean;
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

export interface EditSettings {
  trimStart: number;
  trimEnd: number;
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

export type Selection = { kind: 'text' | 'censor' | 'bleep'; id: string } | null;

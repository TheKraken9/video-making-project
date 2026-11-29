// Construit les arguments FFmpeg à partir d'un projet validé.
// Module pur (aucun accès disque) : facile à tester.

import path from 'node:path';
import { BLUR_BG, cropRect, outputSize } from './frame.js';
import { saturationLut } from './saturation.js';
import { colorOps, filterLut, spatialEffects } from '../shared/filters.js';

const num = (n) => String(Math.round(n * 1000) / 1000);
const even = (n) => Math.max(2, Math.floor(n / 2) * 2);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/** Valeur entre quotes pour une option de filtre FFmpeg (chemins de fichiers). */
export function quoteFilterValue(value) {
  const v = String(value).replace(/\\/g, '/');
  if (v.includes("'")) throw new Error(`Chemin non supporté (apostrophe) : ${v}`);
  return `'${v}'`;
}

/** atempo n'accepte que 0.5 à 100 par filtre : on enchaîne pour les vitesses plus lentes. */
export function atempoChain(speed) {
  if (Math.abs(speed - 1) < 1e-3) return [];
  const parts = [];
  let s = speed;
  while (s < 0.5) {
    parts.push('atempo=0.5');
    s /= 0.5;
  }
  parts.push(`atempo=${num(s)}`);
  return parts;
}

/** Expression vraie pendant n'importe laquelle des plages données. */
export function rangesExpr(ranges) {
  return ranges.map((r) => `between(t,${num(r.start)},${num(r.end)})`).join('+');
}

const enableFor = (item) => `enable='between(t,${num(item.start)},${num(item.end)})'`;

/** Convertit une zone en pourcentages vers des pixels (valeurs paires, dans l'image). */
export function regionToPixels(region, width, height) {
  const w = even(clamp((region.w / 100) * width, 16, width));
  const h = even(clamp((region.h / 100) * height, 16, height));
  const x = Math.floor(clamp((region.x / 100) * width, 0, width - w));
  const y = Math.floor(clamp((region.y / 100) * height, 0, height - h));
  return { x, y, w, h };
}

function censorFilters(region, index, input, video, lutFor) {
  const { x, y, w, h } = regionToPixels(region, video.width, video.height);
  const out = `[vc${index}]`;
  const enable = enableFor(region);

  if (region.mode === 'black') {
    return { out, parts: [`${input}drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=black:t=fill:${enable}${out}`] };
  }

  let effect;
  if (region.mode === 'saturate') {
    // le contenu reste visible : seules les couleurs sont saturées
    effect = `crop=${w}:${h}:${x}:${y},lut3d=file=${quoteFilterValue(lutFor(region.intensity))}`;
  } else if (region.mode === 'pixelate') {
    const block = Math.max(8, Math.round(Math.min(w, h) / 10));
    const pw = Math.max(1, Math.round(w / block));
    const ph = Math.max(1, Math.round(h / block));
    effect = `crop=${w}:${h}:${x}:${y},scale=${pw}:${ph}:flags=area,scale=${w}:${h}:flags=neighbor`;
  } else {
    // flou : le rayon chroma doit rester <= min(w,h)/4 (sous-échantillonnage 4:2:0)
    const lr = Math.max(1, Math.min(40, Math.floor(Math.min(w, h) / 2) - 1));
    const cr = Math.max(1, Math.min(lr, Math.floor(Math.min(w, h) / 4) - 1));
    effect = `crop=${w}:${h}:${x}:${y},boxblur=luma_radius=${lr}:luma_power=3:chroma_radius=${cr}:chroma_power=3`;
  }

  return {
    out,
    parts: [
      `${input}split=2[vb${index}][vs${index}]`,
      `[vs${index}]${effect}[ve${index}]`,
      `[vb${index}][ve${index}]overlay=${x}:${y}:${enable}${out}`,
    ],
  };
}

/**
 * @param {object} p
 * @param {object} p.project    projet validé (voir validate.js)
 * @param {{path:string,width:number,height:number,duration:number,hasAudio:boolean}} p.video
 * @param {{path:string}|null} p.music
 * @param {string} p.outputPath
 * @param {string} p.tmpDir     dossier où écrire les fichiers texte
 * @param {string} p.fingerprintId identifiant unique inscrit dans les métadonnées
 * @returns {{args: string[], files: {path:string, content:string}[]}}
 */
export function buildRenderArgs({ project, video, music, ending, outputPath, tmpDir, fingerprintId }) {
  const D = project.duration; // durée de la vidéo finale
  const { speed, aspect, posX, posY, fit } = project.edit;
  const segments = project.edit.segments ?? [{ start: project.edit.trimStart, end: project.edit.trimEnd }];
  const blurFit = aspect !== 'original' && fit === 'blur';
  // Image finale (après recadrage ou fond flouté) : toutes les positions en % s'y rapportent
  const crop = cropRect(video.width, video.height, aspect, posX, posY);
  const frame = outputSize(crop.w, crop.h, aspect);
  const files = [];
  const graph = [];

  // ---------- Entrées ----------
  const args = ['-hide_banner', '-y', '-nostats', '-progress', 'pipe:1', '-i', video.path];
  if (music) args.push('-i', music.path);
  // Une entrée image par texte (PNG transparent à la taille de la vidéo finale)
  const textInputs = project.texts.map((text, i) => {
    const file = path.join(tmpDir, `text-${i}.png`);
    files.push({ path: file, content: text.image });
    args.push('-i', file);
    return (music ? 2 : 1) + i;
  });

  const endingInput = 1 + Number(Boolean(music)) + textInputs.length;
  if (ending) args.push('-i', ending.path);
  if (ending?.musicPath) args.push('-stream_loop', '-1', '-i', ending.musicPath);

  // Une table de couleurs (.cube) par niveau de saturation utilisé
  const luts = new Map();
  const lutFor = (level) => {
    const key = num(level);
    if (!luts.has(key)) {
      const file = path.join(tmpDir, `saturation-${key}.cube`);
      files.push({ path: file, content: saturationLut(level) });
      luts.set(key, file);
    }
    return luts.get(key);
  };

  /**
   * Morceaux gardés, recollés : renvoie l'étiquette d'entrée et les premiers filtres de la chaîne.
   * Un seul morceau : simple trim (pas de concat).
   */
  const joined = (kind) => {
    const [trim, pts, split] = kind === 'v' ? ['trim', 'setpts', 'split'] : ['atrim', 'asetpts', 'asplit'];
    if (segments.length === 1) {
      return { input: `[0:${kind}]`, head: [`${trim}=start=${num(segments[0].start)}:end=${num(segments[0].end)}`] };
    }
    const n = segments.length;
    graph.push(`[0:${kind}]${split}=${n}${segments.map((_, i) => `[${kind}s${i}]`).join('')}`);
    segments.forEach((s, i) => graph.push(`[${kind}s${i}]${trim}=start=${num(s.start)}:end=${num(s.end)},${pts}=PTS-STARTPTS[${kind}p${i}]`));
    graph.push(`${segments.map((_, i) => `[${kind}p${i}]`).join('')}concat=n=${n}:v=${kind === 'v' ? 1 : 0}:a=${kind === 'a' ? 1 : 0}[${kind}join]`);
    return { input: `[${kind}join]`, head: [] };
  };

  // ---------- Vidéo : morceaux + vitesse, puis saturation, zones et textes (le texte reste net) ----------
  const vj = joined('v');
  const base = [...vj.head, `setpts=(PTS-STARTPTS)/${num(speed)}`];
  if (video.fps && video.fps * speed > 60) base.push('fps=60'); // évite les cadences absurdes en accéléré
  if (aspect !== 'original' && !blurFit) {
    base.push(`crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`, `scale=${frame.width}:${frame.height}:flags=lanczos`, 'setsar=1');
  }
  if (blurFit) {
    // Vidéo entière centrée sur un fond fait d'elle-même, agrandie et floutée
    const { width: W, height: H } = frame;
    const sw = even(W / BLUR_BG.downscale);
    const sh = even(H / BLUR_BG.downscale);
    const r = BLUR_BG.radius;
    const d = num(BLUR_BG.dim);
    graph.push(
      `${vj.input}${base.join(',')},split=2[vbg0][vfg0]`,
      `[vbg0]scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh},` +
        `boxblur=luma_radius=${r}:luma_power=3:chroma_radius=${Math.min(r, Math.floor(Math.min(sw, sh) / 4) - 1)}:chroma_power=3,` +
        `scale=${W}:${H}:flags=bilinear,colorchannelmixer=rr=${d}:gg=${d}:bb=${d},setsar=1[vbg]`,
      `[vfg0]scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,setsar=1[vfg]`,
      `[vbg][vfg]overlay=(W-w)/2:(H-h)/2[vcut]`,
    );
  } else {
    graph.push(`${vj.input}${base.join(',')}[vcut]`);
  }
  let cur = '[vcut]';
  // Filtre + réglages de couleur (une seule table), puis netteté et flou
  const ops = colorOps(project.filter);
  const fx = spatialEffects(project.filter.adjust);
  const look = [];
  if (ops.length) {
    const file = path.join(tmpDir, 'filter.cube');
    files.push({ path: file, content: filterLut(ops) });
    look.push(`lut3d=file=${quoteFilterValue(file)}`);
  }
  if (fx.sharpen > 0) look.push(`unsharp=luma_msize_x=5:luma_msize_y=5:luma_amount=${num(fx.sharpen)}`);
  if (fx.blur > 0) look.push(`gblur=sigma=${num((fx.blur * frame.height) / 1080)}`);
  if (look.length) {
    graph.push(`${cur}${look.join(',')}[vfilter]`);
    cur = '[vfilter]';
  }
  const sat = project.saturation;
  if (sat.enabled) {
    graph.push(`${cur}lut3d=file=${quoteFilterValue(lutFor(sat.level))}:${enableFor(sat)}[vsat]`);
    cur = '[vsat]';
  }
  project.censors.forEach((region, i) => {
    const { out, parts } = censorFilters(region, i, cur, frame, lutFor);
    graph.push(...parts);
    cur = out;
  });

  // Vignette (masque calculé une fois, même formule que l'aperçu) puis grain
  if (fx.vignette > 0) {
    const a = `255*${num(fx.vignette)}*pow(clip((hypot((X/W-0.5)*2,(Y/H-0.5)*2)/sqrt(2)-0.3)/0.7,0,1),1.6)`;
    graph.push(`color=c=black:s=${frame.width}x${frame.height}:d=1:r=1,format=rgba,geq=r=0:g=0:b=0:a='${a}'[vigmask]`);
    graph.push(`${cur}[vigmask]overlay=0:0[vvig]`);
    cur = '[vvig]';
  }
  if (fx.grain > 0) {
    graph.push(`${cur}noise=alls=${Math.round(fx.grain)}:allf=t+u[vgrain]`);
    cur = '[vgrain]';
  }

  // Textes en dernier : ils restent nets (ni saturés, ni floutés)
  project.texts.forEach((text, i) => {
    graph.push(`[${textInputs[i]}:v]scale=${frame.width}:${frame.height},format=rgba[ti${i}]`);
    graph.push(`${cur}[ti${i}]overlay=0:0:${enableFor(text)}[vt${i}]`);
    cur = `[vt${i}]`;
  });
  graph.push(`${cur}scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p[vout]`);

  // ---------- Audio ----------
  const mix = [];
  const beeps = project.bleeps.filter((b) => b.mode === 'beep');

  if (video.hasAudio) {
    const ov = num(project.originalVolume);
    const vol = project.bleeps.length
      ? `volume='if(${rangesExpr(project.bleeps)},0,${ov})':eval=frame`
      : `volume=${ov}`;
    const aj = joined('a');
    const cut = [...aj.head, 'asetpts=PTS-STARTPTS', ...atempoChain(speed)];
    graph.push(`${aj.input}${[...cut, vol].join(',')}[aorig]`);
    mix.push('[aorig]');
  }

  if (music) {
    const m = project.music;
    const segEnd = m.end ?? music.duration;
    const chain = [
      `atrim=start=${num(m.offset)}:end=${num(segEnd)}`,
      'asetpts=PTS-STARTPTS',
      'aresample=48000',
      ...atempoChain(m.speed),
    ];
    // Place de la musique sur la timeline : de « delay » à « until » (ou la fin de la vidéo)
    const len = Math.max(0.1, (m.until ?? D) - m.delay);
    // Répétition de l'extrait choisi s'il est plus court que sa place
    const segOut = (segEnd - m.offset) / m.speed;
    if (m.loop && segOut < len) {
      chain.push(`aloop=loop=${Math.ceil(len / segOut)}:size=${Math.ceil(segOut * 48000)}`);
    }
    chain.push(`volume=${num(m.volume)}`, `atrim=duration=${num(len)}`, 'asetpts=PTS-STARTPTS');
    const playLen = Math.min(len, m.loop ? len : segOut);
    if (m.fadeOut > 0) {
      const d = Math.min(m.fadeOut, playLen);
      chain.push(`afade=t=out:st=${num(Math.max(0, playLen - d))}:d=${num(d)}`);
    }
    if (m.delay > 0) {
      const ms = Math.round(m.delay * 1000);
      chain.push(`adelay=delays=${ms}:all=1`);
    }
    graph.push(`[1:a]${chain.join(',')}[amusic]`);
    mix.push('[amusic]');
  }

  if (beeps.length) {
    graph.push(
      `sine=frequency=1000:sample_rate=48000:duration=${num(D)},` +
        `volume='if(${rangesExpr(beeps)},${num(project.beepVolume)},0)':eval=frame[abeep]`,
    );
    mix.push('[abeep]');
  }

  const hasAudioOut = mix.length > 0;
  if (hasAudioOut) {
    const tail = `apad,atrim=duration=${num(D)}`;
    graph.push(
      mix.length === 1
        ? `${mix[0]}${tail}[aout]`
        : `${mix.join('')}amix=inputs=${mix.length}:duration=longest:dropout_transition=0:normalize=0,${tail}[aout]`,
    );
  }

  const endingOriginalAudio = ending?.hasAudio && ending.keepAudio !== false;
  const hasFinalAudio = hasAudioOut || endingOriginalAudio || Boolean(ending?.musicPath);
  if (ending) {
    const { width, height } = aspect === 'original'
      ? { width: even(video.width), height: even(video.height) }
      : frame;
    const scale = `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
    const normalizeVideo = 'fps=30,setsar=1,format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS';
    const audio = (input, duration, label, volume = 1) => {
      const gain = volume === 1 ? '' : `volume=${volume},`;
      const source = input ? `${input}${gain}aresample=48000,apad` : 'anullsrc=r=48000:cl=stereo';
      graph.push(`${source},atrim=duration=${num(duration)},aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[${label}]`);
    };
    graph.push(`[vout]${normalizeVideo}[vmain]`);
    graph.push(`[${endingInput}:v]${scale},pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,${normalizeVideo}[vend]`);
    const ordered = (main, joined) => ending.beforeSource ? joined + main : main + joined;
    if (hasFinalAudio) {
      audio(hasAudioOut ? '[aout]' : null, D, 'amain');
      const original = endingOriginalAudio ? `[${endingInput}:a]` : null;
      if (ending.musicPath) {
        audio(`[${endingInput + 1}:a]`, ending.duration, original ? 'aendmusic' : 'aend', 0.6);
        if (original) {
          audio(original, ending.duration, 'aendoriginal');
          graph.push('[aendoriginal][aendmusic]amix=inputs=2:duration=first:normalize=0[aend]');
        }
      } else {
        audio(original, ending.duration, 'aend');
      }
      graph.push(ordered('[vmain][amain]', '[vend][aend]') + 'concat=n=2:v=1:a=1[vfinal][afinal]');
    } else {
      graph.push(ordered('[vmain]', '[vend]') + 'concat=n=2:v=1:a=0[vfinal]');
    }
  }

  // ---------- Sortie ----------
  args.push('-filter_complex', graph.join(';'), '-map', ending ? '[vfinal]' : '[vout]');
  if (hasFinalAudio) args.push('-map', ending ? '[afinal]' : '[aout]', '-c:a', 'aac', '-b:a', '192k');
  else args.push('-an');

  args.push(
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
    // Nouvelle empreinte : métadonnées d'origine supprimées + identifiant unique
    '-map_metadata', '-1', '-map_chapters', '-1',
    '-metadata', `comment=${fingerprintId}`,
    '-metadata', `creation_time=${new Date().toISOString()}`,
    '-movflags', '+faststart',
    '-t', num(D + (ending?.duration ?? 0)),
    outputPath,
  );

  return { args, files };
}

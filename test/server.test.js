import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { atempoChain, buildRenderArgs, regionToPixels } from '../server/buildCommand.js';
import { saturationLut } from '../server/saturation.js';
import { cropRect, outputSize } from '../server/frame.js';
import { adjustOps, applyOps, filterOps, FILTER_PRESETS, spatialEffects, svgMatrixValues, vignetteAlpha } from '../shared/filters.js';
import { createApp } from '../server/app.js';
import { probe } from '../server/media.js';
import { ValidationError, validateProject } from '../server/validate.js';

// PNG 1x1 transparent : suffit pour les tests unitaires
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const video = { path: 'in.mp4', width: 1280, height: 720, duration: 10, hasAudio: true };
const base = (extra = {}) => validateProject({ ...extra }, video.duration);
const filterOf = (args) => args[args.indexOf('-filter_complex') + 1];

describe('validateProject', () => {
  test('valeurs par défaut', () => {
    const p = base();
    assert.deepEqual(p.texts, []);
    assert.equal(p.originalVolume, 1);
    assert.equal(p.music.id, null);
  });

  test('borne les valeurs et rejette les plages vides', () => {
    const p = base({ censors: [{ x: -10, y: 50, w: 500, h: 10, start: 2, end: 99, mode: 'nope' }] });
    assert.deepEqual(p.censors[0], { x: 0, y: 50, w: 100, h: 10, mode: 'saturate', intensity: 7, start: 2, end: 10 });
    assert.throws(() => base({ bleeps: [{ start: 5, end: 5 }] }), ValidationError);
    assert.throws(() => base({ texts: [{ start: 0, end: 1 }] }), ValidationError, 'image manquante');
    assert.throws(() => base({ texts: [{ image: 'data:image/png;base64,AAAA', start: 0, end: 1 }] }), ValidationError, 'pas un PNG');
    assert.ok(Buffer.isBuffer(base({ texts: [{ image: PNG, start: 0, end: 1 }] }).texts[0].image));
  });
});

describe('filtres couleur', () => {
  test('presets : opérations, intensité et CSS', () => {
    assert.deepEqual(filterOps('none'), []);
    assert.deepEqual(filterOps('bw', 0.5), [['grayscale', 0.5], ['contrast', 1.075]]);
    assert.ok(FILTER_PRESETS.length >= 30, `${FILTER_PRESETS.length} filtres`);
    assert.equal(new Set(FILTER_PRESETS.map((p) => p.id)).size, FILTER_PRESETS.length, 'identifiants uniques');
    // matrice SVG : 20 valeurs, identité pour contraste 1
    assert.equal(svgMatrixValues('contrast', 1), '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0');
    assert.equal(svgMatrixValues('temperature', 1).split(' ')[4], '0.03', 'décalage rouge en 5e position');
  });

  test('formules : N&B donne du gris, négatif inverse, identité sans opération', () => {
    const [r, g, b] = applyOps(filterOps('bw'), [0.8, 0.2, 0.1]);
    assert.ok(Math.abs(r - g) < 1e-9 && Math.abs(g - b) < 1e-9);
    assert.deepEqual(applyOps(filterOps('invert'), [1, 0, 0.25]), [0, 1, 0.75]);
    assert.deepEqual(applyOps([], [0.3, 0.4, 0.5]), [0.3, 0.4, 0.5]);
  });

  test('réglages manuels : opérations et effets', () => {
    assert.deepEqual(adjustOps({}), []);
    assert.deepEqual(adjustOps({ exposure: 100, contrast: -50, hue: 50 }), [['brightness', 2], ['contrast', 0.7], ['hue-rotate', 90]]);
    const [r, , b] = applyOps(adjustOps({ temperature: 100 }), [0.5, 0.5, 0.5]);
    assert.ok(r > 0.5 && b < 0.5, 'température chaude : plus de rouge, moins de bleu');
    assert.deepEqual(spatialEffects({ vignette: 100, grain: 50, sharpen: 0, blur: 50 }), { vignette: 0.85, grain: 20, sharpen: 0, blur: 6 });
    assert.equal(vignetteAlpha(1, 0.5, 0.5), 0, 'centre intact');
    assert.equal(vignetteAlpha(0.85, 0, 0), 0.85, 'coins assombris');
  });

  test('commande : netteté, flou, vignette et grain', () => {
    const p = base({ filter: { preset: 'none', adjust: { sharpen: 50, blur: 50, vignette: 60, grain: 50, saturation: 20 } } });
    const f = filterOf(buildRenderArgs({ project: p, video, music: null, outputPath: 'o', tmpDir: '/t', fingerprintId: 'a' }).args);
    assert.match(f, /\[vcut\]lut3d=file='\/t\/filter.cube',unsharp=luma_msize_x=5:luma_msize_y=5:luma_amount=0.75,gblur=sigma=4\[vfilter\]/);
    assert.match(f, /color=c=black:s=1280x720:d=1:r=1,format=rgba,geq=r=0:g=0:b=0:a='255\*0.51\*pow/);
    assert.match(f, /\[vvig\]noise=alls=20:allf=t\+u\[vgrain\]/);
  });

  test('commande : table de couleurs appliquée avant saturation et textes', () => {
    const p = base({ filter: { preset: 'vintage', intensity: 1 }, saturation: { enabled: true, level: 5 } });
    const { args, files } = buildRenderArgs({ project: p, video, music: null, outputPath: 'o.mp4', tmpDir: '/tmp/x', fingerprintId: 'a' });
    const f = filterOf(args);
    assert.match(f, /\[vcut\]lut3d=file='\/tmp\/x\/filter.cube'\[vfilter\];\[vfilter\]lut3d=file='\/tmp\/x\/saturation-5.cube'/);
    assert.ok(files.some((x) => x.path.endsWith('filter.cube') && x.content.startsWith('LUT_3D_SIZE 33')));
    assert.doesNotMatch(filterOf(buildRenderArgs({ project: base(), video, music: null, outputPath: 'o', tmpDir: '/t', fingerprintId: 'a' }).args), /filter.cube/);
  });
});

describe('buildRenderArgs', () => {
  const build = (project, opts = {}) =>
    buildRenderArgs({ project, video, music: null, outputPath: 'out.mp4', tmpDir: '/tmp/x', fingerprintId: 'abc', ...opts });

  test('zones en pixels pairs et dans l\'image', () => {
    assert.deepEqual(regionToPixels({ x: 95, y: 95, w: 20, h: 20 }, 1280, 720), { x: 1024, y: 576, w: 256, h: 144 });
  });

  test('censure : flou, pixellisation, noir, puis texte', () => {
    const p = base({
      censors: [
        { x: 10, y: 10, w: 20, h: 20, start: 1, end: 3, mode: 'blur' },
        { x: 50, y: 50, w: 20, h: 20, start: 2, end: 4, mode: 'pixelate' },
        { x: 0, y: 0, w: 10, h: 10, start: 0, end: 1, mode: 'black' },
      ],
      texts: [{ image: PNG, start: 0, end: 5 }],
    });
    const { args, files } = build(p);
    const f = filterOf(args);
    assert.match(f, /boxblur=/);
    assert.match(f, /flags=neighbor/);
    assert.match(f, /drawbox=.*t=fill:enable='between\(t,0,1\)'/);
    assert.ok(f.indexOf('[ti0]overlay') > f.indexOf('drawbox'), 'le texte vient après la censure');
    assert.match(f, /\[1:v\]scale=1280:720,format=rgba\[ti0\]/);
    assert.match(f, /\[ti0\]overlay=0:0:enable='between\(t,0,5\)'\[vt0\]/);
    assert.equal(files[0].path, path.join('/tmp/x', 'text-0.png'));
    assert.ok(Buffer.isBuffer(files[0].content));
    assert.ok(args.includes(path.join('/tmp/x', 'text-0.png')));
  });

  test('saturation de toute la vidéo : table de couleurs, avant les zones et les textes', () => {
    const p = base({
      saturation: { enabled: true, level: 7, start: 1, end: 9 },
      censors: [{ x: 0, y: 0, w: 50, h: 50, start: 0, end: 10, mode: 'saturate', intensity: 7 }],
      texts: [{ image: PNG, start: 0, end: 5 }],
    });
    const { args, files } = build(p);
    const f = filterOf(args);
    assert.match(f, /\[vcut\]lut3d=file='\/tmp\/x\/saturation-7.cube':enable='between\(t,1,9\)'\[vsat\]/);
    assert.match(f, /\[vsat\]split=2/);
    assert.ok(f.indexOf('overlay=0:0') > f.indexOf('lut3d'));
    // même niveau => une seule table générée
    const luts = files.filter((x) => x.path.endsWith('.cube'));
    assert.equal(luts.length, 1);
    assert.match(luts[0].content, /^LUT_3D_SIZE 33\n/);
  });

  test('saturation désactivée : aucun filtre de couleur', () => {
    const f = filterOf(build(base({ saturation: { enabled: false, level: 7 } })).args);
    assert.doesNotMatch(f, /lut3d/);
  });

  test('table de couleurs : blancs brûlés, gris neutres, couleurs poussées', () => {
    const rows = saturationLut(7, 2).trim().split('\n').slice(1).map((l) => l.split(' ').map(Number));
    // ordre .cube : rouge varie le plus vite → [noir, rouge, vert, jaune, bleu, magenta, cyan, blanc]
    assert.deepEqual(rows[0], [0, 0, 0]);
    assert.deepEqual(rows[7], [1, 1, 1]);
    assert.deepEqual(rows[1], [1, 0, 0]);
    // un mur clair légèrement chaud devient blanc (blancs brûlés)
    const wall = saturationLut(7, 33).trim().split('\n')[1 + 28 + 28 * 33 + 27 * 33 * 33].split(' ').map(Number);
    assert.deepEqual(wall, [1, 1, 1]);
  });

  test('bips : son coupé et bip généré', () => {
    const p = base({ bleeps: [{ start: 1, end: 2, mode: 'beep' }, { start: 4, end: 5, mode: 'mute' }] });
    const f = filterOf(build(p).args);
    assert.match(f, /asetpts=PTS-STARTPTS,volume='if\(between\(t,1,2\)\+between\(t,4,5\),0,1\)'/);
    assert.match(f, /sine=.*volume='if\(between\(t,1,2\),0\.3,0\)'/);
    assert.match(f, /amix=inputs=2/);
  });

  test('musique : extrait coupé, accéléré et répété', () => {
    const p = validateProject({ music: { id: 'm', volume: 0.5, offset: 12, end: 14, speed: 2, loop: true, fadeOut: 2 } }, 10, 60);
    const { args } = build(p, { music: { path: 'music.mp3', duration: 60 } });
    assert.ok(!args.includes('-stream_loop'));
    const f = filterOf(args);
    // extrait de 2 s joué à x2 = 1 s, répété pour couvrir 10 s
    assert.match(f, /\[1:a\]atrim=start=12:end=14,asetpts=PTS-STARTPTS,aresample=48000,atempo=2,aloop=loop=10:size=48000,volume=0.5/);
    assert.match(f, /afade=t=out:st=8:d=2/);
  });

  test('musique placée sur la timeline : début retardé et fin anticipée', () => {
    const p = validateProject({ music: { id: 'm', volume: 1, delay: 2, until: 7, loop: true, fadeOut: 1 } }, 10, 60);
    const f = filterOf(build(p, { music: { path: 'music.mp3', duration: 60 } }).args);
    assert.match(f, /atrim=duration=5,asetpts=PTS-STARTPTS,afade=t=out:st=4:d=1,adelay=delays=2000:all=1\[amusic\]/);
    assert.throws(() => validateProject({ music: { delay: 5, until: 5 } }, 10, 60), ValidationError);
  });

  test('montage : coupe et vitesse appliquées en premier', () => {
    const p = validateProject({ edit: { trimStart: 2, trimEnd: 8, speed: 2 }, texts: [{ image: PNG, start: 0, end: 99 }] }, 10);
    assert.equal(p.duration, 3);
    assert.equal(p.texts[0].end, 3, 'les temps sont bornés à la durée finale');
    const { args } = build(p, { video: { ...video, fps: 30 } });
    const f = filterOf(args);
    assert.match(f, /^\[0:v\]trim=start=2:end=8,setpts=\(PTS-STARTPTS\)\/2\[vcut\]/);
    assert.match(f, /\[0:a\]atrim=start=2:end=8,asetpts=PTS-STARTPTS,atempo=2,volume=1\[aorig\]/);
    assert.equal(args[args.indexOf('-t') + 1], '3');
    // 60 i/s x 4 = 240 i/s : ramené à 60
    const fast = validateProject({ edit: { speed: 4 } }, 10);
    assert.match(filterOf(build(fast, { video: { ...video, fps: 60 } }).args), /setpts=\(PTS-STARTPTS\)\/4,fps=60/);
  });

  test('recadrage 9:16 : zone gardée, mise à l\'échelle, positions sur l\'image verticale', () => {
    assert.deepEqual(cropRect(1280, 720, '9:16'), { x: 437, y: 0, w: 406, h: 720 });
    assert.deepEqual(cropRect(1280, 720, '9:16', 0), { x: 0, y: 0, w: 406, h: 720 });
    assert.deepEqual(cropRect(1280, 720, '9:16', 100), { x: 874, y: 0, w: 406, h: 720 });
    // vidéo déjà plus étroite que 4:5 : on rogne en hauteur
    assert.deepEqual(cropRect(720, 1600, '4:5', 50, 0), { x: 0, y: 0, w: 720, h: 900 });
    assert.deepEqual(cropRect(1280, 720, 'original'), { x: 0, y: 0, w: 1280, h: 720 });
    assert.deepEqual(outputSize(406, 720, '9:16'), { width: 1080, height: 1920 });

    const p = validateProject(
      {
        edit: { aspect: '9:16', posX: 0 },
        texts: [{ image: PNG, start: 0, end: 1 }],
        censors: [{ x: 0, y: 0, w: 50, h: 50, start: 0, end: 1, mode: 'black' }],
      },
      10,
    );
    const f = filterOf(build(p).args);
    assert.match(f, /setpts=\(PTS-STARTPTS\)\/1,crop=406:720:0:0,scale=1080:1920:flags=lanczos,setsar=1\[vcut\]/);
    assert.match(f, /drawbox=x=0:y=0:w=540:h=960/, 'zone en % du cadre 1080x1920');
    assert.match(f, /scale=1080:1920,format=rgba\[ti0\]/, 'image du texte à la taille de la vidéo finale');
  });

  test('fond flouté : vidéo entière centrée sur un fond flouté, puis textes', () => {
    const p = validateProject({ edit: { aspect: '9:16', fit: 'blur' }, texts: [{ image: PNG, start: 0, end: 1 }] }, 10);
    const f = filterOf(build(p).args);
    assert.match(f, /split=2\[vbg0\]\[vfg0\]/);
    assert.match(f, /\[vbg0\]scale=134:240:force_original_aspect_ratio=increase,crop=134:240,boxblur=.*,scale=1080:1920:flags=bilinear,colorchannelmixer=rr=0.8/);
    assert.match(f, /\[vfg0\]scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2/);
    assert.match(f, /\[vbg\]\[vfg\]overlay=\(W-w\)\/2:\(H-h\)\/2\[vcut\]/);
    assert.doesNotMatch(f, /crop=406/, 'pas de recadrage en mode fond flouté');
    assert.match(f, /\[ti0\]overlay/);
  });

  test('atempo : enchaînement pour les vitesses lentes', () => {
    assert.deepEqual(atempoChain(1), []);
    assert.deepEqual(atempoChain(0.25), ['atempo=0.5', 'atempo=0.5']);
    assert.deepEqual(atempoChain(0.75), ['atempo=0.75']);
    assert.deepEqual(atempoChain(3), ['atempo=3']);
  });

  test('coupes au milieu : morceaux recollés (image et son)', () => {
    const p = validateProject({ edit: { segments: [{ start: 6, end: 9 }, { start: 0, end: 2 }, { start: 1.5, end: 3 }], speed: 2 } }, 10);
    assert.deepEqual(p.edit.segments, [{ start: 0, end: 3 }, { start: 6, end: 9 }], 'triés et fusionnés');
    assert.equal(p.duration, 3);
    const f = filterOf(build(p).args);
    assert.match(f, /\[0:v\]split=2\[vs0\]\[vs1\];\[vs0\]trim=start=0:end=3,setpts=PTS-STARTPTS\[vp0\];\[vs1\]trim=start=6:end=9,setpts=PTS-STARTPTS\[vp1\];\[vp0\]\[vp1\]concat=n=2:v=1:a=0\[vjoin\]/);
    assert.match(f, /\[vjoin\]setpts=\(PTS-STARTPTS\)\/2\[vcut\]/);
    assert.match(f, /\[ap0\]\[ap1\]concat=n=2:v=0:a=1\[ajoin\];\[ajoin\]asetpts=PTS-STARTPTS,atempo=2,volume=1\[aorig\]/);
  });

  test('coupe trop courte refusée', () => {
    assert.throws(() => validateProject({ edit: { trimStart: 5, trimEnd: 5.1 } }, 10), ValidationError);
  });

  test('vidéo muette sans musique : pas de piste audio', () => {
    const { args } = build(base(), { video: { ...video, hasAudio: false } });
    assert.ok(args.includes('-an'));
  });

  test('nouvelle empreinte : métadonnées supprimées', () => {
    const { args } = build(base());
    assert.ok(args.join(' ').includes('-map_metadata -1'));
    assert.ok(args.includes('comment=abc'));
  });
});

describe('rendu réel avec FFmpeg', () => {
  let dir;
  let server;
  let url;
  let textPng;

  before(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'vmp-'));
    const gen = (out, lavfi) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...lavfi, out]);
    gen(path.join(dir, 'in.mp4'), [
      '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=3',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
      '-c:v', 'libx264', '-c:a', 'aac', '-shortest', '-metadata', 'title=Original',
    ]);
    gen(path.join(dir, 'ending.mp4'), [
      '-f', 'lavfi', '-i', 'color=c=blue:s=120x240:r=15:d=1', '-c:v', 'libx264',
    ]);
    gen(path.join(dir, 'music.mp3'), ['-f', 'lavfi', '-i', 'sine=frequency=220:duration=1']);
    gen(path.join(dir, 'text.png'), ['-f', 'lavfi', '-i', 'color=c=red@0.5:s=1080x1920,format=rgba', '-frames:v', '1']);
    textPng = `data:image/png;base64,${readFileSync(path.join(dir, 'text.png')).toString('base64')}`;
    // dossier caché (comme ~/.config sous Linux) : les fichiers doivent quand même être servis
    const app = await createApp({ dataDir: path.join(dir, '.config', 'data') });
    server = app.listen(0);
    url = `http://localhost:${server.address().port}`;
  });

  after(() => {
    server?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const uploadFile = async (name, endpoint = '/api/media') => {
    const form = new FormData();
    form.append('file', new Blob([readFileSync(path.join(dir, name))]), name);
    const res = await fetch(`${url}${endpoint}`, { method: 'POST', body: form });
    assert.equal(res.status, 200);
    return res.json();
  };

  test('envoi, rendu complet et téléchargement', async () => {
    const v = await uploadFile('in.mp4');
    assert.equal(v.kind, 'video');
    assert.equal(v.width, 640);
    const media = await fetch(`${url}/api/media/${v.id}`, { headers: { Range: 'bytes=0-99' } });
    assert.equal(media.status, 206, 'vidéo lisible dans l\'aperçu');
    const m = await uploadFile('music.mp3');
    assert.equal(m.kind, 'audio');

    const res = await fetch(`${url}/api/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        videoId: v.id,
        edit: { trimStart: 0.5, trimEnd: 3, speed: 1.25, aspect: '9:16', posX: 30 },
        music: { id: m.id, volume: 0.5, loop: true, fadeOut: 1, speed: 0.8, delay: 0.3, until: 1.8 },
        texts: [{ image: textPng, start: 0, end: 2 }],
        filter: { preset: 'vintage', intensity: 0.8, adjust: { temperature: 30, vignette: 50, grain: 30, sharpen: 40, blur: 10 } },
        censors: [
          { x: 10, y: 10, w: 30, h: 30, start: 0.5, end: 2, mode: 'blur' },
          { x: 60, y: 10, w: 30, h: 30, start: 0, end: 3, mode: 'pixelate' },
          { x: 0, y: 0, w: 100, h: 100, start: 0, end: 3, mode: 'saturate', intensity: 5 },
        ],
        bleeps: [{ start: 1, end: 1.5, mode: 'beep' }],
        saturation: { enabled: true, level: 7, start: 0, end: 2 },
      }),
    });
    assert.equal(res.status, 202);
    let job = await res.json();
    while (job.status === 'queued' || job.status === 'running') {
      await new Promise((r) => setTimeout(r, 200));
      job = await (await fetch(`${url}/api/jobs/${job.id}`)).json();
    }
    assert.equal(job.status, 'done', job.error);
    assert.notEqual(job.output.sha256, job.sourceSha256);

    const dl = await fetch(`${url}/api/jobs/${job.id}/download`);
    assert.equal(dl.status, 200);
    const out = path.join(dir, 'out.mp4');
    writeFileSync(out, Buffer.from(await dl.arrayBuffer()));
    const info = await probe(out);
    assert.equal(info.hasAudio, true);
    assert.deepEqual([info.width, info.height], [1080, 1920]);
    // (3 - 0,5) / 1,25 = 2 s
    assert.ok(Math.abs(info.duration - 2) < 0.15, `durée ${info.duration}`);
    const tags = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags', '-of', 'json', out]).toString();
    assert.ok(!tags.includes('Original'), 'métadonnées d\'origine supprimées');
    assert.ok(tags.includes(job.output.fingerprintId));
  });

  test('rendu réel en fond flouté 9:16', async () => {
    const v = await uploadFile('in.mp4');
    const res = await fetch(`${url}/api/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        videoId: v.id,
        edit: { aspect: '9:16', fit: 'blur', segments: [{ start: 0, end: 1 }, { start: 2, end: 3 }] },
        censors: [{ x: 0, y: 0, w: 100, h: 20, start: 0, end: 3, mode: 'blur' }],
      }),
    });
    let job = await res.json();
    while (job.status === 'queued' || job.status === 'running') {
      await new Promise((r) => setTimeout(r, 200));
      job = await (await fetch(`${url}/api/jobs/${job.id}`)).json();
    }
    assert.equal(job.status, 'done', job.error);
    const out = path.join(dir, 'out-blur.mp4');
    writeFileSync(out, Buffer.from(await (await fetch(`${url}/api/jobs/${job.id}/download`)).arrayBuffer()));
    const info = await probe(out);
    assert.deepEqual([info.width, info.height], [1080, 1920]);
    assert.ok(Math.abs(info.duration - 2) < 0.15, `deux morceaux d'1 s recollés : ${info.duration}`);
  });

  test('conserve les dossiers du projet et raccorde une fin muette à une variante avec musique', async (t) => {
    const post = (baseUrl, endpoint, body) => fetch(baseUrl + endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const response = await post(url, '/api/projects', { name: 'Lot de vidéos' });
    assert.equal(response.status, 201);
    const { id } = await response.json();
    const endpoint = `/api/projects/${id}/media`;
    const source = await uploadFile('in.mp4', endpoint + '/sources');
    const folderEndpoint = `/api/projects/${id}/folders`;
    const addFolder = (category, path) => post(url, folderEndpoint, { category, path });
    const moveMedia = (mediaId, folderPath) => fetch(url + endpoint + '/' + mediaId, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ folderPath }),
    });
    assert.equal(source.folderPath, '');
    assert.equal((await addFolder('sources', '../invalide')).status, 400);
    const sourceFolders = await (await addFolder('sources', 'Série/Épisode')).json();
    assert.deepEqual(sourceFolders.map(({ path }) => path), ['Série', 'Série/Épisode']);
    assert.equal((await addFolder('music', 'Pistes')).status, 200);
    assert.equal((await addFolder('endings', 'Fins')).status, 200);
    assert.equal((await moveMedia(source.id, 'Pistes')).status, 400);
    assert.equal((await moveMedia(source.id, 'Série/Épisode')).status, 200);
    const ending = await uploadFile('ending.mp4', endpoint + '/endings?path=Fins');
    const music = await uploadFile('music.mp3', endpoint + '/music?path=Pistes');
    assert.equal((await moveMedia(music.id, '')).status, 200);
    const { id: otherId } = await (await post(url, '/api/projects', { name: 'Autre projet' })).json();
    const otherSource = await uploadFile('in.mp4', `/api/projects/${otherId}/media/sources`);

    const reloaded = (await createApp({ dataDir: path.join(dir, '.config', 'data') })).listen(0);
    t.after(() => reloaded.close());
    const baseUrl = `http://localhost:${reloaded.address().port}`;
    const items = await (await fetch(baseUrl + endpoint)).json();
    assert.deepEqual(new Map(items.map(({ id, folder }) => [id, folder])),
      new Map([[source.id, 'sources'], [ending.id, 'endings'], [music.id, 'music']]));
    assert.deepEqual(new Map(items.map(({ id, folderPath }) => [id, folderPath])),
      new Map([[source.id, 'Série/Épisode'], [ending.id, 'Fins'], [music.id, '']]));
    const savedFolders = await (await fetch(baseUrl + folderEndpoint)).json();
    assert.deepEqual(new Set(savedFolders.map(({ path }) => path)), new Set(['Série', 'Série/Épisode', 'Fins', 'Pistes']));
    assert.equal((await post(baseUrl, '/api/render', { videoId: otherSource.id, endingId: ending.id })).status, 400);

    async function renderVariant(body) {
      const render = await post(baseUrl, '/api/render', { videoId: source.id, endingId: ending.id, ...body });
      assert.equal(render.status, 202);
      let job = await render.json();
      for (let attempt = 0; attempt < 150 && ['queued', 'running'].includes(job.status); attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        [job] = await (await post(baseUrl, '/api/jobs/status', { ids: [job.id] })).json();
      }
      assert.equal(job.status, 'done', job.error);
      return job;
    }

    const job = await renderVariant({
      music: { id: music.id },
      filter: { preset: 'bw' },
      texts: [{ image: textPng, start: 0, end: 3 }],
    });
    const output = path.join(dir, 'out-ending.mp4');
    const download = await fetch(baseUrl + `/api/jobs/${job.id}/download`);
    assert.equal(download.status, 200);
    writeFileSync(output, Buffer.from(await download.arrayBuffer()));
    const info = await probe(output);
    assert.deepEqual([info.width, info.height, info.hasAudio], [640, 360, true]);
    assert.ok(Math.abs(info.duration - 4) < 0.1, `durée ${info.duration}`);
    const [red, green, blue] = execFileSync('ffmpeg', [
      '-v', 'error', '-ss', '3.5', '-i', output, '-frames:v', '1',
      '-vf', 'crop=2:2:(iw-2)/2:(ih-2)/2', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1',
    ]);
    assert.ok(blue > 200 && red < 20 && green < 20, 'la fin bleue suit la source en noir et blanc');

    const reversed = await renderVariant({
      endingBefore: true, keepEndingAudio: false, endingMusicId: music.id, originalVolume: 0,
    });
    const previewUrl = baseUrl + `/api/jobs/${reversed.id}/preview`;
    const partial = await fetch(previewUrl, { headers: { Range: 'bytes=0-99' } });
    assert.equal(partial.status, 206);
    await partial.arrayBuffer();
    const reversedOutput = path.join(dir, 'out-reversed.mp4');
    writeFileSync(reversedOutput, Buffer.from(await (await fetch(previewUrl)).arrayBuffer()));
    const pixel = execFileSync('ffmpeg', [
      '-v', 'error', '-ss', '0.5', '-i', reversedOutput, '-frames:v', '1',
      '-vf', 'crop=2:2:(iw-2)/2:(ih-2)/2', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1',
    ]);
    assert.ok(pixel[2] > 200 && pixel[0] < 20, 'la vidéo bleue a été placée au début');
    function peakAt(time) {
      const audio = execFileSync('ffmpeg', [
        '-v', 'error', '-ss', time, '-i', reversedOutput, '-t', '0.2', '-map', '0:a:0',
        '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1',
      ]);
      let peak = 0;
      for (let i = 0; i < audio.length; i += 2) peak = Math.max(peak, Math.abs(audio.readInt16LE(i)));
      return peak;
    }
    assert.ok(peakAt('0.3') > 100, 'la musique ajoutée est présente sur la vidéo associée');
    assert.ok(peakAt('2') < 10, 'la piste originale de la source a été coupée');

  });

  test('conserve les ressources TXT et JSON de la bibliothèque après redémarrage', async (t) => {
    const endpoint = '/api/projects/bibliotheque/media';
    async function uploadText(name, content) {
      const form = new FormData();
      form.append('file', new Blob([content]), name);
      return fetch(url + endpoint + '/texts', { method: 'POST', body: form });
    }
    const txt = await uploadText('phrases.txt', 'Premier texte');
    const json = await uploadText('banque.json', '{"accroches":["Second texte"]}');
    assert.equal(txt.status, 200);
    assert.equal(json.status, 200);
    const records = await Promise.all([txt.json(), json.json()]);
    assert.deepEqual(records.map(({ kind, textFormat }) => [kind, textFormat]), [['text', 'txt'], ['text', 'json']]);
    assert.equal((await uploadText('mauvais.json', '{}')).status, 400);
    const restarted = (await createApp({ dataDir: path.join(dir, '.config', 'data') })).listen(0);
    t.after(() => restarted.close());
    const baseUrl = `http://localhost:${restarted.address().port}`;
    const list = await (await fetch(baseUrl + endpoint)).json();
    assert.deepEqual(list.filter((item) => item.folder === 'texts').map((item) => item.id).sort(), records.map((item) => item.id).sort());
    assert.equal(await (await fetch(baseUrl + `/api/media/${records[0].id}`)).text(), 'Premier texte');
  });

  test('renomme une arborescence et ses médias sans changer les identifiants, après redémarrage', async (t) => {
    const collection = '/api/projects/bibliotheque';
    const jsonRequest = (endpoint, method, body) => fetch(url + collection + endpoint, {
      method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    for (const path of ['Lots/Jour 1', 'Autre']) {
      assert.equal((await jsonRequest('/folders', 'POST', { category: 'sources', path })).status, 200);
    }
    const item = await uploadFile('in.mp4', collection + '/media/sources?path=Lots%2FJour%201');
    assert.equal((await jsonRequest('/folders', 'PATCH', { category: 'sources', path: 'Lots', name: 'Autre' })).status, 409);
    const renamed = await jsonRequest('/folders', 'PATCH', { category: 'sources', path: 'Lots', name: 'Rushes' });
    assert.equal(renamed.status, 200);
    assert.equal((await renamed.json()).path, 'Rushes');
    const update = await jsonRequest(`/media/${item.id}`, 'PATCH', { name: 'Caméra A.mp4' });
    assert.equal(update.status, 200);
    assert.deepEqual(await update.json(), { ...item, name: 'Caméra A.mp4', folderPath: 'Rushes/Jour 1' });

    const restarted = (await createApp({ dataDir: path.join(dir, '.config', 'data') })).listen(0);
    t.after(() => restarted.close());
    const baseUrl = `http://localhost:${restarted.address().port}`;
    const folders = await (await fetch(baseUrl + collection + '/folders')).json();
    assert.deepEqual(folders.filter((folder) => folder.category === 'sources').map(({ path }) => path).sort(), ['Autre', 'Rushes', 'Rushes/Jour 1']);
    const media = await (await fetch(baseUrl + collection + '/media')).json();
    assert.deepEqual(media.find(({ id }) => id === item.id), { ...item, name: 'Caméra A.mp4', folderPath: 'Rushes/Jour 1' });
    const file = await fetch(baseUrl + `/api/media/${item.id}`);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), readFileSync(path.join(dir, 'in.mp4')));
  });

  test('archive les originaux et les variantes dans des générations distinctes, encore lisibles après redémarrage', async (t) => {
    const mediaEndpoint = '/api/projects/bibliotheque/media/sources';
    const first = await uploadFile('in.mp4', mediaEndpoint);
    const second = await uploadFile('ending.mp4', mediaEndpoint);
    const post = (endpoint, body) => fetch(url + endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const generations = await Promise.all([1, 2].map(() => post('/api/generations', {
      videoIds: [first.id, second.id], variantCount: 2, timeZone: 'Indian/Antananarivo',
    }).then((response) => {
      assert.equal(response.status, 201);
      return response.json();
    })));
    assert.deepEqual(new Set(generations.map(({ name }) => name)), new Set(['G1', 'G2']));
    const archive = generations.find(({ name }) => name === 'G1');
    assert.deepEqual(archive.sources.map(({ folder, original }) => [folder, original]), [
      ['V1', 'Originale.mp4'], ['V2', 'Originale.mp4'],
    ]);

    const response = await post('/api/render', { videoId: second.id, generationId: archive.id, variant: 2 });
    assert.equal(response.status, 202);
    let job = await response.json();
    for (let attempt = 0; attempt < 150 && ['queued', 'running'].includes(job.status); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      job = await (await fetch(url + `/api/jobs/${job.id}`)).json();
    }
    assert.equal(job.status, 'done', job.error);
    const root = path.join(dir, '.config', 'data');
    const saved = path.join(root, 'Exports', archive.day, 'G1', 'V2');
    assert.deepEqual(readFileSync(path.join(saved, 'Originale.mp4')), readFileSync(path.join(dir, 'ending.mp4')));
    assert.ok(readFileSync(path.join(saved, 'Variante-2.mp4')).length > 0);
    assert.equal((await post('/api/render', { videoId: second.id, generationId: archive.id, variant: 2 })).status, 400);

    const restarted = (await createApp({ dataDir: root })).listen(0);
    t.after(() => restarted.close());
    const baseUrl = `http://localhost:${restarted.address().port}`;
    const records = await (await fetch(baseUrl + '/api/generations')).json();
    assert.deepEqual(records.find(({ id }) => id === archive.id).sources.map(({ variants }) => variants), [[], [2]]);
    const download = await fetch(baseUrl + `/api/generations/${archive.id}/V2/Variante-2.mp4?download=1`);
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-disposition'), /Variante-2.mp4/);
    await download.arrayBuffer();
  });

  test('refuse un projet invalide', async () => {
    const v = await uploadFile('in.mp4');
    const res = await fetch(`${url}/api/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ videoId: v.id, bleeps: [{ start: 2, end: 1 }] }),
    });
    assert.equal(res.status, 400);
  });
});

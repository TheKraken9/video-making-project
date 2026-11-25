import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { atempoChain, buildRenderArgs, regionToPixels } from '../server/buildCommand.js';
import { saturationLut } from '../server/saturation.js';
import { cropRect, outputSize } from '../server/frame.js';
import { createApp } from '../server/app.js';
import { probe } from '../server/media.js';
import { ValidationError, validateProject } from '../server/validate.js';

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
    assert.throws(() => base({ texts: [{ text: '   ' }] }), ValidationError);
    assert.equal(base({ texts: [{ text: 'Salut 👋🏽 à tous 🇫🇷' }] }).texts[0].text, 'Salut  à tous');
  });
});

describe('buildRenderArgs', () => {
  const build = (project, opts = {}) =>
    buildRenderArgs({ project, video, music: null, outputPath: 'out.mp4', tmpDir: '/tmp/x', fontFile: '/f.ttf', fingerprintId: 'abc', ...opts });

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
      texts: [{ text: "C'est 100% : OK", start: 0, end: 5 }],
    });
    const { args, files } = build(p);
    const f = filterOf(args);
    assert.match(f, /boxblur=/);
    assert.match(f, /flags=neighbor/);
    assert.match(f, /drawbox=.*t=fill:enable='between\(t,0,1\)'/);
    assert.ok(f.indexOf('drawtext') > f.indexOf('drawbox'), 'le texte vient après la censure');
    assert.deepEqual(files, [{ path: path.join('/tmp/x', 'text-0.txt'), content: "C'est 100% : OK" }]);
  });

  test('saturation de toute la vidéo : table de couleurs, avant les zones et les textes', () => {
    const p = base({
      saturation: { enabled: true, level: 7, start: 1, end: 9 },
      censors: [{ x: 0, y: 0, w: 50, h: 50, start: 0, end: 10, mode: 'saturate', intensity: 7 }],
      texts: [{ text: 'Salut', start: 0, end: 5 }],
    });
    const { args, files } = build(p);
    const f = filterOf(args);
    assert.match(f, /\[vcut\]lut3d=file='\/tmp\/x\/saturation-7.cube':enable='between\(t,1,9\)'\[vsat\]/);
    assert.match(f, /\[vsat\]split=2/);
    assert.ok(f.indexOf('drawtext') > f.indexOf('lut3d'));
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

  test('montage : coupe et vitesse appliquées en premier', () => {
    const p = validateProject({ edit: { trimStart: 2, trimEnd: 8, speed: 2 }, texts: [{ text: 'A', start: 0, end: 99 }] }, 10);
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
        texts: [{ text: 'A', size: 5, start: 0, end: 1 }],
        censors: [{ x: 0, y: 0, w: 50, h: 50, start: 0, end: 1, mode: 'black' }],
      },
      10,
    );
    const f = filterOf(build(p).args);
    assert.match(f, /setpts=\(PTS-STARTPTS\)\/1,crop=406:720:0:0,scale=1080:1920:flags=lanczos,setsar=1\[vcut\]/);
    assert.match(f, /drawbox=x=0:y=0:w=540:h=960/, 'zone en % du cadre 1080x1920');
    assert.match(f, /fontsize=96/, 'taille du texte relative à la hauteur 1920');
  });

  test('fond flouté : vidéo entière centrée sur un fond flouté, puis textes', () => {
    const p = validateProject({ edit: { aspect: '9:16', fit: 'blur' }, texts: [{ text: 'A', start: 0, end: 1 }] }, 10);
    const f = filterOf(build(p).args);
    assert.match(f, /split=2\[vbg0\]\[vfg0\]/);
    assert.match(f, /\[vbg0\]scale=134:240:force_original_aspect_ratio=increase,crop=134:240,boxblur=.*,scale=1080:1920:flags=bilinear,colorchannelmixer=rr=0.8/);
    assert.match(f, /\[vfg0\]scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2/);
    assert.match(f, /\[vbg\]\[vfg\]overlay=\(W-w\)\/2:\(H-h\)\/2\[vcut\]/);
    assert.doesNotMatch(f, /crop=406/, 'pas de recadrage en mode fond flouté');
    assert.match(f, /fontsize=/);
  });

  test('atempo : enchaînement pour les vitesses lentes', () => {
    assert.deepEqual(atempoChain(1), []);
    assert.deepEqual(atempoChain(0.25), ['atempo=0.5', 'atempo=0.5']);
    assert.deepEqual(atempoChain(0.75), ['atempo=0.75']);
    assert.deepEqual(atempoChain(3), ['atempo=3']);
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

  before(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'vmp-'));
    const gen = (out, lavfi) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...lavfi, out]);
    gen(path.join(dir, 'in.mp4'), [
      '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=3',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
      '-c:v', 'libx264', '-c:a', 'aac', '-shortest', '-metadata', 'title=Original',
    ]);
    gen(path.join(dir, 'music.mp3'), ['-f', 'lavfi', '-i', 'sine=frequency=220:duration=1']);
    const app = await createApp({ dataDir: path.join(dir, 'data') });
    server = app.listen(0);
    url = `http://localhost:${server.address().port}`;
  });

  after(() => {
    server?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const uploadFile = async (name) => {
    const form = new FormData();
    form.append('file', new Blob([readFileSync(path.join(dir, name))]), name);
    const res = await fetch(`${url}/api/media`, { method: 'POST', body: form });
    assert.equal(res.status, 200);
    return res.json();
  };

  test('envoi, rendu complet et téléchargement', async () => {
    const v = await uploadFile('in.mp4');
    assert.equal(v.kind, 'video');
    assert.equal(v.width, 640);
    const m = await uploadFile('music.mp3');
    assert.equal(m.kind, 'audio');

    const res = await fetch(`${url}/api/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        videoId: v.id,
        edit: { trimStart: 0.5, trimEnd: 3, speed: 1.25, aspect: '9:16', posX: 30 },
        music: { id: m.id, volume: 0.5, loop: true, fadeOut: 1, speed: 0.8 },
        texts: [{ text: 'Bonjour\nà tous', x: 50, y: 80, size: 8, box: true, start: 0, end: 2 }],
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
    const { writeFileSync } = await import('node:fs');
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
        edit: { aspect: '9:16', fit: 'blur' },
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
    const { writeFileSync } = await import('node:fs');
    writeFileSync(out, Buffer.from(await (await fetch(`${url}/api/jobs/${job.id}/download`)).arrayBuffer()));
    const info = await probe(out);
    assert.deepEqual([info.width, info.height], [1080, 1920]);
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

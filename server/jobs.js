// File de rendus FFmpeg (un rendu à la fois) avec suivi de progression.

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildRenderArgs } from './buildCommand.js';
import { FFMPEG, sha256File } from './media.js';

export function createJobQueue({ outputDir, tmpRoot }) {
  const jobs = new Map();
  const queue = [];
  let running = false;

  async function runJob(job) {
    job.status = 'running';
    const tmpDir = path.join(tmpRoot, job.id);
    const fingerprintId = randomUUID();
    const outputPath = job.archive ? path.join(tmpDir, 'rendu.mp4') : path.join(outputDir, `${job.id}.mp4`);

    try {
      await mkdir(tmpDir, { recursive: true });
      const { args, files } = buildRenderArgs({
        project: job.project,
        video: job.video,
        music: job.music,
        ending: job.ending,
        outputPath,
        tmpDir,
        fingerprintId,
      });
      for (const f of files) await writeFile(f.path, f.content);

      await new Promise((resolve, reject) => {
        const child = spawn(FFMPEG, args);
        let stderr = '';
        let buffer = '';
        child.stdout.on('data', (chunk) => {
          buffer += chunk;
          const lines = buffer.split('\n');
          buffer = lines.pop();
          for (const line of lines) {
            const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
            if (m) job.progress = Math.min(0.99, Number(m[1]) / 1e6 / (job.project.duration + (job.ending?.duration ?? 0)));
          }
        });
        child.stderr.on('data', (d) => {
          stderr = (stderr + d).slice(-4000);
        });
        child.on('error', reject);
        child.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(stderr.trim().split('\n').slice(-3).join('\n') || `FFmpeg code ${code}`));
        });
      });

      const sha256 = await sha256File(outputPath);
      if (job.archive) await job.archive.publish(outputPath);
      job.output = { path: job.archive?.destination ?? outputPath, fingerprintId, sha256 };
      job.progress = 1;
      job.status = 'done';
    } catch (err) {
      job.status = 'error';
      job.error = err.message;
      await rm(outputPath, { force: true });
    } finally {
      job.archive?.release();
      job.finishedAt = Date.now();
      await rm(tmpDir, { recursive: true, force: true });
    }
  }

  async function pump() {
    if (running) return;
    running = true;
    while (queue.length) await runJob(queue.shift());
    running = false;
  }

  return {
    /** @returns l'objet job */
    enqueue({ project, video, music, ending, archive, sourceSha256 }) {
      const job = {
        id: randomUUID(),
        status: 'queued',
        progress: 0,
        error: null,
        output: null,
        sourceSha256,
        project,
        video,
        music,
        ending,
        archive,
        createdAt: Date.now(),
      };
      jobs.set(job.id, job);
      queue.push(job);
      pump();
      return job;
    },
    get: (id) => jobs.get(id),
    /** Supprime les jobs terminés plus vieux que maxAge (ms). */
    async prune(maxAge) {
      const now = Date.now();
      for (const job of jobs.values()) {
        if (job.finishedAt && now - job.finishedAt > maxAge) {
          if (job.output && !job.archive) await rm(job.output.path, { force: true });
          jobs.delete(job.id);
        }
      }
    },
  };
}

export function publicJob(job) {
  return {
    id: job.id,
    status: job.status,
    progress: job.progress,
    error: job.error,
    sourceSha256: job.sourceSha256,
    output: job.output ? { fingerprintId: job.output.fingerprintId, sha256: job.output.sha256 } : null,
  };
}

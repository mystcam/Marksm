import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { encodeReel, processJob } from './pipeline.js';
import { cleanUploads } from './uploads.js';
import { UserError } from './run.js';

function renderFailure(error) {
  if (error instanceof UserError) return error.message;
  const lines = String(error.stderr || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const detail = [...lines].reverse().find((line) =>
    /error|failed|invalid|missing|not found|unknown|could not|unable/i.test(line) && !/^conversion failed!?$/i.test(line),
  );
  if (!detail) return `The reel could not be made again. (${error.code || error.message})`;
  const safe = detail.replace(/[A-Z]:\\[^:\r\n]*/gi, '[local file]').slice(-300);
  return `The reel could not be made again. FFmpeg: ${safe}`;
}

export class JobQueue {
  constructor(engines) {
    this.engines = engines;
    this.jobs = new Map();
    this.waiting = [];
    this.active = 0;
    this.root = path.join(config.dataDir, 'jobs');
    this.wakeTimer = null;
    // Stop buttons: one controller for each job being made and each reel being made again.
    this.stoppers = new Map();
  }

  // Stops a job that is waiting or being made. The reels already finished are kept.
  cancel(job) {
    if (!['queued', 'running'].includes(job.status)) throw new UserError('This job is not being made.');
    const waiting = this.waiting.indexOf(job);
    if (waiting >= 0) {
      this.waiting.splice(waiting, 1);
      Object.assign(job, { status: 'failed', error: 'You cancelled this.', cancelled: true, stage: 'Cancelled' });
      this.save(job);
      return;
    }
    this.stoppers.get(job.id)?.abort();
  }

  // Stops a reel being made again; the reel stays as it was.
  cancelReframe(job, clip) {
    if (!clip.busy) throw new UserError('This reel is not being made again.');
    this.stoppers.get(`${job.id}:${clip.index}`)?.abort();
  }

  // Puts a failed job back in line, from the Try again button.
  retry(job) {
    // A job waiting on YouTube can be tried now instead of at its retry time.
    if (job.status === 'queued' && job.retryAt) {
      Object.assign(job, { retryAt: 0, stage: 'Waiting to start' });
      this.save(job);
      this.pump();
      return;
    }
    if (job.status !== 'failed') throw new UserError('Only a failed job can be tried again.');
    Object.assign(job, { status: 'queued', stage: 'Waiting to start', progress: 0, error: '', retries: 0, retryAt: 0 });
    this.waiting.push(job);
    this.save(job);
    this.pump();
  }

  async init() {
    await mkdir(this.root, { recursive: true });
    for (const id of await readdir(this.root)) {
      const file = path.join(this.root, id, 'job.json');
      if (!existsSync(file)) continue;
      try {
        const job = JSON.parse(await readFile(file, 'utf8'));
        if (job.status === 'queued' || job.status === 'running') {
          job.status = 'failed';
          job.error = 'The server restarted while this job was running. Please try again.';
        }
        for (const clip of job.clips || []) clip.busy = false;
        // The keep time is counted from when a reel was made, so changing the setting applies to old reels too.
        if (job.createdAt) job.expiresAt = job.createdAt + config.jobTtlMs;
        this.jobs.set(id, job);
      } catch {
        await rm(path.join(this.root, id), { recursive: true, force: true });
      }
    }
    await this.cleanup();
    setInterval(() => this.cleanup().catch(console.error), 15 * 60_000).unref();
  }

  get isFull() {
    return this.waiting.length >= config.maxQueue;
  }

  async add(options) {
    const id = randomUUID();
    const now = Date.now();
    const job = {
      id,
      options,
      dir: path.join(this.root, id),
      status: 'queued',
      stage: 'Waiting in line',
      progress: 0,
      title: '',
      error: '',
      clips: [],
      createdAt: now,
      expiresAt: now + config.jobTtlMs,
    };
    await mkdir(job.dir, { recursive: true });
    this.jobs.set(id, job);
    this.waiting.push(job);
    await this.save(job);
    this.pump();
    return job;
  }

  save(job) {
    return writeFile(path.join(job.dir, 'job.json'), JSON.stringify(job)).catch(() => {});
  }

  pump() {
    const now = Date.now();
    while (this.active < config.concurrency) {
      // A job YouTube limited waits for its own retry time; every other job keeps going.
      const index = this.waiting.findIndex((job) => !(job.retryAt > now));
      if (index < 0) break;
      const [job] = this.waiting.splice(index, 1);
      this.active += 1;
      this.execute(job).finally(() => {
        this.active -= 1;
        this.pump();
      });
    }
    const nextRetry = Math.min(...this.waiting.map((job) => job.retryAt || Infinity));
    if (Number.isFinite(nextRetry) && !this.wakeTimer) {
      this.wakeTimer = setTimeout(() => {
        this.wakeTimer = null;
        this.pump();
      }, Math.max(0, nextRetry - now) + 500);
      this.wakeTimer.unref?.();
    }
  }

  async execute(job) {
    Object.assign(job, { status: 'running', stage: 'Starting', cancelled: false, retryAt: 0 });
    const stopper = new AbortController();
    this.stoppers.set(job.id, stopper);
    const signal = AbortSignal.any([AbortSignal.timeout(config.jobTimeoutMs), stopper.signal]);
    try {
      await processJob(job, this.engines, signal, (patch) => Object.assign(job, patch));
      Object.assign(job, { status: 'done', stage: 'Done', progress: 1 });
    } catch (error) {
      if (stopper.signal.aborted) {
        Object.assign(job, { status: 'failed', error: 'You cancelled this.', cancelled: true, stage: 'Cancelled' });
        this.stoppers.delete(job.id);
        await this.save(job);
        return;
      }
      // YouTube said "not a bot" or "too many requests": wait and try again by itself, a few times, waiting longer each time.
      if (error.blocked && (job.retries || 0) < 4) {
        const wait = [10, 20, 40, 60][job.retries || 0] * 60_000;
        job.retries = (job.retries || 0) + 1;
        const retryAt = Date.now() + wait;
        const at = new Date(retryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        Object.assign(job, { status: 'queued', progress: 0, retryAt, stage: `YouTube is limiting this connection. Trying again by itself at ${at}` });
        console.error(`Job ${job.id}: YouTube is limiting this connection; trying again at ${at}.`);
        this.waiting.push(job);
        await this.save(job);
        return;
      }
      console.error(`Job ${job.id} failed:`, error.message, error.stderr?.slice(-1000) || '');
      job.status = 'failed';
      if (error.blocked) error.message = 'YouTube kept limiting downloads from this connection. Try again later, or upload the video file instead.';
      job.error =
        error instanceof UserError ? error.message : 'Something went wrong while making your clips.';
    }
    await this.save(job);
  }

  // Renders one reel again with new framing, in the background. The old reel stays until the new one is ready.
  async reframe(job, clip, { framing, edits = {} }) {
    if (!['running', 'done', 'failed'].includes(job.status)) throw new UserError('Wait for this reel to finish first.');
    if (!clip.source || !existsSync(path.join(job.dir, clip.source))) {
      throw new UserError('This reel was made before editing was added, so it cannot be edited. Make it again.');
    }
    if (clip.busy) throw new UserError('This reel is already being made again.');
    Object.assign(clip, { busy: true, error: '' });
    await this.save(job);
    // Edits apply to a copy until the new reel is ready, so a failed render leaves the reel as it was.
    const edited = { ...clip, ...edits, originalWords: clip.originalWords || clip.words };
    clip.progress = 0;
    const key = `${job.id}:${clip.index}`;
    const stopper = new AbortController();
    this.stoppers.set(key, stopper);
    encodeReel({
      engines: this.engines, job, clip: edited, framing, quick: true, signal: AbortSignal.any([AbortSignal.timeout(config.jobTimeoutMs), stopper.signal]),
      // The card shows how far the new version has got.
      report: (p) => {
        clip.progress = Math.max(clip.progress || 0, Math.min(0.99, p));
      },
    })
      .then(() => Object.assign(clip, edited, { framing, busy: false, error: '', version: (clip.version || 1) + 1 }))
      .catch((error) => {
        if (stopper.signal.aborted) return;
        console.error(`Editing clip ${clip.index} of ${job.id} failed:`, error.message, error.stderr?.slice(-600) || '');
        clip.error = renderFailure(error);
      })
      .finally(() => {
        this.stoppers.delete(key);
        clip.busy = false;
        this.save(job);
      });
  }


  async cleanup() {
    await cleanUploads().catch(() => {});
    const now = Date.now();
    for (const [id, job] of this.jobs) {
      if (job.expiresAt <= now && job.status !== 'running' && job.status !== 'queued') {
        this.jobs.delete(id);
        await rm(job.dir, { recursive: true, force: true });
      }
    }
  }

  list() {
    return [...this.jobs.values()].sort((a, b) => b.createdAt - a.createdAt).map((job) => this.view(job));
  }

  view(job) {
    const base = `/api/jobs/${job.id}/clips`;
    return {
      id: job.id,
      status: job.status,
      stage: job.stage,
      progress: job.progress,
      title: job.title,
      error: job.error,
      detected: job.detected || null,
      retryAt: job.status === 'queued' ? job.retryAt || 0 : 0,
      expiresAt: job.expiresAt,
      queuePosition: job.status === 'queued' ? this.waiting.indexOf(job) + 1 : 0,
      clips: job.clips.map((clip) => ({
        index: clip.index,
        title: clip.title,
        postCaption: clip.postCaption || '',
        reason: clip.reason || '',
        score: clip.score,
        start: clip.start,
        end: clip.end,
        duration: clip.length ?? clip.duration,
        sourceDuration: clip.duration,
        words: clip.words || [],
        originalWords: clip.originalWords || null,
        showCaptions: clip.showCaptions !== false,
        trim: clip.trim || null,
        audio: clip.audio || { volume: 1 },
        voice: clip.voice || null,
        youtube: clip.youtube || null,
        removePauses: clip.removePauses ?? job.options.removePauses ?? false,
        progressBar: clip.progressBar || job.options.progressBar || { on: false, color: '#ff3d8b' },
        music: clip.music || null,
        texts: clip.texts || [],
        images: clip.images || [],
        look: clip.look || 'none',
        fade: clip.fade || { in: false, out: false },
        captionSize: clip.captionSize || job.options.caption?.size || 'big',
        titleY: clip.titleY ?? null,
        titleScale: clip.titleScale ?? 1,
        captionFont: clip.captionFont || job.options.caption?.font || 'Poppins',
        captionEffect: clip.captionEffect || job.options.caption?.effect || 'none',
        captionAnimation: clip.captionAnimation || job.options.caption?.animation || 'pop',
        presented: clip.presented || '',
        frame: clip.frame || job.options.frame || { style: 'none', color: '#ff3d8b' },
        transcript: clip.transcript,
        framing: clip.framing || 'auto',
        autoSplit: clip.autoSplit || null,
        size: clip.size || 'hd',
        hook: clip.hook ?? '',
        captionPosition: clip.captionPosition ?? job.options.caption?.position ?? 70,
        captionLayout: clip.captionLayout ?? job.options.caption?.layout ?? 'fixed',
        showTitle: clip.showTitle ?? job.options.caption?.title ?? true,
        watermark: clip.watermark ?? job.options.caption?.watermark ?? null,
        captionStyle: job.options.caption || null,
        canReframe: Boolean(clip.source),
        busy: Boolean(clip.busy),
        progress: clip.busy ? clip.progress || 0 : 1,
        error: clip.error || '',
        videoUrl: `${base}/${clip.index}/video?v=${clip.version || 1}`,
        downloadUrl: `${base}/${clip.index}/video?download=1&v=${clip.version || 1}`,
        thumbUrl: `${base}/${clip.index}/thumb?v=${clip.version || 1}`,
      })),
    };
  }
}

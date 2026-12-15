import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const num = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const config = {
  port: num('PORT', 8787),
  host: process.env.HOST || '127.0.0.1',
  // When set, the API exists only under this private path and the server hosts no website.
  apiSecret: process.env.API_PATH_SECRET || '',
  dataDir: path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data')),
  distDir: path.join(ROOT, 'dist'),
  // Number of reverse proxies in front of the app, needed for correct per-visitor limits.
  trustProxy: num('TRUST_PROXY', 0),
  concurrency: num('MAX_CONCURRENT_JOBS', 2),
  // Reels of one job rendered at the same time. Two suits most laptops; more mostly waits on the processor.
  renderParallel: Math.max(1, num('RENDER_PARALLEL', os.cpus().length >= 12 ? 3 : 2)),
  maxQueue: num('MAX_QUEUED_JOBS', 20),
  jobsPerHour: num('JOBS_PER_HOUR_PER_IP', 5),
  maxVideoSeconds: num('MAX_VIDEO_MINUTES', 720) * 60,
  jobTtlMs: num('JOB_TTL_HOURS', 48) * 3_600_000,
  jobTimeoutMs: num('JOB_TIMEOUT_MINUTES', 120) * 60_000,
  threads: num('WHISPER_THREADS', Math.max(2, os.cpus().length - 1)),
  ytCookies: process.env.YT_COOKIES_FILE || '',
  ytProxy: process.env.YT_PROXY || '',
};

export function loadEngines() {
  const file = path.join(ROOT, 'engines', 'manifest.json');
  if (!existsSync(file)) throw new Error('Engines are missing. Run: npm run setup');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  const engines = Object.fromEntries(
    Object.entries(manifest).map(([key, value]) => [
      key,
      path.isAbsolute(value) ? value : path.join(ROOT, value),
    ]),
  );
  // The large speech model, when downloaded, gives much better captions for "Best" accuracy.
  const big = path.join(ROOT, 'engines', 'models', 'ggml-large-v3-turbo-q5_0.bin');
  if (existsSync(big)) engines.whisperBigModel = big;
  // The speech model trained to write Roman Urdu, used for Roman captions of Urdu and Hindi speech.
  const roman = path.join(ROOT, 'engines', 'models', 'ggml-roman-urdu-turbo-q5_0.bin');
  if (existsSync(roman)) engines.whisperRomanModel = roman;
  return engines;
}

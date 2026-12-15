// Downloads the video engines into ./engines and records their paths in engines/manifest.json.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENGINES = path.join(ROOT, 'engines');
const isWin = process.platform === 'win32';
const exe = (name) => (isWin ? `${name}.exe` : name);

const YTDLP_VERSION = '2026.10.26';
const YTDLP_BASE = `https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}`;
const WHISPER_BASE = 'https://github.com/ggml-org/whisper.cpp/releases/download/b5454';
const FFMPEG_ZIP =
  'https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip';
const WHISPER_MODEL = process.env.WHISPER_MODEL || 'ggml-small-q5_1.bin';
const CONNECTIONS = 6;
const MIN_SPLIT_BYTES = 8 * 1024 * 1024;

const fileSize = async (file) => (existsSync(file) ? (await stat(file)).size : 0);

// Saves a byte range, or the whole file when `last` is null, resuming after dropped connections.
async function fetchPart(url, file, first = 0, last = null) {
  const expected = last === null ? null : last - first + 1;
  for (let attempt = 1; ; attempt += 1) {
    const have = await fileSize(file);
    if (expected !== null && have >= expected) return;
    const abort = new AbortController();
    let idle;
    const touch = () => {
      clearTimeout(idle);
      idle = setTimeout(() => abort.abort(new Error('download stalled')), 45_000);
    };
    try {
      touch();
      const ranged = have > 0 || last !== null;
      const res = await fetch(url, {
        redirect: 'follow',
        signal: abort.signal,
        headers: ranged ? { Range: `bytes=${first + have}-${last ?? ''}` } : {},
      });
      if (res.status === 416 && last === null) return;
      if (!res.ok) throw new Error(`${url} returned ${res.status}`);
      if (last !== null && res.status !== 206) throw new Error('the server ignored the byte range');
      const watch = new Transform({
        transform(chunk, _encoding, done) {
          touch();
          done(null, chunk);
        },
      });
      await pipeline(
        Readable.fromWeb(res.body),
        watch,
        createWriteStream(file, { flags: res.status === 206 ? 'a' : 'w' }),
      );
      if (last === null) return;
    } catch (error) {
      if (attempt >= 12) throw error;
      console.log(`  connection dropped (${error.message}), resuming`);
      await new Promise((done) => setTimeout(done, 2000 * Math.min(attempt, 5)));
    } finally {
      clearTimeout(idle);
    }
  }
}

// Returns the file size when the server can send separate byte ranges, otherwise 0.
async function rangeSize(url) {
  try {
    const res = await fetch(url, { redirect: 'follow', headers: { Range: 'bytes=0-0' } });
    await res.body?.cancel();
    if (res.status !== 206) return 0;
    return Number(res.headers.get('content-range')?.split('/')[1]) || 0;
  } catch {
    return 0;
  }
}

async function fetchInParts(url, partial, size) {
  const length = Math.ceil(size / CONNECTIONS);
  const parts = Array.from({ length: CONNECTIONS }, (_, i) => ({
    file: `${partial}.${i}`,
    first: i * length,
    last: Math.min(size, (i + 1) * length) - 1,
  }));
  await Promise.all(parts.map(({ file, first, last }) => fetchPart(url, file, first, last)));
  const output = createWriteStream(partial);
  for (const { file } of parts) await pipeline(createReadStream(file), output, { end: false });
  output.end();
  await new Promise((done, fail) => output.once('finish', done).once('error', fail));
  await Promise.all(parts.map(({ file }) => rm(file, { force: true })));
  if ((await fileSize(partial)) !== size) {
    await rm(partial, { force: true });
    throw new Error(`${path.basename(partial)} was incomplete, please try again`);
  }
}

async function download(url, dest) {
  if (existsSync(dest)) return dest;
  console.log(`Downloading ${path.basename(dest)}`);
  const partial = `${dest}.part`;
  const size = await rangeSize(url);
  if (size >= MIN_SPLIT_BYTES) await fetchInParts(url, partial, size);
  else await fetchPart(url, partial);
  await rename(partial, dest);
  return dest;
}

async function findFile(dir, name) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = await findFile(full, name);
      if (hit) return hit;
    } else if (entry.name === name) {
      return full;
    }
  }
  return null;
}

async function extract(archive, dir) {
  await mkdir(dir, { recursive: true });
  // Windows' own tar reads zip files, which other copies on PATH may not.
  const tar = isWin ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  await promisify(execFile)(tar, ['-xf', archive, '-C', dir]);
}

function onPath(name) {
  try {
    const cmd = isWin ? 'where' : 'which';
    return execFileSync(cmd, [name], { encoding: 'utf8' }).split(/\r?\n/)[0].trim() || null;
  } catch {
    return null;
  }
}

async function setupYtDlp() {
  const asset = isWin ? 'yt-dlp.exe' : 'yt-dlp_linux';
  const dest = path.join(ENGINES, 'bin', exe('yt-dlp'));
  // An installed copy may have updated itself, so only new downloads are compared to this release.
  if (existsSync(dest)) return dest;
  await download(`${YTDLP_BASE}/${asset}`, dest);
  const sums = await (await fetch(`${YTDLP_BASE}/SHA2-256SUMS`)).text();
  const expected = sums.split('\n').find((l) => l.trim().endsWith(` ${asset}`))?.split(/\s+/)[0];
  const actual = createHash('sha256').update(await readFile(dest)).digest('hex');
  if (!expected || expected !== actual) {
    await rm(dest, { force: true });
    throw new Error('yt-dlp checksum did not match, the download was removed');
  }
  if (!isWin) await chmod(dest, 0o755);
  return dest;
}

async function setupFfmpeg() {
  if (!isWin) {
    const ffmpeg = onPath('ffmpeg');
    const ffprobe = onPath('ffprobe');
    if (!ffmpeg || !ffprobe) throw new Error('Install ffmpeg first, for example: apt-get install ffmpeg');
    return { ffmpeg, ffprobe };
  }
  const dir = path.join(ENGINES, 'ffmpeg');
  if (!existsSync(dir)) {
    const zip = await download(FFMPEG_ZIP, path.join(ENGINES, 'cache', 'ffmpeg.zip'));
    await extract(zip, dir);
    const player = await findFile(dir, 'ffplay.exe');
    if (player) await rm(player, { force: true });
  }
  return { ffmpeg: await findFile(dir, 'ffmpeg.exe'), ffprobe: await findFile(dir, 'ffprobe.exe') };
}

async function setupWhisper() {
  const dir = path.join(ENGINES, 'whisper');
  if (!existsSync(dir)) {
    const asset = isWin ? 'whisper-bin-x64.zip' : 'whisper-bin-ubuntu-x64.tar.gz';
    const archive = await download(`${WHISPER_BASE}/${asset}`, path.join(ENGINES, 'cache', asset));
    await extract(archive, dir);
  }
  const bin = await findFile(dir, exe('whisper-cli'));
  if (!bin) throw new Error('whisper-cli was not found in the whisper.cpp download');
  if (!isWin) await chmod(bin, 0o755);
  return bin;
}

const mode = process.argv[2];
const speechModelUrl = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${WHISPER_MODEL}`;
if (mode === '--speech-model-only') {
  await mkdir(path.join(ENGINES, 'models'), { recursive: true });
  await download(speechModelUrl, path.join(ENGINES, 'models', WHISPER_MODEL));
  console.log('Speech model ready.');
  process.exit(0);
}

await mkdir(path.join(ENGINES, 'bin'), { recursive: true });
await mkdir(path.join(ENGINES, 'cache'), { recursive: true });
await mkdir(path.join(ENGINES, 'models'), { recursive: true });
await mkdir(path.join(ENGINES, 'fonts'), { recursive: true });

const whisperModel = path.join(ENGINES, 'models', WHISPER_MODEL);
const [ytDlp, { ffmpeg, ffprobe }, whisper, faceModel] = await Promise.all([
  setupYtDlp(),
  setupFfmpeg(),
  setupWhisper(),
  download(
    'https://github.com/onnx/models/raw/main/validated/vision/body_analysis/ultraface/models/version-RFB-320.onnx',
    path.join(ENGINES, 'models', 'version-RFB-320.onnx'),
  ),
  download(
    'https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/Poppins-ExtraBold.ttf',
    path.join(ENGINES, 'fonts', 'Poppins-ExtraBold.ttf'),
  ),
]);
const rel = (p) => (p.startsWith(ENGINES) ? path.relative(ROOT, p) : p);
await writeFile(
  path.join(ENGINES, 'manifest.json'),
  JSON.stringify(
    {
      ytDlp: rel(ytDlp),
      ffmpeg: rel(ffmpeg),
      ffprobe: rel(ffprobe),
      whisper: rel(whisper),
      whisperModel: rel(whisperModel),
      faceModel: rel(faceModel),
      fontsDir: path.join('engines', 'fonts'),
    },
    null,
    2,
  ),
);
await rm(path.join(ENGINES, 'cache'), { recursive: true, force: true });
// The speech model is last because it is the largest. The app can start while it downloads.
if (mode !== '--no-speech-model') await download(speechModelUrl, whisperModel);
console.log('Engines ready.');

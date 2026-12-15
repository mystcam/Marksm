// Reads a YouTube live stream: a cheap low-quality copy of a long stretch to find the best moments,
// then high-quality copies of just those moments.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { run, UserError } from './run.js';

export const LIVE_MINUTES = [15, 30, 60, 0];
// "Whole stream" searches at most this far back.
export const WHOLE_STREAM_SECONDS = 8 * 3600;
const MIN_SECONDS = 45;
// When a live keeps little history, recording waits for at most this much of it.
const WAIT_SECONDS = 300;
const POLL_MS = 3000;
const PARALLEL_PIECES = 6;
const SCAN_PARALLEL = 12;
const PIECE_TRIES = 8;
const PIECE_TIMEOUT_MS = 20000;
const INPUT_ARGS = ['-protocol_whitelist', 'file,http,https,tcp,tls,crypto', '-extension_picky', '0'];

// Reads a live playlist into numbered pieces, so the streams can be matched exactly.
export function parsePlaylist(text, baseUrl) {
  let sequence = 0;
  let duration = 0;
  const segments = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) sequence = Number(line.split(':')[1]);
    else if (line.startsWith('#EXTINF:')) duration = Number.parseFloat(line.slice(8));
    else if (line && !line.startsWith('#')) {
      segments.push({ sequence, duration, url: new URL(line, baseUrl).href });
      sequence += 1;
    }
  }
  return segments;
}

// Returns the newest unbroken run of pieces present in every stream, up to the wanted length.
export function pickRecent(first, others, seconds) {
  const maps = [first, ...[others].flat()].filter(Boolean);
  const sequences = [...first.keys()].filter((key) => maps.every((map) => map.has(key))).sort((a, b) => b - a);
  const picked = [];
  let total = 0;
  for (const sequence of sequences) {
    if (picked.length && picked.at(-1) !== sequence + 1) break;
    if (total >= seconds) break;
    picked.push(sequence);
    total += first.get(sequence).duration;
  }
  return { sequences: picked.reverse(), total };
}

// Returns the pieces that cover a stretch of the window, and where the first piece starts in it.
export function sequencesFor(sequences, durations, start, end) {
  const picked = [];
  let offset = 0;
  let at = 0;
  for (const sequence of sequences) {
    const length = durations.get(sequence);
    if (at + length > start && at < end) {
      if (!picked.length) offset = at;
      picked.push(sequence);
    }
    at += length;
  }
  return { sequences: picked, offset };
}

const hasVideo = (format) => Boolean(format.vcodec) && format.vcodec !== 'none';
// YouTube often leaves the codec of audio-only live streams blank.
const hasAudio = (format) => format.acodec !== 'none' && Boolean(format.acodec || !hasVideo(format));

export function chooseLiveFormats(formats, largest = 1440) {
  const short = (format) => Math.min(format.width || format.height, format.height);
  const hls = formats.filter((format) => /m3u8/.test(format.protocol || ''));
  const video = hls
    .filter((format) => hasVideo(format) && format.height && short(format) <= largest)
    .sort((a, b) => short(b) - short(a) || (b.tbr || 0) - (a.tbr || 0))[0];
  if (!video) return null;
  const audioOnly = hls.filter((format) => !hasVideo(format) && hasAudio(format));
  const audio = hasAudio(video)
    ? null
    : [...audioOnly].sort((a, b) => (b.tbr || 0) - (a.tbr || 0) || Number(b.format_id) - Number(a.format_id))[0];
  if (!hasAudio(video) && !audio) return null;
  // Finding the moments only needs the sound, so the smallest stream with audio is enough.
  const scout = [...audioOnly, ...hls.filter((format) => hasVideo(format) && hasAudio(format))].sort(
    (a, b) => (a.tbr || Infinity) - (b.tbr || Infinity),
  )[0] || audio || video;
  return { video, audio, scout };
}

async function readPlaylist(url, into, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Live playlist returned ${response.status}`);
  for (const segment of parsePlaylist(await response.text(), url)) into.set(segment.sequence, segment);
}

// Fetches pieces many at a time, since one at a time is very slow for long stretches of short pieces.
// Downloads speed up while YouTube keeps answering, and halve as soon as it says it is busy.
export function nextLimit(limit, { busy, streak }, { low, high }) {
  if (busy) return Math.max(low, Math.floor(limit / 2));
  return streak > 0 && streak % 15 === 0 ? Math.min(high, limit + 2) : limit;
}

async function downloadPieces(segments, sequences, folder, signal, onPiece, parallel = PARALLEL_PIECES) {
  await mkdir(folder, { recursive: true });
  let next = 0;
  // When YouTube says it is busy, every download waits, instead of each one asking again straight away.
  let pauseUntil = 0;
  const bounds = { low: 3, high: parallel * 2 };
  let limit = parallel;
  let active = 0;
  let streak = 0;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const worker = async () => {
    while (next < sequences.length) {
      // Only `limit` downloads run at once; the rest wait their turn.
      while (active >= limit) await sleep(40);
      if (next >= sequences.length) break;
      const key = sequences[next++];
      active += 1;
      for (let attempt = 1; ; attempt += 1) {
        if (pauseUntil > Date.now()) await sleep(pauseUntil - Date.now());
        try {
          // One stuck piece should not hold up the rest, so each try gets a time limit.
          const deadline = AbortSignal.any([signal, AbortSignal.timeout(PIECE_TIMEOUT_MS)]);
          const response = await fetch(segments.get(key).url, { signal: deadline });
          if (!response.ok) throw Object.assign(new Error(`Live piece returned ${response.status}`), { busy: response.status >= 429 });
          await writeFile(path.join(folder, `${key}.ts`), Buffer.from(await response.arrayBuffer()));
          streak += 1;
          limit = nextLimit(limit, { busy: false, streak }, bounds);
          break;
        } catch (error) {
          if (signal.aborted || attempt === PIECE_TRIES) {
            active -= 1;
            throw error;
          }
          // A busy answer from YouTube needs a longer pause than a dropped connection.
          if (error.busy) {
            streak = 0;
            limit = nextLimit(limit, { busy: true, streak }, bounds);
            pauseUntil = Math.max(pauseUntil, Date.now() + 3000 * attempt);
          } else await sleep(500 * attempt);
        }
      }
      active -= 1;
      onPiece();
    }
  };
  await Promise.all(Array.from({ length: Math.min(bounds.high, sequences.length) }, worker));
}

function localPlaylist(segments, sequences, folder) {
  const longest = Math.ceil(Math.max(...sequences.map((key) => segments.get(key).duration)));
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${longest}`, `#EXT-X-MEDIA-SEQUENCE:${sequences[0]}`];
  for (const key of sequences) {
    lines.push(`#EXTINF:${segments.get(key).duration},`, `${path.basename(folder)}/${key}.ts`);
  }
  lines.push('#EXT-X-ENDLIST', '');
  return lines.join('\n');
}

async function startTime(engines, playlist, signal) {
  const { stdout } = await run(
    engines.ffprobe,
    ['-v', 'error', ...INPUT_ARGS, '-show_entries', 'format=start_time', '-of', 'csv=p=0', playlist],
    { signal, keepStdout: true },
  );
  return Number.parseFloat(stdout) || 0;
}

// Saves the given pieces of one or two streams as a single file.
async function savePieces(engines, dir, name, video, audio, sequences, signal, onProgress, parallel = PARALLEL_PIECES) {
  const total = sequences.reduce((sum, key) => sum + video.get(key).duration, 0);
  const pieceCount = sequences.length * (audio ? 2 : 1);
  let fetched = 0;
  const onPiece = () => onProgress?.(0.9 * (++fetched / pieceCount));
  const videoFolder = path.join(dir, `${name}-video`);
  await downloadPieces(video, sequences, videoFolder, signal, onPiece, parallel);
  const videoList = path.join(dir, `${name}-video.m3u8`);
  await writeFile(videoList, localPlaylist(video, sequences, videoFolder));
  const inputs = [...INPUT_ARGS, '-i', videoList];
  if (audio) {
    const audioFolder = path.join(dir, `${name}-audio`);
    await downloadPieces(audio, sequences, audioFolder, signal, onPiece, parallel);
    const audioList = path.join(dir, `${name}-audio.m3u8`);
    await writeFile(audioList, localPlaylist(audio, sequences, audioFolder));
    // The two streams can begin a moment apart, so this keeps speech in step with the picture.
    const offset = (await startTime(engines, audioList, signal)) - (await startTime(engines, videoList, signal));
    inputs.push(...INPUT_ARGS, '-itsoffset', offset.toFixed(3), '-i', audioList);
  }
  const output = path.join(dir, `${name}.mp4`);
  await run(
    engines.ffmpeg,
    [
      '-y', '-v', 'error', '-progress', 'pipe:1', '-nostats', ...inputs,
      '-map', '0:v:0?', '-map', audio ? '1:a:0' : '0:a:0?',
      '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', output,
    ],
    {
      signal,
      onLine(line) {
        const match = line.match(/^out_time_us=(\d+)/);
        if (match && onProgress) onProgress(0.9 + 0.1 * Math.min(1, Number(match[1]) / 1e6 / total));
      },
    },
  );
  return output;
}

// Collects up to the wanted minutes of the live and saves a low-quality copy for listening.
// A piece's address with another sequence number in it. YouTube names pieces /sq/<number>/.
export const pieceAddress = (url, from, to) => url.replace(`/sq/${from}/`, `/sq/${to}/`);

async function pieceExists(url, signal) {
  try {
    const response = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
    await response.arrayBuffer().catch(() => {});
    return response.ok;
  } catch (error) {
    if (signal.aborted) throw error;
    return false;
  }
}

// The earliest piece number YouTube still serves, between `lowest` and `first` (which is known to exist).
// `exists` answers whether a piece number can be fetched.
export async function findEarliest(lowest, first, exists) {
  if (await exists(lowest)) return lowest;
  let gone = lowest;
  let there = first;
  while (there - gone > 1) {
    const middle = Math.floor((gone + there) / 2);
    if (await exists(middle)) there = middle;
    else gone = middle;
  }
  return there;
}

// YouTube often keeps serving pieces older than its playlist lists, sometimes back to the start.
// This adds every older piece that is still available to each stream, up to the limit.
async function addOlderPieces(streams, scout, signal, limitSeconds) {
  const first = Math.min(...scout.keys());
  const sample = scout.get(first);
  if (!sample.url.includes(`/sq/${first}/`)) return 0;
  const lowest = Math.max(0, first - Math.ceil(limitSeconds / Math.max(1, sample.duration)));
  const earliest = await findEarliest(lowest, first, (sq) => pieceExists(pieceAddress(sample.url, first, sq), signal));
  for (const [, map] of streams) {
    const own = Math.min(...map.keys());
    const template = map.get(own);
    if (!template.url.includes(`/sq/${own}/`)) continue;
    for (let sq = earliest; sq < own; sq += 1) {
      map.set(sq, { sequence: sq, duration: template.duration, url: pieceAddress(template.url, own, sq) });
    }
  }
  return first - earliest;
}

// Long stretches are scanned by listening to every second or third piece. Shouting, laughing and cheering
// last several seconds, so the lively parts still stand out, and the download is two or three times smaller.
export const sampleStep = (seconds) => (seconds > 2 * 3600 ? 3 : seconds > 30 * 60 ? 2 : 1);

// Maps heat measured on the sampled sound back onto the full stream: each sampled piece stands for itself
// and the pieces skipped after it. `pieces` lists, per sampled piece, where it sits in both timelines.
export function spreadHeat(points, pieces) {
  return pieces.map((piece) => {
    let total = 0;
    let span = 0;
    for (const point of points) {
      const overlap = Math.min(piece.sampledEnd, point.end_time) - Math.max(piece.sampledStart, point.start_time);
      if (overlap > 0) {
        total += point.value * overlap;
        span += overlap;
      }
    }
    return { start_time: piece.fullStart, end_time: piece.fullEnd, value: span ? total / span : 0 };
  });
}

const clock = (seconds) => {
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m` : `${minutes} min`;
};

export async function openLive(engines, info, dir, minutes, signal, onProgress, quality = 'hd') {
  const formats = chooseLiveFormats(info.formats || [], quality === '4k' ? 2160 : 1440);
  if (!formats) throw new UserError('This live stream could not be recorded.');
  const whole = minutes === 0;
  const wanted = whole ? WHOLE_STREAM_SECONDS : minutes * 60;
  const video = new Map();
  const audio = formats.audio ? new Map() : null;
  const scout = formats.scout === formats.video ? video : formats.scout === formats.audio ? audio : new Map();
  const streams = [
    [formats.video, video],
    [formats.audio, audio],
    [formats.scout, scout],
  ].filter(([format, map], i, all) => format && all.findIndex(([, other]) => other === map) === i);
  // Most lives keep their recent history ready. Others are collected as they are broadcast.
  const enough = Math.min(wanted, WAIT_SECONDS);
  const deadline = Date.now() + (enough + 120) * 1000;
  let window;
  let extended = !whole;
  for (;;) {
    for (const [format, map] of streams) await readPlaylist(format.url, map, signal);
    if (!extended) {
      extended = true;
      await addOlderPieces(streams, scout, signal, WHOLE_STREAM_SECONDS);
    }
    window = pickRecent(video, [audio, scout], wanted);
    onProgress(Math.min(1, window.total / enough) * 0.3);
    if (window.total >= enough || Date.now() > deadline) break;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    signal.throwIfAborted();
  }
  if (window.total < MIN_SECONDS) throw new UserError('This live stream did not provide enough video to clip.');
  return scanPieces({
    engines, dir, signal, onProgress, formats, video, audio, scout, window,
    label: whole ? 'Scanning the whole stream' : 'Scanning the stream',
    refresh: async () => {
      for (const [format, map] of streams) await readPlaylist(format.url, map, signal).catch(() => {});
    },
  });
}

// Listens to a stretch of pieces (sampled when long), and returns what is needed to pick and save moments.
async function scanPieces({ engines, dir, signal, onProgress, formats, video, audio, scout, window, label, refresh }) {
  const scoutAudio = scout === video || hasAudio(formats.scout) ? null : audio;
  const step = sampleStep(window.total);
  const sampled = window.sequences.filter((_, i) => i % step === 0);
  // Where each sampled piece sits in the sampled sound and in the full stream.
  const pieces = [];
  let fullAt = 0;
  let sampledAt = 0;
  window.sequences.forEach((key, i) => {
    const length = scout.get(key).duration;
    if (i % step === 0) {
      pieces.push({ sampledStart: sampledAt, sampledEnd: sampledAt + length, fullStart: fullAt, fullEnd: fullAt + length });
      sampledAt += length;
    } else pieces.at(-1).fullEnd = fullAt + length;
    fullAt += length;
  });

  // Progress names how much of the stream has been heard and roughly how long is left.
  const began = Date.now();
  // The sound pieces are tiny, so more are fetched at once; busy answers from YouTube still slow every download down.
  const scoutFile = await savePieces(engines, dir, 'live-scan', scout, scoutAudio, sampled, signal, (p) => {
    const elapsed = (Date.now() - began) / 1000;
    const left = p > 0.03 ? (elapsed * (1 - p)) / p : null;
    const heard = Math.min(window.total, p * window.total);
    const remaining = left === null ? '' : left < 60 ? ' · under a minute left' : ` · about ${Math.ceil(left / 60)} min left`;
    onProgress(0.3 + 0.7 * p, `${label} · ${clock(heard)} of ${clock(window.total)}${remaining}`);
  }, SCAN_PARALLEL);
  const durations = new Map(window.sequences.map((key) => [key, scout.get(key).duration]));
  return {
    file: scoutFile,
    duration: window.total,
    sampled: step > 1,
    // Turns heat measured on the scanned sound into heat over the whole stream.
    spread: (points) => (step > 1 ? spreadHeat(points, pieces) : points),
    // Saves one stretch of the window in full quality. Times are seconds from the start of the window.
    async saveMoment(name, start, end) {
      await refresh();
      const piece = sequencesFor(window.sequences, durations, start, end);
      const file = await savePieces(engines, dir, name, video, audio, piece.sequences, signal);
      return { file, offset: piece.offset };
    },
  };
}

// A stream that ended recently is kept by YouTube as thousands of numbered pieces until it is processed
// into a normal video. yt-dlp fetches those one at a time, which takes hours for a long stream, so they
// are fetched here like a live stream's: sampled and many at once, then only the chosen moments in full.
const pieceMap = (format) =>
  new Map(
    format.fragments.map((fragment, i) => [
      i,
      { sequence: i, duration: Number(fragment.duration) || Number(format.target_duration) || 2, url: fragment.url || `${format.fragment_base_url}${fragment.path}` },
    ]),
  );

export function chooseArchiveFormats(formats, largest = 1440) {
  const pieced = formats.filter((format) => format.fragments?.length > 0 && (format.fragments[0].url || format.fragment_base_url));
  const short = (format) => Math.min(format.width || format.height, format.height);
  const video = pieced
    .filter((format) => hasVideo(format) && format.height && short(format) <= largest)
    .sort((a, b) => short(b) - short(a) || (b.tbr || 0) - (a.tbr || 0))[0];
  const sounds = pieced.filter((format) => !hasVideo(format) && hasAudio(format)).sort((a, b) => (a.tbr || 0) - (b.tbr || 0));
  if (!video || !sounds.length) return null;
  return { video, audio: sounds.at(-1), scout: sounds[0] };
}

// Whether a finished video is stored as numbered pieces (a recently ended stream).
export const isPieced = (info) => (info.formats || []).some((format) => format.fragments?.length > 300 && hasAudio(format) && !hasVideo(format));

export async function openArchive(engines, info, dir, signal, onProgress, quality = 'hd') {
  const formats = chooseArchiveFormats(info.formats || [], quality === '4k' ? 2160 : 1440);
  if (!formats) throw new UserError('This stream could not be read.');
  const video = pieceMap(formats.video);
  const audio = pieceMap(formats.audio);
  const scout = formats.scout === formats.audio ? audio : pieceMap(formats.scout);
  const sequences = [...video.keys()].filter((key) => audio.has(key) && scout.has(key)).sort((a, b) => a - b);
  const total = sequences.reduce((sum, key) => sum + scout.get(key).duration, 0);
  if (total < MIN_SECONDS) throw new UserError('This stream is too short to clip.');
  return scanPieces({
    engines, dir, signal, onProgress, formats, video, audio, scout,
    window: { sequences, total },
    label: 'Scanning the whole stream',
    refresh: async () => {},
  });
}

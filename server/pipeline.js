import { existsSync } from 'node:fs';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildAss } from './captions.js';
import { addImages, buildGameFilter, buildCameraPath, buildFilter, buildPanelsFilter, decorate, keepExpression, keepFromSilences, buildSplitFilter, buildZoomPath, findFacecam, howPresented, FULL_FRAME } from './camera.js';
import { config } from './config.js';
import { DEFAULT_FONT, getFont } from './fonts.js';
import { trackFaces } from './faces.js';
import { findHighlights, LENGTHS } from './highlights.js';
import { blendHeat, measureExcitement, strongestPart } from './excitement.js';
import { chatHeat, commentHeat, FUNNY, reactionHeat } from './social.js';
import { writeCopy } from './copy.js';
import { isPieced, openArchive, openLive } from './live.js';
import { romanizeWords } from './roman.js';
import { detectKind, impactTimes, speakingStyle, styleFor } from './style.js';
import { emojiId, popupTimes } from './emoji-words.js';
import { libraryPopups, listLibrary, pickMusic, titlePicture } from './library.js';
import { reactionTexts } from './style.js';
import { loadFixes, tidyWords } from './refine.js';
import { run, UserError } from './run.js';
import { transcribe } from './transcribe.js';
import { speak } from './voice.js';
import { uploadPath } from './uploads.js';
import { downloadAudio, downloadSection, downloadVideo, fetchAutoCaptions, fetchChatReplay, fetchComments, fetchInfo } from './youtube.js';

const SECTION_PADDING = 1;
const KEEP_SCRIPT = /^(ar|fa|ps|ku|ckb|sd)(-|$)/;
// Arabic captions need a font that has Arabic letters.
const ARABIC_FONT = 'Cairo';
const hasArabic = (words) => words.some((word) => /[؀-ۿ]/.test(word.text));
// Above this share of the video, one full download is simpler and no slower.
const MAX_SECTION_SHARE = 0.6;
// Longer than this, a video without captions is scanned by its sound rather than downloaded whole.
const LONG_VIDEO_SECONDS = 20 * 60;
// Longer videos rely on YouTube's replay data; the sound of up to 12 hours is small enough to scan.
const MAX_SCAN_SECONDS = 12 * 3600;

async function probe(engines, file, signal) {
  const { stdout } = await run(
    engines.ffprobe,
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation:format=duration', '-of', 'json', file],
    { signal, keepStdout: true },
  );
  const data = JSON.parse(stdout);
  const stream = data.streams[0];
  return { width: stream.width, height: stream.height, duration: Number(data.format.duration) };
}

// Returns null when speech recognition is unavailable, so a job can continue on YouTube's captions.
async function tryTranscribe(engines, source, dir, options) {
  if (!existsSync(engines.whisperModel)) return null;
  try {
    const heard = await transcribe(engines, source, dir, options);
    // Roman Urdu (with English words left in English) unless Urdu script or English was asked for; Arabic and Persian keep their script.
    if (options.script === 'urdu' || options.script === 'english' || KEEP_SCRIPT.test(heard.language || '')) return heard;
    return romanizeWords(heard);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    console.error('Speech recognition failed:', error.code || error.message);
    return [];
  }
}

// Fetches only the chosen moments. Returns null when the whole video should be downloaded instead.
async function downloadClipSections({ engines, infoFile, clips, duration, workDir, signal, onProgress, quality = 'hd' }) {
  const ranges = clips.map((clip) => ({
    start: Math.max(0, clip.start - SECTION_PADDING),
    end: Math.min(duration, clip.end + SECTION_PADDING),
  }));
  const total = ranges.reduce((sum, range) => sum + range.end - range.start, 0);
  if (total > duration * MAX_SECTION_SHARE) return null;

  let finished = 0;
  const results = await Promise.allSettled(
    ranges.map(async (range, index) => {
      const file = await downloadSection(engines, infoFile, workDir, `section-${index}`, range, signal, quality);
      finished += 1;
      onProgress(finished / ranges.length);
      return { file, offset: range.start };
    }),
  );
  signal.throwIfAborted();
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) {
    console.error('Partial download failed, trying the whole video:', failed.reason.message);
    return null;
  }
  return results.map((result) => result.value);
}

// Returns words timed from the start of the clip.
export async function autoPopups(words, length, pictures = [], title = '') {
  const layers = [];
  // A logo from your library named in the video title (a game, say) opens each reel.
  const logo = titlePicture(title, pictures);
  if (logo) layers.push({ upload: logo.id, name: logo.name, x: 50, y: 15, w: 0.36, opacity: 1, start: 0.2, end: Math.min(length, 2.8), pop: true, auto: true });
  // Your pictures come up when their words are said; emoji fill the other moments.
  const taken = [];
  for (const [n, { at, item }] of libraryPopups(words, length, pictures).entries()) {
    taken.push(at);
    const start = Math.round(at * 10) / 10;
    layers.push({ upload: item.id, name: item.name, x: n % 2 ? 70 : 30, y: 32, w: 0.4, opacity: 1, start, end: Math.round(Math.min(length, at + 1.8) * 10) / 10, pop: true, auto: true });
  }
  for (const [n, { at, match }] of popupTimes(words, length).entries()) {
    if (!match.emoji || taken.some((t) => Math.abs(t - at) < 1.5) || (logo && at < 3)) continue;
    const upload = emojiId(match.emoji);
    if (!(await uploadPath(upload))) continue;
    const start = Math.round(at * 10) / 10;
    layers.push({ upload, name: `${match.emoji} ${match.word}`, x: n % 2 ? 72 : 28, y: 30, w: 0.32, opacity: 1, start, end: Math.round(Math.min(length, at + 1.4) * 10) / 10, pop: true, auto: true });
  }
  return layers;
}

async function clipWords({ engines, input, clip, captions, captionsHeard, clipDir, signal, script, accuracy }) {
  const start = clip.start - input.offset;
  const shift = (words, by) => words.map((w) => ({ ...w, start: w.start - by, end: w.end - by }));
  // YouTube's own captions are the better source when the video has them (YouTube hears Hindi and Urdu well),
  // so the speech engine only listens when there are none, or when Urdu script or an English translation was asked for.
  const youtube = (captions || []).filter((w) => w.start >= clip.start && w.end <= clip.end);
  const enough = youtube.length >= (clip.end - clip.start) * 0.8 && (!script || script === 'roman');
  const heard = captionsHeard || enough
    ? null
    : await tryTranscribe(engines, input.file, clipDir, { start, duration: clip.end - clip.start, name: 'speech', signal, script, accuracy });
  const fixes = await loadFixes();
  if (heard) return tidyWords(shift(heard, start), fixes);
  return tidyWords(shift((captions || []).filter((w) => w.start >= clip.start && w.end <= clip.end), clip.start), fixes);
}

// Where the camera points: 'auto' follows the speaker, the rest hold one spot across the frame.
export const FRAMINGS = { left: 0.25, center: 0.5, right: 0.75 };
// Faces narrower than this share of the frame are players or crowd, not someone talking to camera.
const SMALL_FACE = 0.045;
// The camera glides from each chosen point to the next. Points are { t: seconds, x: 0 to 1 }.
export function keyframeCamera(points) {
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const moves = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const from = sorted[i - 1];
    const to = sorted[i];
    if (Math.abs(to.x - from.x) < 0.002) continue;
    moves.push({ at: from.t, dur: Math.max(0.3, to.t - from.t), delta: to.x - from.x });
  }
  return { startX: sorted[0].x, startFocus: 0.32, moves, focusMoves: [] };
}
const fixedCamera = (x) => ({ startX: x, startFocus: 0.32, moves: [], focusMoves: [] });

// Picks the camera for automatic framing. Tiny faces (sports, crowds) are not worth chasing, so the camera holds the middle.
export function autoCamera(samples, cuts) {
  // On a sports pitch, close-ups follow the face and wide shots follow the play.
  if (samples.filter((sample) => sample.play != null).length >= samples.length * 0.3) {
    const middle = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];
    const followed = samples.map((sample, i) => {
      if (sample.x != null && sample.w >= SMALL_FACE) return sample;
      if (sample.play == null) return { ...sample, x: null };
      // A few seconds of smoothing stops the camera jittering with every pass.
      const near = samples.slice(Math.max(0, i - 3), i + 4).map((n) => n.play).filter((x) => x != null);
      return { t: sample.t, x: middle(near), y: 0.45, track: 'play', shot: sample.shot };
    });
    return buildCameraPath(followed, { cuts });
  }
  const seen = samples.filter((sample) => sample.x != null && sample.w);
  const sizes = seen.map((sample) => sample.w).sort((a, b) => a - b);
  const typical = sizes[sizes.length >> 1] ?? 0;
  if (seen.length < samples.length * 0.3 || typical < SMALL_FACE) return fixedCamera(0.5);
  return buildCameraPath(samples, { cuts });
}

// Quiet stretches in the sound, as [start, end] pairs counted from `from`.
export function parseSilences(lines, length) {
  const silences = [];
  let open = null;
  for (const line of lines) {
    const start = line.match(/silence_start: (-?[\d.]+)/);
    const end = line.match(/silence_end: ([\d.]+)/);
    if (start) open = Math.max(0, Number(start[1]));
    if (end && open !== null) {
      silences.push([open, Number(end[1])]);
      open = null;
    }
  }
  if (open !== null) silences.push([open, length]);
  return silences;
}

async function findSilences(engines, source, from, duration, signal) {
  const lines = [];
  try {
    await run(
      engines.ffmpeg,
      ['-v', 'info', '-nostats', '-ss', String(from), '-t', String(duration), '-i', source, '-vn', '-af', 'silencedetect=noise=-30dB:d=0.5', '-f', 'null', '-'],
      { signal, onLine: (line) => line.includes('silence_') && lines.push(line) },
    );
    return parseSilences(lines, duration);
  } catch (error) {
    if (signal?.aborted) throw error;
    return [];
  }
}

// Whether a file has sound to keep.
async function hasAudio(engines, file, signal) {
  const { stdout } = await run(
    engines.ffprobe,
    ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file],
    { signal, keepStdout: true },
  );
  return stdout.trim().length > 0;
}

const LOUDNESS = 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000';

// The sound of the reel: the original at its chosen volume, an optional voice, and optional background
// music that dips while someone speaks. `keep` cuts the same pauses the picture loses.
export function buildAudioFilter({ hasOriginal, volume = 1, voice = null, music = null, keep = null, fade = null, total = 0 }) {
  const level = Math.max(0, Math.min(2, volume));
  const lines = [];
  const speech = [];
  if (hasOriginal && level > 0) {
    lines.push(`[0:a]volume=${level}[oa]`);
    speech.push('[oa]');
  }
  if (voice) {
    const delay = Math.round(Math.max(0, voice.at || 0) * 1000);
    lines.push(`[${voice.input ?? 1}:a]adelay=${delay}|${delay},volume=${Math.max(0, Math.min(2, voice.volume ?? 1))},apad[vo]`);
    speech.push('[vo]');
  }
  let mixed = null;
  if (speech.length === 2) {
    lines.push('[oa][vo]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[sp]');
    mixed = '[sp]';
  } else if (speech.length === 1) mixed = speech[0];

  if (music) {
    lines.push(`[${music.input}:a]aresample=48000,volume=${Math.max(0, Math.min(1.5, music.volume ?? 0.3))}[mu]`);
    if (mixed && music.duck !== false) {
      // The speech drives a compressor on the music, so the music ducks whenever someone talks.
      lines.push(`${mixed}asplit=2[talk][key]`, '[mu][key]sidechaincompress=threshold=0.02:ratio=10:attack=15:release=350[ducked]', '[talk][ducked]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[mx]');
      mixed = '[mx]';
    } else if (mixed) {
      lines.push(`${mixed}[mu]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[mx]`);
      mixed = '[mx]';
    } else mixed = '[mu]';
  }
  if (!mixed) return hasOriginal ? ['[0:a]volume=0,aresample=48000[a]'] : [];
  const cut = keep ? `,aselect='${keepExpression(keep)}',asetpts=N/SR/TB` : '';
  const fades = [
    ...(fade?.in ? ['afade=t=in:d=0.4'] : []),
    ...(fade?.out && total > 1 ? [`afade=t=out:st=${(total - 0.4).toFixed(3)}:d=0.4`] : []),
  ].map((step) => `,${step}`).join('');
  lines.push(`${mixed}aresample=48000${cut},${LOUDNESS}${fades}[a]`);
  return lines;
}

// Moves timed items so they start from a trimmed point, dropping anything outside the kept part.
export function trimTimes(list, from, length) {
  return (list || [])
    .filter((item) => item.end > from && item.start < from + length)
    .map((item) => ({ ...item, start: Math.max(0, item.start - from), end: Math.min(length, item.end - from) }));
}

// Renders one reel from its saved source copy. Used for the first render and for every edit later.
export async function encodeReel({ engines, job, clip, framing = 'auto', signal, report = () => {}, quick = false }) {
  const timing = { start: Date.now() };
  const clipDir = path.join(job.dir, 'work', `reel-${clip.index}`);
  await mkdir(path.join(clipDir, 'fonts'), { recursive: true });
  try {
    // Edits made after the reel was first made take the place of the job's caption settings.
    const caption = { ...job.options.caption };
    if (clip.captionPosition != null) Object.assign(caption, { position: clip.captionPosition, layout: 'fixed' });
    if (clip.captionLayout != null) caption.layout = clip.captionLayout;
    if (clip.showTitle != null) caption.title = clip.showTitle;
    if (clip.watermark) caption.watermark = clip.watermark;
    if (clip.captionEffect) caption.effect = clip.captionEffect;
    if (clip.captionAnimation) caption.animation = clip.captionAnimation;
    if (clip.captionFont) caption.font = clip.captionFont;
    if (clip.captionSize) caption.size = clip.captionSize;
    if (clip.titleY != null) caption.titleY = clip.titleY;
    if (clip.titleScale != null) caption.titleScale = clip.titleScale;
    const source = path.join(job.dir, clip.source);
    const { hook } = clip;

    // Trimming keeps a part of the saved moment; every time below is counted from the trimmed start.
    const full = clip.duration;
    const from = Math.min(Math.max(0, clip.trim?.start ?? 0), Math.max(0, full - 1));
    const to = Math.min(full, Math.max(from + 1, clip.trim?.end ?? full));
    const duration = to - from;
    const spoken = trimTimes(clip.words, from, duration);

    // A voice reads the viewer's own text over the reel, and can become the captions.
    let voice = null;
    if (clip.voice?.text) {
      report(0.05, 'Recording the voice');
      const said = await speak({ text: clip.voice.text, voice: clip.voice.name, rate: clip.voice.rate, dir: clipDir, signal });
      const at = Math.min(Math.max(0, clip.voice.at || 0), Math.max(0, duration - 0.5));
      voice = { ...clip.voice, at, file: said.file, words: said.words.map((w) => ({ ...w, start: w.start + at, end: w.end + at })) };
    }
    // Captions can be switched off for the whole job, or per reel in Edit reel.
    const captionsOn = clip.showCaptions ?? caption.show !== false;
    const shown = !captionsOn ? [] : voice?.asCaptions ? trimTimes(voice.words, 0, duration) : spoken;

    const font = await getFont(engines, hasArabic(shown) ? ARABIC_FONT : caption.font).catch((error) => {
      console.error('Caption font unavailable:', error.message);
      return getFont(engines, DEFAULT_FONT);
    });
    await copyFile(font.file, path.join(clipDir, 'fonts', path.basename(font.file)));
    const video = await probe(engines, source, signal);
    // 4K only when the source is sharp enough to fill it; a 1080p source stays a 1080p reel instead of being blown up.
    const k = job.options.quality === '4k' && Math.min(video.width, video.height) >= UHD_SOURCE ? 2 : 1;
    clip.size = k === 2 ? '4k' : 'hd';
    await writeFile(path.join(clipDir, 'captions.ass'), `\uFEFF${buildAss(shown, caption, font.name, { title: hook, duration, texts: clip.texts })}`);
    const hasCaptions = shown.length > 0 || Boolean(caption.title && hook) || Boolean(caption.watermark?.text) || Boolean(clip.texts?.length);

    let filter;
    const fixed = typeof framing === 'number' ? framing : FRAMINGS[framing];
    if (framing?.single) {
      filter = buildFilter({ ...video, camera: { x: framing.single.x + framing.single.w / 2, y: framing.single.y + framing.single.h / 2, w: framing.single.w, h: framing.single.h }, zoom: { level: 'off' }, hasCaptions: false, k });
    } else if (framing?.top && framing?.bottom) {
      // Free boxes (with a height) use the panel layout; older reels keep the fixed-shape split.
      filter = framing.top.h != null && framing.bottom.h != null
        ? buildPanelsFilter({ ...video, top: framing.top, bottom: framing.bottom, topShare: framing.topShare, hasCaptions: false, k })
        : buildSplitFilter({ ...video, split: framing, hasCaptions: false, k });
    } else if (Array.isArray(framing)) {
      const zoom = buildZoomPath(spoken, duration, { level: job.options.zoom });
      const points = framing.map((point) => ({ ...point, t: Math.max(0, point.t - from) }));
      filter = buildFilter({ ...video, camera: keyframeCamera(points), zoom, hasCaptions: false, k });
    } else if (fixed !== undefined) {
      const zoom = buildZoomPath(spoken, duration, { level: job.options.zoom });
      filter = buildFilter({ ...video, camera: fixedCamera(clamp01(fixed)), zoom, hasCaptions: false, k });
    } else {
      report(0.1, 'Tracking the speaker');
      const faceStart = Date.now();
      const { samples, cuts } = await trackFaces(engines, source, from, duration, signal);
      timing.faces = Date.now() - faceStart;
      // On game streams the facecam goes on top and the game underneath.
      // "smart" (Auto style): any video with a real facecam in a corner gets top + bottom, whatever it is.
      const stackable = job.options.liveLayout === 'all' || job.options.liveLayout === 'smart' || (clip.live && job.options.liveLayout !== 'off');
      // "Gaming stream" (the layout for all videos) always makes top + bottom, and looks for the cam less strictly.
      const always = job.options.liveLayout === 'all';
      const facecam = stackable ? findFacecam(samples, video.width, video.height, { loose: always }) : null;
      // A stream or gaming clip with no cam (an old live with just gameplay): the whole game, the title above and the captions below.
      const camless = stackable && !facecam && (always || clip.live);
      clip.presented = camless ? 'No cam: the whole game, with the title and captions' : howPresented(samples, facecam);
      if (facecam) {
        // The streamer's camera on top, the whole 16:9 game underneath.
        const top = { x: facecam.x / video.width, y: facecam.y / video.height, w: facecam.w / video.width, h: facecam.h / video.height };
        filter = buildPanelsFilter({ ...video, top, bottom: FULL_FRAME, topShare: 0.5, hasCaptions: false, k });
        clip.autoSplit = { top, bottom: FULL_FRAME, topShare: 0.5 };
      } else if (camless) {
        filter = buildGameFilter({ hasCaptions: false, k });
        clip.autoSplit = null;
      } else {
        const zoom = buildZoomPath(spoken, duration, { level: job.options.zoom, cuts });
        filter = buildFilter({ ...video, camera: autoCamera(samples, cuts), zoom, hasCaptions: false, k });
      }
    }
    // Silences are cut from the spoken words' gaps. A voice-over follows its own timing, so it turns this off.
    const removePauses = clip.removePauses ?? job.options.removePauses ?? false;
    const keep = removePauses && !voice ? keepFromSilences(await findSilences(engines, source, from, duration, signal), duration) : null;
    const total = keep ? keep.reduce((sum, [a, b]) => sum + (b - a), 0) : duration;
    const progress = clip.progressBar ?? job.options.progressBar ?? null;
    // The frame goes over the picture, and the captions over the frame.
    const frame = clip.frame || job.options.frame || { style: 'none' };
    // Impact flashes on shouted words ("no way", "let's go") for hype and gaming reels.
    const flashes = clip.impacts ?? job.options.impacts ? impactTimes(spoken) : [];
    filter = decorate(filter, { style: frame.style, color: frame.color, opacity: frame.opacity, blur: frame.blur, hasCaptions, k, keep, progress, total, look: clip.look || 'none', fade: clip.fade, flashes });
    // Background music, looped to the reel's length.
    const musicFile = clip.music?.upload ? await uploadPath(clip.music.upload) : null;
    const music = musicFile ? { ...clip.music, input: voice ? 2 : 1 } : null;
    // Pictures go over everything else, each from its own input after the sound inputs.
    let nextInput = 1 + (voice ? 1 : 0) + (musicFile ? 1 : 0);
    // The same picture used many times (auto pop-ups) is read once and shared.
    const pictures = [];
    const inputs = new Map();
    for (const image of clip.images || []) {
      const file = await uploadPath(image.upload);
      if (!file) continue;
      if (!inputs.has(file)) inputs.set(file, nextInput++);
      pictures.push({ ...image, file, x: image.x / 100, y: image.y / 100, input: inputs.get(file) });
    }
    filter = addImages(filter, pictures, k);
    const audio = buildAudioFilter({
      hasOriginal: await hasAudio(engines, source, signal), volume: clip.audio?.volume ?? 1,
      voice: voice ? { ...voice, input: 1 } : null, music, keep, fade: clip.fade, total,
    });
    // Edits skip the sharpening pass, which is slow at 4K and barely visible on a phone.
    if (quick) filter = filter.replace(/,unsharp=[\d.:]+/g, '');
    await writeFile(path.join(clipDir, 'filter.txt'), [filter, ...audio].join(';\n'));

    report(0.25, 'Rendering');
    const output = path.join(job.dir, clip.file);
    const temporary = `${output}.new.mp4`;
    const encode = (hardware) => run(
      engines.ffmpeg,
      [
        '-y', '-v', 'error', '-stats_period', '1', '-progress', 'pipe:1', '-nostats',
        '-ss', String(from), '-t', String(duration), '-i', source,
        ...(voice ? ['-i', voice.file] : []),
        ...(musicFile ? ['-stream_loop', '-1', '-i', musicFile] : []),
        ...pictures.flatMap((picture) => ['-loop', '1', '-i', picture.file]),
        '-/filter_complex', 'filter.txt',
        '-map', '[v]', ...(audio.length ? ['-map', '[a]'] : []),
        ...encoderArgs(k, quick, hardware),
        '-t', String(total),
        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', temporary,
      ],
      {
        cwd: clipDir,
        signal,
        onLine(line) {
          const match = line.match(/^out_time_us=(\d+)/);
          if (match) report(0.25 + 0.73 * Math.min(1, Number(match[1]) / 1e6 / total), 'Rendering');
        },
      },
    );
    // The graphics chip is tried first; if its driver refuses, the same reel is made on the processor.
    const renderStart = Date.now();
    try {
      await encode(Boolean(engines.quickSync));
    } catch (error) {
      if (!engines.quickSync || signal?.aborted) throw error;
      console.error('Quick Sync encoding failed, using the processor instead:', error.message);
      engines.quickSync = false;
      await encode(false);
    }
    await rename(temporary, output);
    // One line per reel in the window, to see where the time goes.
    console.log(`Reel ${clip.index + 1}: faces ${((timing.faces || 0) / 1000).toFixed(0)}s, render ${((Date.now() - renderStart) / 1000).toFixed(0)}s (${engines.quickSync && k === 1 ? 'Quick Sync' : 'processor'}), total ${((Date.now() - timing.start) / 1000).toFixed(0)}s`);
    clip.length = total;
    await run(
      engines.ffmpeg,
      ['-y', '-v', 'error', '-ss', String(Math.min(1.5, duration / 2)), '-i', output, '-frames:v', '1', '-vf', 'scale=540:-2', '-q:v', '3', path.join(job.dir, clip.thumb)],
      { signal },
    );
  } finally {
    await rm(clipDir, { recursive: true, force: true }).catch(() => {});
  }
}

// 4K needs a much higher bitrate to keep its detail. A faster preset keeps 4K render times reasonable.
// Edits use a much faster setting with a touch more data, so a changed reel is ready in moments at nearly the same quality.
// With an Intel graphics chip (Quick Sync), 1080p reels are encoded about 4x faster at nearly the same quality.
const encoderArgs = (k, quick = false, hardware = false) => {
  if (hardware && k === 1) {
    return ['-c:v', 'h264_qsv', '-preset', quick ? 'faster' : 'slower', '-global_quality', quick ? '22' : '20', '-look_ahead', quick ? '0' : '1',
      '-maxrate', '14M', '-bufsize', '28M', '-profile:v', 'high', '-r', '30'];
  }
  const preset = quick ? 'superfast' : k > 1 ? 'fast' : 'medium';
  const quality = k > 1
    ? ['-crf', quick ? '17' : '18', '-maxrate', '45M', '-bufsize', '90M', '-profile:v', 'high', '-level', '5.1']
    : ['-crf', quick ? '18' : '19', '-maxrate', '12M', '-bufsize', '24M', '-profile:v', 'high'];
  return ['-c:v', 'libx264', '-preset', preset, ...quality, '-r', '30'];
};
// The shortest side a source needs before a reel is made in 4K.
const UHD_SOURCE = 1440;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

async function renderClip({ engines, input, clip, captions, captionsHeard, index, job, workDir, signal, report }) {
  const clipDir = path.join(workDir, `clip-${index}`);
  await mkdir(clipDir, { recursive: true });
  const duration = clip.end - clip.start;
  const start = clip.start - input.offset;

  report(0.05, 'Writing captions');
  const words = await clipWords({ engines, input, clip, captions, captionsHeard, clipDir, signal, script: job.options.caption?.script, accuracy: job.options.caption?.accuracy });
  // A small exact copy of the moment is kept, so the reel can be reframed later without downloading again.
  const sourceName = `clip-${index + 1}-source.mp4`;
  await run(
    engines.ffmpeg,
    ['-y', '-v', 'error', '-ss', String(start), '-t', String(duration), '-i', input.file, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', path.join(job.dir, sourceName)],
    { signal },
  );
  const reel = {
    index,
    title: clip.title,
    postCaption: clip.postCaption,
    reason: clip.reason || '',
    score: clip.score,
    start: clip.start,
    end: clip.end,
    duration,
    file: `clip-${index + 1}.mp4`,
    thumb: `clip-${index + 1}.jpg`,
    source: sourceName,
    live: Boolean(input.live),
    words,
    hook: clip.hook,
    framing: job.options.framing || 'auto',
    version: 1,
    transcript: words.map((w) => w.text).join(' '),
  };
  // Auto style: an emoji pops up when its word is said. They are normal picture layers, so the editor can move or remove them.
  const library = job.options.autoPopups || job.options.autoMusic ? await listLibrary() : [];
  if (job.options.autoPopups) reel.images = await autoPopups(words, duration, library.filter((item) => item.kind === 'picture'), job.title || '');
  // Meme-style reaction text on shouted words in hype reels: "NO WAY!!", "BROOO!!".
  if (job.options.impacts) reel.texts = reactionTexts(words, duration);
  if (job.options.autoMusic) {
    const track = pickMusic(library.filter((item) => item.kind === 'music'), job.options.energy, index);
    if (track) reel.music = { upload: track.id, name: track.name, volume: 0.16, duck: true };
  }
  await encodeReel({
    engines, job, clip: reel, framing: reel.framing, signal,
    report: (p, stage) => report(0.1 + 0.9 * p, stage),
  });
  return reel;
}

// Listens to a long stretch of the live in low quality, picks the best moments, then saves only those in full quality.
async function findLiveMoments({ engines, info, job, workDir, signal, update, pickClips, archive = false }) {
  update({ stage: archive || job.options.liveMinutes === 0 ? 'Scanning the whole stream' : 'Recording the live stream', progress: 0.04 });
  const onProgress = (p, detail) => update({ progress: 0.04 + p * 0.34, ...(detail ? { stage: detail } : {}) });
  // A stream that ended recently is read from its numbered pieces, the same fast way as a live one.
  const live = archive
    ? await openArchive(engines, info, workDir, signal, onProgress, job.options.quality)
    : await openLive(engines, info, workDir, job.options.liveMinutes, signal, onProgress, job.options.quality);
  // Sampled sound has gaps, so it is not transcribed as a whole; each chosen moment is listened to instead.
  const words = live.sampled
    ? []
    : (await tryTranscribe(engines, live.file, workDir, {
        name: 'live', signal, script: job.options.caption?.script, accuracy: job.options.caption?.accuracy, onProgress: (p) => update({ stage: 'Listening to the live stream', progress: 0.38 + p * 0.02 }),
      })) || [];
  update({ stage: 'Finding the best moments', progress: 0.38 });
  const heat = blendHeat({ points: live.spread(await measureExcitement(engines, live.file, signal)), name: 'sound' });
  const picked = pickClips(words, live.duration, heat);

  update({ stage: 'Saving the best moments in full quality', progress: 0.4 });
  // One moment at a time, so each gets every download connection and the first is ready soonest.
  const results = [];
  for (const [index, clip] of picked.entries()) {
    try {
      const input = await live.saveMoment(
        `moment-${index}`,
        Math.max(0, clip.start - SECTION_PADDING),
        Math.min(live.duration, clip.end + SECTION_PADDING),
      );
      results.push({ status: 'fulfilled', value: { ...input, live: true } });
    } catch (error) {
      signal.throwIfAborted();
      results.push({ status: 'rejected', reason: error });
    }
    update({ progress: 0.4 + ((index + 1) / picked.length) * 0.08 });
  }
  signal.throwIfAborted();
  const kept = picked.map((clip, i) => ({ clip, result: results[i] })).filter(({ result }) => result.status === 'fulfilled');
  results.filter((r) => r.status === 'rejected').forEach((r) => console.error('Live moment could not be saved:', r.reason.message));
  if (picked.length && !kept.length) {
    throw new UserError('The live stream moved on before its best moments could be saved. Try searching fewer minutes.');
  }
  return { clips: kept.map(({ clip }) => clip), inputs: kept.map(({ result }) => result.value), captions: words, heard: !live.sampled };
}

// Why a moment was picked, in words for the reel card.
const REASONS = {
  comments: 'Viewers point to this moment in the comments',
  chat: 'Chat went wild here',
  laughs: 'People laughed here',
  replay: 'Most replayed part of the video',
  sound: 'Big reaction',
};
function explainPick(heat, words, clip) {
  const part = strongestPart(heat, clip.start, clip.end);
  if (part === 'comments' || part === 'chat' || part === 'laughs') return REASONS[part];
  const said = words.filter((w) => w.start >= clip.start && w.end <= clip.end).map((w) => w.text).join(' ');
  if (FUNNY.test(said)) return 'Funny moment';
  return part ? REASONS[part] : '';
}

export function selectClipWindows({ words, duration, count, length, heatmap }) {
  return length.whole && duration <= length.max + 1
    ? [{ start: 0, end: duration, score: 100 }]
    : findHighlights({
        words,
        duration,
        count: length.whole ? 1 : count,
        length: length.whole ? { min: 60, target: 150, max: 180 } : length,
        heatmap,
      });
}

export async function processJob(job, engines, signal, update) {
  const workDir = path.join(job.dir, 'work');
  await mkdir(workDir, { recursive: true });
  try {
    update({ stage: 'Reading the video', progress: 0.02 });
    // An uploaded video is read from disk; everything YouTube-specific is skipped for it.
    const uploaded = job.options.upload ? await uploadPath(job.options.upload) : null;
    if (job.options.upload && !uploaded) throw new UserError('The uploaded video is no longer available. Upload it again.');
    const { info, infoFile } = uploaded
      ? { info: { title: job.options.uploadName || 'My video', duration: (await probe(engines, uploaded, signal)).duration }, infoFile: null }
      : await fetchInfo(engines, job.options.url, workDir, signal);
    const isLive = Boolean(info.is_live || info.live_status === 'is_live');
    // A long stream that just ended is still stored as numbered pieces, which yt-dlp would fetch one by one.
    const pieced = !uploaded && !isLive && info.duration > LONG_VIDEO_SECONDS && isPieced(info);
    if (info.duration > config.maxVideoSeconds) {
      throw new UserError(`Videos can be up to ${Math.round(config.maxVideoSeconds / 60)} minutes long.`);
    }
    update({ title: info.title, stage: 'Downloading', progress: 0.04 });

    let heat = info.heatmap;
    let language = '';
    const length = LENGTHS[job.options.length];
    const pickClips = (words, duration, heatmap = heat) => {
      // Learning videos are organized as a lesson: use the full duration in short sequential parts,
      // without waiting for reactions, comments, or a viral moment.
      if (job.options.learningMode) {
        const target = 30;
        const count = Math.max(1, Math.min(5, Math.ceil(duration / target)));
        const segment = duration / count;
        return Array.from({ length: count }, (_, index) => {
          const start = index * segment;
          const end = index === count - 1 ? duration : (index + 1) * segment;
          const hook = writeHook(words, start, end);
          const copy = writeCopy({
            words, start, end, videoTitle: info.title || '', tags: info.tags || [], language, variant: index,
            creator: uploaded ? '' : info.channel || info.uploader || '', handle: uploaded ? '' : info.uploader_id || info.channel_handle || '',
          });
          return { start, end, score: 100, hook: hook || copy.hook, title: copy.title || `Lesson ${index + 1}`, postCaption: copy.caption, reason: 'Sequential learning segment' };
        });
      }
      // "Whole video" keeps all of a short video as one reel; longer ones get their best three minutes.
      return selectClipWindows({ words, duration, count: job.options.clips, length, heatmap }).map((clip, index) => {
        const reason = explainPick(heatmap, words, clip);
        // A viral title for the video, a post title and a post caption, in the video's language where it helps.
        const copy = writeCopy({
          words, start: clip.start, end: clip.end, reason, videoTitle: info.title || '', tags: info.tags || [], language, variant: index,
          creator: uploaded ? '' : info.channel || info.uploader || '', handle: uploaded ? '' : info.uploader_id || info.channel_handle || '',
        });
        return { ...clip, reason, hook: copy.hook, title: copy.title, postCaption: copy.caption };
      });
    };
    const onDownload = (p) => update({ progress: 0.04 + p * 0.21 });
    let clips = [];
    let inputs = null;
    let captions = null;
    let captionsHeard = false;

    if (uploaded) {
      update({ stage: job.options.learningMode ? 'Preparing the lesson clips' : 'Finding the biggest reactions', progress: 0.1 });
      // Some uploads contain no audio stream (silent screen recordings, for example).
      // They can still be clipped and rendered; sound analysis is only an optional hint.
      if (!job.options.learningMode) {
        try {
          heat = blendHeat({ points: await measureExcitement(engines, uploaded, signal), name: 'sound' });
        } catch (error) {
          if (signal.aborted) throw error;
          console.error('Upload sound scan failed:', error.message);
          heat = null;
        }
      }
      update({ stage: 'Listening to the video', progress: 0.2 });
      const heard = await tryTranscribe(engines, uploaded, workDir, {
        name: 'upload', signal, script: job.options.caption?.script, accuracy: job.options.caption?.accuracy, onProgress: (p) => update({ progress: 0.2 + p * 0.25 }),
      });
      captions = heard;
      captionsHeard = Boolean(heard);
      update({ stage: job.options.learningMode ? 'Splitting the full lesson' : 'Finding the best moments', progress: 0.46 });
      // A quiet or speech-free upload has no transcript; spread the clips through it instead of failing.
      clips = pickClips(heard || [], info.duration);
      inputs = clips.map(() => ({ file: uploaded, offset: 0 }));
    } else if (isLive || pieced) {
      let heard;
      ({ clips, inputs, captions, heard } = await findLiveMoments({ engines, info, job, workDir, signal, update, pickClips, archive: pieced }));
      captionsHeard = heard;
    } else {
      // The sound is scanned while captions download: shouting, laughing and cheering mark the big reactions.
      if (!job.options.learningMode) update({ stage: 'Finding the biggest reactions' });
      const scanning = !job.options.learningMode && info.duration && info.duration <= MAX_SCAN_SECONDS
        ? downloadAudio(engines, infoFile, workDir, signal, (p) => update({ progress: 0.04 + p * 0.12 }))
            .then((scan) => measureExcitement(engines, scan, signal))
            .catch((error) => {
              if (signal.aborted) throw error;
              console.error('Sound scan failed:', error.message);
              return null;
            })
        : null;
      // What viewers reacted to: moments they point to in comments, and chat bursts in finished streams.
      const commenting = job.options.learningMode ? Promise.resolve(null) : fetchComments(engines, job.options.url, signal);
      const chatting = job.options.learningMode ? Promise.resolve(null) : fetchChatReplay(engines, info, infoFile, workDir, signal);
      const autoCaptions = await fetchAutoCaptions(engines, info, infoFile, workDir, signal);
      language = autoCaptions?.language || info.language || '';
      const duration = info.duration;
      heat = blendHeat(
        { points: info.heatmap, name: 'replay' },
        { points: await scanning, name: 'sound' },
        { points: chatHeat(await chatting, duration), name: 'chat', weight: 1.5 },
        { points: commentHeat(await commenting, duration), name: 'comments', weight: 0.6, boost: true },
        ...(!job.options.learningMode ? [{ points: reactionHeat(autoCaptions?.reactions, duration), name: 'laughs', weight: 0.4, boost: true }] : []),
      );
      // Hindi and Urdu become Roman Urdu. Arabic and other languages keep their own script.
      captions = autoCaptions && (KEEP_SCRIPT.test(autoCaptions.language) ? autoCaptions : romanizeWords(autoCaptions));
    }

    // Captions reveal the best moments up front, so only those parts need downloading.
    if (!uploaded && !isLive && !pieced && captions && info.duration) {
      clips = pickClips(captions, info.duration);
      if (clips.length) {
        update({ stage: 'Downloading the best moments' });
        inputs = await downloadClipSections({
          engines, infoFile, clips, duration: info.duration, workDir, signal, onProgress: onDownload, quality: job.options.quality,
        });
      }
    }

    // A long video without captions is scanned by its sound (or YouTube's replay data) instead of downloaded whole.
    // Without any signal the moments are spread evenly, which is still far better than downloading hours of video.
    if (!uploaded && !isLive && !pieced && !inputs && !captions && info.duration > LONG_VIDEO_SECONDS) {
      clips = pickClips([], info.duration);
      if (clips.length) {
        update({ stage: 'Downloading the best moments', progress: 0.2 });
        inputs = await downloadClipSections({
          engines, infoFile, clips, duration: info.duration, workDir, signal, quality: job.options.quality,
          onProgress: (p) => update({ progress: 0.2 + p * 0.25 }),
        });
      }
    }

    if (!inputs) {
      update({ stage: 'Downloading', progress: 0.04 });
      const file = await downloadVideo(engines, infoFile, workDir, signal, onDownload, job.options.quality);
      const { duration } = await probe(engines, file, signal);
      let words = captions || [];
      if (!captions) {
        update({ stage: 'Listening to the video', progress: 0.25 });
        const heard = await tryTranscribe(engines, file, workDir, {
          name: 'full', signal, script: job.options.caption?.script, accuracy: job.options.caption?.accuracy, onProgress: (p) => update({ progress: 0.25 + p * 0.2 }),
        });
        words = heard || [];
        captions = heard;
        captionsHeard = Boolean(heard);
      }
      update({ stage: 'Finding the best moments', progress: 0.46 });
      // If the sound scan could not run earlier, the downloaded video is measured instead.
      if (!job.options.learningMode && !heat?.length) heat = await measureExcitement(engines, file, signal);
      clips = pickClips(words, duration);
      inputs = clips.map(() => ({ file, offset: 0 }));
    }
    if (!clips.length) throw new UserError('This video is too short to make a clip from.');
    // Finished streams usually keep their facecam overlay, so they get the stream layout too.
    if (info.live_status === 'was_live') inputs = inputs.map((input) => ({ ...input, live: true }));

    // Several reels render at once: face tracking and captions use one core each, so they overlap well.
    // Auto style: what the video is and how the person talks decide the layout, captions and effects.
    if (job.options.auto?.reel || job.options.auto?.captions) {
      const style = styleFor(detectKind(info), speakingStyle(captions || []));
      if (job.options.auto.reel) Object.assign(job.options, { liveLayout: style.liveLayout, zoom: style.zoom });
      if (job.options.auto.captions) {
        Object.assign(job.options.caption, style.caption);
        // Urdu script keeps its Urdu font whatever the style.
        if (job.options.caption.script === 'urdu') job.options.caption.font = 'Noto Nastaliq Urdu';
        job.options.impacts = style.impacts;
        job.options.autoPopups = style.popups;
        job.options.energy = style.energy;
      }
      update({ detected: { label: style.label, kind: style.kind, energy: style.energy } });
    }

    const results = [];
    const progress = clips.map(() => 0);
    const stages = clips.map(() => 'Waiting');
    let next = 0;
    const report = () => {
      const working = stages.map((stage, i) => (stage === 'Waiting' || stage === 'Done' ? null : `${i + 1}: ${stage}`)).filter(Boolean);
      const done = stages.filter((stage) => stage === 'Done').length;
      update({
        stage: `Reels ${done} of ${clips.length} done${working.length ? ` · ${working.join(' · ')}` : ''}`,
        progress: 0.48 + (progress.reduce((sum, p) => sum + p, 0) / clips.length) * 0.51,
      });
    };
    const worker = async () => {
      while (next < clips.length) {
        const index = next++;
        const clip = await renderClip({
          engines, input: inputs[index], clip: clips[index], captions, captionsHeard, index, job, workDir, signal,
          report(p, stage) {
            progress[index] = p;
            stages[index] = stage;
            report();
          },
        });
        progress[index] = 1;
        stages[index] = 'Done';
        results.push(clip);
        // Reels appear as soon as each is ready, in their order.
        update({ clips: [...results].sort((a, b) => a.index - b.index) });
        report();
      }
    };
    await Promise.all(Array.from({ length: Math.min(config.renderParallel, clips.length) }, worker));
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

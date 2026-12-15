import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import { FRAME_STYLES, ZOOM_LEVELS } from './camera.js';
import { parseCaptionOptions } from './captions.js';
import { config, loadEngines } from './config.js';
import { getFont, isFontName, listFonts, POPULAR_FONTS, setFontCache, warmFonts } from './fonts.js';
import { LENGTHS } from './highlights.js';
import { JobQueue } from './jobs.js';
import { LIVE_MINUTES } from './live.js';
import { checkEdits, EditError } from './edits.js';
import { run, UserError } from './run.js';
import { listVoices } from './voice.js';
import { writeZip } from './zip.js';
import { makeCover } from './cover.js';
import { cleanUploads, emojiDir, saveUpload, uploadPath } from './uploads.js';
import { ALL_EMOJI, emojiId } from './emoji-words.js';
import { addToLibrary, libraryPath, listLibrary, removeFromLibrary } from './library.js';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { deleteTemplate, listTemplates, saveTemplate } from './templates.js';
import { disconnect, finishSignIn, publishReel, redirectUri, setClient, signInUrl, youtubeStatus } from './publish.js';
import { parseVideoUrl } from './youtube.js';
import { correctionsFrom, learnFixes, loadFixes, syncToVoice, tidyWords } from './refine.js';
import { parseSilences } from './pipeline.js';
import { romanizeWords } from './roman.js';
import { transcribe } from './transcribe.js';

const engines = loadEngines();
setFontCache(engines.fontsDir);
// Checks once whether this PC's Intel graphics can encode video (Quick Sync), for much faster renders.
run(engines.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=0.2:s=1080x1920:r=30', '-c:v', 'h264_qsv', '-f', 'null', '-'])
  .then(() => {
    engines.quickSync = process.env.NO_QUICKSYNC !== '1';
    if (engines.quickSync) console.log('Using Intel Quick Sync for faster renders.');
  })
  .catch(() => {});
// Popular caption fonts download quietly in the background, a few seconds after start.
setTimeout(() => warmFonts(engines).catch(() => {}), 5000).unref();
const queue = new JobQueue(engines);
// A listing of every job is only safe when the app runs privately on one person's computer.
const hasLibrary = !config.apiSecret && ['127.0.0.1', 'localhost', '::1'].includes(config.host);
await queue.init();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; object-src 'none'; base-uri 'none'",
  });
  next();
});
// Edits can carry many caption words and layers.
app.use(express.json({ limit: '300kb' }));

const recent = new Map();
// Pictures for the editor (stickers, pop-ups) are small, so they get their own, larger allowance.
function allowRequest(ip, kind = 'job') {
  const key = kind === 'image' ? `${ip}:image` : ip;
  const most = kind === 'image' ? Math.max(300, config.jobsPerHour * 10) : config.jobsPerHour;
  const cutoff = Date.now() - 3_600_000;
  const times = (recent.get(key) || []).filter((t) => t > cutoff);
  if (times.length >= most) {
    recent.set(key, times);
    return false;
  }
  times.push(Date.now());
  recent.set(key, times);
  return true;
}
setInterval(() => {
  const cutoff = Date.now() - 3_600_000;
  for (const [ip, times] of recent) if (!times.some((t) => t > cutoff)) recent.delete(ip);
}, 600_000).unref();

// Behind Vercel, only Vercel knows the private path, so its forwarded visitor address is trusted.
const clientIp = (req) =>
  (config.apiSecret && req.get('x-forwarded-for')?.split(',')[0].trim()) || req.ip;

const api = express.Router();
api.get('/health', (_req, res) =>
  res.json({ ok: true, library: hasLibrary, keepHours: Math.round(config.jobTtlMs / 3_600_000), canListen: canListen() }),
);

api.get('/fonts', async (_req, res) => res.set('Cache-Control', 'private, max-age=3600').json({ fonts: await listFonts(), popular: POPULAR_FONTS }));
api.get('/fonts/:family/file', async (req, res) => {
  if (!isFontName(req.params.family)) return res.status(404).json({ error: 'Font not found.' });
  try {
    const { file } = await getFont(engines, req.params.family);
    res.set('Cache-Control', 'public, max-age=604800').type('font/ttf');
    res.sendFile(path.basename(file), { root: path.dirname(file) });
  } catch {
    res.status(404).json({ error: 'That font is not on Google Fonts.' });
  }
});

api.get('/jobs', (_req, res) => {
  if (!hasLibrary) return res.status(404).json({ error: 'Not found.' });
  res.set('Cache-Control', 'no-store').json({ jobs: queue.list() });
});

// A video from the person's own computer. The body is the file itself.
api.post('/uploads', async (req, res) => {
  if (!allowRequest(clientIp(req), req.query.kind === 'image' ? 'image' : 'job')) return res.status(429).json({ error: 'You have reached the hourly limit. Try again later.' });
  try {
    res.status(201).json(await saveUpload(engines, req, req.query.name, ['audio', 'image'].includes(req.query.kind) ? req.query.kind : 'video'));
  } catch (error) {
    res.status(400).json({ error: error instanceof UserError ? error.message : 'The upload failed. Try again.' });
  }
});

// Pictures uploaded for the editor are shown back in its preview.
api.get('/uploads/:id/picture', async (req, res) => {
  const file = await uploadPath(req.params.id);
  if (!file || !/\.(png|jpe?g|webp)$/i.test(file)) return res.status(404).json({ error: 'Not found.' });
  res.set('Cache-Control', 'private, max-age=86400').sendFile(path.basename(file), { root: path.dirname(file) });
});

api.post('/jobs', async (req, res) => {
  const { url, upload, clips = 3, length = 'medium', rightsConfirmed } = req.body || {};
  // A reel comes from a supported video link or from a video uploaded first.
  const uploaded = upload ? await uploadPath(upload) : null;
  const video = uploaded ? null : parseVideoUrl(url);
  if (upload && !uploaded) return res.status(400).json({ error: 'That upload was not found. Upload the video again.' });
  if (!uploaded && !video) return res.status(400).json({ error: 'Paste a valid YouTube video or Facebook Reel link.' });
  if (rightsConfirmed !== true) {
    return res.status(400).json({ error: 'Please confirm you have the rights to clip this video.' });
  }
  if (clips !== 'auto' && (!Number.isInteger(clips) || clips < 1 || clips > 5)) {
    return res.status(400).json({ error: 'Choose between 1 and 5 clips, or Auto.' });
  }
  const caption = parseCaptionOptions(req.body);
  const zoom = req.body.cameraZoom ?? 'punchy';
  const liveMinutes = req.body.liveMinutes ?? 30;
  const liveLayout = req.body.liveLayout ?? 'auto';
  const framing = req.body.framing ?? 'auto';
  const quality = req.body.quality ?? 'hd';
  const frame = { style: req.body.frameStyle ?? 'none', color: req.body.frameColor ?? '#12d6c5', opacity: req.body.frameOpacity ?? 0.86, blur: req.body.frameBlur ?? 12 };
  const removePauses = req.body.removePauses ?? false;
  const progressBar = { on: req.body.progressOn ?? false, color: req.body.progressColor ?? '#ff3d8b' };
  // Auto: marksm works out the kind of video and how the person talks, and picks the layout and captions itself.
  const auto = { reel: req.body.autoReel === true, captions: req.body.autoCaptions === true };
  const learningMode = req.body.learningMode === true;
  // Music from your library under each reel, picked to fit its mood.
  const autoMusic = req.body.autoMusic === true;
  if (
    !Object.hasOwn(LENGTHS, length) || !caption || !Object.hasOwn(ZOOM_LEVELS, zoom) ||
    !LIVE_MINUTES.includes(liveMinutes) || !['auto', 'all', 'off', 'smart'].includes(liveLayout) ||
    !isFraming(framing) || !['hd', '4k'].includes(quality) ||
    !FRAME_STYLES.includes(frame.style) || !/^#[0-9a-f]{6}$/i.test(frame.color) || typeof frame.opacity !== 'number' || frame.opacity < 0.15 || frame.opacity > 1 || typeof frame.blur !== 'number' || frame.blur < 0 || frame.blur > 24 ||
    typeof removePauses !== 'boolean' || typeof progressBar.on !== 'boolean' || !/^#[0-9a-f]{6}$/i.test(progressBar.color)
  ) {
    return res.status(400).json({ error: 'Those options are not available.' });
  }
  if (queue.isFull) return res.status(503).json({ error: 'The queue is full. Try again in a few minutes.' });
  if (!allowRequest(clientIp(req))) {
    return res.status(429).json({ error: 'You have reached the hourly limit. Try again later.' });
  }
  const source = uploaded ? { upload, uploadName: String(req.body.uploadName || 'My video').slice(0, 120) } : { url: video.url, platform: video.platform };
  const job = await queue.add({ ...source, clips, length, caption, zoom, liveMinutes, liveLayout, framing, quality, frame, removePauses, progressBar, auto, learningMode, autoMusic });
  res.status(202).json(queue.view(job));
});

const isPosition = (value) => typeof value === 'number' && value >= 0 && value <= 1;
// A framing is a named spot, one position, or up to 30 camera points over time.
const isBox = (box) =>
  box && isPosition(box.x) && isPosition(box.y) && isPosition(box.w) && box.w > 0 &&
  (box.h === undefined || (isPosition(box.h) && box.h > 0));
const isShare = (value) => value === undefined || (typeof value === 'number' && value >= 0.25 && value <= 0.75);
const isFraming = (value) =>
  ['auto', 'left', 'center', 'right'].includes(value) ||
  (value && !Array.isArray(value) && typeof value === 'object' && isBox(value.single)) ||
  (value && !Array.isArray(value) && typeof value === 'object' && isBox(value.top) && isBox(value.bottom) && isShare(value.topShare)) ||
  isPosition(value) ||
  (Array.isArray(value) && value.length >= 1 && value.length <= 30 &&
    value.every((point) => point && isPosition(point.x) && typeof point.t === 'number' && point.t >= 0 && point.t <= 3600));

const answer = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    if (!(error instanceof UserError)) console.error(error);
    res.status(error instanceof UserError ? 400 : 500).json({ error: error instanceof UserError ? error.message : 'Something went wrong.' });
  }
};

const findJob = (req, res, next) => {
  req.job = queue.jobs.get(req.params.id);
  if (!req.job) return res.status(404).json({ error: 'This job was not found or has expired.' });
  next();
};
const findClip = (req, res, next) => {
  req.clip = req.job.clips.find((clip) => String(clip.index) === req.params.index);
  if (!req.clip) return res.status(404).json({ error: 'Clip not found.' });
  next();
};

api.get('/jobs/:id', findJob, (req, res) => {
  res.set('Cache-Control', 'no-store').json(queue.view(req.job));
});
api.get('/jobs/:id/clips/:index/video', findJob, findClip, (req, res) => {
  if (req.query.download) res.attachment(`marksm-clip-${req.clip.index + 1}.mp4`);
  res.sendFile(req.clip.file, { root: req.job.dir });
});
api.get('/jobs/:id/clips/:index/thumb', findJob, findClip, (req, res) => {
  res.sendFile(req.clip.thumb, { root: req.job.dir });
});
// The original wide video of one reel, for placing camera points by hand.
api.get('/jobs/:id/clips/:index/source', findJob, findClip, (req, res) => {
  const { clip, job } = req;
  if (!clip.source || !existsSync(path.join(job.dir, clip.source))) return res.status(404).json({ error: 'Not available.' });
  res.sendFile(clip.source, { root: job.dir });
});

// A still from the original wide video, used to choose where the camera points.
api.get('/jobs/:id/clips/:index/frame', findJob, findClip, async (req, res) => {
  const { clip, job } = req;
  if (!clip.source || !existsSync(path.join(job.dir, clip.source))) return res.status(404).json({ error: 'Not available.' });
  const name = `clip-${clip.index + 1}-frame.jpg`;
  try {
    if (!existsSync(path.join(job.dir, name))) {
      await run(engines.ffmpeg, [
        '-y', '-v', 'error', '-ss', String(Math.min(1.5, clip.duration / 2)), '-i', path.join(job.dir, clip.source),
        '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '4', path.join(job.dir, name),
      ]);
    }
    res.set('Cache-Control', 'private, max-age=3600').sendFile(name, { root: job.dir });
  } catch {
    res.status(500).json({ error: 'The frame could not be made.' });
  }
});

// Refine captions: cleans the words, writes Roman Urdu the usual way, uses the words you corrected before,
// and lines every word up with the voice. With "listen", the voice is turned into words again first (needs the speech engine).
function canListen() {
  return Boolean(engines.whisper && engines.whisperModel && existsSync(engines.whisper) && existsSync(engines.whisperModel));
}
api.post('/jobs/:id/clips/:index/refine-captions', findJob, findClip, answer(async (req, res) => {
  const { clip, job } = req;
  const file = clip.source && path.join(job.dir, clip.source);
  const hasSource = Boolean(file && existsSync(file));
  let words = clip.originalWords || clip.words || [];
  const sent = req.body?.words;
  if (Array.isArray(sent) && sent.length <= 5000) {
    words = sent
      .filter((w) => w && typeof w.text === 'string' && Number.isFinite(w.start) && Number.isFinite(w.end))
      .map((w) => ({ text: w.text.slice(0, 40), start: w.start, end: w.end }));
  }
  let listened = false;
  if (req.body?.listen) {
    if (!canListen() || !hasSource) throw new UserError('Listening again needs the speech engine, which is not set up on this PC.');
    words = romanizeWords(await transcribe(engines, file, job.dir, { name: `clip-${clip.index + 1}-listen` }));
    listened = true;
  }
  const fixes = await loadFixes();
  // Hindi script left in the words becomes Roman Urdu; Arabic and other scripts stay as they are.
  if (words.some((w) => /[ऀ-ॿ]/.test(w.text))) words = romanizeWords(words);
  words = tidyWords(words, fixes);
  let synced = false;
  if (hasSource && words.length) {
    const lines = [];
    try {
      // Quiet is measured against this clip's own loudness, in the voice's range, so game sound or music under the voice is not taken for talking.
      let mean = -30;
      await run(engines.ffmpeg, ['-v', 'info', '-nostats', '-i', file, '-vn', '-af', 'highpass=f=150,lowpass=f=3500,volumedetect', '-f', 'null', '-'], {
        onLine: (line) => { const found = line.match(/mean_volume: (-?[\d.]+) dB/); if (found) mean = Number(found[1]); },
      });
      const quiet = Math.max(-45, Math.min(-20, mean - 5)).toFixed(1);
      await run(engines.ffmpeg, ['-v', 'info', '-nostats', '-i', file, '-vn', '-af', `highpass=f=150,lowpass=f=3500,silencedetect=noise=${quiet}dB:d=0.25`, '-f', 'null', '-'], {
        onLine: (line) => line.includes('silence_') && lines.push(line),
      });
    } catch {
      // Without the quiet parts the words keep their times.
    }
    const silences = parseSilences(lines, clip.duration || 0);
    words = syncToVoice(words, silences);
    synced = silences.length > 0;
  }
  res.json({ words, synced, listened, remembered: Object.keys(fixes).length });
}));
// Words you corrected by hand are remembered and fixed by themselves in later reels.
api.post('/caption-fixes', answer(async (req, res) => {
  const pairs = correctionsFrom(req.body?.before, req.body?.after);
  res.json({ learned: await learnFixes(pairs) });
}));

// Re-renders one finished reel with the camera held where the viewer chose.
api.post('/jobs/:id/clips/:index/reframe', findJob, findClip, async (req, res) => {
  const { framing = req.clip.framing || 'auto' } = req.body || {};
  if (!isFraming(framing)) return res.status(400).json({ error: 'Choose where the camera should point.' });
  let edits;
  try {
    edits = checkEdits(req.body, req.clip);
  } catch (error) {
    if (error instanceof EditError) return res.status(400).json({ error: error.message });
    throw error;
  }
  try {
    await queue.reframe(req.job, req.clip, { framing, edits });
    res.status(202).json(queue.view(req.job));
  } catch (error) {
    res.status(error instanceof UserError ? 409 : 500).json({ error: error instanceof UserError ? error.message : 'The reel could not be made again.' });
  }
});

// Templates and YouTube publishing belong to the person running marksm on their own PC.
const ownPcOnly = (_req, res, next) => (hasLibrary ? next() : res.status(404).json({ error: 'Not found.' }));

// The emoji pack: the app draws each pop-up emoji once in the browser and keeps it here, so Auto style can add pop-ups.
api.get('/emoji-pack', ownPcOnly, answer(async (_req, res) => {
  const names = await readdir(emojiDir()).catch(() => []);
  res.json({ have: names.filter((name) => name.endsWith('.png')).map((name) => name.slice(0, -4)) });
}));
api.post('/emoji-pack/:id', ownPcOnly, express.raw({ type: 'image/png', limit: '300kb' }), answer(async (req, res) => {
  const known = new Set(ALL_EMOJI.map(emojiId));
  if (!known.has(req.params.id) || !Buffer.isBuffer(req.body) || req.body.subarray(1, 4).toString() !== 'PNG') {
    throw new UserError('That emoji picture is not allowed.');
  }
  await mkdir(emojiDir(), { recursive: true });
  await writeFile(path.join(emojiDir(), `${req.params.id}.png`), req.body);
  res.status(201).json({ ok: true });
}));

// Your library: pictures (logos, characters, memes) with the words that bring them up, and music by mood.
api.get('/library', ownPcOnly, answer(async (_req, res) => res.json({ items: await listLibrary() })));
api.post('/library', ownPcOnly, express.raw({ type: () => true, limit: '25mb' }), answer(async (req, res) => {
  const item = await addToLibrary({ kind: req.query.kind, name: req.query.name, words: req.query.words, mood: req.query.mood, body: req.body });
  res.status(201).json(item);
}));
api.delete('/library/:id', ownPcOnly, answer(async (req, res) => {
  await removeFromLibrary(req.params.id);
  res.json({ ok: true });
}));
api.get('/library/:id/file', ownPcOnly, answer(async (req, res) => {
  const file = await libraryPath(req.params.id);
  if (!file) return res.status(404).json({ error: 'Not found.' });
  res.set('Cache-Control', 'private, max-age=86400').sendFile(path.basename(file), { root: path.dirname(file) });
}));

api.get('/templates', ownPcOnly, answer(async (_req, res) => res.json({ templates: await listTemplates() })));
api.post('/templates', ownPcOnly, answer(async (req, res) => res.status(201).json(await saveTemplate(req.body || {}))));
api.delete('/templates/:id', ownPcOnly, answer(async (req, res) => {
  await deleteTemplate(req.params.id);
  res.status(204).end();
}));

api.get('/youtube/status', ownPcOnly, answer(async (_req, res) => res.json({ ...(await youtubeStatus()), redirectUri: redirectUri(config.port) })));
api.post('/youtube/client', ownPcOnly, answer(async (req, res) => {
  await setClient(req.body || {});
  res.json(await youtubeStatus());
}));
api.post('/youtube/disconnect', ownPcOnly, answer(async (_req, res) => {
  await disconnect();
  res.json(await youtubeStatus());
}));
api.get('/youtube/connect', ownPcOnly, answer(async (_req, res) => res.redirect(await signInUrl(config.port))));
api.get('/youtube/callback', ownPcOnly, async (req, res) => {
  try {
    if (req.query.error) throw new UserError('Google sign-in was cancelled.');
    await finishSignIn({ code: String(req.query.code || ''), state: String(req.query.state || '') }, config.port);
    res.redirect('/#/settings?youtube=connected');
  } catch (error) {
    const message = error instanceof UserError ? error.message : 'Connecting YouTube failed.';
    res.redirect(`/#/settings?youtube=${encodeURIComponent(message)}`);
  }
});
api.post('/jobs/:id/clips/:index/youtube', ownPcOnly, findJob, findClip, answer(async (req, res) => {
  if (req.clip.busy) throw new UserError('Wait until this reel has finished being made again.');
  const result = await publishReel(path.join(req.job.dir, req.clip.file), req.body || {});
  req.clip.youtube = result;
  await queue.save(req.job);
  res.json(result);
}));

// A cover picture for a reel: a frame of the finished reel, with optional big text over it.
api.get('/jobs/:id/clips/:index/cover', findJob, findClip, answer(async (req, res) => {
  const at = Math.max(0, Math.min(Number(req.query.t) || 0, (req.clip.length ?? req.clip.duration) - 0.05));
  const text = String(req.query.text || '').slice(0, 80);
  const file = await makeCover(engines, req.job, req.clip, at, text);
  res.attachment(`marksm-cover-${req.clip.index + 1}.jpg`).sendFile(path.basename(file), { root: path.dirname(file) });
}));

// All finished reels of a job in one ZIP, with their titles and captions as text.
api.post('/jobs/:id/cancel', findJob, answer(async (req, res) => {
  queue.cancel(req.job);
  res.json({ ok: true });
}));
api.post('/jobs/:id/clips/:index/cancel', findJob, findClip, answer(async (req, res) => {
  queue.cancelReframe(req.job, req.clip);
  res.json({ ok: true });
}));

api.post('/jobs/:id/retry', findJob, answer(async (req, res) => {
  queue.retry(req.job);
  res.json({ ok: true });
}));

api.get('/jobs/:id/zip', findJob, answer(async (req, res) => {
  const done = req.job.clips.filter((clip) => !clip.busy && existsSync(path.join(req.job.dir, clip.file)));
  if (!done.length) throw new UserError('No reels are ready yet.');
  res.attachment('marksm-reels.zip').type('application/zip');
  await writeZip(res, [
    ...done.map((clip) => ({ name: `reel-${clip.index + 1}.mp4`, file: path.join(req.job.dir, clip.file) })),
    ...done.map((clip) => ({ name: `reel-${clip.index + 1}.txt`, text: `${clip.title}\n\n${clip.postCaption || ''}\n` })),
  ]);
}));

// The voices this PC can read text with.
api.get('/voices', async (_req, res) => res.json({ voices: await listVoices() }));
api.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
app.use(config.apiSecret ? `/${config.apiSecret}/api` : '/api', api);

if (!config.apiSecret && existsSync(config.distDir)) {
  app.use(express.static(config.distDir));
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    res.sendFile(path.join(config.distDir, 'index.html'));
  });
}

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(error.status || 500).json({ error: 'The request could not be completed.' });
});

app.listen(config.port, config.host, () =>
  console.log(`marksm is running on http://${config.host}:${config.port}`),
);

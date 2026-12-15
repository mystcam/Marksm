import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { run, UserError } from './run.js';
import { isReactionMark, parseChatReplay } from './social.js';

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);
const FACEBOOK_HOSTS = new Set(['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch']);
const ID = /^[\w-]{11}$/;
const FORMAT = 'bv*[vcodec!^=av01]+ba/bv*+ba/b';
// Reels crop a narrow slice of the picture, so short sections use a sharper source when one exists.
const SECTION_QUALITY = 'res:1440';
const FULL_QUALITY = 'res:1080';
// 4K reels need 4K sources: up to 2160p is asked for.
const UHD_QUALITY = 'res:2160';

// Returns a rebuilt canonical URL, so only a validated video id ever reaches yt-dlp.
export function parseYouTubeUrl(input) {
  let url;
  try {
    url = new URL(String(input).trim());
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  const host = url.hostname.toLowerCase();
  let id = null;
  if (host === 'youtu.be') {
    id = url.pathname.split('/')[1];
  } else if (HOSTS.has(host)) {
    const [first, second] = url.pathname.split('/').filter(Boolean);
    if (first === 'watch') id = url.searchParams.get('v');
    else if (['shorts', 'live', 'embed', 'v'].includes(first)) id = second;
  }
  return id && ID.test(id) ? { id, url: `https://www.youtube.com/watch?v=${id}` } : null;
}

// Facebook post identifiers are opaque and short links may redirect, so preserve the URL
// after validating the scheme and exact Facebook host. yt-dlp resolves supported Reel URLs.
export function parseVideoUrl(input) {
  const youtube = parseYouTubeUrl(input);
  if (youtube) return { ...youtube, platform: 'youtube' };
  let url;
  try { url = new URL(String(input).trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || !FACEBOOK_HOSTS.has(url.hostname.toLowerCase())) return null;
  const fbShort = url.hostname.toLowerCase() === 'fb.watch' && url.pathname.length > 1;
  if (!fbShort && !/(^|\/)reel(s)?(\/|$)|^\/watch\/?$|^\/share\/v\//i.test(url.pathname)) return null;
  url.hash = '';
  return { url: url.toString(), platform: 'facebook' };
}

function baseArgs(engines) {
  const args = [
    '--no-playlist',
    '--no-warnings',
    '--ignore-config',
    // Videos stored in pieces download eight pieces at a time instead of one.
    '--concurrent-fragments',
    '8',
    '--js-runtimes',
    `node:${process.execPath}`,
    '--ffmpeg-location',
    path.dirname(engines.ffmpeg),
  ];
  // A short pause between page requests keeps marksm from looking like a flood of traffic to YouTube.
  args.push('--sleep-requests', '0.6');
  if (config.ytCookies) args.push('--cookies', config.ytCookies);
  if (config.ytProxy) args.push('--proxy', config.ytProxy);
  return args;
}

function friendlyError(error) {
  const text = error.stderr || '';
  if (error.name === 'AbortError') return error;
  if (/private video/i.test(text)) return new UserError('This video is private.');
  if (/sign in to confirm your age|age.restricted/i.test(text))
    return new UserError('This video is age restricted and cannot be processed.');
  if (/not a bot|sign in to confirm|HTTP Error 429/i.test(text)) {
    const blocked = new UserError('YouTube is limiting downloads from this connection right now.');
    blocked.blocked = true;
    return blocked;
  }
  if (/unavailable|removed|does not exist|terminated/i.test(text))
    return new UserError('This video is unavailable.');
  if (/premieres|live event/i.test(text)) return new UserError('This video has not started yet.');
  console.error('yt-dlp failed:', text.slice(-1500));
  return new UserError('The video could not be downloaded.');
}

// Later steps reuse the saved file, so YouTube's page is only read once per job.
export async function fetchInfo(engines, url, dir, signal) {
  try {
    const { stdout } = await run(
      engines.ytDlp,
      [...baseArgs(engines), '--dump-single-json', '--skip-download', '--', url],
      { signal, keepStdout: true },
    );
    const infoFile = path.join(dir, 'info.json');
    await writeFile(infoFile, stdout);
    return { info: JSON.parse(stdout), infoFile };
  } catch (error) {
    throw friendlyError(error);
  }
}

// Downloads one part of the video. Its first frame is exactly `start` seconds into the original.
export async function downloadSection(engines, infoFile, dir, name, { start, end }, signal, quality = 'hd') {
  try {
    await run(
      engines.ytDlp,
      [
        ...baseArgs(engines),
        '--load-info-json',
        infoFile,
        '-f',
        FORMAT,
        '-S',
        quality === '4k' ? UHD_QUALITY : SECTION_QUALITY,
        '--download-sections',
        `*${start.toFixed(2)}-${end.toFixed(2)}`,
        '--merge-output-format',
        'mp4',
        '-o',
        path.join(dir, `${name}.%(ext)s`),
      ],
      { signal },
    );
  } catch (error) {
    throw friendlyError(error);
  }
  const file = (await readdir(dir)).find((entry) => new RegExp(`^${name}\\.(mp4|mkv|webm)$`).test(entry));
  if (!file) throw new UserError('The video could not be downloaded.');
  return path.join(dir, file);
}

// Downloads only the smallest sound track, so a long video can be scanned for its best moments cheaply.
export async function downloadAudio(engines, infoFile, dir, signal, onProgress) {
  try {
    await run(
      engines.ytDlp,
      [
        ...baseArgs(engines),
        '--load-info-json',
        infoFile,
        '-f',
        'wa[acodec!=none]/ba',
        '--newline',
        '--progress-template',
        'download:progress %(progress._percent_str)s',
        '-o',
        path.join(dir, 'scan.%(ext)s'),
      ],
      {
        signal,
        onLine(line) {
          const match = line.match(/progress\s+([\d.]+)%/);
          if (match) onProgress(Number(match[1]) / 100);
        },
      },
    );
  } catch (error) {
    throw friendlyError(error);
  }
  const file = (await readdir(dir)).find((entry) => /^scan\./.test(entry) && !entry.endsWith('.part'));
  if (!file) throw new UserError('The video could not be downloaded.');
  return path.join(dir, file);
}

export async function downloadVideo(engines, infoFile, dir, signal, onProgress, quality = 'hd') {
  try {
    await run(
      engines.ytDlp,
      [
        ...baseArgs(engines),
        '--load-info-json',
        infoFile,
        '-f',
        FORMAT,
        '-S',
        quality === '4k' ? UHD_QUALITY : FULL_QUALITY,
        '--merge-output-format',
        'mp4',
        '--max-filesize',
        '6G',
        '--newline',
        '--progress-template',
        'download:progress %(progress._percent_str)s',
        '-o',
        path.join(dir, 'source.%(ext)s'),
      ],
      {
        signal,
        onLine(line) {
          const match = line.match(/progress\s+([\d.]+)%/);
          if (match) onProgress(Number(match[1]) / 100);
        },
      },
    );
  } catch (error) {
    throw friendlyError(error);
  }
  const file = (await readdir(dir)).find((name) => /^source\.(mp4|mkv|webm)$/.test(name));
  if (!file) throw new UserError('The video could not be downloaded.');
  return path.join(dir, file);
}

export function parseJson3(data) {
  const words = [];
  // Laughter and applause marks are kept apart as times, since they are not words to show.
  const reactions = [];
  for (const event of data.events || []) {
    if (!event.segs || event.aAppend) continue;
    for (const seg of event.segs) {
      const text = (seg.utf8 || '').trim();
      const start = ((event.tStartMs || 0) + (seg.tOffsetMs || 0)) / 1000;
      if (isReactionMark(text)) reactions.push(start);
      if (!text || /^\[.*\]$/.test(text)) continue;
      words.push({ text, start, end: start + 0.3 });
    }
  }
  words.sort((a, b) => a.start - b.start);
  words.forEach((word, i) => {
    const next = words[i + 1];
    word.end = next ? Math.min(next.start, word.start + 1.2) : word.start + 0.5;
  });
  return Object.assign(words, { reactions });
}

// The language actually spoken: the original audio track's language, or what YouTube says about the video.
export function spokenLanguage(info) {
  const tracks = (info.formats || []).filter((format) => format.acodec && format.acodec !== 'none' && format.language);
  // Dubbed copies rank below the original audio.
  const original = [...tracks].sort((a, b) => (b.language_preference ?? -1) - (a.language_preference ?? -1))[0];
  return original?.language || info.language || '';
}

// Picks the caption track in the spoken language. Videos with YouTube's automatic dubbing have one
// "original" track per dubbed language, so the first one in the list can be a dub such as Arabic.
export function pickCaptionTrack(info) {
  const available = Object.keys(info.automatic_captions || {});
  const base = (code) => String(code || '').toLowerCase().split(/[-_]/)[0];
  const spoken = spokenLanguage(info);
  const origs = available.filter((key) => key.endsWith('-orig'));
  if (spoken) {
    const exact = origs.find((key) => key.toLowerCase() === `${spoken.toLowerCase()}-orig`);
    if (exact) return exact;
    const same = origs.find((key) => base(key) === base(spoken));
    if (same) return same;
    const plain = available.find((key) => key.toLowerCase() === spoken.toLowerCase() || key.toLowerCase() === base(spoken));
    if (plain) return plain;
  }
  // Without a known language, only a single original track can be trusted.
  return origs.length === 1 ? origs[0] : null;
}

// YouTube's automatic captions make finding moments in long videos far faster than transcribing.
export async function fetchAutoCaptions(engines, info, infoFile, dir, signal) {
  const pick = pickCaptionTrack(info);
  if (!pick) return null;
  try {
    await run(
      engines.ytDlp,
      [
        ...baseArgs(engines),
        '--load-info-json',
        infoFile,
        '--skip-download',
        '--write-auto-subs',
        '--sub-format',
        'json3',
        '--sub-langs',
        pick,
        '-o',
        path.join(dir, 'captions'),
      ],
      { signal },
    );
    const file = (await readdir(dir)).find((name) => name.endsWith('.json3'));
    if (!file) return null;
    const words = parseJson3(JSON.parse(await readFile(path.join(dir, file), 'utf8')));
    // The language tells Urdu apart from Arabic, which share an alphabet.
    return words.length >= 30 ? Object.assign(words, { language: pick.replace(/-orig$/, '') }) : null;
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    return null;
  }
}

const limited = (signal, ms) => AbortSignal.any([signal, AbortSignal.timeout(ms)]);

// The most liked comments, for the moments viewers point to. Returns [] when they cannot be read in time.
export async function fetchComments(engines, url, signal) {
  try {
    const { stdout } = await run(
      engines.ytDlp,
      [
        ...baseArgs(engines),
        '--skip-download',
        '--write-comments',
        '--extractor-args',
        'youtube:comment_sort=top;max_comments=300,300,0,0',
        '-J',
        url,
      ],
      { signal: limited(signal, 60_000), keepStdout: true },
    );
    const comments = JSON.parse(stdout).comments || [];
    return comments.map((comment) => ({ text: String(comment.text || ''), like_count: comment.like_count || 0 }));
  } catch (error) {
    if (signal.aborted) throw error;
    console.error('Comments could not be read:', String(error.message).slice(0, 200));
    return [];
  }
}

// The chat replay of a finished stream. Returns [] when there is none or it takes too long,
// since a half-fetched chat only covers the start of the stream and would favour it unfairly.
export async function fetchChatReplay(engines, info, infoFile, dir, signal) {
  if (!info.subtitles?.live_chat || info.duration > 4 * 3600) return [];
  try {
    await run(
      engines.ytDlp,
      [...baseArgs(engines), '--load-info-json', infoFile, '--skip-download', '--write-subs', '--sub-langs', 'live_chat', '-o', path.join(dir, 'chat')],
      { signal: limited(signal, 150_000) },
    );
    const file = (await readdir(dir)).find((name) => name.startsWith('chat') && name.endsWith('.json'));
    return file ? parseChatReplay(await readFile(path.join(dir, file), 'utf8')) : [];
  } catch (error) {
    if (signal.aborted) throw error;
    console.error('Chat replay could not be read in time:', String(error.message).slice(0, 200));
    return [];
  }
}

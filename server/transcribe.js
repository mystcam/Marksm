import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { run } from './run.js';

export function parseWhisperJson(data, offset = 0) {
  const words = [];
  for (const item of data.transcription || []) {
    const text = (item.text || '').trim();
    // Sound marks like (music) are dropped, but laughing and screaming are kept as reaction marks for finding moments.
    if (!text) continue;
    if (/^[[(*♪].*[\])*♪]$/.test(text)) {
      if (/laugh|giggl|chuckl|scream|shout|yell|cheer|gasp|applause/i.test(text)) {
        const at = item.offsets.from / 1000 + offset;
        words.push({ text: `(${text.replace(/[^\p{L} ]/gu, '').trim().toLowerCase()})`, start: at, end: at + 0.3, mark: true });
      }
      continue;
    }
    const start = item.offsets.from / 1000 + offset;
    const end = item.offsets.to / 1000 + offset;
    // Whisper can emit punctuation as its own item, so attach it to the previous word.
    if (/^[\p{P}]+$/u.test(text) && words.length) {
      words.at(-1).text += text;
      words.at(-1).end = Math.max(words.at(-1).end, end);
    } else {
      words.push({ text, start, end: Math.max(end, start + 0.08) });
    }
  }
  return words;
}

// Words with their exact times, from the speech engine's token timing (DTW). Tokens are pieces of words:
// one starting with a space begins a new word. Laughing and screaming marks are kept for finding moments.
export function parseWhisperTokens(data, offset = 0) {
  const words = [];
  for (const segment of data.transcription || []) {
    const text = (segment.text || '').trim();
    const segmentEnd = segment.offsets.to / 1000 + offset;
    if (/^[[(*♪].*[\])*♪]$/.test(text)) {
      if (/laugh|giggl|chuckl|scream|shout|yell|cheer|gasp|applause/i.test(text)) {
        const at = segment.offsets.from / 1000 + offset;
        words.push({ text: `(${text.replace(/[^\p{L} ]/gu, '').trim().toLowerCase()})`, start: at, end: at + 0.3, mark: true });
      }
      continue;
    }
    let current = null;
    for (const token of segment.tokens || []) {
      if (/^\[_.*_\]$|^\[_TT_/.test(token.text) || token.id >= 50257 + 100) continue;
      const time = (token.t_dtw >= 0 ? token.t_dtw / 100 : token.offsets.from / 1000) + offset;
      const piece = token.text;
      if (!current || /^\s/.test(piece)) {
        if (current?.text.trim()) words.push(current);
        current = { text: piece.trim(), start: time, end: time };
      } else {
        current.text += piece;
      }
      current.end = Math.max(current.end, time);
    }
    if (current?.text.trim()) words.push(current);
    // A word lasts until the next one starts, at most 1.2 s, and never past its line.
    const first = words.length - (segment.tokens ? words.filter((w) => w.start >= segment.offsets.from / 1000 + offset - 0.5).length : 0);
    for (let i = Math.max(0, first); i < words.length; i += 1) {
      const next = words[i + 1];
      const end = next ? next.start : segmentEnd;
      words[i].end = Math.max(words[i].start + 0.12, Math.min(end, words[i].start + 1.2, segmentEnd));
    }
  }
  // Punctuation said as its own token joins the word before it.
  return words.reduce((list, word) => {
    if (/^[\p{P}]+$/u.test(word.text) && list.length) list.at(-1).text += word.text;
    else list.push(word);
    return list;
  }, []);
}

// Transcribes a section of the source. Word times are returned relative to the source video.
// script: 'roman' (default) hears any language; 'urdu' writes Urdu in its own script; 'english' translates the speech to English.
export async function transcribe(engines, source, dir, { start = 0, duration, name, signal, onProgress, script = 'roman', accuracy = 'best' }) {
  // "Best" uses the large speech model when it is there (much better Urdu and Hindi, about 4x slower); "fast" the small one.
  let model = accuracy !== 'fast' && engines.whisperBigModel ? engines.whisperBigModel : engines.whisperModel;
  const wav = path.join(dir, `${name}.wav`);
  const output = path.join(dir, name);
  const range = duration ? ['-ss', String(start), '-t', String(duration)] : [];
  await run(
    engines.ffmpeg,
    ['-y', '-v', 'error', ...range, '-i', source, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav],
    { signal },
  );
  // Roman captions of Urdu or Hindi speech come from the speech model trained to write Roman Urdu itself,
  // so no words are lost turning Urdu script into Roman. Other languages keep the usual model.
  let language = script === 'urdu' ? 'ur' : 'auto';
  if (script === 'roman' && accuracy !== 'fast' && engines.whisperRomanModel) {
    const heard = await detectLanguage(engines, wav, signal);
    if (ROMAN_URDU_LANGUAGES.has(heard)) {
      model = engines.whisperRomanModel;
      language = 'ur';
    }
  }
  const dtw = /turbo/.test(model) ? 'large.v3.turbo' : /medium/.test(model) ? 'medium' : /small/.test(model) ? 'small' : '';
  await run(
    engines.whisper,
    [
      '-m', model,
      '-f', wav,
      '-l', language,
      ...(script === 'english' ? ['-tr'] : []),
      // A wider search gives fewer wrong words, for a little more time. The Roman Urdu model is 7x slower
      // with it and no better, so it reads straight through.
      '-bs', model === engines.whisperRomanModel ? '1' : '3',
      // Not carrying the last line over stops the engine repeating one phrase, and makes Urdu about 15x faster.
      '-mc', '0',
      '-t', String(config.threads),
      // Exact word times (DTW), so captions land on the word as it is said. It needs flash attention off.
      ...(dtw ? ['-dtw', dtw, '-nfa'] : []),
      '-ojf',
      '-of', output,
      '-np',
      '-pp',
    ],
    {
      signal,
      onLine(line) {
        const match = line.match(/progress\s*=\s*(\d+)%/);
        if (match && onProgress) onProgress(Number(match[1]) / 100);
      },
    },
  );
  const data = JSON.parse(await readFile(`${output}.json`, 'utf8'));
  await rm(wav, { force: true });
  // The language the speech engine heard travels with the words, so Arabic and Persian keep their own script.
  const words = parseWhisperTokens(data, start);
  // Speech written by the Roman Urdu model is in Roman letters; the odd word it leaves in Urdu script is
  // turned into Roman later, and its spellings are made the usual ones (kia → kya).
  if (model === engines.whisperRomanModel) {
    for (const word of words) word.text = usualSpelling(word.text);
    words.language = 'ur-latn';
  } else words.language = data.result?.language || '';
  return words;
}

// Roman Urdu has many spellings for one word; captions use the one people write most.
const USUAL = {
  kia: 'kya', kiya: 'kiya', thaa: 'tha', thee: 'thi', bataa: 'bata', hai: 'hai', hay: 'hai', hain: 'hain', hein: 'hain',
  nahin: 'nahi', nahee: 'nahi', nai: 'nahi', mein: 'mein', main: 'main', raha: 'raha', rha: 'raha', rhi: 'rahi',
  kyun: 'kyun', kiun: 'kyun', kyon: 'kyun', aap: 'aap', ap: 'aap', yaar: 'yaar', yar: 'yaar', bhai: 'bhai', bhaai: 'bhai',
  acha: 'acha', achha: 'acha', accha: 'acha', theek: 'theek', thik: 'theek', abhee: 'abhi', phir: 'phir', fir: 'phir',
  wapis: 'wapas', jaye: 'jaye', jaega: 'jayega', hoga: 'hoga', kar: 'kar', kr: 'kar', karo: 'karo', kro: 'karo',
};
export function usualSpelling(text) {
  return text.replace(/\p{L}+/gu, (piece) => {
    const fix = USUAL[piece.toLowerCase()];
    if (!fix) return piece;
    return piece[0] === piece[0].toUpperCase() && piece[0] !== piece[0].toLowerCase() ? fix[0].toUpperCase() + fix.slice(1) : fix;
  });
}

// Languages the Roman Urdu model writes well: Urdu, and Hindi, which sounds the same when spoken.
const ROMAN_URDU_LANGUAGES = new Set(['ur', 'hi', 'pa']);

// Which language is spoken, using the small model on the first 30 seconds (a few seconds).
async function detectLanguage(engines, wav, signal) {
  let language = '';
  try {
    await run(engines.whisper, ['-m', engines.whisperModel, '-f', wav, '-dl', '-t', String(config.threads)], {
      signal,
      onLine(line) {
        const match = line.match(/auto-detected language:\s*([a-z]+)/);
        if (match) language = match[1];
      },
    });
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  return language;
}

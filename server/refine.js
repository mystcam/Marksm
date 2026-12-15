import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

// Roman Urdu is written many ways. These are the spellings most people read fastest.
export const ROMAN_SPELLING = {
  hy: 'hai', hae: 'hai', hain: 'hain', hn: 'hain',
  nahin: 'nahi', nahee: 'nahi', nhi: 'nahi', nai: 'nahi', nahy: 'nahi', nahe: 'nahi',
  kia: 'kya', kyaa: 'kya', ky: 'kya', kiyaa: 'kiya',
  mai: 'main', mien: 'mein',
  mujhay: 'mujhe', mujhey: 'mujhe', tumhay: 'tumhe', tumhey: 'tumhe', usay: 'usse', isay: 'isse',
  ham: 'hum', aap: 'aap', ap: 'aap',
  yar: 'yaar', yr: 'yaar', yarr: 'yaar', bhae: 'bhai', bhaee: 'bhai', bhayi: 'bhai', bahi: 'bhai',
  achha: 'acha', accha: 'acha', achcha: 'acha', thik: 'theek', thk: 'theek', theak: 'theek',
  kese: 'kaise', kesa: 'kaisa', kesi: 'kaisi', aese: 'aise', esa: 'aisa', aesa: 'aisa', jese: 'jaise', jesa: 'jaisa',
  wo: 'woh', vo: 'woh', voh: 'woh', ye: 'yeh', yah: 'yeh',
  kuchh: 'kuch', kch: 'kuch', bohot: 'bahut', bohat: 'bahut', bht: 'bahut', bahot: 'bahut',
  abhee: 'abhi', abi: 'abhi', bhee: 'bhi', hee: 'hi', sahee: 'sahi',
  kahaan: 'kahan', yahaan: 'yahan', wahaan: 'wahan', jahaan: 'jahan', haa: 'haan',
  kyun: 'kyun', kyon: 'kyun', kyoon: 'kyun', kiun: 'kyun',
  phir: 'phir', fir: 'phir', pher: 'phir', zindagee: 'zindagi', zindgi: 'zindagi', jindagi: 'zindagi',
  zaroori: 'zaroori', zaruri: 'zaroori', jaruri: 'zaroori', sirph: 'sirf', chaahiye: 'chahiye', chahie: 'chahiye', chahiyay: 'chahiye',
  karna: 'karna', krna: 'karna', kro: 'karo', kr: 'kar', rha: 'raha', rhi: 'rahi', rhe: 'rahe', gya: 'gaya', gyi: 'gayi',
  pta: 'pata', pyaar: 'pyar', piyar: 'pyar', dost: 'dost', khaana: 'khana', paani: 'pani', log: 'log',
  bilkul: 'bilkul', bilkol: 'bilkul', shukriya: 'shukriya', shukria: 'shukriya', inshallah: 'InshaAllah', mashallah: 'MashaAllah',
};

// Tags YouTube puts in captions that nobody says.
const NOISE = /^[[(].*[\])]$|^>>+$|^-+$/;

const fixesFile = () => path.join(config.dataDir, 'caption-fixes.json');

// Words you corrected before, remembered so the same mistake is fixed in every new reel.
export async function loadFixes() {
  try {
    return JSON.parse(await readFile(fixesFile(), 'utf8'));
  } catch {
    return {};
  }
}

export async function learnFixes(pairs) {
  const fixes = await loadFixes();
  let learned = 0;
  for (const [wrong, right] of pairs || []) {
    const from = plain(wrong);
    const to = String(right || '').trim().slice(0, 40);
    if (!from || !to || from === plain(to) || from.length > 40) continue;
    fixes[from] = to;
    learned += 1;
  }
  const kept = Object.fromEntries(Object.entries(fixes).slice(-3000));
  if (learned) await writeFile(fixesFile(), JSON.stringify(kept));
  return learned;
}

const plain = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

// Keeps the word's punctuation and capital letter, and swaps only the word itself.
function swap(text, fixes) {
  const match = text.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su);
  if (!match) return text;
  const [, before, core, after] = match;
  const key = core.toLowerCase();
  const better = fixes[key] ?? ROMAN_SPELLING[key];
  if (!better || better === core) return text;
  const cased = core[0] && core[0] === core[0].toUpperCase() && core[0] !== core[0].toLowerCase() ? better[0].toUpperCase() + better.slice(1) : better;
  return before + cased + after;
}

// Text clean-up: noise tags out, stutters joined, and spellings made the usual way.
export function tidyWords(words, fixes = {}) {
  const result = [];
  for (const word of words || []) {
    const text = String(word.text || '').trim();
    if (!text || NOISE.test(text)) continue;
    const better = swap(text, fixes);
    const last = result.at(-1);
    // "the the" or "main main" said in a rush shows once.
    if (last && plain(last.text) === plain(better) && word.start - last.end < 0.25 && plain(better).length > 1) {
      last.end = Math.max(last.end, word.end);
      continue;
    }
    result.push({ ...word, text: better });
  }
  return result;
}

// Moves words onto the voice: a word that starts in a quiet gap waits for the voice to start,
// and a word that runs on into the quiet stops when the voice stops.
export function syncToVoice(words, silences) {
  if (!silences?.length) return words.map((word) => ({ ...word }));
  const quietAt = (time) => silences.find(([a, b]) => time > a + 0.05 && time < b - 0.05);
  const synced = words.map((word) => {
    let { start, end } = word;
    const gapAtStart = quietAt(start);
    if (gapAtStart && gapAtStart[1] - start < 1.2 && gapAtStart[1] < end + 1) start = gapAtStart[1];
    const gapAtEnd = quietAt(end);
    if (gapAtEnd && gapAtEnd[0] > start + 0.1) end = gapAtEnd[0];
    if (end <= start) end = start + Math.max(0.15, word.end - word.start);
    return { ...word, start: round(start), end: round(end) };
  });
  // Words keep their order and never overlap.
  for (let i = 1; i < synced.length; i += 1) {
    const prev = synced[i - 1];
    const word = synced[i];
    if (word.start < prev.start) word.start = prev.start;
    if (prev.end > word.start) prev.end = Math.max(prev.start + 0.08, word.start);
    if (word.end <= word.start) word.end = round(word.start + 0.12);
  }
  return synced;
}

const round = (value) => Math.round(value * 1000) / 1000;

// Pairs of (old word, new word) from lines you edited, when a line kept its number of words.
export function correctionsFrom(before, after) {
  const pairs = [];
  (before || []).forEach((line, i) => {
    const next = after?.[i];
    if (typeof line !== 'string' || typeof next !== 'string') return;
    const a = line.split(/\s+/).filter(Boolean);
    const b = next.split(/\s+/).filter(Boolean);
    if (a.length !== b.length || a.length > 12) return;
    a.forEach((word, n) => {
      if (plain(word) !== plain(b[n]) && plain(b[n])) pairs.push([word, b[n].replace(/[.,!?]+$/, '')]);
    });
  });
  return pairs.slice(0, 50);
}

// Your own library: pictures (game logos, characters, memes) that pop up when their words are said,
// and music that Auto style can put under reels. Kept on this PC until you remove them.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { UserError } from './run.js';

export const LIBRARY_ID = /^lib-[0-9a-f-]{36}$/;
const dir = () => path.join(config.dataDir, 'library');
const listFile = () => path.join(dir(), 'library.json');
const PICTURE = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const SOUND = new Set(['.mp3', '.m4a', '.aac', '.wav', '.ogg']);

export async function listLibrary() {
  try {
    return JSON.parse(await readFile(listFile(), 'utf8'));
  } catch {
    return [];
  }
}

const saveList = async (items) => {
  await mkdir(dir(), { recursive: true });
  await writeFile(listFile(), JSON.stringify(items, null, 1));
};

// Words are what is said ("gta", "franklin", "bruh"); mood is for music: hype, calm or any.
export async function addToLibrary({ kind, name, words, mood, body }) {
  if (!['picture', 'music'].includes(kind)) throw new UserError('Add a picture or a music file.');
  const extension = path.extname(String(name || '')).toLowerCase();
  if (kind === 'picture' && !PICTURE.has(extension)) throw new UserError('Pictures can be PNG, JPG or WEBP.');
  if (kind === 'music' && !SOUND.has(extension)) throw new UserError('Music can be MP3, M4A, AAC, WAV or OGG.');
  if (!Buffer.isBuffer(body) || body.length < 100) throw new UserError('That file is empty.');
  const items = await listLibrary();
  if (items.length >= 300) throw new UserError('The library is full (300 items). Remove some first.');
  const id = `lib-${randomUUID()}`;
  await mkdir(dir(), { recursive: true });
  await writeFile(path.join(dir(), `${id}${extension}`), body);
  const item = {
    id,
    kind,
    name: String(name).slice(0, 80),
    file: `${id}${extension}`,
    words: String(words || '').toLowerCase().split(/[,\n]+/).map((w) => w.trim()).filter((w) => w && w.length <= 40).slice(0, 20),
    mood: ['hype', 'calm', 'any'].includes(mood) ? mood : 'any',
  };
  await saveList([...items, item]);
  return item;
}

export async function removeFromLibrary(id) {
  const items = await listLibrary();
  const item = items.find((entry) => entry.id === id);
  if (!item) throw new UserError('That item is not in your library.');
  await rm(path.join(dir(), item.file), { force: true });
  await saveList(items.filter((entry) => entry.id !== id));
}

export async function libraryPath(id) {
  if (!LIBRARY_ID.test(String(id))) return null;
  const item = (await listLibrary()).find((entry) => entry.id === id);
  const file = item && path.join(dir(), item.file);
  return file && existsSync(file) ? file : null;
}

const plain = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

// Library pictures whose words are said in the reel (one or two-word phrases), at most one every 1.5 s.
export function libraryPopups(words, length, pictures) {
  const found = [];
  let last = -9;
  words.forEach((word, i) => {
    if (found.length >= 8 || word.start > length - 0.3 || word.start - last < 1.5) return;
    const one = plain(word.text);
    const two = words[i + 1] ? `${one} ${plain(words[i + 1].text)}` : '';
    const match = pictures.find((item) => item.words.some((w) => w === one || w === two || (w.length >= 4 && one.startsWith(w))));
    if (!match) return;
    found.push({ at: word.start, item: match });
    last = word.start;
  });
  return found;
}

// A library picture named in the video's title (a game logo, say) is shown at the start of each reel.
export function titlePicture(title, pictures) {
  const text = ` ${plain(title)} `;
  return pictures.find((item) => item.words.some((w) => w.length >= 3 && text.includes(` ${w} `))) || null;
}

// Music for a reel: one that fits the mood, changing from reel to reel.
export function pickMusic(tracks, energy, index) {
  const fitting = tracks.filter((track) => track.mood === 'any' || (energy === 'hype' ? track.mood === 'hype' : track.mood === 'calm'));
  const list = fitting.length ? fitting : tracks;
  return list.length ? list[index % list.length] : null;
}

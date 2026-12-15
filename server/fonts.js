// Fetches caption fonts from Google Fonts and keeps a copy, so each font downloads once.
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_FONT = 'Poppins';
const BUNDLED = { file: 'Poppins-ExtraBold.ttf', name: 'Poppins ExtraBold' };
const WEIGHTS = [800, 700, 900, 400];
const MAX_BYTES = 5 * 1024 * 1024;
const FALLBACK_LIST = [
  'Poppins', 'Montserrat', 'Anton', 'Bebas Neue', 'Oswald', 'Archivo Black', 'Inter', 'Roboto', 'Lilita One',
  'Bangers', 'Luckiest Guy', 'Rubik', 'Outfit', 'Sora', 'Barlow Condensed', 'Fredoka', 'Kanit', 'Teko',
];
const pending = new Map();
let catalog;

export const isFontName = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9 ]{0,59}$/.test(value);

// Reads the name that subtitle rendering must use from inside the font file.
export function readFontName(data) {
  const tables = data.readUInt16BE(4);
  for (let i = 0; i < tables; i += 1) {
    const entry = 12 + i * 16;
    if (data.toString('latin1', entry, entry + 4) !== 'name') continue;
    const table = data.readUInt32BE(entry + 8);
    const count = data.readUInt16BE(table + 2);
    const strings = table + data.readUInt16BE(table + 4);
    const names = {};
    for (let n = 0; n < count; n += 1) {
      const record = table + 6 + n * 12;
      if (data.readUInt16BE(record) !== 3) continue;
      const id = data.readUInt16BE(record + 6);
      const start = strings + data.readUInt16BE(record + 10);
      const raw = Buffer.from(data.subarray(start, start + data.readUInt16BE(record + 8)));
      names[id] = raw.swap16().toString('utf16le');
    }
    return (names[4] || names[1] || '').replace(/[^\w -]/g, '').trim();
  }
  return '';
}

async function downloadFont(family, file) {
  for (const weight of WEIGHTS) {
    const query = encodeURIComponent(family).replace(/%20/g, '+');
    // Without a browser identity, Google Fonts answers with plain TrueType files.
    const css = await fetch(`https://fonts.googleapis.com/css2?family=${query}:wght@${weight}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!css.ok) continue;
    const url = (await css.text()).match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/)?.[1];
    if (!url) continue;
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) continue;
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > MAX_BYTES || data.readUInt32BE(0) !== 0x00010000) continue;
    await writeFile(`${file}.part`, data);
    await rename(`${file}.part`, file);
    return;
  }
  throw new Error(`Google Fonts has no usable "${family}" font`);
}

export async function getFont(engines, requested) {
  if (requested === DEFAULT_FONT) {
    return { file: path.join(engines.fontsDir, BUNDLED.file), name: BUNDLED.name };
  }
  if (!isFontName(requested)) throw new Error('Invalid font name');
  // A font downloaded before is used straight away, without waiting for Google's font list.
  const known = path.join(engines.fontsDir, 'google', `${requested.replace(/ /g, '-')}.ttf`);
  if (existsSync(known)) return { file: known, name: readFontName(await readFile(known)) || requested };
  // Google's font names are case sensitive, but people should not have to type them exactly.
  const lower = requested.toLowerCase();
  const family = (await listFonts()).find((name) => name.toLowerCase() === lower) || requested;
  const dir = path.join(engines.fontsDir, 'google');
  const file = path.join(dir, `${family.replace(/ /g, '-')}.ttf`);
  if (!existsSync(file)) {
    if (!pending.has(file)) {
      pending.set(
        file,
        mkdir(dir, { recursive: true })
          .then(() => downloadFont(family, file))
          .finally(() => pending.delete(file)),
      );
    }
    await pending.get(file);
  }
  return { file, name: readFontName(await readFile(file)) || family };
}

// Google's font list is kept on disk for a week, so it is ready at once instead of downloading every start.
const CATALOG_DAYS = 7;
let catalogFile = '';
export function setFontCache(fontsDir) {
  catalogFile = path.join(fontsDir, 'catalog.json');
}

async function savedCatalog() {
  if (!catalogFile || !existsSync(catalogFile)) return null;
  try {
    const saved = JSON.parse(await readFile(catalogFile, 'utf8'));
    return Array.isArray(saved.fonts) && saved.fonts.length ? saved : null;
  } catch {
    return null;
  }
}

function downloadCatalog() {
  return fetch('https://fonts.google.com/metadata/fonts', { signal: AbortSignal.timeout(30_000) })
    .then((response) => response.text())
    .then(async (text) => {
      const { familyMetadataList: fonts } = JSON.parse(text.slice(text.indexOf('{')));
      const list = fonts
        .filter((font) => font.subsets.includes('latin') && isFontName(font.family))
        .sort((a, b) => a.popularity - b.popularity)
        .map((font) => font.family);
      if (catalogFile) await writeFile(catalogFile, JSON.stringify({ savedAt: Date.now(), fonts: list })).catch(() => {});
      return list;
    });
}

// Returns Latin Google Fonts, most popular first, so Roman captions always display.
export async function listFonts() {
  catalog ||= (async () => {
    const saved = await savedCatalog();
    if (saved) {
      // An old list is still used now and refreshed quietly for next time.
      if (Date.now() - saved.savedAt > CATALOG_DAYS * 86_400_000) downloadCatalog().catch(() => {});
      return saved.fonts;
    }
    return downloadCatalog();
  })().catch(() => {
    catalog = null;
    return FALLBACK_LIST;
  });
  return catalog;
}

// Caption fonts people pick most, downloaded in the background so they are ready when chosen.
export const POPULAR_FONTS = ['Anton', 'Bebas Neue', 'Montserrat', 'Oswald', 'Bangers', 'Archivo Black', 'Luckiest Guy', 'Inter', 'Roboto', 'Cairo', 'Lilita One', 'Russo One'];

export async function warmFonts(engines) {
  for (const name of POPULAR_FONTS) {
    await getFont(engines, name).catch(() => {});
  }
}

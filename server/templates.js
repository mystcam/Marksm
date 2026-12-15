// Templates people save: a reel template (layout, camera, zoom...) or a caption template (style, font, colours...).
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { UserError } from './run.js';

const file = () => path.join(config.dataDir, 'templates.json');
const KINDS = new Set(['reel', 'caption']);
// Only these settings can be saved, and only as plain values.
const ALLOWED = new Set([
  'clips', 'length', 'cameraZoom', 'liveMinutes', 'liveLayout', 'framing', 'quality',
  'captionStyle', 'textColor', 'highlightColor', 'captionPosition', 'captionAlign', 'captionFont', 'captionSize',
  'captionLayout', 'bigWords', 'reelTitle', 'captionsOn', 'captionEffect', 'captionAnimation', 'frameStyle', 'frameColor', 'watermarkText', 'watermarkX', 'watermarkY', 'watermarkOpacity',
]);

async function readAll() {
  if (!existsSync(file())) return [];
  try {
    return JSON.parse(await readFile(file(), 'utf8')).templates || [];
  } catch {
    return [];
  }
}

export const listTemplates = readAll;

export async function saveTemplate({ kind, name, settings }) {
  if (!KINDS.has(kind)) throw new UserError('Choose a reel or caption template.');
  const title = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!title) throw new UserError('Give the template a name.');
  if (!settings || typeof settings !== 'object') throw new UserError('That template has no settings.');
  const clean = {};
  for (const [key, value] of Object.entries(settings)) {
    if (!ALLOWED.has(key)) continue;
    if (['string', 'number', 'boolean'].includes(typeof value) && String(value).length <= 60) clean[key] = value;
  }
  const all = await readAll();
  if (all.length >= 100) throw new UserError('You have 100 templates already. Delete one first.');
  const template = { id: randomUUID(), kind, name: title, settings: clean, createdAt: Date.now() };
  await writeFile(file(), JSON.stringify({ templates: [...all, template] }, null, 2));
  return template;
}

export async function deleteTemplate(id) {
  const all = await readAll();
  await writeFile(file(), JSON.stringify({ templates: all.filter((template) => template.id !== id) }, null, 2));
}

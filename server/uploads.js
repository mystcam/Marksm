// Videos people upload from their own computer, kept until their reels expire.
import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from './config.js';
import { LIBRARY_ID, libraryPath } from './library.js';
import { run, UserError } from './run.js';

export const MAX_UPLOAD_BYTES = 4 * 1024 ** 3;
const EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.avi']);
const AUDIO = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac']);
const IMAGES = new Set(['.png', '.jpg', '.jpeg', '.webp']);
export const MAX_IMAGE_BYTES = 20 * 1024 ** 2;
const root = () => path.join(config.dataDir, 'uploads');
const ID = /^[0-9a-f-]{36}$/;

// Emoji pictures drawn once by the app and kept, used for pop-ups.
export const EMOJI_ID = /^emoji-[0-9a-f]{2,6}(-[0-9a-f]{2,6}){0,4}$/;
export const emojiDir = () => path.join(config.dataDir, 'emoji');

export const uploadPath = (id) => {
  // Pictures and music from your library live in their own folder.
  if (LIBRARY_ID.test(String(id))) return libraryPath(id);
  if (EMOJI_ID.test(String(id))) {
    const file = path.join(emojiDir(), `${id}.png`);
    return Promise.resolve(existsSync(file) ? file : null);
  }
  if (!ID.test(String(id))) return null;
  return readdir(root())
    .then((names) => names.find((name) => name.startsWith(`${id}.`)))
    .then((name) => (name ? path.join(root(), name) : null))
    .catch(() => null);
};

// Saves the request body as a video file, then checks it really is a playable video.
export async function saveUpload(engines, request, name, kind = 'video') {
  const extension = path.extname(String(name || '')).toLowerCase();
  if (kind === 'audio' && !AUDIO.has(extension)) throw new UserError('Upload an MP3, WAV, M4A, AAC, OGG or FLAC file.');
  if (kind === 'video' && !EXTENSIONS.has(extension)) throw new UserError('Upload an MP4, MOV, MKV, WEBM, M4V or AVI video.');
  if (kind === 'image' && !IMAGES.has(extension)) throw new UserError('Upload a PNG, JPG or WEBP picture.');
  const maxBytes = kind === 'image' ? MAX_IMAGE_BYTES : MAX_UPLOAD_BYTES;
  const sizeMessage = kind === 'image' ? 'Pictures can be up to 20 MB.' : 'Videos can be up to 4 GB.';
  if (Number(request.headers['content-length']) > maxBytes) throw new UserError(sizeMessage);
  const declared = Number(request.headers['content-length']);
  await mkdir(root(), { recursive: true });
  const id = randomUUID();
  const file = path.join(root(), `${id}${extension}`);
  let received = 0;
  const enforceLimit = (chunk) => {
    received += chunk.length;
    if (received > maxBytes) {
      const error = new UserError(sizeMessage);
      error.code = 'UPLOAD_TOO_LARGE';
      throw error;
    }
  };
  try {
    await pipeline(request, async function* (source) {
      for await (const chunk of source) {
        enforceLimit(chunk);
        yield chunk;
      }
    }, createWriteStream(file));
    const { stdout } = await run(
      engines.ffprobe,
      ['-v', 'error', '-select_streams', kind === 'audio' ? 'a:0' : 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file],
      { keepStdout: true },
    );
    const data = JSON.parse(stdout);
    const duration = Number(data.format?.duration);
    // A picture has a size but no length.
    if (kind === 'image') {
      if (!data.streams?.[0]?.width) throw new UserError('That file is not a picture that can be shown.');
      return { id, name: path.basename(String(name)).slice(0, 120), width: data.streams[0].width, height: data.streams[0].height };
    }
    if (!data.streams?.length || !duration) throw new UserError(kind === 'audio' ? 'That file is not audio that can be played.' : 'That file is not a video that can be played.');
    return { id, name: path.basename(String(name)).slice(0, 120), duration, width: data.streams[0].width, height: data.streams[0].height };
  } catch (error) {
    await rm(file, { force: true });
    if (error instanceof UserError) throw error;
    if (error?.code === 'UPLOAD_TOO_LARGE') throw new UserError(sizeMessage);
    throw new UserError('That file is not a video that can be played.');
  }
}

// Uploads are removed along with expired reels.
export async function cleanUploads() {
  if (!existsSync(root())) return;
  const now = Date.now();
  for (const name of await readdir(root())) {
    const file = path.join(root(), name);
    const info = await stat(file).catch(() => null);
    if (info && now - info.mtimeMs > config.jobTtlMs) await rm(file, { force: true });
  }
}

// Checks the changes asked for in "Edit reel" and turns them into fields saved on the reel.
// Anything not sent is left as it is. Throws EditError with a message safe to show.
import { ANIMATIONS, EFFECTS, parseCaptionOptions } from './captions.js';
import { isFontName } from './fonts.js';
import { EMOJI_ID } from './uploads.js';
import { LIBRARY_ID } from './library.js';

export class EditError extends Error {}

const isNumber = (value, low, high) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
const fail = (message) => {
  throw new EditError(message);
};

export function checkEdits(body, clip) {
  const edits = {};
  const length = clip.duration;
  const { title, captionPosition, captionLayout, showTitle, watermark, showCaptions, words, trim, audio, voice } = body || {};

  if (title !== undefined) {
    if (typeof title !== 'string' || title.length > 90) fail('Keep the title under 90 characters.');
    const text = title.replace(/\s+/g, ' ').trim();
    edits.hook = text;
    edits.title = text || clip.title;
  }
  if (captionPosition !== undefined) {
    if (!Number.isInteger(captionPosition) || captionPosition < 10 || captionPosition > 85) fail('That caption position is not available.');
    edits.captionPosition = captionPosition;
  }
  if (captionLayout !== undefined) {
    if (!['fixed', 'split'].includes(captionLayout)) fail('That caption layout is not available.');
    edits.captionLayout = captionLayout;
  }
  if (showTitle !== undefined) {
    if (typeof showTitle !== 'boolean') fail('Those options are not available.');
    edits.showTitle = showTitle;
  }
  if (showCaptions !== undefined) {
    if (typeof showCaptions !== 'boolean') fail('Those options are not available.');
    edits.showCaptions = showCaptions;
  }
  if (watermark !== undefined) {
    // The watermark follows the same rules as when a job starts.
    const mark = parseCaptionOptions({
      watermarkText: watermark?.text, watermarkX: watermark?.x, watermarkY: watermark?.y, watermarkOpacity: watermark?.opacity,
    })?.watermark;
    if (!mark) fail('That watermark is not available.');
    edits.watermark = mark;
  }
  if (body?.removePauses !== undefined) {
    if (typeof body.removePauses !== 'boolean') fail('Those options are not available.');
    edits.removePauses = body.removePauses;
  }
  if (body?.progressBar !== undefined) {
    const { on, color = '#ff3d8b' } = body.progressBar || {};
    if (typeof on !== 'boolean' || !/^#[0-9a-f]{6}$/i.test(color)) fail('That progress bar is not available.');
    edits.progressBar = { on, color };
  }
  if (body?.music !== undefined) {
    if (body.music === null) edits.music = null;
    else {
      const { upload, name = 'Music', volume = 0.3, duck = true } = body.music;
      if ((!/^[0-9a-f-]{36}$/.test(String(upload)) && !LIBRARY_ID.test(String(upload))) || !isNumber(volume, 0, 1.5) || typeof duck !== 'boolean') fail('That music is not available.');
      edits.music = { upload, name: String(name).slice(0, 120), volume, duck };
    }
  }
  if (body?.texts !== undefined) {
    if (!Array.isArray(body.texts) || body.texts.length > 30) fail('Up to 30 text layers.');
    edits.texts = body.texts.map((layer) => {
      const { text, x = 50, y = 50, size = 80, color = '#ffffff', start = 0, end = length, anim = 'pop' } = layer || {};
      if (typeof text !== 'string' || text.length > 120) fail('Keep each text under 120 characters.');
      if (!isNumber(x, 0, 100) || !isNumber(y, 0, 100) || !isNumber(size, 24, 220) || !/^#[0-9a-f]{6}$/i.test(color)) fail('One text layer has settings that are not available.');
      if (!isNumber(start, 0, length + 1) || !isNumber(end, 0, length + 1) || end <= start) fail('A text layer needs an end after its start.');
      if (!['none', 'pop', 'fade'].includes(anim)) fail('That text animation is not available.');
      return { text, x, y, size, color, start, end, anim };
    });
  }
  if (body?.images !== undefined) {
    if (!Array.isArray(body.images) || body.images.length > 60) fail('Up to 60 pictures.');
    edits.images = body.images.map((image) => {
      const { upload, name = 'Picture', x = 50, y = 50, w = 0.4, opacity = 1, start = 0, end = length, pop = false, auto = false } = image || {};
      if (!/^[0-9a-f-]{36}$/.test(String(upload)) && !EMOJI_ID.test(String(upload)) && !LIBRARY_ID.test(String(upload))) fail('One picture could not be found.');
      if (!isNumber(x, 0, 100) || !isNumber(y, 0, 100) || !isNumber(w, 0.03, 1.5) || !isNumber(opacity, 0.05, 1)) fail('One picture has settings that are not available.');
      if (!isNumber(start, 0, length + 1) || !isNumber(end, 0, length + 1) || end <= start) fail('A picture needs an end after its start.');
      return { upload, name: String(name).slice(0, 120), x, y, w, opacity, start, end, pop: pop === true, auto: auto === true };
    });
  }
  if (body?.look !== undefined) {
    if (!['none', 'vivid', 'warm', 'cool', 'bw', 'vintage', 'drama'].includes(body.look)) fail('That look is not available.');
    edits.look = body.look;
  }
  if (body?.fade !== undefined) {
    if (!body.fade || typeof body.fade.in !== 'boolean' || typeof body.fade.out !== 'boolean') fail('Those fade settings are not available.');
    edits.fade = { in: body.fade.in, out: body.fade.out };
  }
  if (body?.captionSize !== undefined) {
    if (!['medium', 'big', 'huge'].includes(body.captionSize)) fail('That caption size is not available.');
    edits.captionSize = body.captionSize;
  }
  if (body?.titleY !== undefined) {
    if (body.titleY !== null && !isNumber(body.titleY, 2, 90)) fail('That title position is not available.');
    edits.titleY = body.titleY;
  }
  if (body?.titleScale !== undefined) {
    if (!isNumber(body.titleScale, 0.5, 2)) fail('That title size is not available.');
    edits.titleScale = body.titleScale;
  }
  if (body?.captionFont !== undefined) {
    if (!isFontName(body.captionFont)) fail('That font is not available.');
    edits.captionFont = body.captionFont;
  }
  if (body?.captionEffect !== undefined) {
    if (!Object.hasOwn(EFFECTS, body.captionEffect)) fail('That caption effect is not available.');
    edits.captionEffect = body.captionEffect;
  }
  if (body?.captionAnimation !== undefined) {
    if (!ANIMATIONS.includes(body.captionAnimation)) fail('That caption animation is not available.');
    edits.captionAnimation = body.captionAnimation;
  }
  if (body?.frame !== undefined) {
    const { style, color = '#12d6c5', opacity = 0.86, blur = 12 } = body.frame || {};
    if (!['none', 'border', 'neon', 'box', 'cinema'].includes(style) || !/^#[0-9a-f]{6}$/i.test(color) || !isNumber(opacity, 0.15, 1) || !isNumber(blur, 0, 24)) fail('That frame is not available.');
    edits.frame = { style, color, opacity, blur };
  }
  if (words !== undefined) {
    // Edited caption words: the viewer's own text, each with its time in the reel.
    if (!Array.isArray(words) || words.length > 800) fail('Those captions are too long.');
    edits.words = words.map((word) => {
      if (!word || typeof word.text !== 'string' || word.text.length > 40 || !isNumber(word.start, 0, length) || !isNumber(word.end, 0, length + 1)) {
        fail('One of the caption lines could not be read.');
      }
      return { text: word.text.trim(), start: word.start, end: Math.max(word.end, word.start + 0.05) };
    }).filter((word) => word.text);
  }
  if (trim !== undefined) {
    if (!trim || !isNumber(trim.start, 0, length) || !isNumber(trim.end, 0, length + 0.01) || trim.end - trim.start < 1) {
      fail('Keep at least one second of the reel.');
    }
    edits.trim = { start: trim.start, end: Math.min(trim.end, length) };
  }
  if (audio !== undefined) {
    if (!audio || !isNumber(audio.volume, 0, 2)) fail('That volume is not available.');
    edits.audio = { volume: audio.volume };
  }
  if (voice !== undefined) {
    if (voice === null || !voice.text?.trim()) edits.voice = null;
    else {
      const { text, name = '', rate = 0, volume = 1, at = 0, asCaptions = true } = voice;
      if (typeof text !== 'string' || text.length > 600) fail('Keep the voice text under 600 characters.');
      if (typeof name !== 'string' || name.length > 80) fail('That voice is not available.');
      if (!isNumber(rate, -5, 5) || !isNumber(volume, 0, 2) || !isNumber(at, 0, length) || typeof asCaptions !== 'boolean') {
        fail('Those voice settings are not available.');
      }
      edits.voice = { text: text.trim(), name, rate, volume, at, asCaptions };
    }
  }
  return edits;
}

// Builds an ASS subtitle file with word-by-word highlighted captions and an optional reel title.
import { DEFAULT_FONT, isFontName } from './fonts.js';
import { HOOKS } from './highlights.js';
import { HYPE } from './style.js';

export const CAPTION_STYLES = {
  pink: { active: '#FF3D8B', base: '#FFFFFF', upper: true, scale: 116 },
  pop: { active: '#FFE600', base: '#FFFFFF', upper: true, scale: 116 },
  neon: { active: '#39FF88', base: '#FFFFFF', upper: true, scale: 116 },
  flame: { active: '#FF553A', base: '#FFFFFF', upper: true, scale: 116 },
  clean: { active: '#FFFFFF', base: '#B4B4B4', upper: false, scale: 104 },
};

const ALIGNMENTS = { left: 1, center: 2, right: 3 };
const SIZES = { medium: 92, big: 116, huge: 140 };
const LAYOUTS = new Set(['fixed', 'split']);
const HEX = /^#[0-9a-f]{6}$/i;
const HEIGHT = 1920;
const SPLIT_TOP = 24;
const SPLIT_BOTTOM = 72;
const BELOW_TITLE = 26;
const BIG_WORD_SCALE = 1.35;

// Caption effects. Colours are ASS style colours (alpha, blue, green, red).
export const EFFECTS = {
  none: { outline: '&H00000000', back: '&H78000000', border: 0.076, shadow: 3, tags: '' },
  neon: { outline: 'highlight', back: '&H00000000', border: 0.07, shadow: 0, tags: '{\\blur7}' },
  fire: { outline: '&H00003BFF', back: '&H40008CFF', border: 0.075, shadow: 4, tags: '{\\blur4}' },
  shadow: { outline: '&H00000000', back: '&H30000000', border: 0.05, shadow: 9, tags: '{\\blur1}' },
  // The spoken word sits on a solid block of the highlight colour.
  box: { outline: '&H00000000', back: '&H78000000', border: 0.06, shadow: 2, tags: '' },
  // Red edge and a cyan copy knocked to the side, like a broken screen.
  glitch: { outline: '&H003B3BFF', back: '&H00FFFF00', border: 0.035, shadow: 0, tags: '{\\xshad7\\yshad-3}' },
  // A hard drop shadow in the highlight colour, like an old poster.
  retro: { outline: '&H00000000', back: 'highlight', border: 0.06, shadow: 9, tags: '{\\blur0}' },
  // A very thick black edge, easy to read on any video.
  outline: { outline: '&H00000000', back: '&H00000000', border: 0.14, shadow: 0, tags: '{\\blur0.6}' },
};

// How the spoken word moves when it is said.
export const ANIMATIONS = ['pop', 'bounce', 'jelly', 'flash', 'typewriter', 'fade', 'none'];

// Returns safe caption settings, or null when a value is not allowed.
export function parseCaptionOptions({
  captionStyle = 'pink',
  textColor,
  highlightColor,
  captionPosition = 70,
  captionAlign = 'center',
  captionFont = DEFAULT_FONT,
  captionSize = 'big',
  captionLayout = 'fixed',
  bigWords = true,
  reelTitle = true,
  captionsOn = true,
  captionEffect = 'none',
  captionAnimation = 'pop',
  captionScript = 'roman',
  captionAccuracy = 'best',
  watermarkText = '',
  watermarkX = 50,
  watermarkY = 92,
  watermarkOpacity = 0.5,
} = {}) {
  // A short text watermark, placed anywhere on the reel, from barely visible to solid.
  if (typeof watermarkText !== 'string' || watermarkText.length > 40) return null;
  const inRange = (value, low, high) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
  if (!inRange(watermarkX, 0, 100) || !inRange(watermarkY, 0, 100) || !inRange(watermarkOpacity, 0.1, 1)) return null;
  if (!Object.hasOwn(CAPTION_STYLES, captionStyle)) return null;
  const preset = CAPTION_STYLES[captionStyle];
  const text = textColor ?? preset.base;
  const highlight = highlightColor ?? preset.active;
  const validColor = (value) => typeof value === 'string' && HEX.test(value);
  if (!validColor(text) || !validColor(highlight)) return null;
  if (!Number.isInteger(captionPosition) || captionPosition < 10 || captionPosition > 85) return null;
  if (!Object.hasOwn(ALIGNMENTS, captionAlign) || !isFontName(captionFont)) return null;
  if (!Object.hasOwn(SIZES, captionSize) || !LAYOUTS.has(captionLayout)) return null;
  if (typeof bigWords !== 'boolean' || typeof reelTitle !== 'boolean' || typeof captionsOn !== 'boolean') return null;
  if (!Object.hasOwn(EFFECTS, captionEffect)) return null;
  if (!ANIMATIONS.includes(captionAnimation)) return null;
  if (!['roman', 'urdu', 'english'].includes(captionScript)) return null;
  if (!['best', 'fast'].includes(captionAccuracy)) return null;
  return {
    style: captionStyle,
    text,
    highlight,
    position: captionPosition,
    align: captionAlign,
    font: captionFont,
    size: captionSize,
    layout: captionLayout,
    bigWords,
    title: reelTitle,
    show: captionsOn,
    effect: captionEffect,
    animation: captionAnimation,
    script: captionScript,
    accuracy: captionAccuracy,
    // Urdu script needs a font that has its letters; Nastaliq is how Urdu is usually written.
    ...(captionScript === 'urdu' ? { font: 'Noto Nastaliq Urdu' } : {}),
    watermark: { text: watermarkText.trim(), x: watermarkX, y: watermarkY, opacity: watermarkOpacity },
  };
}

// The spoken word's movement, as ASS tags. s is the style's full size in percent.
export function wordMotion(animation, s) {
  const at = (x, y) => `\\fscx${Math.round(x)}\\fscy${Math.round(y)}`;
  switch (animation) {
    case 'bounce':
      return `${at(s * 0.85, s * 1.25)}\\t(0,90,${at(s * 1.08, s * 0.9)})\\t(90,180,${at(s, s)})`;
    case 'jelly':
      return `${at(s * 1.3, s * 0.75)}\\t(0,80,${at(s * 0.9, s * 1.15)})\\t(80,160,${at(s * 1.05, s * 0.95)})\\t(160,220,${at(s, s)})`;
    case 'flash':
      return `${at(s, s)}\\blur10\\t(0,200,\\blur0)`;
    case 'none':
      return at(100, 100);
    default:
      return `${at(92, 92)}\\t(0,90,${at(s, s)})\\t(90,190,${at(106, 106)})`;
  }
}

// ASS colours are written blue, green, red.
const bgr = (hex) => `${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();
const assColor = (hex) => `&H${bgr(hex)}&`;
const styleColor = (hex) => `&H00${bgr(hex)}`;
const isLight = (hex) =>
  Number.parseInt(hex.slice(1, 3), 16) * 0.299 +
    Number.parseInt(hex.slice(3, 5), 16) * 0.587 +
    Number.parseInt(hex.slice(5, 7), 16) * 0.114 >
  150;

const stamp = (seconds) => {
  const cs = Math.max(0, Math.round(seconds * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor(cs / 6000) % 60;
  const s = Math.floor(cs / 100) % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};

const clean = (text) => text.replace(/[\\{}]/g, '').replace(/\s+/g, ' ').trim();

export function chunkWords(words, { maxWords = 3, maxChars = 18 } = {}) {
  const chunks = [];
  let current = [];
  words.forEach((word, i) => {
    current.push(word);
    const next = words[i + 1];
    const chars = current.map((w) => w.text).join(' ').length;
    const tooLong = next && chars + next.text.length + 1 > maxChars;
    const pause = !next || next.start - word.end > 0.35;
    if (current.length >= maxWords || tooLong || pause || /[.,!?;:،。！？]$/.test(word.text)) {
      chunks.push(current);
      current = [];
    }
  });
  return chunks;
}

// Picks the one word in a caption worth making bigger, if any.
export function findBigWord(chunk) {
  let best = -1;
  let bestScore = 0;
  chunk.forEach((word, index) => {
    const letters = word.text.replace(/[^\p{L}\p{N}]/gu, '');
    let score = 0;
    if (/\d/.test(letters)) score += 3;
    if (HOOKS.test(letters)) score += 3;
    // Shouted words ("no way", "bro", "let's go") are the ones to make big.
    if (HYPE.test(letters.toLowerCase())) score += 4;
    if (/[!?]$/.test(word.text)) score += 1;
    if (letters.length >= 7) score += 2;
    if (score > bestScore) {
      best = index;
      bestScore = score;
    }
  });
  return best;
}

function placement(position, align, size, hasTitle) {
  const percent = hasTitle ? Math.max(position, BELOW_TITLE) : position;
  const centerY = (HEIGHT * percent) / 100;
  // Captions above the middle hang from the top, so a second line grows away from the screen edge.
  const fromTop = percent < 50;
  return {
    alignment: ALIGNMENTS[align] + (fromTop ? 6 : 0),
    marginV: Math.round((fromTop ? centerY : HEIGHT - centerY) - size * 0.65),
  };
}

function wrapTitle(text, maxChars = 22) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + word.length + 1 > maxChars) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines.slice(0, 2).join('\\N');
}

export function buildAss(words, options = parseCaptionOptions(), fontName = 'Poppins ExtraBold', reel = {}) {
  const style = CAPTION_STYLES[options.style];
  const baseColor = assColor(options.text);
  const activeColor = assColor(options.highlight);
  const size = SIZES[options.size];
  const bigSize = Math.round(size * BIG_WORD_SCALE);
  const title = options.title && reel.title ? clean(reel.title) : '';
  const display = (text) => {
    const value = clean(text).replace(/[,;:]+$/, '');
    return style.upper ? value.toLocaleUpperCase() : value;
  };
  const usable = words.filter((w) => display(w.text));
  const events = [];
  const split = options.layout === 'split';
  // Effects change the outline and glow: neon is a blurred outline in the highlight colour, fire a red-orange glow.
  const effect = EFFECTS[options.effect] || EFFECTS.none;
  const outline = effect.outline === 'highlight' ? styleColor(options.highlight) : effect.outline;
  const shadowColor = effect.back === 'highlight' ? styleColor(options.highlight) : effect.back;
  const styleLine = (name, { alignment, marginV }) =>
    `Style: ${name},${fontName},${size},&H00FFFFFF,&H00FFFFFF,${outline},${shadowColor},0,0,0,0,100,100,0,0,1,${Math.round(size * effect.border)},${effect.shadow},${alignment},70,70,${marginV},1`;
  const titleOnTop = Boolean(title) && (options.titleY == null || options.titleY < 20);
  const styles = split
    ? [
        styleLine('Caption', placement(SPLIT_BOTTOM, options.align, size, false)),
        styleLine('CaptionTop', placement(SPLIT_TOP, options.align, size, titleOnTop)),
      ]
    : [styleLine('Caption', placement(options.position, options.align, size, titleOnTop))];

  if (title) {
    const text = style.upper ? title.toLocaleUpperCase() : title;
    const ink = isLight(options.highlight) ? '#000000' : '#FFFFFF';
    const box = styleColor(options.highlight);
    // The title can be resized and moved in Edit reel; by default it sits near the top.
    const scale = Math.min(2, Math.max(0.5, options.titleScale ?? 1));
    styles.push(
      `Style: Title,${fontName},${Math.round(70 * scale)},${styleColor(ink)},${styleColor(ink)},${box},${box},0,0,0,0,100,100,0,0,3,${Math.round(12 * scale)},0,8,70,70,130,1`,
    );
    const place = options.titleY == null ? '' : `{\\an8\\pos(540,${Math.round((HEIGHT * options.titleY) / 100)})}`;
    events.push(`Dialogue: 1,${stamp(0)},${stamp(reel.duration)},Title,,0,0,0,,${place}${wrapTitle(text)}`);
  }

  // Text layers added in the editor: each at its own place, size, colour and time, with an optional animation.
  for (const layer of reel.texts || []) {
    const text = clean(String(layer.text || '')).replace(/\n/g, '\\N');
    if (!text) continue;
    const size = Math.round(Math.min(220, Math.max(24, layer.size || 80)));
    const x = Math.round((1080 * layer.x) / 100);
    const y = Math.round((HEIGHT * layer.y) / 100);
    const color = /^#[0-9a-f]{6}$/i.test(layer.color || '') ? layer.color : '#FFFFFF';
    const animation =
      layer.anim === 'pop' ? '\\fscx60\\fscy60\\t(0,160,\\fscx112\\fscy112)\\t(160,260,\\fscx100\\fscy100)'
      : layer.anim === 'fade' ? '\\fad(250,250)'
      : '';
    if (!styles.some((line) => line.startsWith('Style: Layer,'))) {
      styles.push(`Style: Layer,${fontName},80,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,6,3,5,0,0,0,1`);
    }
    events.push(
      `Dialogue: 3,${stamp(layer.start || 0)},${stamp(layer.end || reel.duration || 3600)},Layer,,0,0,0,,{\\an5\\pos(${x},${y})\\fs${size}\\c${assColor(color)}\\bord${Math.round(size * 0.07)}${animation}}${text}`,
    );
  }

  const mark = options.watermark;
  if (mark?.text) {
    // Opacity becomes ASS transparency, where 00 is solid and FF is invisible.
    const alpha = Math.round((1 - mark.opacity) * 255).toString(16).padStart(2, '0').toUpperCase();
    const x = Math.round((1080 * mark.x) / 100);
    const y = Math.round((1920 * mark.y) / 100);
    styles.push(`Style: Watermark,${fontName},46,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,1,0,1,2,0,5,0,0,0,1`);
    events.push(`Dialogue: 2,${stamp(0)},${stamp(reel.duration || 3600)},Watermark,,0,0,0,,{\\an5\\pos(${x},${y})\\alpha&H${alpha}&}${clean(mark.text)}`);
  }

  const chunks = chunkWords(usable, options.size === 'huge' ? { maxWords: 2, maxChars: 12 } : { maxChars: 16 });
  let onTop = false;
  let sinceFlip = 0;
  chunks.forEach((chunk, chunkIndex) => {
    const bigWord = options.bigWords ? findBigWord(chunk) : -1;
    const sizeTag = (index) => `\\fs${index === bigWord ? bigSize : size}`;
    const eventStyle = split && onTop ? 'CaptionTop' : 'Caption';
    chunk.forEach((word, index) => {
      const next = chunk[index + 1] || chunks[chunkIndex + 1]?.[0];
      // Only one caption may be on screen, so each ends no later than the next word starts.
      const end = chunk[index + 1] ? next.start : Math.min(word.end + 0.18, next?.start ?? Infinity);
      if (end <= word.start) return;
      const text = chunk
        .map((other, otherIndex) => {
          const value = display(other.text);
          // With neon, a coloured word on a glow of the same colour would vanish, so the spoken word gets a white edge.
          const neon = options.effect === 'neon';
          const glow = neon ? `\\3c${activeColor}\\bord${Math.round(size * 0.07)}\\blur7` : '';
          if (otherIndex !== index) {
            const color = otherIndex === bigWord && !neon ? activeColor : baseColor;
            // Typewriter: words not said yet stay hidden.
            const hidden = options.animation === 'typewriter' && otherIndex > index ? '\\alpha&HFF&' : '';
            // Box: the block stays on the spoken word only, so the next words get their normal edge back.
            const unboxed = options.effect === 'box' ? `\\3c&H000000&\\bord${Math.round(size * effect.border)}\\shad${effect.shadow}` : '';
            return `{\\c${color}${glow}${unboxed}${hidden}${sizeTag(otherIndex)}\\fscx100\\fscy100}${value}`;
          }
          const lit = neon ? `\\3c&HFFFFFF&\\bord${Math.round(size * 0.035)}\\blur2` : '';
          // Box: the word turns dark (or light) on a thick block of the highlight colour.
          const boxed = options.effect === 'box' ? `\\3c${activeColor}\\bord${Math.round(size * 0.2)}\\blur0\\shad0` : '';
          const ink = options.effect === 'box' ? (isLight(options.highlight) ? '&H000000&' : '&HFFFFFF&') : activeColor;
          return `{\\c${ink}${lit}${boxed}${sizeTag(otherIndex)}${wordMotion(options.animation, style.scale)}}${value}`;
        })
        .join(' ');
      // Fade in: each new line fades up as its first word is said.
      const fadeIn = options.animation === 'fade' && index === 0 ? '{\\fad(180,0)}' : '';
      events.push(`Dialogue: 0,${stamp(word.start)},${stamp(end)},${eventStyle},,0,0,0,,${effect.tags}${fadeIn}${text}`);
    });
    // Top and bottom take turns, changing at the end of a thought.
    sinceFlip += 1;
    if (/[.!?]$/.test(chunk.at(-1).text) || sinceFlip >= 3) {
      onTop = !onTop;
      sinceFlip = 0;
    }
  });

  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles.join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
}

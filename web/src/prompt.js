// Reads a plain request like "5 short gaming reels, yellow captions with bounce" (English or Roman Urdu)
// and turns it into settings. It runs on this PC; nothing is sent anywhere.

const NUMBERS = { one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4, five: 5, paanch: 5, panch: 5 };

const COLORS = [
  [/\b(yellow|peel[ai]|gold)\b/, '#ffe600', 'Yellow'],
  [/\b(pink|gulabi)\b/, '#ff3d8b', 'Pink'],
  [/\b(teal|turquoise|green|har[ai])\b/, '#12d6c5', 'Teal'],
  [/\b(cyan)\b/, '#31e7ff', 'Cyan'],
  [/\b(blue|neel[ai])\b/, '#438bff', 'Blue'],
  [/\b(red|laal|lal)\b/, '#ff553a', 'Red'],
  [/\b(white|safed)\b/, '#ffffff', 'White'],
  [/\b(purple|magenta|jamni)\b/, '#ff4fd8', 'Magenta'],
  [/\b(orange|narangi)\b/, '#ffb300', 'Orange'],
];

const ANIMATIONS = [
  [/\b(bounc\w*|uchal\w*|jump\w*)\b/, 'bounce', 'Bounce'],
  [/\b(jelly|wobble|wiggle)\b/, 'jelly', 'Jelly'],
  [/\b(flash\w*|blur in)\b/, 'flash', 'Flash'],
  [/\b(typewriter|typing|type in|one by one)\b/, 'typewriter', 'Typewriter'],
  [/\b(fade[- ]in captions?|captions? fade|fading captions?|fade animation)\b/, 'fade', 'Fade in'],
  [/\b(still|no animation|without animation|static)\b/, 'none', 'Still'],
  [/\b(pop|pop up)\b/, 'pop', 'Pop'],
];

const EFFECTS = [
  [/\b(box|boxed captions|highlight box|hormozi)\b/, 'box', 'Box highlight'],
  [/\bglitch\w*\b/, 'glitch', 'Glitch'],
  [/\b(retro|3d|poster)\b/, 'retro', 'Retro 3D'],
  [/\b(thick outline|stroke|thick border|outline)\b/, 'outline', 'Thick outline'],
  [/\b(fire|flame|aag)\b/, 'fire', 'Fire'],
  [/\b(neon|glow\w*)\b/, 'neon', 'Neon glow'],
  [/\b(soft shadow|shadow)\b/, 'shadow', 'Soft shadow'],
];

const FONTS = ['Luckiest Guy', 'Archivo Black', 'Lilita One', 'Russo One', 'Bebas Neue', 'Anton', 'Bangers', 'Montserrat', 'Poppins', 'Oswald', 'Inter', 'Roboto', 'Cairo'];

const LOOKS = [
  [/\b(black and white|black & white|b&w|bw|grayscale)\b/, 'bw', 'Black & white'],
  [/\b(vivid|colourful|colorful|bright)\b/, 'vivid', 'Vivid'],
  [/\bwarm\b/, 'warm', 'Warm'],
  [/\bcool\b/, 'cool', 'Cool'],
  [/\b(vintage|old)\b/, 'vintage', 'Vintage'],
  [/\b(drama|dramatic|cinematic)\b/, 'drama', 'Drama'],
];

const first = (list, text) => list.find(([pattern]) => pattern.test(text));

// Returns { changes, said }: the settings found, and a short line for each one so the person sees what was understood.
export function readPrompt(input) {
  const text = ` ${String(input || '').toLowerCase().replace(/[,.;!]+/g, ' ')} `;
  const changes = {};
  const said = [];
  const items = [];
  const set = (key, value, label) => {
    changes[key] = value;
    said.push(label);
    items.push({ key, label });
  };

  // How many reels.
  const count = text.match(/\b([1-9]|one|two|three|four|five|ek|do|teen|chaa?r|paa?nch)\s+(?:[a-z]+\s+){0,2}(reels?|clips?|shorts|videos?)\b/);
  if (count) {
    const value = Math.min(5, Number(count[1]) || NUMBERS[count[1]] || 3);
    set('clips', value, `${value} reel${value === 1 ? '' : 's'}`);
  }

  // Length.
  if (/\b(whole video|full video|poori video|puri video|entire video)\b/.test(text)) set('length', 'whole', 'Whole video');
  else if (/\b(short|chhot[ia]|chot[ia]|quick)\b/.test(text) && !/\bshort(er)? captions?\b/.test(text)) set('length', 'short', 'Short reels');
  else if (/\b(long|lamb[ia]|longer)\b/.test(text)) set('length', 'long', 'Long reels');
  else if (/\bmedium\b/.test(text)) set('length', 'medium', 'Medium reels');

  // Quality.
  if (/\b4k\b/.test(text)) set('quality', '4k', '4K');
  else if (/\b1080p?\b/.test(text)) set('quality', 'hd', '1080p');

  // Live streams.
  if (/\b(whole|full|poori|puri|entire) stream\b/.test(text)) set('liveMinutes', 0, 'Whole stream');
  else if (/\b(last hour|1 hour|ek ghant[ae])\b/.test(text)) set('liveMinutes', 60, 'Last hour of the stream');
  else if (/\b15 ?min/.test(text)) set('liveMinutes', 15, 'Last 15 min');
  else if (/\b30 ?min/.test(text)) set('liveMinutes', 30, 'Last 30 min');

  // Reel style.
  if (/\b(gaming|gamer|game|facecam|cam on top|camera on top|streamer|top and bottom layout)\b/.test(text)) set('reelStyle', 'gaming', 'Gaming: cam on top, game below');
  else if (/\bpodcast\b/.test(text)) set('reelStyle', 'podcast', 'Podcast style');
  else if (/\b(kids?|children|child|learning|educational|education|study|lesson)\b/.test(text)) set('reelStyle', 'kids', 'Kids learning style');
  else if (/\b(sports?|football|cricket|match)\b/.test(text)) set('reelStyle', 'sports', 'Sports style');
  else if (/\b(talking head|vlog|speaker)\b/.test(text)) set('reelStyle', 'talking', 'Talking head');
  else if (/\b(steady|still camera|centre|center camera)\b/.test(text)) set('reelStyle', 'still', 'Steady centre');

  // Captions on or off, and the title.
  if (/\b(no|without|off|bina|band) captions?\b|\bcaptions? (off|nahi|band)\b/.test(text)) set('captionsOn', false, 'No captions');
  else if (/\bcaptions? on\b/.test(text)) set('captionsOn', true, 'Captions on');
  if (/\b(no|without|bina) title\b|\btitle (off|nahi)\b/.test(text)) set('reelTitle', false, 'No title');
  else if (/\b(with|add) (a )?title\b|\btitle on\b/.test(text)) set('reelTitle', true, 'Title on');

  // Caption look.
  const color = first(COLORS, text.replace(/\b(neon|cinema) (frame|border)\b/g, '').replace(/\bblack (and|&) white\b/g, ''));
  if (color && !/\b(frame|border) (colou?r )?(in )?\w+\b/.test(text)) set('highlightColor', color[1], `${color[2]} highlight`);
  const animation = first(ANIMATIONS, text.replace(/\bpop[- ]?ups?\b/g, ''));
  if (animation) set('captionAnimation', animation[1], `${animation[2]} animation`);
  const effectText = text.replace(/\b(neon|glow\w*) (frame|border)\b/g, '').replace(/\bfade (in|out) (video|reel)\b/g, '');
  const effect = first(EFFECTS, effectText);
  if (effect) set('captionEffect', effect[1], `${effect[2]} effect`);
  const font = FONTS.find((name) => text.includes(` ${name.toLowerCase()}`) || text.includes(name.toLowerCase().split(' ')[0] + ' font'));
  if (font) set('captionFont', font, `${font} font`);
  if (/\b(huge|very big|bohat bar[ae]|bahut bar[ae]|giant) (text|captions?|words?)\b|\bhuge\b/.test(text)) set('captionSize', 'huge', 'Huge captions');
  else if (/\b(big|bar[ae]) (text|captions?|words?)\b/.test(text)) set('captionSize', 'big', 'Big captions');
  else if (/\b(small|chhot[ae]|smaller) (text|captions?|words?)\b/.test(text)) set('captionSize', 'medium', 'Smaller captions');
  if (/\b(top and bottom captions|split captions|captions top and bottom)\b/.test(text)) set('captionLayout', 'split', 'Captions top and bottom');
  else if (/\b(captions? (at|on|in)? ?(the )?top|upar captions?|captions? upar)\b/.test(text)) set('captionPosition', 18, 'Captions at the top');
  else if (/\b(captions? (in|at)? ?(the )?(middle|cent(er|re))|beech|centered captions)\b/.test(text)) set('captionPosition', 50, 'Captions in the middle');
  else if (/\b(captions? (at|on)? ?(the )?bottom|neeche|niche)\b/.test(text)) set('captionPosition', 70, 'Captions at the bottom');

  // Frame.
  const frame = text.match(/\b(neon|cinema|boxed?|border)\s*(frame|border|bars)\b|\bcinema bars\b|\bno frame\b/);
  if (frame) {
    const value = /no frame/.test(frame[0]) ? 'none' : /neon/.test(frame[0]) ? 'neon' : /cinema/.test(frame[0]) ? 'cinema' : /box/.test(frame[0]) ? 'box' : 'border';
    set('frameStyle', value, value === 'none' ? 'No frame' : `${value[0].toUpperCase()}${value.slice(1)} frame`);
  }
  if (/\bframe\b|\bborder\b/.test(text)) {
    const frameColor = first(COLORS, text);
    if (frameColor) set('frameColor', frameColor[1], `${frameColor[2]} frame`);
  }

  // Extras.
  if (/\b(remove|cut|hatao|without) (the )?(silences?|pauses?|quiet parts?|khamoshi)\b|\bno (silences?|pauses?)\b/.test(text)) set('removePauses', true, 'Silences removed');
  if (/\bprogress bar\b/.test(text)) set('progressOn', !/\bno progress bar\b/.test(text), /\bno progress bar\b/.test(text) ? 'No progress bar' : 'Progress bar');

  // Editor only.
  const look = first(LOOKS, text);
  if (look) set('look', look[1], `${look[2]} look`);
  if (/\bfade in\b(?! captions?)/.test(text) && changes.captionAnimation !== 'fade') set('fadeIn', true, 'Fade in');
  if (/\bfade out\b|\bfade in and out\b/.test(text)) set('fadeOut', true, 'Fade out');
  if (/\b(pop-?ups?|emojis?|stickers?)\b/.test(text)) set('popups', true, 'Pop-ups on spoken words');
  if (/\b(refine|fix|clean) (the )?captions?\b|\bcaptions? (theek|sahi) (karo|kro)\b/.test(text)) set('refine', true, 'Refine captions');

  return { changes, said, items };
}

export const MAKER_SUGGESTIONS = [
  '5 short gaming reels, teal frame',
  'Cyan captions with bounce',
  'Box frame with soft blur',
  'Neon blue captions, no title',
  'Whole stream, 4K, long reels',
  'Typewriter captions in the middle',
  'Teal frame, cyan highlights',
  'Remove silences and add a progress bar',
  'Podcast, minimal small captions',
  'Kids learning, clear cyan captions',
];

export const EDITOR_SUGGESTIONS = [
  'Add emoji pop-ups',
  'Refine captions',
  'Box frame with soft blur',
  'Vivid look, fade in and out',
  'Glitch effect, Bebas font',
  'No title, captions at the top',
  'Remove silences and add a progress bar',
  'Cyan frame, captions at the top',
];

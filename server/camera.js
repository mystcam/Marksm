// Pure maths for the moving 9:16 crop and the punch-in zooms.
const round = (n) => Number(n.toFixed(4));
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
};

// Each move eases a value by `delta` from time `at` over `dur` seconds.
export function movesToExpr(base, moves, time) {
  return moves.reduce((expr, { at, dur, delta }) => {
    const u = `clip((${time}-${round(at)})/${round(dur)},0,1)`;
    return `${expr}+(${round(delta)})*pow(${u},2)*(3-2*${u})`;
  }, String(round(base)));
}

const CUT_SECONDS = 0.034;
const focusFor = (faceY) => round(clamp(faceY - 0.08, 0.15, 0.6));

// Splits the path into stretches that show one person in one shot.
function splitRuns(known) {
  const runs = [];
  for (const sample of known) {
    const last = runs.at(-1)?.[0];
    if (last && last.shot === sample.shot && last.track === sample.track) runs.at(-1).push(sample);
    else runs.push([sample]);
  }
  return runs;
}

// Cuts with every shot or speaker change, and only glides when one person really moves.
export function buildCameraPath(samples, { cuts = [], deadZone = 0.07, cutJump = 0.2, glide = 1 } = {}) {
  const known = samples.filter((s) => s.x != null);
  if (!known.length) return { startX: 0.5, startFocus: focusFor(0.4), moves: [], focusMoves: [] };

  const runs = splitRuns(known);
  const opening = (run) => median(run.slice(0, 4).map((s) => s.x));
  const framing = (run) => focusFor(median(run.map((s) => s.y)));
  const startX = opening(runs[0]);
  const startFocus = framing(runs[0]);
  const moves = [];
  const focusMoves = [];
  let held = startX;
  let heldFocus = startFocus;

  runs.forEach((run, index) => {
    if (index > 0) {
      const newShot = run[0].shot !== runs[index - 1][0].shot;
      const when = newShot && run[0].shot > 0 ? cuts[run[0].shot - 1] : run[0].t;
      const at = Math.max(0, when - CUT_SECONDS);
      const target = opening(run);
      const focus = framing(run);
      if (Math.abs(target - held) >= 0.01) moves.push({ at, dur: CUT_SECONDS, delta: target - held });
      if (Math.abs(focus - heldFocus) >= 0.01) focusMoves.push({ at, dur: CUT_SECONDS, delta: focus - heldFocus });
      held = target;
      heldFocus = focus;
    }

    const smoothed = run.map((sample, i) => ({
      t: sample.t,
      x: median(run.slice(Math.max(0, i - 2), i + 3).map((s) => s.x)),
    }));
    const runEnd = run.at(-1).t;
    let nextMove = run[0].t + 0.8;
    smoothed.forEach((sample, i) => {
      const change = sample.x - held;
      if (Math.abs(change) < deadZone || sample.t < nextMove) return;
      const confirmed = smoothed.slice(i, i + 3);
      if (confirmed.length > 1 && !confirmed.every((s) => Math.abs(s.x - held) >= deadZone)) return;
      const cut = Math.abs(change) >= cutJump;
      if (!cut && sample.t + glide > runEnd) return;
      moves.push({ at: sample.t, dur: cut ? CUT_SECONDS : glide, delta: change });
      held = sample.x;
      nextMove = sample.t + (cut ? 0.8 : glide + 0.5);
    });
  });
  return { startX, startFocus, moves: moves.slice(0, 80), focusMoves: focusMoves.slice(0, 40) };
}

function emphasis(word) {
  const text = word.text.toLowerCase();
  let score = Math.min(text.replace(/\W/g, '').length, 10) / 10;
  if (/\d/.test(text)) score += 0.8;
  if (/[!?]$/.test(text)) score += 0.6;
  if (/\b(never|always|everything|nothing|million|billion|crazy|insane|secret|money|best|worst)\b/.test(text)) score += 1;
  return score;
}

export const ZOOM_LEVELS = {
  off: null,
  subtle: { opening: 0.04, amounts: [0.06, 0.09], zoomIn: 0.4, zoomOut: 0.7 },
  punchy: { opening: 0.1, amounts: [0.14, 0.2], zoomIn: 0.18, zoomOut: 0.4 },
};
const ZOOM_HOLD = 1.7;

export function buildZoomPath(words, duration, { level = 'punchy', cuts = [] } = {}) {
  const preset = ZOOM_LEVELS[level];
  if (!preset) return { base: 1, moves: [] };
  const moves = [];
  // Every reel opens with a slow-feeling settle from a tighter frame.
  moves.push({ at: 0, dur: 0.7, delta: -preset.opening });
  const ranked = words
    .map((word, i) => ({
      t: word.start,
      score: emphasis(word) + (i && word.start - words[i - 1].end > 0.3 ? 0.4 : 0),
    }))
    .filter((w) => w.t > 1.5 && w.t < duration - 2.5)
    .sort((a, b) => b.score - a.score);

  const chosen = [];
  for (const candidate of ranked) {
    if (chosen.length >= Math.ceil(duration / 5)) break;
    if (chosen.every((c) => Math.abs(c.t - candidate.t) >= 3.6)) chosen.push(candidate);
  }
  if (!words.length) {
    for (let t = 4; t < duration - 2.5; t += 6) chosen.push({ t });
  }
  chosen
    .sort((a, b) => a.t - b.t)
    .forEach(({ t }, i) => {
      const amount = preset.amounts[i % 2];
      moves.push({ at: Math.max(0, t - preset.zoomIn / 2), dur: preset.zoomIn, delta: amount });
      // A cut in the video hides the zoom going back out.
      const cut = cuts.find((time) => time > t + preset.zoomIn && time < t + ZOOM_HOLD + preset.zoomOut);
      if (cut) moves.push({ at: cut - CUT_SECONDS, dur: CUT_SECONDS, delta: -amount });
      else moves.push({ at: t + ZOOM_HOLD, dur: preset.zoomOut, delta: -amount });
    });
  return { base: 1 + preset.opening, moves };
}

export function cropGeometry(width, height) {
  const even = (n) => Math.floor(n / 2) * 2;
  if (width / height > 9 / 16) return { w: even((height * 9) / 16), h: even(height) };
  return { w: even(width), h: even((width * 16) / 9) };
}

// Reel sizes for the streamer layout: the facecam on top, the game underneath.
export const STACK = { width: 1080, top: 640, bottom: 1280 };
// Reel sizes as a multiple of 1080x1920: 4K is twice as wide and tall.
export const REEL_SIZES = { hd: 1, '4k': 2 };
const even = (value) => Math.max(2, Math.floor(value / 2) * 2);
const middle = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

// Finds a small facecam that stays in one place, as in game streams. Returns null for a normal camera shot.
// The top panel when no facecam is found: around the most-seen face if there is one, else the middle of the game.
// Shapes are shares of the frame, sized to suit a top panel about as wide as it is tall.
export function gameFocus(samples) {
  const faces = samples.filter((sample) => sample.x != null && sample.w);
  if (faces.length >= 3) {
    const x = middle(faces.map((s) => s.x));
    const y = middle(faces.map((s) => s.y));
    const w = Math.min(0.5, Math.max(0.2, middle(faces.map((s) => s.w)) * 3));
    const h = Math.min(0.9, w * 1.6);
    return { x: clamp(x - w / 2, 0, 1 - w), y: clamp(y - h * 0.45, 0, 1 - h), w, h };
  }
  return { x: 0.3, y: 0.18, w: 0.4, h: 0.63 };
}

// How the person is shown in a clip, read from where faces are over time: a facecam in a corner,
// someone talking to the camera, small or moving faces, or no face at all (gameplay, action).
export function howPresented(samples, facecam) {
  const seen = samples.filter((sample) => sample.x !== null && sample.w);
  if (facecam) return 'Facecam in a corner: cam on top, game below';
  if (seen.length < samples.length * 0.3) return 'No face on screen: following the action';
  const widths = seen.map((s) => s.w).sort((a, b) => a - b);
  const typical = widths[Math.floor(widths.length / 2)];
  return typical > 0.16 ? 'Talking to the camera: keeping the face in frame' : 'Small or moving faces: following the action';
}

export function findFacecam(samples, width, height, { loose = false } = {}) {
  const seen = samples.filter((sample) => sample.x !== null && sample.w);
  if (seen.length < Math.max(3, samples.length * 0.4)) return null;
  const x = middle(seen.map((s) => s.x));
  const y = middle(seen.map((s) => s.y));
  const w = middle(seen.map((s) => s.w));
  const h = middle(seen.map((s) => s.h));
  // A big face fills the shot, so it is a camera stream rather than a game with a facecam.
  if (w > (loose ? 0.3 : 0.16)) return null;
  const steady = seen.filter((s) => Math.abs(s.x - x) < 0.06 && Math.abs(s.y - y) < 0.08).length;
  if (steady < seen.length * (loose ? 0.5 : 0.7)) return null;
  // Only the facecam is kept, with the face in the middle, even when the cam sits in a corner of the screen.
  const cx = x * width;
  const cy = y * height;
  const cw = even(Math.min(w * width * 3, 2 * cx, 2 * (width - cx)));
  const ch = even(Math.min(h * height * 2.6, cy / 0.45, (height - cy) / 0.55));
  return { w: cw, h: ch, x: even(cx - cw / 2), y: even(cy - ch * 0.45) };
}

// Turns a hand-made split into pixel crops. Each box is { x, y, w } as shares of the frame;
// its height follows from the panel's shape, and it is kept inside the frame.
export function splitCrops(width, height, split) {
  const box = (part, panelHeight) => {
    const ratio = STACK.width / panelHeight;
    let w = clamp(part.w, 0.02, 1) * width;
    let h = w / ratio;
    if (h > height) {
      h = height;
      w = h * ratio;
    }
    w = even(Math.min(w, width));
    h = even(Math.min(h, height));
    const spot = (value) => Math.floor(value / 2) * 2;
    return { w, h, x: spot(clamp(part.x * width, 0, width - w)), y: spot(clamp(part.y * height, 0, height - h)) };
  };
  return { top: box(split.top, STACK.top), bottom: box(split.bottom, STACK.bottom) };
}

// A free crop box { x, y, w, h } as shares of the frame, in even pixels inside the frame.
export function boxPixels(width, height, box) {
  const w = even(clamp(box.w, 0.02, 1) * width);
  const h = even(clamp(box.h, 0.02, 1) * height);
  const spot = (value) => Math.floor(value / 2) * 2;
  return { w, h, x: spot(clamp(box.x * width, 0, width - w)), y: spot(clamp(box.y * height, 0, height - h)) };
}

// Two stacked panels from free crop boxes. Each crop is shown whole, centred, over a soft blurred copy
// of itself, so any shape fits: a 16:9 game keeps its full width and nothing is squashed.
export function buildPanelsFilter({ width, height, top, bottom, topShare = 0.5, hasCaptions, k = 1 }) {
  const W = STACK.width * k;
  const T = even(1920 * k * clamp(topShare, 0.25, 0.75));
  const B = 1920 * k - T;
  const panel = (name, box, h) => {
    const crop = boxPixels(width, height, box);
    return [
      `[${name}]crop=${crop.w}:${crop.h}:${crop.x}:${crop.y},split=2[${name}f][${name}b]`,
      `[${name}b]scale=${even(W / 4)}:${even(h / 4)}:force_original_aspect_ratio=increase,crop=${even(W / 4)}:${even(h / 4)},boxblur=5:2,eq=brightness=-0.12,scale=${W}:${h}[${name}back]`,
      `[${name}f]scale=${W}:${h}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[${name}front]`,
      `[${name}back][${name}front]overlay=(W-w)/2:(H-h)/2[${name}panel]`,
    ];
  };
  const steps = ['setsar=1', 'unsharp=5:5:0.55:5:5:0'];
  if (hasCaptions) steps.push('ass=captions.ass:fontsdir=fonts');
  steps.push('format=yuv420p');
  return [
    '[0:v]fps=30,split=2[a][b]',
    ...panel('a', top, T),
    ...panel('b', bottom, B),
    `[apanel][bpanel]vstack=2,${steps.join(',')}[v]`,
  ].join(';\n');
}

// The whole frame, as a crop box.
export const FULL_FRAME = { x: 0, y: 0, w: 1, h: 1 };

// A stream with no cam: the whole 16:9 game in the middle over a blurred copy of itself,
// with room for the title above and the captions below. Nothing is cropped away.
export function buildGameFilter({ hasCaptions, k = 1 }) {
  const W = STACK.width * k;
  const H = 1920 * k;
  const steps = ['setsar=1', 'unsharp=5:5:0.55:5:5:0'];
  if (hasCaptions) steps.push('ass=captions.ass:fontsdir=fonts');
  steps.push('format=yuv420p');
  return [
    '[0:v]fps=30,split=2[f][b]',
    `[b]scale=${even(W / 4)}:${even(H / 4)}:force_original_aspect_ratio=increase,crop=${even(W / 4)}:${even(H / 4)},boxblur=8:3,eq=brightness=-0.2:saturation=1.2,scale=${W}:${H}[back]`,
    `[f]scale=${W}:-2:flags=lanczos,setsar=1[front]`,
    `[back][front]overlay=(W-w)/2:(H-h)/2,${steps.join(',')}[v]`,
  ].join(';\n');
}

// The reel made from two hand-picked areas: one on top, one underneath.
export function buildSplitFilter({ width, height, split, hasCaptions, k = 1 }) {
  const { top, bottom } = splitCrops(width, height, split);
  const steps = ['setsar=1', 'unsharp=5:5:0.55:5:5:0'];
  if (hasCaptions) steps.push('ass=captions.ass:fontsdir=fonts');
  steps.push('format=yuv420p');
  return [
    '[0:v]fps=30,split=2[a][b]',
    `[a]crop=${top.w}:${top.h}:${top.x}:${top.y},scale=${STACK.width * k}:${STACK.top * k}:flags=lanczos[top]`,
    `[b]crop=${bottom.w}:${bottom.h}:${bottom.x}:${bottom.y},scale=${STACK.width * k}:${STACK.bottom * k}:flags=lanczos[bottom]`,
    `[top][bottom]vstack=2,${steps.join(',')}[v]`,
  ].join(';\n');
}

export function buildStackFilter({ width, height, facecam, hasCaptions, k = 1 }) {
  const ratio = STACK.width / STACK.bottom;
  const gh = even(height);
  const gw = even(Math.min(width, gh * ratio));
  const game = { w: gw, h: even(gw / ratio), x: even((width - gw) / 2) };
  game.y = even((height - game.h) / 2);
  const steps = ['setsar=1', 'unsharp=5:5:0.55:5:5:0'];
  if (hasCaptions) steps.push('ass=captions.ass:fontsdir=fonts');
  steps.push('format=yuv420p');
  const [W, T, B] = [STACK.width * k, STACK.top * k, STACK.bottom * k];
  return [
    '[0:v]fps=30,split=2[cam][game]',
    `[cam]crop=${facecam.w}:${facecam.h}:${facecam.x}:${facecam.y},split=2[face][fill]`,
    // The cam fills the panel height, centred, and any space beside it shows a soft blurred copy of the cam.
    `[fill]scale=${even(W / 4)}:${even(T / 4)}:force_original_aspect_ratio=increase,crop=${even(W / 4)}:${even(T / 4)},boxblur=6:2,eq=brightness=-0.08,scale=${W}:${T}[back]`,
    `[face]scale=${W}:${T}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[front]`,
    '[back][front]overlay=(W-w)/2:(H-h)/2[top]',
    `[game]crop=${game.w}:${game.h}:${game.x}:${game.y},scale=${W}:${B}:flags=lanczos[bottom]`,
    `[top][bottom]vstack=2,${steps.join(',')}[v]`,
  ].join(';\n');
}

export function buildFilter({ width, height, camera, zoom, hasCaptions, k = 1 }) {
  const crop = cropGeometry(width, height);
  const room = width - crop.w;
  const toPixels = (x) => x * width;
  const start = clamp(toPixels(camera.startX) - crop.w / 2, 0, room);
  const moves = camera.moves.map((m) => ({ ...m, delta: m.delta * width }));
  const x = `max(0,min(${room},${movesToExpr(start, moves, 't')}))`;
  const y = Math.floor((height - crop.h) / 2);
  const zoomExpr = `max(1,${movesToExpr(zoom.base, zoom.moves, '(on/30)')})`;
  const focusY = movesToExpr(camera.startFocus, camera.focusMoves, '(on/30)');
  const steps = [
    'fps=30',
    `crop=${crop.w}:${crop.h}:'${x}':${y}`,
    // 1080p reels zoom from a larger frame for smoother punch-ins; a 4K frame is already large enough.
    k > 1 ? `scale=${1080 * k}:${1920 * k}:flags=lanczos` : 'scale=1440:2560:flags=lanczos',
    `zoompan=z='${zoomExpr}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)*(${focusY})':d=1:s=${1080 * k}x${1920 * k}:fps=30`,
    'setsar=1',
    'unsharp=5:5:0.55:5:5:0',
  ];
  if (hasCaptions) steps.push('ass=captions.ass:fontsdir=fonts');
  steps.push('format=yuv420p');
  return `[0:v]${steps.join(',')}[v]`;
}

// Frames drawn around the reel: a border, a neon glow, the video as a boxed card, or cinema bars.
export const FRAME_STYLES = ['none', 'border', 'neon', 'box', 'cinema'];

export function frameSteps(style, color, k = 1) {
  const hex = /^#[0-9a-f]{6}$/i.test(color || '') ? color.slice(1) : 'FF3D8B';
  const c = (alpha) => `0x${hex}@${alpha}`;
  const t = (px) => Math.round(px * k);
  const edge = (alpha, thick) => `drawbox=x=0:y=0:w=iw:h=ih:color=${c(alpha)}:t=${t(thick)}`;
  switch (style) {
    case 'border':
      return [edge(1, 22)];
    case 'neon':
      // Layers of the colour, faint and wide to bright and thin, read as a glowing tube.
      return [edge(0.18, 64), edge(0.32, 40), edge(0.6, 22), edge(1, 12), `drawbox=x=${t(8)}:y=${t(8)}:w=iw-${t(16)}:h=ih-${t(16)}:color=white@0.85:t=${t(3)}`];
    case 'cinema':
      return [`drawbox=x=0:y=0:w=iw:h=${t(210)}:color=black@1:t=fill`, `drawbox=x=0:y=ih-${t(210)}:w=iw:h=${t(210)}:color=black@1:t=fill`];
    default:
      return [];
  }
}

// The parts of a reel to keep, as an expression ffmpeg's select filters understand.
export const keepExpression = (keep) => keep.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join('+');

// Pauses longer than this between words are cut down, leaving a short breath on each side.
const LONG_PAUSE = 0.55;
const BREATH = 0.12;

// The stretches of a reel to keep when silences are removed. Returns null when there is little to remove.
export function keepSpeech(words, duration) {
  const spoken = (words || []).filter((w) => w.end > 0 && w.start < duration).sort((a, b) => a.start - b.start);
  if (spoken.length < 3) return null;
  const keep = [];
  let from = 0;
  for (let i = 0; i < spoken.length - 1; i += 1) {
    const gapStart = spoken[i].end + BREATH;
    const gapEnd = spoken[i + 1].start - BREATH;
    if (gapEnd - gapStart >= LONG_PAUSE - 2 * BREATH && spoken[i + 1].start - spoken[i].end >= LONG_PAUSE) {
      keep.push([from, gapStart]);
      from = gapEnd;
    }
  }
  // A long quiet ending is trimmed too.
  keep.push([from, Math.min(duration, spoken.at(-1).end + 0.45)]);
  const kept = keep.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);
  return duration - kept >= 0.5 ? keep.filter(([a, b]) => b - a > 0.05) : null;
}

// The parts to keep from silences found in the sound: each long silence shrinks to a short breath on each side.
export function keepFromSilences(silences, duration) {
  const keep = [];
  let from = 0;
  for (const [start, end] of silences) {
    const quietEnd = Math.min(end, duration);
    if (quietEnd - start < LONG_PAUSE) continue;
    const cutFrom = Math.max(from, start + BREATH);
    const cutTo = quietEnd >= duration - 0.05 ? duration : quietEnd - BREATH;
    if (cutTo - cutFrom < 0.2) continue;
    if (cutFrom > from) keep.push([from, cutFrom]);
    from = cutTo;
  }
  if (from < duration - 0.05) keep.push([from, duration]);
  const kept = keep.reduce((sum, [a, b]) => sum + (b - a), 0);
  return keep.length && duration - kept >= 0.5 && kept >= 1 ? keep : null;
}

// Adds the frame, the captions, any cuts and the progress bar to a finished picture graph that ends in [v].
// Cuts come after the captions, so captions stay in step; the bar comes last, so it fills over the cut reel.
// Colour looks for the whole reel.
export const LOOKS = {
  none: [],
  vivid: ['eq=saturation=1.35:contrast=1.08'],
  warm: ['colorbalance=rs=0.08:gs=0.02:bs=-0.08', 'eq=saturation=1.1'],
  cool: ['colorbalance=rs=-0.07:bs=0.09', 'eq=saturation=1.05'],
  bw: ['hue=s=0', 'eq=contrast=1.12'],
  vintage: ['curves=preset=vintage', 'eq=saturation=0.85'],
  drama: ['eq=contrast=1.25:saturation=0.9:brightness=-0.03'],
};

export function decorate(filter, { style = 'none', color, opacity = 0.86, blur = 12, hasCaptions, k = 1, keep = null, progress = null, total = 0, look = 'none', fade = null, flashes = [] }) {
  if (!filter.endsWith('[v]')) return filter;
  // A colour look goes on the picture first, so the frame and captions keep their own colours.
  // Impact flashes: a short bright, punchy burst at each moment, before any silences are cut.
  const looks = [
    ...(LOOKS[look] || []),
    ...flashes.map((t) => `eq=brightness=0.22:contrast=1.25:saturation=1.5:enable='between(t,${t.toFixed(2)},${(t + 0.12).toFixed(2)})'`),
  ];
  const base = looks.length ? `${filter.slice(0, -3)},${looks.join(',')}[base]` : `${filter.slice(0, -3)}[base]`;
  const fades = [
    ...(fade?.in ? ['fade=t=in:st=0:d=0.4'] : []),
    ...(fade?.out && total > 1 ? [`fade=t=out:st=${(total - 0.4).toFixed(3)}:d=0.4`] : []),
  ];
  const barHex = /^#[0-9a-f]{6}$/i.test(progress?.color || '') ? progress.color.slice(1) : 'FF3D8B';
  const finish = [
    ...(hasCaptions ? ['ass=captions.ass:fontsdir=fonts'] : []),
    ...(keep ? [`select='${keepExpression(keep)}'`, 'setpts=N/30/TB'] : []),
    ...(progress?.on && total > 0
      ? [`drawbox=x=0:y=ih-${Math.round(14 * k)}:w='iw*min(1,t/${total.toFixed(3)})':h=${Math.round(14 * k)}:color=0x${barHex}@0.95:t=fill`]
      : []),
    ...fades,
    'format=yuv420p',
  ].join(',');
  if (style === 'box') {
    // The video shrinks into a card with a coloured edge, over a darkened, blurred copy of itself.
    const hex = /^#[0-9a-f]{6}$/i.test(color || '') ? color.slice(1) : 'FF3D8B';
    return [
      base,
      '[base]split=2[card][back]',
      `[back]scale=${270 * k}:${480 * k},boxblur=${Math.max(0, blur).toFixed(1)}:2,eq=brightness=-0.18,scale=${1080 * k}:${1920 * k}[blur]`,
      `[card]scale=trunc(iw*0.86/2)*2:trunc(ih*0.86/2)*2,format=rgba,colorchannelmixer=aa=${Math.min(1, Math.max(0.15, opacity)).toFixed(2)},drawbox=x=0:y=0:w=iw:h=ih:color=0x${hex}@1:t=${Math.round(8 * k)}[inset]`,
      `[blur][inset]overlay=(W-w)/2:(H-h)/2,${finish}[v]`,
    ].join(';\n');
  }
  const steps = frameSteps(style, color, k);
  return `${base};\n[base]${[...steps, finish].join(',') || 'null'}[v]`;
}

// Pictures placed over the reel: each is { input, x, y, w, opacity, start, end }, with x and y the centre
// and w the width as shares of the reel. Inputs are the ffmpeg input numbers of the picture files.
export function addImages(filter, images, k = 1) {
  if (!images?.length || !filter.endsWith('[v]')) return filter;
  const W = 1080 * k;
  const H = 1920 * k;
  const lines = [`${filter.slice(0, -3)}[layer0]`];
  // An input used by several pictures is split so each gets its own copy.
  const uses = {};
  images.forEach((image) => { uses[image.input] = (uses[image.input] || 0) + 1; });
  const taken = {};
  for (const [input, count] of Object.entries(uses)) {
    if (count > 1) lines.push(`[${input}:v]split=${count}${Array.from({ length: count }, (_, n) => `[src${input}_${n}]`).join('')}`);
  }
  images.forEach((image, i) => {
    const width = even(Math.max(16, image.w * W));
    const opacity = Math.min(1, Math.max(0.05, image.opacity ?? 1)).toFixed(2);
    const n = taken[image.input] = (taken[image.input] ?? -1) + 1;
    const source = uses[image.input] > 1 ? `[src${image.input}_${n}]` : `[${image.input}:v]`;
    // Pop: the picture grows from 60% to full size in its first quarter second.
    const d = `max(0,t-${image.start.toFixed(2)})`;
    const size = image.pop
      ? `scale=w='trunc(${width}*if(lt(${d},0.15),0.5+4.33*${d},if(lt(${d},0.3),1.15-(${d}-0.15),1))/2)*2':h=-2:eval=frame`
      : `scale=${width}:-1`;
    const fadeOut = image.pop && image.end - image.start > 0.6
      ? `,fade=t=out:st=${(image.end - 0.25).toFixed(2)}:d=0.25:alpha=1`
      : '';
    lines.push(`${source}${size},format=rgba,colorchannelmixer=aa=${opacity}${fadeOut}[pic${i}]`);
    const x = `${Math.round(image.x * W)}-w/2`;
    const y = `${Math.round(image.y * H)}-h/2`;
    const when = `between(t,${image.start.toFixed(2)},${image.end.toFixed(2)})`;
    const next = i === images.length - 1 ? 'pictured' : `layer${i + 1}`;
    lines.push(`[layer${i}][pic${i}]overlay=x='${x}':y='${y}':enable='${when}'[${next}]`);
  });
  lines.push('[pictured]format=yuv420p[v]');
  return lines.join(';\n');
}

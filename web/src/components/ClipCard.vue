<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { emojiFor, emojiPicture, plainWord } from '../pop-words.js';
import PromptBar from './PromptBar.vue';
import { EDITOR_SUGGESTIONS } from '../prompt.js';

const props = defineProps({
  clip: { type: Object, required: true },
  jobId: { type: String, required: true },
  // 'card' in the reel list; 'editor' on the full editing screen, where the editor is always open.
  screen: { type: String, default: 'card' },
});
const emit = defineEmits(['reframing']);
const copied = ref('');
let timer;

const stamp = (seconds) => {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};
const meta = computed(
  () => `${props.clip.size === '4k' ? '4K · ' : ''}${Math.round(props.clip.duration)}s · from ${stamp(props.clip.start)}`,
);
const captionText = computed(() => props.clip.postCaption || props.clip.transcript);

async function copy(kind, text) {
  await navigator.clipboard.writeText(text);
  copied.value = kind;
  clearTimeout(timer);
  timer = setTimeout(() => (copied.value = ''), 1600);
}

// Editing: title, caption position and crop, previewed live inside the reel's 9:16 frame.
const presets = [
  { label: 'Auto', value: 'auto' },
  { label: 'Left', value: 0.25 },
  { label: 'Center', value: 0.5 },
  { label: 'Right', value: 0.75 },
];
const captionSpots = [
  { label: 'Top', value: 18 },
  { label: 'Middle', value: 50 },
  { label: 'Bottom', value: 70 },
];
const open = ref(false);
const title = ref('');
const showTitle = ref(true);
const captionPosition = ref(70);
const captionLayout = ref('fixed');
const mark = reactive({ text: '', x: 50, y: 92, opacity: 0.5 });
let markDragging = false;
const choice = ref(0.5);
const points = ref([]);
const boxShare = ref(0.32);
const now = ref(0);
const playing = ref(false);
const shown = ref(null);
const sending = ref(false);
const reframeError = ref('');
const wide = ref(null);
const canvas = ref(null);
const mode = ref('move');
const frameSize = reactive({ width: 16, height: 9 });
const sourceUrl = computed(() => `/api/jobs/${props.jobId}/clips/${props.clip.index}/source`);
const sourceLength = computed(() => props.clip.sourceDuration || props.clip.duration);

// The editor is split into tabs so each part stays simple.
const EDIT_TABS = [
  { id: 'crop', label: 'Crop' },
  { id: 'captions', label: 'Captions' },
  { id: 'text', label: 'Look & extras' },
  { id: 'sound', label: 'Sound & voice' },
  { id: 'trim', label: 'Trim' },
  { id: 'layers', label: 'Text' },
  { id: 'pictures', label: 'Pictures' },
  { id: 'effects', label: 'Effects' },
];
// Frames drawn around the reel. The colour can be any of the caption colours.
const FRAMES = [
  { value: 'none', label: 'No frame' },
  { value: 'border', label: 'Border' },
  { value: 'neon', label: 'Neon glow' },
  { value: 'box', label: 'Boxed' },
  { value: 'cinema', label: 'Cinema bars' },
];
const FRAME_COLORS = ['#12d6c5', '#31e7ff', '#438bff', '#ffffff', '#087f8c', '#182642'];
const EFFECTS = [
  { value: 'none', label: 'Outline' },
  { value: 'neon', label: 'Neon glow' },
  { value: 'fire', label: 'Fire' },
  { value: 'shadow', label: 'Soft shadow' },
  { value: 'box', label: 'Box highlight' },
  { value: 'glitch', label: 'Glitch' },
  { value: 'retro', label: 'Retro 3D' },
  { value: 'outline', label: 'Thick outline' },
];
// How the spoken word moves.
const ANIMATIONS = [
  { value: 'pop', label: 'Pop' },
  { value: 'bounce', label: 'Bounce' },
  { value: 'jelly', label: 'Jelly' },
  { value: 'flash', label: 'Flash' },
  { value: 'typewriter', label: 'Typewriter' },
  { value: 'fade', label: 'Fade in' },
  { value: 'none', label: 'Still' },
];
const tab = ref('crop');
const captionEffect = ref('none');
const captionAnimation = ref('pop');

// Text and picture layers, a colour look and fades. Times are seconds into the finished reel.
const texts = ref([]);
const images = ref([]);
const look = ref('none');
const fade = reactive({ in: false, out: false });
const selected = ref(null);
const LOOKS = [
  { value: 'none', label: 'Original' },
  { value: 'vivid', label: 'Vivid' },
  { value: 'warm', label: 'Warm' },
  { value: 'cool', label: 'Cool' },
  { value: 'bw', label: 'Black & white' },
  { value: 'vintage', label: 'Vintage' },
  { value: 'drama', label: 'Drama' },
];
// Close enough to how each look renders, for the preview.
const LOOK_CSS = {
  none: 'none',
  vivid: 'saturate(1.35) contrast(1.08)',
  warm: 'sepia(0.18) saturate(1.15)',
  cool: 'hue-rotate(12deg) saturate(1.05)',
  bw: 'grayscale(1) contrast(1.12)',
  vintage: 'sepia(0.4) saturate(0.85)',
  drama: 'contrast(1.25) saturate(0.9) brightness(0.97)',
};
const TEXT_COLORS = ['#ffffff', '#ffe600', '#ff3d8b', '#39ff88', '#39c6ff', '#ff553a', '#000000'];
const pictureElements = {};
const reelTime = () => Math.max(0, now.value - trim.start);
const reelLength = () => Math.max(1, trim.end - trim.start);
function addText() {
  const at = Math.min(reelTime(), reelLength() - 1);
  texts.value.push({ text: 'Your text', x: 50, y: 40, size: 90, color: '#ffffff', start: Number(at.toFixed(1)), end: Number(Math.min(reelLength(), at + 3).toFixed(1)), anim: 'pop' });
  selected.value = { kind: 'text', index: texts.value.length - 1 };
}
const pictureUpload = reactive({ busy: false, error: '' });
function addPicture(file) {
  if (!file) return;
  Object.assign(pictureUpload, { busy: true, error: '' });
  fetch(`/api/uploads?kind=image&name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
    .then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      const at = Math.min(reelTime(), reelLength() - 1);
      images.value.push({ upload: data.id, name: data.name, x: 50, y: 30, w: 0.4, opacity: 1, start: Number(at.toFixed(1)), end: Number(Math.min(reelLength(), at + 4).toFixed(1)) });
      selected.value = { kind: 'picture', index: images.value.length - 1 };
    })
    .catch((failure) => {
      pictureUpload.error = failure.message || 'The picture could not be uploaded.';
    })
    .finally(() => {
      pictureUpload.busy = false;
    });
}
function pictureElement(id) {
  if (!pictureElements[id]) {
    const image = new Image();
    image.src = `/api/uploads/${id}/picture`;
    pictureElements[id] = image;
  }
  return pictureElements[id];
}
// Pop-ups: a picture appears the moment a word is said. Emoji for common words, or your own picture for any word.
const popups = reactive({ busy: false, error: '', note: '', word: '', size: 0.32 });
const ownWords = ref(readOwnWords());
function readOwnWords() {
  try {
    return JSON.parse(localStorage.getItem('yx-word-pictures') || '[]');
  } catch {
    return [];
  }
}
function saveOwnWords() {
  try {
    localStorage.setItem('yx-word-pictures', JSON.stringify(ownWords.value));
  } catch {
    // Not saved for next time, but still used now.
  }
}
const emojiUploads = new Map();
async function uploadBlob(blob, name) {
  const response = await fetch(`/api/uploads?kind=image&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data.id;
}
const popupCount = computed(() => images.value.filter((layer) => layer.auto).length);
async function addPopups() {
  Object.assign(popups, { busy: true, error: '', note: '' });
  try {
    const own = new Map(ownWords.value.map((item) => [plainWord(item.word), item]));
    const words = linesEdited.value ? fromLines() : props.clip.words || [];
    const length = reelLength();
    const kept = images.value.filter((layer) => !layer.auto);
    const room = Math.min(20, 60 - kept.length);
    const found = [];
    let last = -9;
    for (const word of words) {
      if (found.length >= room) break;
      const at = word.start - trim.start;
      if (at < 0 || at > length - 0.3 || at - last < 1.5) continue;
      const match = emojiFor(word.text, own);
      if (!match) continue;
      found.push({ at, match });
      last = at;
    }
    const round = (value) => Math.round(value * 10) / 10;
    // Each emoji is drawn and uploaded once, all at the same time.
    const needed = [...new Map(found.filter(({ match }) => match.emoji && !emojiUploads.has(match.emoji)).map(({ match }) => [match.emoji, match.word]))];
    let done = 0;
    if (needed.length) popups.note = `Making ${needed.length} pictures…`;
    await Promise.all(needed.map(async ([emoji, word]) => {
      emojiUploads.set(emoji, await uploadBlob(await emojiPicture(emoji), `${word}.png`));
      done += 1;
      popups.note = `Making pictures ${done}/${needed.length}…`;
    }));
    const layers = [];
    for (const [n, { at, match }] of found.entries()) {
      const upload = match.own?.upload || emojiUploads.get(match.emoji);
      layers.push({
        upload, name: match.own ? match.word : `${match.emoji} ${match.word}`, x: n % 2 ? 72 : 28, y: 30,
        w: match.own ? Math.max(popups.size, 0.4) : popups.size, opacity: 1,
        start: round(at), end: round(Math.min(length, at + 1.4)), pop: true, auto: true,
      });
    }
    images.value = [...kept, ...layers];
    selected.value = null;
    popups.note = layers.length ? `${layers.length} pop-ups added. Play the preview to see them, then Save.` : 'No matching words in this reel. Add your own word below.';
  } catch (failure) {
    popups.error = failure.message || 'Pop-ups could not be added.';
  } finally {
    popups.busy = false;
  }
}
async function addOwnWord(file) {
  if (!file) return;
  const word = plainWord(popups.word);
  if (!word) {
    popups.error = 'Type the word first, then pick its picture.';
    return;
  }
  Object.assign(popups, { busy: true, error: '' });
  try {
    const upload = await uploadBlob(file, file.name);
    ownWords.value = [...ownWords.value.filter((item) => plainWord(item.word) !== word), { word, upload }];
    saveOwnWords();
    popups.word = '';
  } catch (failure) {
    popups.error = failure.message || 'The picture could not be uploaded.';
    popups.busy = false;
    return;
  }
  await addPopups();
}
function removeOwnWord(word) {
  ownWords.value = ownWords.value.filter((item) => item.word !== word);
  saveOwnWords();
}
function clearPopups() {
  images.value = images.value.filter((layer) => !layer.auto);
  selected.value = null;
  popups.note = '';
}
watch(() => popups.size, (size) => {
  images.value.forEach((layer) => {
    if (layer.auto && !ownWords.value.some((item) => layer.name === item.word)) layer.w = size;
  });
});

function removeLayer(kind, index) {
  (kind === 'text' ? texts : images).value.splice(index, 1);
  selected.value = null;
}
const selectedLayer = computed(() =>
  selected.value ? (selected.value.kind === 'text' ? texts.value : images.value)[selected.value.index] : null,
);
// The layers timeline: one row per layer, showing when it is on screen. Text and pictures can be moved in time.
const tracks = computed(() => {
  const length = Math.max(1, trim.end - trim.start);
  const whole = { start: 0, end: length };
  const rows = [{ id: 'video', label: 'Video', kind: 'video', ...whole }];
  if (showCaptions.value) rows.push({ id: 'captions', label: voice.text.trim() && voice.asCaptions ? 'Captions (voice)' : 'Captions', kind: 'captions', tab: 'captions', ...whole });
  if (showTitle.value && title.value.trim()) rows.push({ id: 'title', label: 'Title', kind: 'title', tab: 'text', ...whole });
  texts.value.forEach((layer, index) => rows.push({ id: `text-${index}`, label: layer.text || 'Text', kind: 'text', index, tab: 'layers', start: layer.start, end: layer.end, editable: true }));
  images.value.forEach((layer, index) => {
    if (!layer.auto) rows.push({ id: `picture-${index}`, label: layer.name || 'Picture', kind: 'picture', index, tab: 'pictures', start: layer.start, end: layer.end, editable: true });
  });
  const pops = images.value.map((layer, index) => ({ index, label: layer.name, start: layer.start, end: layer.end, layer })).filter((bar) => bar.layer.auto);
  if (pops.length) rows.push({ id: 'popups', label: `Pop-ups (${pops.length})`, kind: 'picture', tab: 'pictures', editable: true, bars: pops, start: 0, end: 0 });
  if (voice.text.trim()) rows.push({ id: 'voice', label: 'Voice', kind: 'voice', tab: 'sound', start: Math.min(voice.at, length - 0.5), end: length });
  if (music.upload) rows.push({ id: 'music', label: music.name || 'Music', kind: 'music', tab: 'sound', ...whole });
  if (mark.text.trim()) rows.push({ id: 'watermark', label: 'Watermark', kind: 'watermark', tab: 'text', ...whole });
  // Whole-reel touches also get a row, so each can be seen and removed in one place.
  if (frame.style !== 'none') rows.push({ id: 'frame', label: `Frame: ${frame.style}`, kind: 'frame', tab: 'text', ...whole });
  if (look.value !== 'none') rows.push({ id: 'look', label: `Look: ${look.value}`, kind: 'look', tab: 'effects', ...whole });
  if (fade.in || fade.out) rows.push({ id: 'fade', label: 'Fades', kind: 'look', tab: 'effects', start: fade.in ? 0 : length - 0.4, end: fade.out ? length : 0.4 });
  if (progress.on) rows.push({ id: 'progress', label: 'Progress bar', kind: 'frame', tab: 'text', ...whole });
  if (removePauses.value) rows.push({ id: 'pauses', label: 'Silences cut', kind: 'voice', tab: 'text', ...whole });
  return rows;
});

// The ✕ on a layer row takes that thing off the reel. Undo brings it back.
function removeRow(row) {
  if (row.id === 'captions') showCaptions.value = false;
  else if (row.id === 'title') showTitle.value = false;
  else if (row.id === 'popups') clearPopups();
  else if (row.kind === 'text' || row.kind === 'picture') removeLayer(row.kind, row.index);
  else if (row.id === 'voice') voice.text = '';
  else if (row.id === 'music') Object.assign(music, { upload: '', name: '' });
  else if (row.id === 'watermark') mark.text = '';
  else if (row.id === 'frame') frame.style = 'none';
  else if (row.id === 'look') look.value = 'none';
  else if (row.id === 'fade') Object.assign(fade, { in: false, out: false });
  else if (row.id === 'progress') progress.on = false;
  else if (row.id === 'pauses') removePauses.value = false;
}
const timelineLength = computed(() => Math.max(1, trim.end - trim.start));
const playheadShare = computed(() => Math.min(1, Math.max(0, (now.value - trim.start) / timelineLength.value)));
let timeDrag = null;
function seekTimeline(event) {
  const area = event.currentTarget.getBoundingClientRect();
  const share = Math.min(1, Math.max(0, (event.clientX - area.left) / area.width));
  seek(trim.start + share * timelineLength.value);
}
function grabTrack(row, event, bar = row) {
  if (row.tab) tab.value = row.tab;
  if (!row.editable) return;
  selected.value = { kind: row.kind, index: bar.index };
  const box = event.currentTarget.getBoundingClientRect();
  const area = event.currentTarget.parentElement.getBoundingClientRect();
  const edge = event.clientX - box.left < 8 ? 'start' : box.right - event.clientX < 8 ? 'end' : 'move';
  const layer = (row.kind === 'text' ? texts : images).value[bar.index];
  timeDrag = { layer, edge, x: event.clientX, width: area.width, from: { start: layer.start, end: layer.end } };
  event.currentTarget.setPointerCapture?.(event.pointerId);
  event.stopPropagation();
}
function moveTrack(event) {
  if (!timeDrag) return;
  const length = timelineLength.value;
  const shift = ((event.clientX - timeDrag.x) / timeDrag.width) * length;
  const { layer, edge, from } = timeDrag;
  const round = (value) => Math.round(value * 10) / 10;
  if (edge === 'start') layer.start = round(Math.min(from.end - 0.2, Math.max(0, from.start + shift)));
  else if (edge === 'end') layer.end = round(Math.max(from.start + 0.2, Math.min(length, from.end + shift)));
  else {
    const span = from.end - from.start;
    const start = Math.min(length - span, Math.max(0, from.start + shift));
    layer.start = round(start);
    layer.end = round(start + span);
  }
}
function dropTrack() {
  timeDrag = null;
}

// Layer boxes on the preview, remembered so they can be grabbed and dragged.
let layerBoxes = [];
let layerDragging = null;
// Title position (share of the height, or null for the usual spot near the top) and size; caption size.
const DEFAULT_TITLE_Y = 6.8;
const titleY = ref(null);
const titleScale = ref(1);
const captionSize = ref('big');
const CAPTION_SIZES = [
  { value: 'medium', label: 'Medium' },
  { value: 'big', label: 'Big' },
  { value: 'huge', label: 'Huge' },
];
const SIZE_SCALE = { medium: 0.82, big: 1, huge: 1.2 };
let titleBox = null;
let titleDragging = false;
const removePauses = ref(false);

// Fonts: the popular ones are shown in their own typeface; any Google Font can be searched.
const font = ref('Poppins');
const fontSearch = ref('');
const fontList = reactive({ popular: [], all: [], families: {} });
const fontFamilyOf = (name) => fontList.families[name] || 'sans-serif';
async function loadFonts() {
  if (fontList.popular.length) return;
  try {
    const data = await (await fetch('/api/fonts')).json();
    fontList.all = data.fonts || [];
    fontList.popular = ['Poppins', ...(data.popular || [])];
    for (const name of fontList.popular) loadFace(name);
  } catch {
    // Without the list, the current font still works.
  }
}
function loadFace(name) {
  if (fontList.families[name]) return Promise.resolve();
  const family = `caption-${name.replace(/ /g, '-')}`;
  return new FontFace(family, `url(/api/fonts/${encodeURIComponent(name)}/file)`)
    .load()
    .then((face) => {
      document.fonts.add(face);
      fontList.families[name] = `'${family}'`;
    })
    .catch(() => {});
}
function pickFont(name) {
  const match = fontList.all.find((item) => item.toLowerCase() === String(name).trim().toLowerCase()) || String(name).trim();
  if (!match) return;
  font.value = match;
  fontSearch.value = '';
  loadFace(match);
}
const progress = reactive({ on: false, color: '#ff3d8b' });

// Background music: uploaded once, looped under the reel, and lowered while someone talks.
const music = reactive({ upload: '', name: '', volume: 0.3, duck: true, busy: false, error: '' });
function chooseMusic(file) {
  if (!file) return;
  Object.assign(music, { busy: true, error: '' });
  fetch(`/api/uploads?kind=audio&name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
    .then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      Object.assign(music, { upload: data.id, name: data.name });
    })
    .catch((failure) => {
      music.error = failure.message || 'The music could not be uploaded.';
    })
    .finally(() => {
      music.busy = false;
    });
}

// Cover picture: a moment of the finished reel, with optional big text.
const cover = reactive({ open: false, text: '', at: 1 });
const finished = ref(null);
function startCover() {
  cover.open = !cover.open;
  if (!cover.open) return;
  cover.text = props.clip.hook || '';
  cover.at = Number((finished.value?.currentTime || Math.min(1.5, props.clip.duration / 2)).toFixed(1));
}
const coverUrl = computed(
  () => `/api/jobs/${props.jobId}/clips/${props.clip.index}/cover?t=${cover.at}&text=${encodeURIComponent(cover.text)}`,
);
const frame = reactive({ style: 'none', color: '#12d6c5', opacity: 0.86, blur: 12 });

// Captions as editable lines. Each line keeps its time; its words share that time evenly.
const showCaptions = ref(true);
const lines = ref([]);
const linesEdited = ref(false);
function toLines(words) {
  const result = [];
  let current = [];
  (words || []).forEach((word, i) => {
    current.push(word);
    const next = words[i + 1];
    const pause = next ? next.start - word.end > 0.6 : true;
    if (current.length >= 4 || /[.!?،؟]$/.test(word.text) || pause) {
      result.push({ text: current.map((w) => w.text).join(' '), start: current[0].start, end: current.at(-1).end });
      current = [];
    }
  });
  return result;
}
function fromLines() {
  const words = [];
  for (const line of lines.value) {
    const parts = line.text.split(/\s+/).filter(Boolean);
    const span = Math.max(0.2, line.end - line.start) / Math.max(1, parts.length);
    parts.forEach((part, i) => words.push({ text: part.slice(0, 40), start: line.start + i * span, end: line.start + (i + 1) * span }));
  }
  return words;
}
// Refine: cleans the captions, writes Roman Urdu the usual way, uses your past corrections
// and lines words up with the voice. The lines you see before saving are the result.
const refine = reactive({ busy: false, note: '', error: '', canListen: false });
const baseLines = ref([]);
async function refineCaptions(listen = false) {
  Object.assign(refine, { busy: true, note: '', error: '' });
  try {
    const response = await fetch(`/api/jobs/${props.jobId}/clips/${props.clip.index}/refine-captions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(linesEdited.value ? { words: fromLines() } : {}), listen }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    const before = lines.value.map((line) => line.text);
    lines.value = toLines(data.words);
    linesEdited.value = true;
    baseLines.value = lines.value.map((line) => line.text);
    const changed = lines.value.filter((line, i) => line.text !== before[i]).length;
    const parts = [`${changed} line${changed === 1 ? '' : 's'} improved`];
    if (data.synced) parts.push('timing lined up with the voice');
    if (data.listened) parts.push('words heard again from the voice');
    if (data.remembered) parts.push(`${data.remembered} of your corrections used`);
    refine.note = `${parts.join(', ')}. Check the lines below, then save.`;
  } catch (failure) {
    refine.error = failure.message || 'The captions could not be refined.';
  } finally {
    refine.busy = false;
  }
}
// Words you fixed by hand are remembered, so later reels get them right by themselves.
function rememberCorrections() {
  const after = lines.value.map((line) => line.text);
  if (!baseLines.value.length || after.length !== baseLines.value.length) return;
  fetch('/api/caption-fixes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ before: baseLines.value, after }),
  }).catch(() => {});
}

function editLine(index, text) {
  lines.value[index].text = text;
  linesEdited.value = true;
}
function removeLine(index) {
  lines.value.splice(index, 1);
  linesEdited.value = true;
}
function resetLines() {
  lines.value = toLines(props.clip.originalWords || props.clip.words);
  linesEdited.value = true;
}

// Sound: the original's volume, and an optional voice reading your own text.
const volume = ref(1);
const voices = ref([]);
const voice = reactive({ text: '', name: '', rate: 0, volume: 1, at: 0, asCaptions: true });
async function loadVoices() {
  if (voices.value.length) return;
  try {
    voices.value = (await (await fetch('/api/voices')).json()).voices || [];
  } catch {
    voices.value = [];
  }
}

// Trim: which part of the saved moment the reel keeps.
const trim = reactive({ start: 0, end: 0 });
function setTrim(side, value) {
  if (side === 'start') trim.start = Math.min(value, trim.end - 1);
  else trim.end = Math.max(value, trim.start + 1);
  seek(side === 'start' ? trim.start : Math.max(trim.start, trim.end - 1.5));
}

// Posting to YouTube, now or at a set time.
const posting = reactive({ open: false, status: null, title: '', description: '', when: 'now', at: '', privacy: 'public', busy: false, error: '', result: null });
async function startPosting() {
  posting.open = !posting.open;
  if (!posting.open) return;
  Object.assign(posting, { title: props.clip.title.slice(0, 100), description: props.clip.postCaption || '', error: '', result: props.clip.youtube || null });
  const soon = new Date(Date.now() + 2 * 3600_000);
  soon.setMinutes(0, 0, 0);
  posting.at = new Date(soon.getTime() - soon.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  try {
    posting.status = await (await fetch('/api/youtube/status')).json();
  } catch {
    posting.status = { connected: false };
  }
}
async function postToYouTube() {
  posting.busy = true;
  posting.error = '';
  try {
    const response = await fetch(`/api/jobs/${props.jobId}/clips/${props.clip.index}/youtube`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: posting.title,
        description: posting.description,
        privacy: posting.privacy,
        publishAt: posting.when === 'later' ? new Date(posting.at).toISOString() : null,
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    posting.result = data;
  } catch (failure) {
    posting.error = failure.message || 'Posting to YouTube failed.';
  } finally {
    posting.busy = false;
  }
}

// Each time the editor opens it starts from the reel as it is now.
function startEditing() {
  open.value = !open.value;
  if (!open.value) return;
  title.value = props.clip.hook || '';
  showTitle.value = props.clip.showTitle !== false;
  captionPosition.value = props.clip.captionPosition ?? 70;
  captionLayout.value = props.clip.captionLayout || 'fixed';
  Object.assign(mark, { text: '', x: 50, y: 92, opacity: 0.5 }, props.clip.watermark || {});
  showCaptions.value = props.clip.showCaptions !== false;
  captionEffect.value = props.clip.captionEffect || 'none';
  captionAnimation.value = props.clip.captionAnimation || 'pop';
  titleY.value = props.clip.titleY ?? null;
  texts.value = (props.clip.texts || []).map((layer) => ({ ...layer }));
  images.value = (props.clip.images || []).map((layer) => ({ ...layer }));
  look.value = props.clip.look || 'none';
  Object.assign(fade, { in: false, out: false }, props.clip.fade || {});
  selected.value = null;
  titleScale.value = props.clip.titleScale ?? 1;
  captionSize.value = props.clip.captionSize || 'big';
  removePauses.value = Boolean(props.clip.removePauses);
  font.value = props.clip.captionFont || 'Poppins';
  loadFonts().then(() => loadFace(font.value));
  Object.assign(progress, { on: false, color: '#12d6c5' }, props.clip.progressBar || {});
  Object.assign(music, { upload: '', name: '', volume: 0.3, duck: true, busy: false, error: '' }, props.clip.music || {});
  Object.assign(frame, { style: 'none', color: '#12d6c5', opacity: 0.86, blur: 12 }, props.clip.frame || {});
  lines.value = toLines(props.clip.words);
  linesEdited.value = false;
  baseLines.value = lines.value.map((line) => line.text);
  Object.assign(refine, { busy: false, note: '', error: '' });
  fetch('/api/health').then((response) => response.json()).then((data) => { refine.canListen = Boolean(data.canListen); }).catch(() => {});
  volume.value = props.clip.audio?.volume ?? 1;
  Object.assign(voice, { text: '', name: '', rate: 0, volume: 1, at: 0, asCaptions: true }, props.clip.voice || {});
  Object.assign(trim, { start: props.clip.trim?.start ?? 0, end: props.clip.trim?.end ?? sourceLength.value });
  tab.value = 'crop';
  loadVoices();
  const framing = props.clip.framing;
  if (framing?.single) {
    mode.value = 'single';
    Object.assign(singleCrop, framing.single);
  } else if (framing?.top && framing?.bottom) {
    mode.value = 'split';
    loadSplit(framing);
  } else if (props.clip.autoSplit) {
    mode.value = 'split';
    loadSplit(props.clip.autoSplit);
  } else if (Array.isArray(framing)) {
    mode.value = 'move';
    points.value = framing.map((point) => ({ ...point }));
  } else {
    mode.value = 'move';
    points.value = [];
    choice.value = typeof framing === 'number' ? framing : { left: 0.25, center: 0.5, right: 0.75 }[framing] ?? 'auto';
  }
}

function placeCaption(value) {
  captionPosition.value = value;
  captionLayout.value = 'fixed';
}

// Top + bottom: two freely shaped areas of the wide video. Each fills its panel whole, over a blurred copy.
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
const split = reactive({ top: { x: 0, y: 0, w: 0.3, h: 0.35 }, bottom: { ...WHOLE } });
const singleCrop = reactive({ x: 0.34, y: 0, w: 0.32, h: 1 });
const topShare = ref(0.5);
const cropAspect = ref('reel');
const panelAspects = reactive({ top: 'portrait', bottom: 'wide' });
let dragging = null;
const activePart = ref('');
const heightShare = (part) => split[part].h;
function fitPart(part) {
  const box = part === 'single' ? singleCrop : split[part];
  box.w = Math.min(1, Math.max(0.05, box.w));
  box.h = Math.min(1, Math.max(0.05, box.h));
  box.x = Math.min(Math.max(0, box.x), 1 - box.w);
  box.y = Math.min(Math.max(0, box.y), 1 - box.h);
}
function loadSplit(framing) {
  for (const part of ['top', 'bottom']) {
    const box = framing[part];
    // Reels from before free boxes stored only a width; their height followed the panel's shape.
    const panel = part === 'top' ? 1080 / 640 : 1080 / 1280;
    const h = box.h ?? Math.min(1, (box.w * frameSize.width) / panel / frameSize.height);
    Object.assign(split[part], { x: box.x, y: box.y, w: box.w, h });
  }
  topShare.value = framing.topShare ?? 0.5;
}
function resetCrop(part) {
  Object.assign(split[part], part === 'top' ? { x: 0.34, y: 0, w: 0.32, h: 1 } : WHOLE);
}
function setAspect(part, aspect) {
  if (part === 'single') cropAspect.value = aspect;
  else panelAspects[part] = aspect;
  const box = part === 'single' ? singleCrop : split[part];
  const sourceAspect = frameSize.width / frameSize.height;
  const target = aspect === 'original' ? sourceAspect : ['portrait', 'reel'].includes(aspect) ? 9 / 16 : aspect === 'square' ? 1 : 16 / 9;
  let w = 0.72;
  let h = (w * sourceAspect) / target;
  if (h > 0.9) { h = 0.9; w = (h * target) / sourceAspect; }
  box.w = Math.min(1, w); box.h = Math.min(1, h);
  box.x = (1 - box.w) / 2; box.y = (1 - box.h) / 2;
}
function wholeGame() {
  Object.assign(split.bottom, WHOLE);
}
const partStyle = (part) => {
  const box = part === 'single' ? singleCrop : split[part];
  return { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` };
};
function grabPart(part, event, resize = false) {
  const box = resize ? event.currentTarget.parentElement : event.currentTarget;
  const area = box.closest('.reframe-frame').getBoundingClientRect();
  dragging = { part, area, resize, x: event.clientX, y: event.clientY, from: { ...(part === 'single' ? singleCrop : split[part]) } };
  activePart.value = part;
  event.currentTarget.setPointerCapture?.(event.pointerId);
  event.stopPropagation();
}
function movePart(event) {
  if (!dragging) return;
  const box = dragging.part === 'single' ? singleCrop : split[dragging.part];
  const dx = (event.clientX - dragging.x) / dragging.area.width;
  const dy = (event.clientY - dragging.y) / dragging.area.height;
  if (dragging.resize) {
    // The corner handle reshapes the box freely.
    box.w = Math.min(1 - box.x, dragging.from.w + dx);
    box.h = Math.min(1 - box.y, dragging.from.h + dy);
  } else {
    box.x = dragging.from.x + dx;
    box.y = dragging.from.y + dy;
  }
  fitPart(dragging.part);
}
function dropPart() {
  dragging = null;
  activePart.value = '';
}
function nudgePart(part, event) {
  const steps = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] };
  const step = steps[event.key];
  if (!step) return;
  event.preventDefault();
  const box = part === 'single' ? singleCrop : split[part];
  box.x += step[0];
  box.y += step[1];
  fitPart(part);
}
function resizePart(part, value) {
  split[part].w = value;
  fitPart(part);
}

const ease = (u) => u * u * (3 - 2 * u);
// Where the camera is at a moment, matching how the server glides between points.
function positionAt(t) {
  const list = points.value;
  if (!list.length) return choice.value === 'auto' ? 0.5 : choice.value;
  if (t <= list[0].t) return list[0].x;
  for (let i = 1; i < list.length; i += 1) {
    if (t <= list[i].t) {
      const from = list[i - 1];
      const u = (t - from.t) / Math.max(0.3, list[i].t - from.t);
      return from.x + (list[i].x - from.x) * ease(Math.min(1, Math.max(0, u)));
    }
  }
  return list.at(-1).x;
}
const boxCenter = computed(() => shown.value ?? positionAt(now.value));
const boxLeft = computed(
  () => Math.min(1 - boxShare.value, Math.max(0, boxCenter.value - boxShare.value / 2)) * 100,
);
const isAuto = computed(() => choice.value === 'auto' && !points.value.length && shown.value === null);
const short = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

function measure(event) {
  const media = event.target;
  // The reel shows a 9:16 slice of the full frame height.
  boxShare.value = Math.min(1, (media.videoHeight * 9) / 16 / media.videoWidth);
  frameSize.width = media.videoWidth;
  frameSize.height = media.videoHeight;
  const saved = props.clip.framing?.top ? props.clip.framing : props.clip.autoSplit;
  if (saved) loadSplit(saved);
  fitPart('top');
  fitPart('bottom');
  fitPart('single');
}

function keepInside(x) {
  const half = boxShare.value / 2;
  return Math.round(Math.min(1 - half, Math.max(half, x)) * 1000) / 1000;
}

function place(x) {
  // With camera points, dragging only previews until the point is added.
  if (points.value.length) shown.value = x;
  else choice.value = x;
}

function pointAt(event) {
  if (mode.value === 'split' || mode.value === 'single') return;
  const area = event.currentTarget.getBoundingClientRect();
  place(keepInside((event.clientX - area.left) / area.width));
}

function drag(event) {
  if (event.buttons === 1) pointAt(event);
}

function nudge(event) {
  const step = { ArrowLeft: -0.02, ArrowRight: 0.02 }[event.key];
  if (!step || mode.value === 'split' || mode.value === 'single') return;
  event.preventDefault();
  place(keepInside(boxCenter.value + step));
}

function addPoint() {
  const t = Math.round(now.value * 10) / 10;
  const x = boxCenter.value;
  // A point close to an existing one replaces it.
  const kept = points.value.filter((point) => Math.abs(point.t - t) > 0.25);
  points.value = [...kept, { t, x }].sort((a, b) => a.t - b.t);
  shown.value = null;
}

function removePoint(target) {
  points.value = points.value.filter((point) => point !== target);
}

function seek(t) {
  if (wide.value) wide.value.currentTime = t;
  now.value = t;
  shown.value = null;
}

function togglePlay() {
  const media = wide.value;
  if (!media) return;
  if (media.paused) media.play();
  else media.pause();
}

function onTime() {
  now.value = wide.value?.currentTime || 0;
  if (playing.value) shown.value = null;
}

function choosePreset(value) {
  choice.value = value;
  points.value = [];
  shown.value = null;
}

// The live 9:16 preview: the chosen crop, the title and a sample caption, drawn where the reel will show them.
const PREVIEW = { width: 270, height: 480 };
let frameRequest = 0;
const titleColor = computed(() => props.clip.captionStyle?.highlightColor || '#ffe600');
const captionColor = computed(() => props.clip.captionStyle?.textColor || '#ffffff');

function wrapLines(context, text, maxWidth, maxLines) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (context.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

function drawCaption(context, y, text) {
  context.font = `800 ${Math.round(19 * SIZE_SCALE[captionSize.value])}px ${fontFamilyOf(font.value)}, sans-serif`;
  context.lineWidth = 5;
  context.strokeStyle = '#000';
  context.fillStyle = captionColor.value;
  context.strokeText(text, PREVIEW.width / 2, y);
  context.fillText(text, PREVIEW.width / 2, y);
}

function drawPreview() {
  const context = canvas.value?.getContext('2d');
  const media = wide.value;
  if (context && media?.videoWidth) {
    const { videoWidth: vw, videoHeight: vh } = media;
    context.fillStyle = '#000';
    context.fillRect(0, 0, PREVIEW.width, PREVIEW.height);
    if (mode.value === 'split') {
      const topHeight = Math.round(PREVIEW.height * topShare.value);
      for (const [part, y, h] of [['top', 0, topHeight], ['bottom', topHeight, PREVIEW.height - topHeight]]) {
        const box = split[part];
        const sx = box.x * vw;
        const sy = box.y * vh;
        const sw = box.w * vw;
        const sh = box.h * vh;
        // Each panel: a blurred copy filling it, then the crop shown whole in the middle, as in the reel.
        context.save();
        context.beginPath();
        context.rect(0, y, PREVIEW.width, h);
        context.clip();
        const cover = Math.max(PREVIEW.width / sw, h / sh);
        context.filter = 'blur(6px) brightness(0.88)';
        context.drawImage(media, sx, sy, sw, sh, (PREVIEW.width - sw * cover) / 2, y + (h - sh * cover) / 2, sw * cover, sh * cover);
        context.filter = 'none';
        const fit = Math.min(PREVIEW.width / sw, h / sh);
        context.drawImage(media, sx, sy, sw, sh, (PREVIEW.width - sw * fit) / 2, y + (h - sh * fit) / 2, sw * fit, sh * fit);
        context.restore();
      }
    } else if (mode.value === 'single') {
      const box = singleCrop;
      const sx = box.x * vw; const sy = box.y * vh; const sw = box.w * vw; const sh = box.h * vh;
      const fit = Math.min(PREVIEW.width / sw, PREVIEW.height / sh);
      context.drawImage(media, sx, sy, sw, sh, (PREVIEW.width - sw * fit) / 2, (PREVIEW.height - sh * fit) / 2, sw * fit, sh * fit);
    } else {
      const width = boxShare.value * vw;
      const left = Math.min(vw - width, Math.max(0, boxCenter.value * vw - width / 2));
      context.drawImage(media, left, 0, width, vh, 0, 0, PREVIEW.width, PREVIEW.height);
    }
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const text = title.value.trim();
    titleBox = null;
    if (showTitle.value && text) {
      const px = 15 * titleScale.value;
      context.font = `700 ${Math.round(px)}px ${fontFamilyOf(font.value)}, sans-serif`;
      const lines = wrapLines(context, text, PREVIEW.width - 50, 2);
      const lineHeight = px * 1.27;
      const boxWidth = Math.max(...lines.map((line) => context.measureText(line).width)) + 16 * titleScale.value;
      const boxHeight = lines.length * lineHeight + 8 * titleScale.value;
      const top = (PREVIEW.height * (titleY.value ?? DEFAULT_TITLE_Y)) / 100;
      const left = (PREVIEW.width - boxWidth) / 2;
      context.fillStyle = titleColor.value;
      context.fillRect(left, top, boxWidth, boxHeight);
      context.fillStyle = '#111';
      lines.forEach((line, i) => context.fillText(line, PREVIEW.width / 2, top + 4 * titleScale.value + lineHeight * (i + 0.5)));
      // Remembered so the title can be grabbed on the preview.
      titleBox = { left, top, right: left + boxWidth, bottom: top + boxHeight };
      if (titleDragging) {
        context.strokeStyle = '#fff';
        context.lineWidth = 2;
        context.strokeRect(left - 2, top - 2, boxWidth + 4, boxHeight + 4);
      }
    }
    layerBoxes = [];
    const t = reelTime();
    const scale = PREVIEW.width / 1080;
    texts.value.forEach((layer, index) => {
      if (t < layer.start || t > layer.end || !layer.text.trim()) return;
      const size = layer.size * scale;
      context.font = `800 ${Math.round(size)}px ${fontFamilyOf(font.value)}, sans-serif`;
      const x = (layer.x / 100) * PREVIEW.width;
      const y = (layer.y / 100) * PREVIEW.height;
      context.lineWidth = Math.max(2, size * 0.14);
      context.strokeStyle = '#000';
      context.fillStyle = layer.color;
      context.strokeText(layer.text, x, y);
      context.fillText(layer.text, x, y);
      const width = context.measureText(layer.text).width;
      layerBoxes.push({ kind: 'text', index, left: x - width / 2, right: x + width / 2, top: y - size / 2, bottom: y + size / 2 });
    });
    images.value.forEach((layer, index) => {
      if (t < layer.start || t > layer.end) return;
      const picture = pictureElement(layer.upload);
      if (!picture.complete || !picture.naturalWidth) return;
      const grow = layer.pop ? Math.min(1, 0.6 + Math.max(0, t - layer.start) * 1.6) : 1;
      const width = layer.w * PREVIEW.width * grow;
      const height = (width * picture.naturalHeight) / picture.naturalWidth;
      const left = (layer.x / 100) * PREVIEW.width - width / 2;
      const top = (layer.y / 100) * PREVIEW.height - height / 2;
      context.globalAlpha = layer.opacity;
      context.drawImage(picture, left, top, width, height);
      context.globalAlpha = 1;
      layerBoxes.push({ kind: 'picture', index, left, right: left + width, top, bottom: top + height });
    });
    const chosen = selected.value && layerBoxes.find((box) => box.kind === selected.value.kind && box.index === selected.value.index);
    if (chosen) {
      context.strokeStyle = '#ff3d8b';
      context.lineWidth = 2;
      context.strokeRect(chosen.left - 3, chosen.top - 3, chosen.right - chosen.left + 6, chosen.bottom - chosen.top + 6);
    }
    if (mark.text.trim()) {
      context.save();
      context.globalAlpha = mark.opacity;
      context.font = '700 12px sans-serif';
      context.lineWidth = 2;
      context.strokeStyle = '#000';
      context.fillStyle = '#fff';
      const mx = (PREVIEW.width * mark.x) / 100;
      const my = (PREVIEW.height * mark.y) / 100;
      context.strokeText(mark.text.trim(), mx, my);
      context.fillText(mark.text.trim(), mx, my);
      context.restore();
    }
    const sample = (voice.text.trim() && voice.asCaptions ? voice.text : props.clip.transcript)?.split(' ').slice(0, 3).join(' ') || 'Your caption';
    if (!showCaptions.value) {
      frameRequest = requestAnimationFrame(drawPreview);
      return;
    }
    if (captionLayout.value === 'split') {
      drawCaption(context, PREVIEW.height * 0.2, sample);
      drawCaption(context, PREVIEW.height * 0.8, sample);
    } else {
      drawCaption(context, (PREVIEW.height * captionPosition.value) / 100, sample);
    }
  }
  frameRequest = requestAnimationFrame(drawPreview);
}

// The watermark is dragged straight on the preview.
function markAt(event) {
  const area = event.currentTarget.getBoundingClientRect();
  mark.x = Math.round(Math.min(100, Math.max(0, ((event.clientX - area.left) / area.width) * 100)));
  mark.y = Math.round(Math.min(100, Math.max(0, ((event.clientY - area.top) / area.height) * 100)));
}
// Where the pointer is on the preview, in the preview's own pixels.
function previewPoint(event) {
  const area = event.currentTarget.getBoundingClientRect();
  return {
    x: ((event.clientX - area.left) / area.width) * PREVIEW.width,
    y: ((event.clientY - area.top) / area.height) * PREVIEW.height,
  };
}
let titleGrab = 0;
function grabMark(event) {
  const point = previewPoint(event);
  const hit = [...layerBoxes].reverse().sort((a, b) => (a.kind === 'picture' ? -1 : 0) - (b.kind === 'picture' ? -1 : 0))
    .find((layer) => point.x >= layer.left - 4 && point.x <= layer.right + 4 && point.y >= layer.top - 4 && point.y <= layer.bottom + 4);
  if (hit) {
    selected.value = { kind: hit.kind, index: hit.index };
    tab.value = hit.kind === 'text' ? 'layers' : 'pictures';
    layerDragging = hit;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    return;
  }
  const box = titleBox;
  if (box && point.x >= box.left - 6 && point.x <= box.right + 6 && point.y >= box.top - 6 && point.y <= box.bottom + 6) {
    titleDragging = true;
    titleGrab = point.y - box.top;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    return;
  }
  if (!mark.text.trim()) return;
  markDragging = true;
  event.currentTarget.setPointerCapture?.(event.pointerId);
  markAt(event);
}
function moveMark(event) {
  if (layerDragging) {
    const point = previewPoint(event);
    const layer = (layerDragging.kind === 'text' ? texts : images).value[layerDragging.index];
    if (layer) {
      layer.x = Math.round(Math.min(100, Math.max(0, (point.x / PREVIEW.width) * 100)) * 10) / 10;
      layer.y = Math.round(Math.min(100, Math.max(0, (point.y / PREVIEW.height) * 100)) * 10) / 10;
    }
  } else if (titleDragging) {
    const point = previewPoint(event);
    titleY.value = Math.min(90, Math.max(2, ((point.y - titleGrab) / PREVIEW.height) * 100));
  } else if (markDragging) markAt(event);
}
function dropMark() {
  layerDragging = null;
  markDragging = false;
  titleDragging = false;
}

watch(open, (isOpen) => {
  cancelAnimationFrame(frameRequest);
  if (isOpen) frameRequest = requestAnimationFrame(drawPreview);
});
// Esc closes the editor; Space plays or pauses the wide video while editing, unless typing.
function closeEditor() {
  open.value = false;
  posting.open = false;
}
// Undo and redo: every change to the edit is remembered, up to 80 steps.
function snapshot() {
  return JSON.stringify({
    title: title.value, showTitle: showTitle.value, captionPosition: captionPosition.value, captionLayout: captionLayout.value,
    mark: { text: mark.text, x: mark.x, y: mark.y, opacity: mark.opacity }, showCaptions: showCaptions.value,
    captionEffect: captionEffect.value, captionAnimation: captionAnimation.value, captionSize: captionSize.value, texts: texts.value, images: images.value,
    look: look.value, fade: { ...fade }, titleY: titleY.value, titleScale: titleScale.value, removePauses: removePauses.value,
    font: font.value, progress: { ...progress }, music: { upload: music.upload, name: music.name, volume: music.volume, duck: music.duck },
    frame: { ...frame }, lines: lines.value, linesEdited: linesEdited.value, volume: volume.value,
    voice: { text: voice.text, name: voice.name, rate: voice.rate, volume: voice.volume, at: voice.at, asCaptions: voice.asCaptions },
    trim: { start: trim.start, end: trim.end }, mode: mode.value, points: points.value, choice: choice.value,
    split: { top: { ...split.top }, bottom: { ...split.bottom } }, topShare: topShare.value, singleCrop: { ...singleCrop }, cropAspect: cropAspect.value, panelAspects: { ...panelAspects },
  });
}
const editSnapshot = computed(snapshot);
const history = reactive({ back: [], forward: [], settled: '', saved: '' });
let restoring = false;
let settleTimer;
function settle() {
  clearTimeout(settleTimer);
  if (!history.settled || editSnapshot.value === history.settled) return;
  history.back.push(history.settled);
  if (history.back.length > 80) history.back.shift();
  history.forward = [];
  history.settled = editSnapshot.value;
}
watch(editSnapshot, () => {
  if (restoring || !open.value || !history.settled) return;
  clearTimeout(settleTimer);
  settleTimer = setTimeout(settle, 400);
});
function restore(text) {
  const s = JSON.parse(text);
  restoring = true;
  title.value = s.title;
  showTitle.value = s.showTitle;
  captionPosition.value = s.captionPosition;
  captionLayout.value = s.captionLayout;
  Object.assign(mark, s.mark);
  showCaptions.value = s.showCaptions;
  captionEffect.value = s.captionEffect;
  captionAnimation.value = s.captionAnimation || 'pop';
  captionSize.value = s.captionSize;
  texts.value = s.texts;
  images.value = s.images;
  look.value = s.look;
  Object.assign(fade, s.fade);
  titleY.value = s.titleY;
  titleScale.value = s.titleScale;
  removePauses.value = s.removePauses;
  if (font.value !== s.font) {
    font.value = s.font;
    loadFace(s.font);
  }
  Object.assign(progress, s.progress);
  Object.assign(music, s.music);
  Object.assign(frame, s.frame);
  lines.value = s.lines;
  linesEdited.value = s.linesEdited;
  volume.value = s.volume;
  Object.assign(voice, s.voice);
  Object.assign(trim, s.trim);
  mode.value = s.mode;
  points.value = s.points;
  choice.value = s.choice;
  Object.assign(split.top, s.split.top);
  Object.assign(split.bottom, s.split.bottom);
  topShare.value = s.topShare;
  Object.assign(singleCrop, s.singleCrop || singleCrop);
  cropAspect.value = s.cropAspect || 'reel';
  Object.assign(panelAspects, s.panelAspects || {});
  selected.value = null;
  setTimeout(() => {
    restoring = false;
  }, 0);
}
function undo() {
  settle();
  if (!history.back.length) return;
  history.forward.push(history.settled);
  history.settled = history.back.pop();
  restore(history.settled);
}
function redo() {
  settle();
  if (!history.forward.length) return;
  history.back.push(history.settled);
  history.settled = history.forward.pop();
  restore(history.settled);
}
function resetHistory() {
  Object.assign(history, { back: [], forward: [], settled: editSnapshot.value, saved: editSnapshot.value });
}
const unsaved = computed(() => Boolean(history.saved) && editSnapshot.value !== history.saved);
watch(open, (isOpen) => {
  if (isOpen) setTimeout(resetHistory, 400);
  else Object.assign(history, { back: [], forward: [], settled: '', saved: '' });
});
function warnBeforeLeaving(event) {
  if (!unsaved.value) return;
  event.preventDefault();
  event.returnValue = '';
}
window.addEventListener('beforeunload', warnBeforeLeaving);

// Space plays or pauses; Ctrl+Z undoes, Ctrl+Y or Ctrl+Shift+Z redoes, Ctrl+S saves. Typing in a box keeps the box's own undo.
// Settings from the prompt bar in the editor. Requests that only make sense when making new reels are handed back.
async function applyPrompt(changes) {
  const unused = [];
  for (const [key, value] of Object.entries(changes)) {
    if (key === 'captionAnimation') captionAnimation.value = value;
    else if (key === 'captionEffect') captionEffect.value = value;
    else if (key === 'captionFont') {
      font.value = value;
      loadFace(value);
    } else if (key === 'captionSize') captionSize.value = value;
    else if (key === 'captionPosition') {
      captionPosition.value = value;
      captionLayout.value = 'fixed';
    } else if (key === 'captionLayout') captionLayout.value = value;
    else if (key === 'captionsOn') showCaptions.value = value;
    else if (key === 'reelTitle') showTitle.value = value;
    else if (key === 'look') look.value = value;
    else if (key === 'fadeIn') fade.in = value;
    else if (key === 'fadeOut') fade.out = value;
    else if (key === 'frameStyle') frame.style = value;
    else if (key === 'removePauses') removePauses.value = value;
    else if (key === 'progressOn') progress.on = value;
    else if (key === 'reelStyle' && value === 'gaming') {
      mode.value = 'split';
      tab.value = 'crop';
    } else if (key === 'popups') {
      tab.value = 'pictures';
      await addPopups();
    } else if (key === 'refine') {
      tab.value = 'captions';
      await refineCaptions(false);
    } else unused.push(key);
  }
  return unused;
}

function onKey(event) {
  if (!open.value) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) && !['range', 'checkbox', 'radio'].includes(event.target.type);
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && key === 's') {
    event.preventDefault();
    if (!sending.value) reframe();
    return;
  }
  if (typing) return;
  if ((event.ctrlKey || event.metaKey) && key === 'z') {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && key === 'y') {
    event.preventDefault();
    redo();
    return;
  }
  if (event.key !== ' ' || event.target.tagName === 'BUTTON') return;
  event.preventDefault();
  togglePlay();
}
onMounted(() => {
  if (props.screen === 'editor') startEditing();
});
// Stops the new version; the reel stays as it was.
async function cancelRender() {
  await fetch(`/api/jobs/${props.jobId}/clips/${props.clip.index}/cancel`, { method: 'POST' }).catch(() => {});
  emit('reframing');
}

function openEditor() {
  location.hash = `#/edit/${props.jobId}/${props.clip.index}`;
}
window.addEventListener('yx:escape', closeEditor);
window.addEventListener('keydown', onKey);
onBeforeUnmount(() => {
  cancelAnimationFrame(frameRequest);
  window.removeEventListener('yx:escape', closeEditor);
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('beforeunload', warnBeforeLeaving);
  clearTimeout(settleTimer);
});

async function reframe() {
  sending.value = true;
  reframeError.value = '';
  try {
    const framing =
      mode.value === 'single'
        ? { single: { ...singleCrop } }
        : mode.value === 'split'
        ? { top: { ...split.top }, bottom: { ...split.bottom }, topShare: topShare.value }
        : points.value.length
          ? points.value
          : choice.value;
    if (linesEdited.value) rememberCorrections();
    const response = await fetch(`/api/jobs/${props.jobId}/clips/${props.clip.index}/reframe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        framing,
        title: title.value,
        showTitle: showTitle.value,
        captionPosition: captionPosition.value,
        captionLayout: captionLayout.value,
        watermark: { text: mark.text.trim(), x: mark.x, y: mark.y, opacity: mark.opacity },
        showCaptions: showCaptions.value,
        captionEffect: captionEffect.value,
        captionAnimation: captionAnimation.value,
        captionSize: captionSize.value,
        texts: texts.value.map((layer) => ({ ...layer, size: Math.round(layer.size) })),
        images: images.value.map((layer) => ({ ...layer })),
        look: look.value,
        fade: { ...fade },
        titleY: titleY.value === null ? null : Math.round(titleY.value * 10) / 10,
        titleScale: titleScale.value,
        removePauses: removePauses.value,
        captionFont: font.value,
        progressBar: { ...progress },
        music: music.upload ? { upload: music.upload, name: music.name, volume: music.volume, duck: music.duck } : null,
        frame: { ...frame },
        ...(linesEdited.value ? { words: fromLines() } : {}),
        audio: { volume: volume.value },
        voice: voice.text.trim() ? { ...voice, text: voice.text.trim() } : null,
        trim: { start: trim.start, end: trim.end },
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    history.saved = editSnapshot.value;
    if (props.screen !== 'editor') open.value = false;
    emit('reframing', data);
  } catch (failure) {
    reframeError.value = failure.message || 'The reel could not be made again. Try again.';
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <article class="clip" :class="[{ editing: open }, `screen-${screen}`]">
    <video ref="finished" :key="clip.videoUrl" :src="clip.videoUrl" :poster="clip.thumbUrl" controls playsinline preload="metadata"></video>
    <p class="clip-meta">{{ meta }}</p>
    <p v-if="clip.reason" class="clip-reason">{{ clip.reason }}</p>
    <p v-if="clip.presented" class="clip-presented" :title="clip.presented">👁 {{ clip.presented }}</p>
    <div v-if="clip.busy" class="remake" aria-live="polite">
      <p class="clip-meta">Making this reel again · {{ Math.round((clip.progress || 0) * 100) }}%</p>
      <div class="meter" aria-hidden="true"><div :style="{ transform: `scaleX(${clip.progress || 0})` }"></div></div>
      <button class="copy-button stop-button" type="button" @click="cancelRender">■ Cancel render</button>
    </div>
    <p v-else-if="clip.error" class="error-text" role="alert">{{ clip.error }}</p>
    <div class="clip-actions">
      <a class="button" :href="clip.downloadUrl" download>Download</a>
      <button
        v-if="clip.canReframe"
        class="button quiet"
        type="button"
        :disabled="clip.busy"
        :aria-expanded="open"
        @click="screen === 'editor' ? startEditing() : openEditor()"
      >
        Edit reel
      </button>
      <button class="button quiet" type="button" :disabled="clip.busy" :aria-expanded="cover.open" @click="startCover">Cover</button>
      <button class="button quiet wide" type="button" :disabled="clip.busy" :aria-expanded="posting.open" @click="startPosting">
        {{ clip.youtube ? 'Posted to YouTube' : 'Post to YouTube' }}
      </button>
    </div>

    <section v-if="cover.open" class="reframe youtube-post">
      <p class="reframe-hint">A cover (thumbnail) from your reel. Pause the reel on the best moment, or move the slider.</p>
      <img class="cover-preview" :src="coverUrl" alt="Cover preview" />
      <label class="reframe-slider">
        <span>Moment</span>
        <input v-model.number="cover.at" type="range" min="0" :max="Math.max(0.1, clip.duration - 0.1)" step="0.1" />
      </label>
      <label class="reframe-field">
        <span>Big text on the cover</span>
        <input v-model.lazy="cover.text" type="text" maxlength="80" placeholder="Leave empty for no text" />
      </label>
      <a class="button" :href="coverUrl" download>Download cover</a>
    </section>

    <section v-if="posting.open" class="reframe youtube-post">
      <template v-if="posting.result">
        <p>
          {{ posting.result.publishAt ? `Scheduled for ${new Date(posting.result.publishAt).toLocaleString()}` : 'Uploaded to YouTube.' }}
          <a :href="posting.result.url" target="_blank" rel="noopener">Open it on YouTube</a>
        </p>
      </template>
      <template v-else-if="posting.status && !posting.status.connected">
        <p>Connect your YouTube channel once, then you can post or schedule any reel from here.</p>
        <a class="button" href="#/settings">Connect YouTube</a>
      </template>
      <template v-else-if="posting.status">
        <p class="reframe-hint">Posting to {{ posting.status.channel || 'your channel' }}.</p>
        <label class="reframe-field">
          <span>YouTube title</span>
          <input v-model="posting.title" type="text" maxlength="100" />
        </label>
        <label class="reframe-field">
          <span>Description</span>
          <textarea v-model="posting.description" rows="5" maxlength="5000"></textarea>
        </label>
        <div class="choices">
          <label class="choice">
            <input v-model="posting.when" type="radio" :name="`when-${jobId}-${clip.index}`" value="now" />
            <span>Post now</span>
          </label>
          <label class="choice">
            <input v-model="posting.when" type="radio" :name="`when-${jobId}-${clip.index}`" value="later" />
            <span>Schedule</span>
          </label>
        </div>
        <label v-if="posting.when === 'later'" class="reframe-field">
          <span>Publish at (your time)</span>
          <input v-model="posting.at" type="datetime-local" />
        </label>
        <div v-else class="choices">
          <label v-for="item in ['public', 'unlisted', 'private']" :key="item" class="choice">
            <input v-model="posting.privacy" type="radio" :name="`privacy-${jobId}-${clip.index}`" :value="item" />
            <span>{{ item[0].toUpperCase() + item.slice(1) }}</span>
          </label>
        </div>
        <p v-if="posting.error" class="error-text" role="alert">{{ posting.error }}</p>
        <button class="button" type="button" :disabled="posting.busy" @click="postToYouTube">
          {{ posting.busy ? 'Uploading…' : posting.when === 'later' ? 'Schedule on YouTube' : 'Post to YouTube' }}
        </button>
      </template>
      <p v-else class="reframe-hint">Checking your YouTube connection…</p>
    </section>

    <section v-if="open" class="reframe">
      <PromptBar
        title="Tell the editor what to change"
        placeholder="e.g. box highlight with bounce, vivid look, add emoji pop-ups"
        :suggestions="EDITOR_SUGGESTIONS"
        :apply="applyPrompt"
      />
      <nav class="edit-tabs" aria-label="What to edit">
        <button
          v-for="item in EDIT_TABS"
          :key="item.id"
          type="button"
          :class="{ on: tab === item.id }"
          :aria-pressed="tab === item.id"
          @click="tab = item.id"
        >
          {{ item.label }}
        </button>
      </nav>
      <div class="reframe-layout">
        <div class="reframe-controls">
          <div v-show="tab === 'text'" class="reframe-group">
          <label class="reframe-field">
            <span>Title on reel</span>
            <input v-model="title" type="text" maxlength="90" placeholder="Write a title" />
          </label>
          <label class="reframe-check">
            <input v-model="showTitle" type="checkbox" />
            <span>Show title</span>
          </label>
          <template v-if="showTitle">
            <label class="reframe-slider">
              <span>Title size</span>
              <input v-model.number="titleScale" type="range" min="0.5" max="2" step="0.05" aria-label="Title size" />
            </label>
            <label class="reframe-slider">
              <span>Title position</span>
              <input
                :value="titleY ?? DEFAULT_TITLE_Y"
                type="range"
                min="2"
                max="90"
                step="0.5"
                aria-label="Title position, from top to bottom"
                @input="titleY = Number($event.target.value)"
              />
            </label>
            <p class="reframe-hint">Or drag the title on the preview. <button class="copy-button" type="button" @click="titleY = null; titleScale = 1">Reset</button></p>
          </template>
          </div>

          <fieldset v-show="tab === 'captions'" class="reframe-group">
            <legend>Captions</legend>
            <label class="reframe-check">
              <input v-model="showCaptions" type="checkbox" />
              <span>Show captions on this reel</span>
            </label>
            <div v-if="showCaptions" class="choices" role="radiogroup" aria-label="Caption size">
              <label v-for="item in CAPTION_SIZES" :key="item.value" class="choice">
                <input v-model="captionSize" type="radio" :name="`size-${jobId}-${clip.index}`" :value="item.value" />
                <span>{{ item.label }}</span>
              </label>
            </div>
            <div v-if="showCaptions" class="edit-fonts">
              <span class="reframe-hint">Font</span>
              <div class="font-grid">
                <label v-for="name in fontList.popular" :key="name" class="font-chip">
                  <input type="radio" :name="`font-${jobId}-${clip.index}`" :checked="font === name" @change="pickFont(name)" />
                  <span :style="{ fontFamily: fontFamilyOf(name) }">{{ name }}</span>
                </label>
              </div>
              <input
                v-model="fontSearch"
                class="font-search"
                :list="`fonts-${jobId}-${clip.index}`"
                autocomplete="off"
                spellcheck="false"
                :placeholder="`Now: ${font} · search all Google Fonts`"
                aria-label="Search Google Fonts"
                @change="pickFont(fontSearch)"
              />
              <datalist :id="`fonts-${jobId}-${clip.index}`">
                <option v-for="name in fontList.all" :key="name" :value="name"></option>
              </datalist>
            </div>
            <p v-if="showCaptions" class="option-label">Animation</p>
            <div v-if="showCaptions" class="choices fx-grid" role="radiogroup" aria-label="Caption animation">
              <label v-for="item in ANIMATIONS" :key="item.value" class="choice">
                <input v-model="captionAnimation" type="radio" :name="`anim-${jobId}-${clip.index}`" :value="item.value" />
                <span class="fx-tile"><i class="fx-demo" :class="`anim-${item.value}`" aria-hidden="true"><b>SO</b><b>HOT</b></i>{{ item.label }}</span>
              </label>
            </div>
            <p v-if="showCaptions" class="option-label">Effect</p>
            <div v-if="showCaptions" class="choices fx-grid" role="radiogroup" aria-label="Caption effect">
              <label v-for="item in EFFECTS" :key="item.value" class="choice">
                <input v-model="captionEffect" type="radio" :name="`effect-${jobId}-${clip.index}`" :value="item.value" />
                <span class="fx-tile"><i class="fx-demo" :class="`effect-${item.value}`" aria-hidden="true"><b>WOW</b></i>{{ item.label }}</span>
              </label>
            </div>
            <div class="choices">
              <label v-for="item in captionSpots" :key="item.label" class="choice">
                <input
                  type="radio"
                  :name="`caption-${jobId}-${clip.index}`"
                  :checked="captionLayout === 'fixed' && captionPosition === item.value"
                  @change="placeCaption(item.value)"
                />
                <span>{{ item.label }}</span>
              </label>
              <label class="choice">
                <input
                  type="radio"
                  :name="`caption-${jobId}-${clip.index}`"
                  :checked="captionLayout === 'split'"
                  @change="captionLayout = 'split'"
                />
                <span>Top + bottom</span>
              </label>
            </div>
            <input
              type="range"
              min="10"
              max="85"
              :value="captionPosition"
              aria-label="Caption height, from top to bottom"
              @input="placeCaption(Number($event.target.value))"
            />
            <div v-if="showCaptions" class="caption-lines">
              <div class="refine-box">
                <div class="job-actions">
                  <button type="button" class="button" :disabled="refine.busy" @click="refineCaptions(false)">{{ refine.busy ? 'Refining…' : 'Refine captions' }}</button>
                  <button v-if="refine.canListen" type="button" class="button quiet" :disabled="refine.busy" @click="refineCaptions(true)">Listen to the voice again</button>
                </div>
                <p class="reframe-hint">Fixes Roman Urdu spellings (kia → kya, hy → hai, nhi → nahi), removes tags like [Music], joins repeated words, uses the words you corrected before, and moves each word to when it is actually said.</p>
                <p v-if="refine.note" class="clip-meta" role="status">{{ refine.note }}</p>
                <p v-if="refine.error" class="error-text" role="alert">{{ refine.error }}</p>
              </div>
              <p class="reframe-hint">Fix any wrong words, or remove a line. Each line keeps its timing. Words you fix are remembered for your next reels.</p>
              <div v-for="(line, index) in lines" :key="index" class="caption-line">
                <span class="clip-meta">{{ short(line.start) }}</span>
                <input :value="line.text" type="text" maxlength="160" :aria-label="`Caption at ${short(line.start)}`" @input="editLine(index, $event.target.value)" />
                <button class="copy-button" type="button" :aria-label="`Remove the caption at ${short(line.start)}`" @click="removeLine(index)">×</button>
              </div>
              <p v-if="!lines.length" class="reframe-hint">This reel has no spoken captions. Add your own text with a voice in Sound &amp; voice.</p>
              <button v-if="clip.originalWords" class="copy-button" type="button" @click="resetLines">Put back the original captions</button>
            </div>
          </fieldset>

          <fieldset v-show="tab === 'sound'" class="reframe-group">
            <legend>Sound</legend>
            <label class="reframe-slider">
              <span>Video sound</span>
              <input v-model.number="volume" type="range" min="0" max="2" step="0.05" aria-label="Volume of the video's own sound" />
            </label>
            <p class="reframe-hint">{{ volume === 0 ? 'Muted' : `${Math.round(volume * 100)}%` }}</p>
          </fieldset>

          <fieldset v-show="tab === 'sound'" class="reframe-group">
            <legend>Background music</legend>
            <template v-if="music.upload">
              <p>{{ music.name }}</p>
              <label class="reframe-slider">
                <span>Music volume</span>
                <input v-model.number="music.volume" type="range" min="0" max="1.5" step="0.05" />
              </label>
              <label class="reframe-check">
                <input v-model="music.duck" type="checkbox" />
                <span>Lower the music while someone talks</span>
              </label>
              <button class="copy-button" type="button" @click="music.upload = ''">Remove music</button>
            </template>
            <template v-else>
              <input :id="`music-${jobId}-${clip.index}`" type="file" accept="audio/*" class="visually-hidden" @change="chooseMusic($event.target.files[0])" />
              <label :for="`music-${jobId}-${clip.index}`" class="button quiet">{{ music.busy ? 'Uploading…' : 'Add music (MP3, WAV, M4A…)' }}</label>
              <p class="reframe-hint">Use music you have the rights to. It loops to fit the reel.</p>
            </template>
            <p v-if="music.error" class="error-text" role="alert">{{ music.error }}</p>
          </fieldset>

          <fieldset v-show="tab === 'sound'" class="reframe-group">
            <legend>Your text, read aloud</legend>
            <textarea v-model="voice.text" class="reframe-text" rows="4" maxlength="600" placeholder="Write what the voice should say"></textarea>
            <template v-if="voice.text.trim()">
              <label class="reframe-field">
                <span>Voice</span>
                <select v-model="voice.name">
                  <option value="">Default voice</option>
                  <option v-for="item in voices" :key="item.name" :value="item.name">{{ item.name.replace('Microsoft ', '').replace(' Desktop', '') }} ({{ item.gender }})</option>
                </select>
              </label>
              <label class="reframe-slider">
                <span>Speed</span>
                <input v-model.number="voice.rate" type="range" min="-5" max="5" step="1" />
              </label>
              <label class="reframe-slider">
                <span>Voice volume</span>
                <input v-model.number="voice.volume" type="range" min="0" max="2" step="0.05" />
              </label>
              <label class="reframe-slider">
                <span>Starts at</span>
                <input v-model.number="voice.at" type="range" min="0" :max="Math.max(0, trim.end - trim.start - 1)" step="0.5" />
              </label>
              <p class="reframe-hint">Starts {{ voice.at.toFixed(1) }}s into the reel.</p>
              <label class="reframe-check">
                <input v-model="voice.asCaptions" type="checkbox" />
                <span>Show this text as the captions</span>
              </label>
            </template>
            <p v-if="!voices.length" class="reframe-hint">Voices come from Windows, so they are only available on Windows PCs.</p>
          </fieldset>

          <fieldset v-show="tab === 'trim'" class="reframe-group">
            <legend>Trim</legend>
            <label class="reframe-slider">
              <span>Start</span>
              <input :value="trim.start" type="range" min="0" :max="sourceLength" step="0.1" @input="setTrim('start', Number($event.target.value))" />
            </label>
            <label class="reframe-slider">
              <span>End</span>
              <input :value="trim.end" type="range" min="0" :max="sourceLength" step="0.1" @input="setTrim('end', Number($event.target.value))" />
            </label>
            <p class="reframe-hint">Keeps {{ short(trim.start) }} to {{ short(trim.end) }} · {{ (trim.end - trim.start).toFixed(1) }}s</p>
          </fieldset>

          <fieldset v-show="tab === 'layers'" class="reframe-group">
            <legend>Text layers</legend>
            <button class="button quiet" type="button" @click="addText">Add text here</button>
            <ul class="layer-list">
              <li v-for="(layer, index) in texts" :key="'t' + index">
                <button type="button" class="copy-button" :class="{ on: selected?.kind === 'text' && selected.index === index }" @click="selected = { kind: 'text', index }; seek(trim.start + layer.start)">
                  {{ layer.text || 'Text' }} · {{ layer.start.toFixed(1) }}–{{ layer.end.toFixed(1) }}s
                </button>
                <button type="button" class="copy-button" :aria-label="`Delete text ${layer.text}`" @click="removeLayer('text', index)">×</button>
              </li>
            </ul>
            <template v-if="selected?.kind === 'text' && selectedLayer">
              <input v-model="selectedLayer.text" class="reframe-text" type="text" maxlength="120" aria-label="Text" />
              <label class="reframe-slider"><span>Size</span><input v-model.number="selectedLayer.size" type="range" min="24" max="220" step="2" /></label>
              <div class="swatches" role="radiogroup" aria-label="Text colour">
                <label v-for="color in TEXT_COLORS" :key="color" class="swatch" :style="{ '--swatch': color }">
                  <input v-model="selectedLayer.color" type="radio" :name="`text-color-${jobId}-${clip.index}`" :value="color" :aria-label="color" />
                  <span></span>
                </label>
              </div>
              <div class="choices" role="radiogroup" aria-label="Animation">
                <label v-for="item in [{ v: 'pop', l: 'Pop in' }, { v: 'fade', l: 'Fade' }, { v: 'none', l: 'None' }]" :key="item.v" class="choice">
                  <input v-model="selectedLayer.anim" type="radio" :name="`anim-${jobId}-${clip.index}`" :value="item.v" />
                  <span>{{ item.l }}</span>
                </label>
              </div>
              <label class="reframe-slider"><span>Starts</span><input v-model.number="selectedLayer.start" type="range" min="0" :max="Math.max(0.1, trim.end - trim.start - 0.2)" step="0.1" /></label>
              <label class="reframe-slider"><span>Ends</span><input v-model.number="selectedLayer.end" type="range" :min="selectedLayer.start + 0.2" :max="trim.end - trim.start" step="0.1" /></label>
              <p class="reframe-hint">Drag the text on the preview to place it. Shows {{ selectedLayer.start.toFixed(1) }}s to {{ selectedLayer.end.toFixed(1) }}s.</p>
            </template>
          </fieldset>

          <fieldset v-show="tab === 'pictures'" class="reframe-group">
            <legend>Pictures and objects</legend>
            <input :id="`picture-${jobId}-${clip.index}`" type="file" accept="image/png,image/jpeg,image/webp" class="visually-hidden" @change="addPicture($event.target.files[0]); $event.target.value = ''" />
            <label :for="`picture-${jobId}-${clip.index}`" class="button quiet">{{ pictureUpload.busy ? 'Uploading…' : 'Add a picture (PNG, JPG, WEBP)' }}</label>
            <p class="reframe-hint">A PNG with a see-through background works like a sticker.</p>
            <p v-if="pictureUpload.error" class="error-text" role="alert">{{ pictureUpload.error }}</p>
            <ul class="layer-list">
              <template v-for="(layer, index) in images" :key="'p' + index">
              <li v-if="!layer.auto">
                <button type="button" class="copy-button" :class="{ on: selected?.kind === 'picture' && selected.index === index }" @click="selected = { kind: 'picture', index }; seek(trim.start + layer.start)">
                  {{ layer.name }} · {{ layer.start.toFixed(1) }}–{{ layer.end.toFixed(1) }}s
                </button>
                <button type="button" class="copy-button" :aria-label="`Delete picture ${layer.name}`" @click="removeLayer('picture', index)">×</button>
              </li>
              </template>
            </ul>
            <div class="popup-panel">
              <b>Pop-ups when words are said</b>
              <p class="reframe-hint">Finds words in the captions (fire, money, haha, pyar, khana and many more) and pops a picture up right when each one is said.</p>
              <div class="job-actions">
                <button type="button" class="button" :disabled="popups.busy" @click="addPopups">{{ popups.busy ? 'Adding…' : popupCount ? 'Find pop-ups again' : 'Add pop-ups' }}</button>
                <button v-if="popupCount" type="button" class="button quiet" @click="clearPopups">Remove {{ popupCount }} pop-ups</button>
              </div>
              <label class="reframe-slider"><span>Pop-up size</span><input v-model.number="popups.size" type="range" min="0.1" max="0.5" step="0.01" /></label>
              <p v-if="popups.note" class="clip-meta" role="status">{{ popups.note }}</p>
              <p v-if="popups.error" class="error-text" role="alert">{{ popups.error }}</p>
              <b>Your own picture for a word</b>
              <div class="popup-own">
                <input v-model="popups.word" type="text" maxlength="30" placeholder="A word, like bhai" aria-label="Word" />
                <input :id="`word-picture-${jobId}-${clip.index}`" type="file" accept="image/png,image/jpeg,image/webp" class="visually-hidden" @change="addOwnWord($event.target.files[0]); $event.target.value = ''" />
                <label :for="`word-picture-${jobId}-${clip.index}`" class="button quiet">Pick its picture</label>
              </div>
              <ul v-if="ownWords.length" class="layer-list">
                <li v-for="item in ownWords" :key="item.word">
                  <span class="copy-button">{{ item.word }}</span>
                  <button type="button" class="copy-button" :aria-label="`Forget the picture for ${item.word}`" @click="removeOwnWord(item.word)">×</button>
                </li>
              </ul>
              <p class="reframe-hint">Your words are remembered for your next reels for 2 days. Click a pop-up on the timeline to move or resize it.</p>
            </div>
            <template v-if="selected?.kind === 'picture' && selectedLayer">
              <label class="reframe-slider"><span>Size</span><input v-model.number="selectedLayer.w" type="range" min="0.05" max="1.2" step="0.01" /></label>
              <label class="reframe-slider"><span>Opacity</span><input v-model.number="selectedLayer.opacity" type="range" min="0.05" max="1" step="0.05" /></label>
              <label class="reframe-slider"><span>Starts</span><input v-model.number="selectedLayer.start" type="range" min="0" :max="Math.max(0.1, trim.end - trim.start - 0.2)" step="0.1" /></label>
              <label class="reframe-slider"><span>Ends</span><input v-model.number="selectedLayer.end" type="range" :min="selectedLayer.start + 0.2" :max="trim.end - trim.start" step="0.1" /></label>
              <p class="reframe-hint">Drag the picture on the preview to place it.</p>
            </template>
          </fieldset>

          <fieldset v-show="tab === 'effects'" class="reframe-group">
            <legend>Colour look</legend>
            <div class="choices" role="radiogroup" aria-label="Colour look">
              <label v-for="item in LOOKS" :key="item.value" class="choice">
                <input v-model="look" type="radio" :name="`look-${jobId}-${clip.index}`" :value="item.value" />
                <span>{{ item.label }}</span>
              </label>
            </div>
            <label class="reframe-check"><input v-model="fade.in" type="checkbox" /><span>Fade in at the start</span></label>
            <label class="reframe-check"><input v-model="fade.out" type="checkbox" /><span>Fade out at the end</span></label>
          </fieldset>

          <fieldset v-show="tab === 'text'" class="reframe-group">
            <legend>Extras</legend>
            <label class="reframe-check">
              <input v-model="removePauses" type="checkbox" />
              <span>Remove silences (cuts quiet gaps)</span>
            </label>
            <p v-if="removePauses && voice.text.trim()" class="reframe-hint">Silences are kept while a voice-over is on, so the voice is not cut.</p>
            <label class="reframe-check">
              <input v-model="progress.on" type="checkbox" />
              <span>Progress bar along the bottom</span>
            </label>
            <div v-if="progress.on" class="swatches" role="radiogroup" aria-label="Progress bar colour">
              <label v-for="color in FRAME_COLORS" :key="color" class="swatch" :style="{ '--swatch': color }">
                <input v-model="progress.color" type="radio" :name="`progress-${jobId}-${clip.index}`" :value="color" :aria-label="color" />
                <span></span>
              </label>
            </div>
          </fieldset>

          <fieldset v-show="tab === 'text'" class="reframe-group">
            <legend>Frame</legend>
            <div class="frame-grid">
              <button
                v-for="item in FRAMES"
                :key="item.value"
                type="button"
                class="frame-card"
                :class="{ on: frame.style === item.value }"
                :aria-pressed="frame.style === item.value"
                @click="frame.style = item.value"
              >
                <span class="frame-sample" :class="item.value" :style="{ '--frame': frame.color }"><i></i></span>
                <small>{{ item.label }}</small>
              </button>
            </div>
            <div v-if="frame.style !== 'none' && frame.style !== 'cinema'" class="swatches" role="radiogroup" aria-label="Frame colour">
              <label v-for="color in FRAME_COLORS" :key="color" class="swatch" :style="{ '--swatch': color }">
                <input v-model="frame.color" type="radio" :name="`frame-color-${jobId}-${clip.index}`" :value="color" :aria-label="color" />
                <span></span>
              </label>
            </div>
            <div v-if="frame.style === 'box'" class="frame-adjust">
              <label class="reframe-slider"><span>Frame opacity</span><input v-model.number="frame.opacity" type="range" min="0.15" max="1" step="0.05" /></label>
              <label class="reframe-slider"><span>Backdrop blur</span><input v-model.number="frame.blur" type="range" min="0" max="24" step="1" /></label>
              <p class="reframe-hint">The boxed video floats over a softened copy of the footage.</p>
            </div>
          </fieldset>

          <fieldset v-show="tab === 'text'" class="reframe-group">
            <legend>Watermark</legend>
            <input v-model="mark.text" class="reframe-text" type="text" maxlength="40" placeholder="@yourname" aria-label="Watermark text" />
            <label class="reframe-slider">
              <span>Opacity</span>
              <input v-model.number="mark.opacity" type="range" min="0.1" max="1" step="0.05" />
            </label>
            <p v-if="mark.text.trim()" class="reframe-hint">Drag the watermark on the preview to move it.</p>
          </fieldset>

          <fieldset v-show="tab === 'crop'" class="reframe-group">
            <legend>Crop</legend>
            <div class="choices">
              <label class="choice">
                <input v-model="mode" type="radio" :name="`mode-${jobId}-${clip.index}`" value="move" />
                <span>Move camera</span>
              </label>
              <label class="choice">
                <input v-model="mode" type="radio" :name="`mode-${jobId}-${clip.index}`" value="split" />
                <span>Custom top + bottom</span>
              </label>
              <label class="choice">
                <input v-model="mode" type="radio" :name="`mode-${jobId}-${clip.index}`" value="single" />
                <span>Custom crop</span>
              </label>
            </div>
            <p class="reframe-hint">Custom crop works with uploaded videos and reels. Drag a box over the source video to choose exactly what appears.</p>
            <p v-if="mode === 'move'" class="reframe-hint">
              Drag on the video to choose what the reel shows. Add camera points to move the camera during the reel.
            </p>
            <p v-else-if="mode === 'split'" class="reframe-hint">
              Drag and resize the top and bottom boxes anywhere on the source video. Choose each crop ratio below.
            </p>
          </fieldset>
        </div>

        <figure class="reframe-preview">
          <canvas
            ref="canvas"
            :style="{ filter: LOOK_CSS[look] }"
            :width="PREVIEW.width"
            :height="PREVIEW.height"
            :class="{ movable: mark.text.trim() || (showTitle && title.trim()) }"
            aria-label="Preview of the reel. Drag the title or the watermark to move them."
            @pointerdown="grabMark"
            @pointermove="moveMark"
            @pointerup="dropMark"
            @pointercancel="dropMark"
          ></canvas>
          <figcaption>Preview</figcaption>
        </figure>
      </div>

      <div
        v-show="tab === 'crop' || tab === 'trim'"
        class="reframe-frame"
        role="slider"
        tabindex="0"
        aria-label="Camera position"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="Math.round(boxCenter * 100)"
        @pointerdown="pointAt"
        @pointermove="drag"
        @keydown="nudge"
      >
        <video
          ref="wide"
          :src="sourceUrl"
          muted
          playsinline
          preload="auto"
          @loadedmetadata="measure"
          @timeupdate="onTime"
          @play="playing = true"
          @pause="playing = false"
        ></video>
        <div
          v-if="mode === 'move'"
          class="reframe-box"
          :class="{ auto: isAuto }"
          :style="{ left: `${boxLeft}%`, width: `${boxShare * 100}%` }"
        ></div>
        <template v-else-if="mode === 'split'">
        <div
            v-for="part in ['top', 'bottom']"
            :key="part"
            class="reframe-part"
            :class="[part, { dragging: activePart === part }]"
          :style="partStyle(part)"
            tabindex="0"
            :aria-label="part === 'top' ? 'Top area, use arrow keys to move' : 'Bottom area, use arrow keys to move'"
          @pointerdown="grabPart(part, $event)"
            @pointermove="movePart"
            @pointerup="dropPart"
            @pointercancel="dropPart"
            @keydown.stop="nudgePart(part, $event)"
          >
            <span>{{ part === 'top' ? 'Top' : 'Bottom' }}</span>
            <i
              class="reframe-handle"
              :aria-label="part === 'top' ? 'Resize the top area' : 'Resize the bottom area'"
              @pointerdown.stop="grabPart(part, $event, true)"
            ></i>
          </div>
        </template>
        <div
          v-else
          class="reframe-part custom"
          :class="{ dragging: activePart === 'single' }"
          :style="partStyle('single')"
          tabindex="0"
          aria-label="Custom crop region. Drag to move and use the corner to resize."
          @pointerdown="grabPart('single', $event)"
          @pointermove="movePart"
          @pointerup="dropPart"
          @pointercancel="dropPart"
        >
          <span>Custom crop</span>
          <i class="reframe-handle" aria-label="Resize custom crop" @pointerdown.stop="grabPart('single', $event, true)"></i>
        </div>
      </div>

      <section class="timeline" aria-label="Layers">
        <div class="timeline-head">
          <b>Layers</b>
          <span class="clip-meta">{{ short(Math.max(0, now - trim.start)) }} / {{ short(timelineLength) }}</span>
          <span class="timeline-add">
            <button class="copy-button" type="button" @click="tab = 'layers'; addText()">+ Text</button>
            <label :for="`picture-${jobId}-${clip.index}`" class="copy-button" @click="tab = 'pictures'">+ Picture</label>
          </span>
        </div>
        <div v-for="row in tracks" :key="row.id" class="timeline-row" :class="[row.kind, { chosen: row.editable && selected?.kind === row.kind && (row.bars || [row]).some((bar) => bar.index === selected.index) }]">
          <span class="timeline-label" :title="row.label">
            <button
              v-if="row.id !== 'video'"
              type="button"
              class="timeline-remove"
              :aria-label="`Remove ${row.label} from the reel`"
              :title="`Remove ${row.label}`"
              @click.stop="removeRow(row)"
            >✕</button>
            {{ row.label }}
          </span>
          <div class="timeline-track" @pointerdown="seekTimeline">
            <div
              v-for="bar in row.bars || [row]"
              :key="bar.index ?? row.id"
              class="timeline-bar"
              :class="{ editable: row.editable, picked: row.editable && selected?.kind === row.kind && selected.index === bar.index }"
              :style="{ left: `${(bar.start / timelineLength) * 100}%`, width: `${Math.max(1, ((bar.end - bar.start) / timelineLength) * 100)}%` }"
              :title="`${bar.label || row.label}: ${bar.start.toFixed(1)}s to ${bar.end.toFixed(1)}s`"
              @pointerdown="grabTrack(row, $event, bar)"
              @pointermove="moveTrack"
              @pointerup="dropTrack"
              @pointercancel="dropTrack"
            >
              <i v-if="row.editable" class="edge start"></i>
              <i v-if="row.editable" class="edge end"></i>
            </div>
            <span class="timeline-playhead" :style="{ left: `${playheadShare * 100}%` }" aria-hidden="true"></span>
          </div>
        </div>
        <p class="reframe-hint">Click a layer to edit it. Drag text and picture bars to change when they show; drag their ends to make them longer or shorter.</p>
      </section>

      <div class="reframe-transport">
        <button class="copy-button" type="button" @click="togglePlay">{{ playing ? 'Pause' : 'Play' }}</button>
        <input
          type="range"
          min="0"
          :max="sourceLength"
          step="0.1"
          :value="now"
          aria-label="Moment in the reel"
          @input="seek(Number($event.target.value))"
        />
        <span class="clip-meta">{{ short(now) }}</span>
      </div>

      <div v-if="tab === 'crop' && mode === 'split'" class="reframe-sizes">
        <label>
          <span>Top panel height</span>
          <input v-model.number="topShare" type="range" min="0.3" max="0.7" step="0.01" aria-label="Height of the top panel" />
        </label>
        <label class="crop-aspect">
          <span>Top crop ratio</span>
          <select :value="panelAspects.top" @change="setAspect('top', $event.target.value)">
            <option value="original">Original</option><option value="portrait">9:16</option><option value="square">1:1</option><option value="wide">16:9</option>
          </select>
        </label>
        <button class="copy-button" type="button" @click="resetCrop('top')">Reset top crop</button>
        <label class="crop-aspect">
          <span>Bottom crop ratio</span>
          <select :value="panelAspects.bottom" @change="setAspect('bottom', $event.target.value)">
            <option value="original">Original</option><option value="portrait">9:16</option><option value="square">1:1</option><option value="wide">16:9</option>
          </select>
        </label>
        <button class="button quiet" type="button" @click="wholeGame">Bottom: whole video</button>
      </div>

      <div v-if="tab === 'crop' && mode === 'single'" class="reframe-sizes">
        <label class="crop-aspect"><span>Crop ratio preset</span><select v-model="cropAspect" @change="setAspect('single', cropAspect)"><option value="reel">9:16</option><option value="original">Original</option><option value="square">1:1</option><option value="wide">16:9</option></select></label>
        <button class="copy-button" type="button" @click="resetCrop('single')">Reset crop</button>
        <span class="reframe-hint">Drag the box on the video to choose a region, then drag its corner to resize.</span>
      </div>

      <div v-if="tab === 'crop' && mode === 'move'" class="reframe-points">
        <button class="button quiet" type="button" @click="addPoint">Add camera point here</button>
        <ul v-if="points.length">
          <li v-for="point in points" :key="point.t">
            <button class="copy-button" type="button" @click="seek(point.t)">
              {{ short(point.t) }} · {{ Math.round(point.x * 100) }}% across
            </button>
            <button
              class="copy-button"
              type="button"
              :aria-label="`Remove the camera point at ${short(point.t)}`"
              @click="removePoint(point)"
            >
              Remove
            </button>
          </li>
        </ul>
      </div>

      <div v-if="tab === 'crop' && mode === 'move' && !points.length" class="choices">
        <label v-for="item in presets" :key="item.label" class="choice">
          <input
            type="radio"
            :name="`frame-${jobId}-${clip.index}`"
            :checked="choice === item.value"
            @change="choosePreset(item.value)"
          />
          <span>{{ item.label }}</span>
        </label>
      </div>

      <p v-if="reframeError" class="error-text" role="alert">{{ reframeError }}</p>
      <div class="save-bar">
        <div class="save-bar-history">
          <button class="copy-button" type="button" :disabled="!history.back.length && editSnapshot === history.settled" title="Undo (Ctrl+Z)" @click="undo">↶ Undo</button>
          <button class="copy-button" type="button" :disabled="!history.forward.length" title="Redo (Ctrl+Y)" @click="redo">↷ Redo</button>
        </div>
        <span class="save-state" :class="{ unsaved }" role="status">{{ sending ? 'Saving…' : unsaved ? 'Unsaved changes' : 'All changes saved' }}</span>
        <button class="button" type="button" :disabled="sending" title="Save and render (Ctrl+S)" @click="reframe">
          {{ sending ? 'Starting…' : unsaved ? 'Save changes' : 'Render again' }}
        </button>
      </div>
    </section>

    <section class="clip-copy">
      <div class="clip-copy-head">
        <h3>Title</h3>
        <button class="copy-button" type="button" @click="copy('title', clip.title)">
          {{ copied === 'title' ? 'Copied' : 'Copy title' }}
        </button>
      </div>
      <h2>{{ clip.title }}</h2>
    </section>

    <section v-if="captionText" class="clip-copy">
      <div class="clip-copy-head">
        <h3>Caption</h3>
        <button class="copy-button" type="button" @click="copy('caption', captionText)">
          {{ copied === 'caption' ? 'Copied' : 'Copy caption' }}
        </button>
      </div>
      <p class="clip-post">{{ captionText }}</p>
    </section>
  </article>
</template>

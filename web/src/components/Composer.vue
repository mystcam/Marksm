<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import CaptionPreview from './CaptionPreview.vue';
import ColorField from './ColorField.vue';
import PromptBar from './PromptBar.vue';
import { MAKER_SUGGESTIONS } from '../prompt.js';

const props = defineProps({ library: { type: Boolean, default: false } });
const emit = defineEmits(['created', 'created-many']);
const MAX_LINKS = 10;

const STEPS = [
  { id: 1, label: 'Video' },
  { id: 2, label: 'Reel style' },
  { id: 3, label: 'Captions' },
  { id: 4, label: 'Finish' },
];
const lengths = [
  { value: 'short', label: 'Short', hint: '15–35s' },
  { value: 'medium', label: 'Medium', hint: '25–55s' },
  { value: 'long', label: 'Long', hint: '45–90s' },
  { value: 'whole', label: 'Whole video', hint: 'up to 3 min' },
];
// These are the exact colours burned into the video, so they stay as plain values.
const styles = [
  { value: 'teal', label: 'Teal', text: '#ffffff', highlight: '#12d6c5' },
  { value: 'pop', label: 'Pop', text: '#ffffff', highlight: '#ffe600' },
  { value: 'neon', label: 'Neon', text: '#ffffff', highlight: '#31e7ff' },
  { value: 'flame', label: 'Flame', text: '#ffffff', highlight: '#ff553a' },
  { value: 'clean', label: 'Clean', text: '#b4b4b4', highlight: '#ffffff' },
];
const colors = [
  { name: 'White', value: '#ffffff' },
  { name: 'Yellow', value: '#ffe600' },
  { name: 'Green', value: '#39ff88' },
  { name: 'Blue', value: '#39c6ff' },
  { name: 'Red', value: '#ff553a' },
  { name: 'Pink', value: '#ff3d8b' },
  { name: 'Magenta', value: '#ff4fd8' },
];
const positions = [
  { label: 'Top', value: 18 },
  { label: 'Middle', value: 50 },
  { label: 'Bottom', value: 70 },
];
// How much of a live stream is searched; 0 means the whole stream.
const liveLengths = [
  { value: 15, label: 'Last 15 min' },
  { value: 30, label: 'Last 30 min' },
  { value: 60, label: 'Last hour' },
  { value: 0, label: 'Whole stream' },
];
const layouts = [
  { label: 'Streams only', value: 'auto' },
  { label: 'All videos', value: 'all' },
  { label: 'Off', value: 'off' },
];
const qualities = [
  { label: '1080p', value: 'hd' },
  { label: '4K', value: '4k' },
];
const framings = [
  { label: 'Auto', value: 'auto' },
  { label: 'Left', value: 'left' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'right' },
];
const zooms = [
  { label: 'Off', value: 'off' },
  { label: 'Subtle', value: 'subtle' },
  { label: 'Punchy', value: 'punchy' },
];
const sizes = [
  { label: 'Medium', value: 'medium' },
  { label: 'Big', value: 'big' },
  { label: 'Huge', value: 'huge' },
];
const alignments = [
  { label: 'Left', value: 'left' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'right' },
];

// Ready-made looks. A template only fills in settings; everything stays changeable afterwards.
const REEL_TEMPLATES = [
  { id: 'auto', icon: '✨', name: 'Auto', note: 'Detects gaming, streams, podcasts, sports and picks the layout', settings: { framing: 'auto', cameraZoom: 'punchy', liveLayout: 'auto' } },
  { id: 'talking', icon: '🗣️', name: 'Talking head', note: 'Follows whoever speaks, with punchy zooms', settings: { framing: 'auto', cameraZoom: 'punchy', liveLayout: 'auto' } },
  { id: 'gaming', icon: '🎮', name: 'Gaming stream', note: 'Facecam on top, the whole 16:9 game below', settings: { framing: 'auto', cameraZoom: 'off', liveLayout: 'all' } },
  { id: 'sports', icon: '⚽', name: 'Sports', note: 'Follows the play, with a gentle zoom', settings: { framing: 'auto', cameraZoom: 'subtle', liveLayout: 'off' } },
  { id: 'podcast', icon: '🎙️', name: 'Podcast', note: 'Cuts between speakers, soft zooms', settings: { framing: 'auto', cameraZoom: 'subtle', liveLayout: 'off' } },
  { id: 'kids', icon: '📚', name: 'Kids learning', note: 'Uses the full video; makes several short clips with original audio', settings: { framing: 'center', cameraZoom: 'subtle', liveLayout: 'off', length: 'short', clips: 'auto', captionsOn: true, captionStyle: 'neon', textColor: '#ffffff', highlightColor: '#31e7ff', captionFont: 'Lilita One', captionSize: 'big', captionAnimation: 'pop', captionEffect: 'shadow', captionPosition: 70, reelTitle: true } },
  { id: 'still', icon: '🎯', name: 'Steady centre', note: 'Holds the middle, no movement', settings: { framing: 'center', cameraZoom: 'off', liveLayout: 'off' } },
];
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
// How the captions are written.
const SCRIPTS = [
  { value: 'roman', label: 'Roman Urdu + English', hint: 'kya scene hai bro' },
  { value: 'urdu', label: 'Urdu', hint: 'کیا سین ہے' },
  { value: 'english', label: 'English', hint: 'translated' },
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
const CAPTION_TEMPLATES = [
  { id: 'auto', name: 'Auto: match how they talk', settings: { captionsOn: true, captionStyle: 'pink', textColor: '#ffffff', highlightColor: '#ffe600', captionFont: 'Luckiest Guy', captionSize: 'big', captionPosition: 70, captionLayout: 'fixed', captionAlign: 'center', bigWords: true, reelTitle: true } },
  { id: 'pink', name: 'Pink pop', settings: { captionsOn: true, captionStyle: 'pink', textColor: '#ffffff', highlightColor: '#ff3d8b', captionFont: 'Poppins', captionSize: 'big', captionPosition: 70, captionLayout: 'fixed', captionAlign: 'center', bigWords: true, reelTitle: true } },
  { id: 'yellow', name: 'Yellow bold', settings: { captionsOn: true, captionStyle: 'pop', textColor: '#ffffff', highlightColor: '#ffe600', captionFont: 'Anton', captionSize: 'huge', captionPosition: 62, captionLayout: 'fixed', captionAlign: 'center', bigWords: true, reelTitle: true } },
  { id: 'neon', name: 'Neon green', settings: { captionsOn: true, captionStyle: 'neon', textColor: '#ffffff', highlightColor: '#39ff88', captionFont: 'Bebas Neue', captionSize: 'huge', captionPosition: 70, captionLayout: 'fixed', captionAlign: 'center', bigWords: true, reelTitle: true } },
  { id: 'neonglow', name: 'Neon glow', settings: { captionsOn: true, captionEffect: 'neon', captionStyle: 'pink', textColor: '#ffffff', highlightColor: '#ff3d8b', captionFont: 'Bebas Neue', captionSize: 'huge', captionPosition: 66, captionLayout: 'fixed', captionAlign: 'center', bigWords: true, reelTitle: true } },
  { id: 'fire', name: 'Fire', settings: { captionsOn: true, captionEffect: 'fire', captionStyle: 'flame', textColor: '#fff3c4', highlightColor: '#ffb300', captionFont: 'Bangers', captionSize: 'huge', captionPosition: 66, captionLayout: 'fixed', captionAlign: 'center', bigWords: true, reelTitle: true } },
  { id: 'flame', name: 'Flame', settings: { captionsOn: true, captionStyle: 'flame', textColor: '#ffffff', highlightColor: '#ff553a', captionFont: 'Bangers', captionSize: 'big', captionPosition: 70, captionLayout: 'fixed', captionAlign: 'center', bigWords: true, reelTitle: true } },
  { id: 'split', name: 'Top + bottom', settings: { captionsOn: true, captionStyle: 'pink', textColor: '#ffffff', highlightColor: '#ff3d8b', captionFont: 'Montserrat', captionSize: 'big', captionLayout: 'split', captionAlign: 'center', bigWords: true, reelTitle: false } },
  { id: 'minimal', name: 'Minimal', settings: { captionsOn: true, captionStyle: 'clean', textColor: '#b4b4b4', highlightColor: '#ffffff', captionFont: 'Inter', captionSize: 'medium', captionPosition: 76, captionLayout: 'fixed', captionAlign: 'center', bigWords: false, reelTitle: false } },
  { id: 'none', name: 'No captions', settings: { captionsOn: false, reelTitle: false } },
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
const REEL_KEYS = ['framing', 'cameraZoom', 'liveLayout', 'quality', 'length', 'clips', 'frameStyle', 'frameColor', 'frameOpacity', 'frameBlur', 'removePauses', 'progressOn', 'progressColor'];
const CAPTION_KEYS = ['captionEffect', 'captionAnimation', 'captionsOn', 'captionStyle', 'textColor', 'highlightColor', 'captionFont', 'captionSize', 'captionPosition', 'captionLayout', 'captionAlign', 'bigWords', 'reelTitle'];

// Checks pasted links as you type, so mistakes show before pressing Make reels.
const VIDEO_LINK = /^(https?:\/\/)?((www|m|music)\.)?(youtube\.com\/(watch\?|live\/|shorts\/|embed\/)|youtu\.be\/|facebook\.com\/(?:[^\s]*\/(?:reel|reels|watch|share\/v)\/)|fb\.watch\/)/i;
const linkCheck = computed(() => {
  const links = form.url.split(/\s+/).filter(Boolean);
  const good = links.filter((link) => VIDEO_LINK.test(link)).length;
  return { total: links.length, good, bad: links.length - good };
});
const canPaste = typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.readText);
async function pasteLink() {
  try {
    const text = (await navigator.clipboard.readText()).trim();
    if (text) form.url = form.url.trim() ? `${form.url.trim()} ${text}` : text;
  } catch {
    error.value = 'Your browser did not allow pasting. Press Ctrl+V in the box instead.';
  }
}
// One line that says what you are about to get.
const shortSummary = computed(() => {
  const length = lengths.find((item) => item.value === form.length);
  const parts = [form.length === 'whole' ? 'Whole video' : form.clips === 'auto' ? 'Auto number of reels' : `${form.clips} reel${form.clips === 1 ? '' : 's'}`];
  if (form.length !== 'whole' && length) parts.push(`${length.label} (${length.hint})`);
  parts.push(form.quality === '4k' ? '4K' : '1080p');
  if (!form.captionsOn) parts.push('no captions');
  return parts.join(' · ');
});

const form = reactive({
  url: '',
  clips: 'auto',
  length: 'medium',
  cameraZoom: 'punchy',
  framing: 'auto',
  quality: 'hd',
  liveMinutes: 30,
  liveLayout: 'auto',
  frameStyle: 'none',
  frameColor: '#12d6c5',
  frameOpacity: 0.86,
  frameBlur: 12,
  removePauses: false,
  autoMusic: false,
  progressOn: false,
  progressColor: '#12d6c5',
  captionsOn: true,
  captionEffect: 'none',
  captionAnimation: 'pop',
  captionScript: 'roman',
  captionAccuracy: 'best',
  captionStyle: 'pink',
  textColor: styles[0].text,
  highlightColor: styles[0].highlight,
  captionPosition: 70,
  captionAlign: 'center',
  captionFont: 'Poppins',
  captionSize: 'big',
  captionLayout: 'fixed',
  bigWords: true,
  reelTitle: true,
  watermarkText: '',
  watermarkX: 50,
  watermarkY: 92,
  watermarkOpacity: 0.5,
  rightsConfirmed: false,
});
const step = ref(1);
const source = ref('link');
const reelTemplate = ref('auto');
const captionTemplate = ref('auto');
const myTemplates = ref([]);
const saving = reactive({ kind: '', name: '', error: '' });

// Fonts: the popular ones are downloaded ahead on the server, so picking them is quick.
const fontInput = ref('Poppins');
const fontNames = ref([]);
const popularFonts = ref([]);
const fontFamily = ref('');
const fontStatus = ref('');
let fontRequest = 0;

function setPosition(value) {
  form.captionPosition = value;
  form.captionLayout = 'fixed';
}

async function loadFontList() {
  if (fontNames.value.length) return;
  try {
    const data = await (await fetch('/api/fonts')).json();
    fontNames.value = data.fonts;
    popularFonts.value = ['Poppins', ...(data.popular || [])];
    loadChipFonts();
  } catch {
    fontStatus.value = 'Google Fonts could not be reached.';
  }
}

const chipFamilies = reactive({});
const chipFamily = (name) => chipFamilies[name] || undefined;
function loadChipFonts() {
  for (const name of popularFonts.value) {
    if (name === 'Poppins') {
      chipFamilies[name] = 'var(--font-caption)';
      continue;
    }
    const family = `caption-${name.replace(/ /g, '-')}`;
    new FontFace(family, `url(/api/fonts/${encodeURIComponent(name)}/file)`)
      .load()
      .then((face) => {
        document.fonts.add(face);
        chipFamilies[name] = `'${family}'`;
      })
      .catch(() => {});
  }
}

async function useFont(requested) {
  const typed = String(requested || '').trim();
  const name = fontNames.value.find((font) => font.toLowerCase() === typed.toLowerCase()) || typed;
  if (!name) {
    fontInput.value = form.captionFont;
    return;
  }
  const request = (fontRequest += 1);
  fontStatus.value = name === form.captionFont && fontFamily.value ? '' : 'Getting font…';
  try {
    let family = '';
    if (name !== 'Poppins') {
      family = `caption-${name.replace(/ /g, '-')}`;
      if (![...document.fonts].some((face) => face.family === family)) {
        const face = new FontFace(family, `url(/api/fonts/${encodeURIComponent(name)}/file)`);
        document.fonts.add(await face.load());
      }
    }
    if (request !== fontRequest) return;
    form.captionFont = name;
    fontInput.value = name;
    fontFamily.value = family && `'${family}'`;
    fontStatus.value = '';
  } catch {
    if (request !== fontRequest) return;
    fontStatus.value = `"${name}" was not found on Google Fonts.`;
    fontInput.value = form.captionFont;
  }
}

const uppercase = computed(() => form.captionStyle !== 'clean');

function applyStyle(style) {
  form.textColor = style.text;
  form.highlightColor = style.highlight;
}

// Settings from the prompt bar. Editor-only requests (looks, fades, pop-ups) are handed back as not used here.
const CAPTION_PROMPT_KEYS = ['captionsOn', 'reelTitle', 'highlightColor', 'captionAnimation', 'captionEffect', 'captionFont', 'captionSize', 'captionLayout', 'captionPosition'];
const FORM_PROMPT_KEYS = ['clips', 'length', 'quality', 'liveMinutes', 'frameStyle', 'frameColor', 'removePauses', 'progressOn', ...CAPTION_PROMPT_KEYS];
function applyPrompt(changes) {
  const unused = [];
  if (changes.reelStyle) {
    const template = REEL_TEMPLATES.find((item) => item.id === changes.reelStyle);
    if (template) {
      applyTemplate('reel', template);
      if (template.id === 'kids') captionTemplate.value = 'custom';
    }
  }
  for (const [key, value] of Object.entries(changes)) {
    if (key === 'reelStyle') {
      const template = REEL_TEMPLATES.find((item) => item.id === value);
      if (template) applyTemplate('reel', template);
      continue;
    }
    if (!FORM_PROMPT_KEYS.includes(key)) {
      unused.push(key);
      continue;
    }
    if (key === 'captionFont') useFont(value);
    else form[key] = value;
    if (key === 'captionPosition') form.captionLayout = 'fixed';
    if (key === 'highlightColor') form.textColor = '#ffffff';
  }
  if (Object.keys(changes).some((key) => CAPTION_PROMPT_KEYS.includes(key))) captionTemplate.value = 'custom';
  if (changes.length === 'whole') form.clips = 1;
  return unused;
}

// With the Auto cards picked, the server chooses the layout and captions after looking at the video.
const autoFlags = () => ({ autoReel: reelTemplate.value === 'auto', autoCaptions: captionTemplate.value === 'auto' && form.captionsOn, learningMode: reelTemplate.value === 'kids' });

function applyTemplate(kind, template) {
  if (kind === 'caption') Object.assign(form, { captionEffect: 'none', captionAnimation: 'pop' });
  Object.assign(form, template.settings);
  if (kind === 'reel') reelTemplate.value = template.id;
  else {
    captionTemplate.value = template.id;
    if (template.settings.captionFont) useFont(template.settings.captionFont);
  }
}

const savedOf = (kind) => myTemplates.value.filter((template) => template.kind === kind);

async function loadTemplates() {
  if (!props.library) return;
  try {
    myTemplates.value = (await (await fetch('/api/templates')).json()).templates || [];
  } catch {
    myTemplates.value = [];
  }
}

function startSaving(kind) {
  Object.assign(saving, { kind, name: '', error: '' });
}

async function saveTemplate() {
  const keys = saving.kind === 'reel' ? REEL_KEYS : CAPTION_KEYS;
  const settings = Object.fromEntries(keys.map((key) => [key, form[key]]));
  try {
    const response = await fetch('/api/templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: saving.kind, name: saving.name, settings }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    myTemplates.value = [...myTemplates.value, data];
    if (saving.kind === 'reel') reelTemplate.value = data.id;
    else captionTemplate.value = data.id;
    saving.kind = '';
  } catch (failure) {
    saving.error = failure.message || 'The template could not be saved.';
  }
}

async function removeTemplate(template) {
  await fetch(`/api/templates/${template.id}`, { method: 'DELETE' }).catch(() => {});
  myTemplates.value = myTemplates.value.filter((item) => item.id !== template.id);
}

// Uploading your own video.
const upload = reactive({ file: null, progress: 0, busy: false, done: null, error: '', over: false });

function chooseFile(file) {
  if (!file) return;
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (!['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi'].includes(extension)) {
    Object.assign(upload, { file: null, progress: 0, done: null, error: 'Choose an MP4, MOV, MKV, WEBM, M4V or AVI video.' });
    return;
  }
  Object.assign(upload, { file, progress: 0, done: null, error: '' });
  sendFile(file);
}

function sendFile(file) {
  upload.busy = true;
  const request = new XMLHttpRequest();
  request.open('POST', `/api/uploads?name=${encodeURIComponent(file.name)}`);
  request.timeout = 30 * 60 * 1000;
  request.setRequestHeader('Content-Type', 'application/octet-stream');
  request.upload.onprogress = (event) => {
    if (event.lengthComputable) upload.progress = event.loaded / event.total;
  };
  request.onload = () => {
    upload.busy = false;
    let data = {};
    try {
      data = JSON.parse(request.responseText);
    } catch {
      // A broken answer is handled below.
    }
    if (request.status >= 200 && request.status < 300) upload.done = data;
    else upload.error = data.error || 'The upload failed. Try again.';
  };
  request.onerror = () => {
    upload.busy = false;
    upload.error = 'The upload failed. Check marksm is still running.';
  };
  request.ontimeout = () => {
    upload.busy = false;
    upload.error = 'The upload timed out. Check your connection and try again.';
  };
  request.onabort = () => {
    upload.busy = false;
    upload.error = 'The upload was cancelled. Try again when ready.';
  };
  request.send(file);
}

function dropFile(event) {
  upload.over = false;
  chooseFile(event.dataTransfer?.files?.[0]);
}

const error = ref('');
const sending = ref(false);
const links = computed(() => [...new Set(form.url.split(/\s+/).filter(Boolean))]);

const summary = computed(() => {
  const template = (list, saved, id) => list.find((item) => item.id === id)?.name || saved.find((item) => item.id === id)?.name || 'Custom';
  return [
    ['Video', source.value === 'link' ? `${links.value.length || 'No'} link${links.value.length === 1 ? '' : 's'}` : upload.done?.name || 'Nothing uploaded yet'],
    ['Reels', `${form.length === 'whole' ? '1 (whole video)' : form.clips === 'auto' ? 'Auto' : form.clips} · ${lengths.find((item) => item.value === form.length)?.label} · ${form.quality === '4k' ? '4K' : '1080p'}`],
    ['Reel style', template(REEL_TEMPLATES, savedOf('reel'), reelTemplate.value)],
    ['Frame', FRAMES.find((item) => item.value === form.frameStyle)?.label || 'No frame'],
    ['Captions', form.captionsOn ? `${template(CAPTION_TEMPLATES, savedOf('caption'), captionTemplate.value)} · ${form.captionFont}` : 'Off'],
    ['Watermark', form.watermarkText.trim() || 'None'],
    ['Extras', [form.removePauses && 'Silences removed', form.progressOn && 'Progress bar', form.autoMusic && 'Music from my library'].filter(Boolean).join(' · ') || 'None'],
  ];
});

// The short line under each step: what is chosen there right now.
function stepNote(id) {
  const pick = (name) => summary.value.find(([label]) => label === name)?.[1] || '';
  if (id === 1) return (source.value === 'link' ? links.value.length : upload.done) ? pick('Reels') : 'Add a video';
  if (id === 2) return pick('Reel style');
  if (id === 3) return captionTemplate.value === 'auto' && form.captionsOn ? 'Auto: matches how they talk' : pick('Captions');
  return 'Check and make';
}

function go(to) {
  error.value = '';
  step.value = Math.min(4, Math.max(1, to));
}

async function submit() {
  error.value = '';
  if (source.value === 'link' && !links.value.length) {
    step.value = 1;
    error.value = 'Paste a YouTube or Facebook Reel link to start.';
    return;
  }
  if (source.value === 'upload' && !upload.done) {
    step.value = 1;
    error.value = upload.busy ? 'Wait for the upload to finish.' : 'Upload a video to start.';
    return;
  }
  if (links.value.length > MAX_LINKS) {
    step.value = 1;
    error.value = `Paste up to ${MAX_LINKS} links at a time.`;
    return;
  }
  if (!form.rightsConfirmed) {
    step.value = 4;
    error.value = 'Confirm you have the rights to clip this video.';
    return;
  }
  sending.value = true;
  try {
    const bodies =
      source.value === 'upload'
        ? [{ ...form, ...autoFlags(), url: undefined, upload: upload.done.id, uploadName: upload.done.name }]
        : links.value.map((url) => ({ ...form, ...autoFlags(), url }));
    const ids = [];
    for (const body of bodies) {
      const response = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        // Links already accepted keep running, so show them instead of losing them.
        if (ids.length) break;
        throw new Error(data.error);
      }
      ids.push(data.id);
    }
    if (ids.length > 1 && props.library) emit('created-many');
    else emit('created', ids[0]);
  } catch (failure) {
    // "Failed to fetch" means marksm itself is not running (its window was closed), not a problem with the video.
    error.value = failure instanceof TypeError
      ? 'marksm is not running. Open "Start marksm" again (or keep its window open), then press Make reels.'
      : failure.message || 'The server could not be reached. Try again.';
  } finally {
    sending.value = false;
  }
}

// Ctrl+Enter makes the reels from any step.
function onKey(event) {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    submit();
  }
}

onMounted(() => {
  loadFontList();
  loadTemplates();
  window.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="workbench">
    <section>
      <h1 class="headline">Paste a link. Leave with <span>reels.</span></h1>
      <p class="lede">Drop a YouTube or Facebook Reel link, or a video. marksm finds the best moments and cuts them into captioned reels.</p>

      <PromptBar :suggestions="MAKER_SUGGESTIONS" :apply="applyPrompt" />

      <nav class="steps" aria-label="Steps">
        <button
          v-for="item in STEPS"
          :key="item.id"
          type="button"
          class="step-tab"
          :class="{ on: step === item.id, done: step > item.id }"
          :aria-current="step === item.id ? 'step' : undefined"
          @click="go(item.id)"
        >
          <b>{{ step > item.id ? '✓' : item.id }}</b>
          <span class="step-text">
            <span class="step-name">{{ item.label }}</span>
            <small class="step-note">{{ stepNote(item.id) }}</small>
          </span>
        </button>
        <span class="steps-progress" :style="{ '--done': (step - 1) / 3 }" aria-hidden="true"></span>
      </nav>

      <form class="form" novalidate @submit.prevent="submit">
        <!-- Step 1: the video -->
        <div v-show="step === 1" class="step-panel">
          <div class="choices source-switch" role="radiogroup" aria-label="Where the video comes from">
            <label class="choice">
              <input v-model="source" type="radio" name="source" value="link" />
              <span>Video link</span>
            </label>
            <label class="choice">
              <input v-model="source" type="radio" name="source" value="upload" />
              <span>Upload a video</span>
            </label>
          </div>

          <template v-if="source === 'link'">
            <div class="link-row" :class="{ 'has-error': error && step === 1 }">
              <input
                v-model="form.url"
                type="text"
                inputmode="url"
                autocomplete="off"
                spellcheck="false"
                placeholder="YouTube or Facebook Reel link…"
                aria-label="YouTube or Facebook video links"
                :aria-invalid="Boolean(error)"
                aria-describedby="form-error"
              />
              <button v-if="canPaste && !form.url.trim()" class="copy-button paste-button" type="button" @click="pasteLink">Paste</button>
              <button class="button" type="submit" :disabled="sending">{{ sending ? 'Starting…' : 'Make reels' }}</button>
            </div>
            <p v-if="!linkCheck.total" class="field-hint">Videos and live streams both work. Paste several links with a space between them to make them all.</p>
            <p v-else class="link-check" :class="{ bad: linkCheck.bad }" role="status">
              <span v-if="linkCheck.good">✓ {{ linkCheck.good === 1 ? '1 video ready' : `${linkCheck.good} videos ready, made one after another` }}</span>
              <span v-if="linkCheck.bad">⚠ {{ linkCheck.bad === 1 ? "1 link doesn't look like a supported video link" : `${linkCheck.bad} links don't look like supported video links` }}</span>
            </p>
          </template>

          <div
            v-else
            class="dropzone"
            :class="{ over: upload.over }"
            @dragover.prevent="upload.over = true"
            @dragleave="upload.over = false"
            @drop.prevent="dropFile"
          >
            <input id="video-file" type="file" accept="video/*,.mkv" class="visually-hidden" @change="chooseFile($event.target.files[0])" />
            <span class="drop-icon" aria-hidden="true">⬆</span>
            <b class="drop-title">{{ upload.over ? 'Drop it!' : 'Drag your video here' }}</b>
            <label for="video-file" class="button">Choose a video</label>
            <p v-if="upload.busy">Uploading {{ upload.file?.name }} · {{ Math.round(upload.progress * 100) }}%</p>
            <p v-else-if="upload.done">Ready: {{ upload.done.name }} · {{ Math.round(upload.done.duration) }}s</p>
            <p v-else class="drop-formats"><span>MP4</span><span>MOV</span><span>MKV</span><span>WEBM</span><span>AVI</span><span>up to 4 GB</span></p>
            <div v-if="upload.busy" class="meter" aria-hidden="true"><div :style="{ transform: `scaleX(${upload.progress})` }"></div></div>
            <p v-if="upload.error" class="error-text" role="alert">{{ upload.error }}</p>
          </div>
          <p v-if="error && step === 1" id="form-error" class="field-error" role="alert">{{ error }}</p>

          <div class="options">
            <fieldset class="option">
              <legend>How many reels</legend>
              <div class="choices">
                <label class="choice">
                  <input v-model="form.clips" type="radio" name="clips" value="auto" :disabled="form.length === 'whole'" />
                  <span>Auto</span>
                </label>
                <label v-for="count in 5" :key="count" class="choice">
                  <input v-model="form.clips" type="radio" name="clips" :value="count" :disabled="form.length === 'whole'" />
                  <span>{{ count }}</span>
                </label>
              </div>
            </fieldset>
            <fieldset class="option">
              <legend>Length of each reel</legend>
              <div class="choices">
                <label v-for="item in lengths" :key="item.value" class="choice">
                  <input v-model="form.length" type="radio" name="length" :value="item.value" />
                  <span>{{ item.label }} <small>{{ item.hint }}</small></span>
                </label>
              </div>
            </fieldset>
            <fieldset class="option">
              <legend>Video quality</legend>
              <div class="choices">
                <label v-for="item in qualities" :key="item.value" class="choice">
                  <input v-model="form.quality" type="radio" name="quality" :value="item.value" />
                  <span>{{ item.label }}</span>
                </label>
              </div>
              <small v-if="form.quality === '4k'" class="option-note">
                4K needs a 4K (or 1440p) video and takes longer to make. Other videos stay 1080p.
              </small>
            </fieldset>
            <fieldset v-if="source === 'link'" class="option">
              <legend>For live streams, look at</legend>
              <div class="choices">
                <label v-for="item in liveLengths" :key="item.value" class="choice">
                  <input v-model="form.liveMinutes" type="radio" name="live" :value="item.value" />
                  <span>{{ item.label }}</span>
                </label>
              </div>
              <small v-if="form.liveMinutes === 0" class="option-note">
                Searches as far back as YouTube still keeps the stream (often the last few hours, up to 8). Takes a few minutes longer.
              </small>
            </fieldset>
          </div>
        </div>

        <!-- Step 2: reel style -->
        <div v-show="step === 2" class="step-panel">
          <p class="step-intro">Pick how the camera behaves. You can change any reel later with Edit reel.</p>
          <div class="template-grid">
            <button
              v-for="template in REEL_TEMPLATES"
              :key="template.id"
              type="button"
              class="template-card"
              :class="{ on: reelTemplate === template.id }"
              :aria-pressed="reelTemplate === template.id"
              @click="applyTemplate('reel', template)"
            >
              <i class="template-icon" aria-hidden="true">{{ template.icon }}</i>
              <b>{{ template.name }}</b>
              <small>{{ template.note }}</small>
            </button>
            <div v-for="template in savedOf('reel')" :key="template.id" class="template-card mine" :class="{ on: reelTemplate === template.id }">
              <button type="button" :aria-pressed="reelTemplate === template.id" @click="applyTemplate('reel', template)">
                <b>{{ template.name }}</b>
                <small>Your template</small>
              </button>
              <button type="button" class="template-remove" :aria-label="`Delete template ${template.name}`" @click="removeTemplate(template)">×</button>
            </div>
          </div>

          <fieldset class="frame-picker">
            <legend>Frame</legend>
            <div class="frame-grid">
              <button
                v-for="item in FRAMES"
                :key="item.value"
                type="button"
                class="frame-card"
                :class="{ on: form.frameStyle === item.value }"
                :aria-pressed="form.frameStyle === item.value"
                @click="form.frameStyle = item.value"
              >
                <span class="frame-sample" :class="item.value" :style="{ '--frame': form.frameColor }"><i></i></span>
                <small>{{ item.label }}</small>
              </button>
            </div>
            <div v-if="form.frameStyle !== 'none' && form.frameStyle !== 'cinema'" class="swatches" role="radiogroup" aria-label="Frame colour">
              <label v-for="color in FRAME_COLORS" :key="color" class="swatch" :style="{ '--swatch': color }">
                <input v-model="form.frameColor" type="radio" name="frame-color" :value="color" :aria-label="color" />
                <span></span>
              </label>
            </div>
            <div v-if="form.frameStyle === 'box'" class="frame-adjust">
              <label class="reframe-slider"><span>Frame opacity</span><input v-model.number="form.frameOpacity" type="range" min="0.15" max="1" step="0.05" /></label>
              <label class="reframe-slider"><span>Backdrop blur</span><input v-model.number="form.frameBlur" type="range" min="0" max="24" step="1" /></label>
            </div>
          </fieldset>

          <details class="fine-tune">
            <summary><i class="fine-icon" aria-hidden="true">⚙</i><span><b>Fine-tune the reel style</b><small>Framing, zoom, layout, frame and extras</small></span></summary>
            <div class="options">
              <fieldset class="option">
                <legend>Framing</legend>
                <div class="choices">
                  <label v-for="item in framings" :key="item.value" class="choice">
                    <input v-model="form.framing" type="radio" name="framing" :value="item.value" @change="reelTemplate = 'custom'" />
                    <span>{{ item.label }}</span>
                  </label>
                </div>
              </fieldset>
              <fieldset class="option">
                <legend>Zoom</legend>
                <div class="choices">
                  <label v-for="item in zooms" :key="item.value" class="choice">
                    <input v-model="form.cameraZoom" type="radio" name="zoom" :value="item.value" @change="reelTemplate = 'custom'" />
                    <span>{{ item.label }}</span>
                  </label>
                </div>
              </fieldset>
              <fieldset class="option">
                <legend>Facecam on top, game below</legend>
                <div class="choices">
                  <label v-for="item in layouts" :key="item.value" class="choice">
                    <input v-model="form.liveLayout" type="radio" name="live-layout" :value="item.value" @change="reelTemplate = 'custom'" />
                    <span>{{ item.label }}</span>
                  </label>
                </div>
              </fieldset>
            </div>
          </details>
          <div v-if="library" class="save-template">
            <button v-if="saving.kind !== 'reel'" type="button" class="copy-button" @click="startSaving('reel')">Save as my reel template</button>
            <template v-else>
              <input v-model="saving.name" type="text" maxlength="40" placeholder="Template name" aria-label="Template name" @keydown.enter.prevent="saveTemplate" />
              <button type="button" class="button" @click="saveTemplate">Save</button>
              <button type="button" class="copy-button" @click="saving.kind = ''">Cancel</button>
              <p v-if="saving.error" class="error-text" role="alert">{{ saving.error }}</p>
            </template>
          </div>
        </div>

        <!-- Step 3: captions -->
        <div v-show="step === 3" class="step-panel">
          <p class="step-intro">Pick a caption look. The preview on the right shows it.</p>
          <div class="template-grid captions">
            <button
              v-for="template in CAPTION_TEMPLATES"
              :key="template.id"
              type="button"
              class="template-card"
              :class="{ on: captionTemplate === template.id }"
              :aria-pressed="captionTemplate === template.id"
              @click="applyTemplate('caption', template)"
            >
              <span
                class="caption-sample"
                :class="template.settings.captionEffect"
                :style="{ '--sample-text': template.settings.textColor || '#888', '--sample-hi': template.settings.highlightColor || '#888' }"
              >
                <template v-if="template.settings.captionsOn !== false"><i>WATCH</i> THIS</template>
                <template v-else>—</template>
              </span>
              <b>{{ template.name }}</b>
            </button>
            <div v-for="template in savedOf('caption')" :key="template.id" class="template-card mine" :class="{ on: captionTemplate === template.id }">
              <button type="button" :aria-pressed="captionTemplate === template.id" @click="applyTemplate('caption', template)">
                <span class="caption-sample" :style="{ '--sample-text': template.settings.textColor || '#fff', '--sample-hi': template.settings.highlightColor || '#ff3d8b' }"><i>WATCH</i> THIS</span>
                <b>{{ template.name }}</b>
              </button>
              <button type="button" class="template-remove" :aria-label="`Delete template ${template.name}`" @click="removeTemplate(template)">×</button>
            </div>
          </div>

          <label class="toggle-row">
            <input v-model="form.captionsOn" type="checkbox" @change="captionTemplate = 'custom'" />
            <span>Show captions on the reels</span>
          </label>

          <fieldset v-if="form.captionsOn" class="font-picker">
            <legend>Font</legend>
            <div class="font-grid">
              <label v-for="name in popularFonts" :key="name" class="font-chip">
                <input type="radio" name="font" :checked="form.captionFont === name" @change="useFont(name)" />
                <span :style="{ fontFamily: chipFamily(name) }">{{ name }}</span>
              </label>
            </div>
            <input
              id="caption-font"
              v-model="fontInput"
              class="font-search"
              list="google-fonts"
              autocomplete="off"
              spellcheck="false"
              placeholder="Search all 1,800+ Google Fonts"
              aria-label="Search Google Fonts"
              @focus="loadFontList"
              @change="useFont(fontInput)"
            />
            <datalist id="google-fonts">
              <option v-for="name in fontNames" :key="name" :value="name"></option>
            </datalist>
            <small v-if="fontStatus" class="option-note" aria-live="polite">{{ fontStatus }}</small>
          </fieldset>

          <details class="fine-tune" :open="captionTemplate === 'custom'">
            <summary><i class="fine-icon" aria-hidden="true">✎</i><span><b>Fine-tune the captions</b><small>Font, size, animation, effect, colours and position</small></span></summary>
            <div class="options" @change="captionTemplate = 'custom'">
              <fieldset class="option">
                <legend>Style</legend>
                <div class="choices">
                  <label v-for="item in styles" :key="item.value" class="choice">
                    <input v-model="form.captionStyle" type="radio" name="style" :value="item.value" @change="applyStyle(item)" />
                    <span><i class="dot" :style="{ '--swatch': item.highlight }"></i>{{ item.label }}</span>
                  </label>
                </div>
              </fieldset>

              <fieldset class="option">
                <legend>Caption language</legend>
                <div class="choices">
                  <label v-for="item in SCRIPTS" :key="item.value" class="choice">
                    <input v-model="form.captionScript" type="radio" name="script" :value="item.value" />
                    <span>{{ item.label }} <small>{{ item.hint }}</small></span>
                  </label>
                </div>
              </fieldset>

              <fieldset class="option">
                <legend>Caption accuracy (live streams and uploads)</legend>
                <div class="choices">
                  <label class="choice">
                    <input v-model="form.captionAccuracy" type="radio" name="accuracy" value="best" />
                    <span>Best <small>slower</small></span>
                  </label>
                  <label class="choice">
                    <input v-model="form.captionAccuracy" type="radio" name="accuracy" value="fast" />
                    <span>Fast <small>fewer right words</small></span>
                  </label>
                </div>
              </fieldset>

              <fieldset class="option">
                <legend>Animation</legend>
                <div class="choices fx-grid" :style="{ '--tile-color': form.highlightColor }">
                  <label v-for="item in ANIMATIONS" :key="item.value" class="choice">
                    <input v-model="form.captionAnimation" type="radio" name="animation" :value="item.value" />
                    <span class="fx-tile"><i class="fx-demo" :class="`anim-${item.value}`" aria-hidden="true"><b>SO</b><b>HOT</b></i>{{ item.label }}</span>
                  </label>
                </div>
              </fieldset>

              <fieldset class="option">
                <legend>Effect</legend>
                <div class="choices fx-grid" :style="{ '--tile-color': form.highlightColor }">
                  <label v-for="item in EFFECTS" :key="item.value" class="choice">
                    <input v-model="form.captionEffect" type="radio" name="effect" :value="item.value" />
                    <span class="fx-tile"><i class="fx-demo" :class="`effect-${item.value}`" aria-hidden="true"><b>WOW</b></i>{{ item.label }}</span>
                  </label>
                </div>
              </fieldset>

              <ColorField v-model="form.textColor" legend="Text" name="text-color" :colors="colors" />
              <ColorField v-model="form.highlightColor" legend="Highlight" name="highlight-color" :colors="colors" />

              <fieldset class="option">
                <legend>Position</legend>
                <div class="placement">
                  <div class="choices">
                    <label v-for="item in positions" :key="item.value" class="choice">
                      <input
                        type="radio"
                        name="position"
                        :checked="form.captionLayout === 'fixed' && form.captionPosition === item.value"
                        @change="setPosition(item.value)"
                      />
                      <span>{{ item.label }}</span>
                    </label>
                    <label class="choice">
                      <input type="radio" name="position" :checked="form.captionLayout === 'split'" @change="form.captionLayout = 'split'" />
                      <span>Top + bottom</span>
                    </label>
                  </div>
                  <input
                    :value="form.captionPosition"
                    type="range"
                    min="10"
                    max="85"
                    aria-label="Caption height, from top to bottom"
                    @input="setPosition(Number($event.target.value))"
                  />
                </div>
              </fieldset>

              <fieldset class="option">
                <legend>Size</legend>
                <div class="choices">
                  <label v-for="item in sizes" :key="item.value" class="choice">
                    <input v-model="form.captionSize" type="radio" name="size" :value="item.value" />
                    <span>{{ item.label }}</span>
                  </label>
                </div>
              </fieldset>

              <fieldset class="option">
                <legend>Align</legend>
                <div class="choices">
                  <label v-for="item in alignments" :key="item.value" class="choice">
                    <input v-model="form.captionAlign" type="radio" name="align" :value="item.value" />
                    <span>{{ item.label }}</span>
                  </label>
                </div>
              </fieldset>

              <fieldset class="option">
                <legend>Extras</legend>
                <div class="choices">
                  <label class="choice">
                    <input v-model="form.bigWords" type="checkbox" />
                    <span>Big key words</span>
                  </label>
                  <label class="choice">
                    <input v-model="form.reelTitle" type="checkbox" />
                    <span>Title on reel</span>
                  </label>
                </div>
              </fieldset>
            </div>
          </details>
          <div v-if="library" class="save-template">
            <button v-if="saving.kind !== 'caption'" type="button" class="copy-button" @click="startSaving('caption')">Save as my caption template</button>
            <template v-else>
              <input v-model="saving.name" type="text" maxlength="40" placeholder="Template name" aria-label="Template name" @keydown.enter.prevent="saveTemplate" />
              <button type="button" class="button" @click="saveTemplate">Save</button>
              <button type="button" class="copy-button" @click="saving.kind = ''">Cancel</button>
              <p v-if="saving.error" class="error-text" role="alert">{{ saving.error }}</p>
            </template>
          </div>
        </div>

        <!-- Step 4: finish -->
        <div v-show="step === 4" class="step-panel">
          <fieldset class="option">
            <legend>Extras</legend>
            <div class="extras-list">
              <label class="toggle-row">
                <input v-model="form.autoMusic" type="checkbox" />
                <span><b>Add music from my library</b> · hype or calm music to fit each reel, under the voice (add music in Settings)</span>
              </label>
              <label class="toggle-row">
                <input v-model="form.removePauses" type="checkbox" />
                <span><b>Remove silences</b> · cuts the quiet gaps so the reel moves fast</span>
              </label>
              <label class="toggle-row">
                <input v-model="form.progressOn" type="checkbox" />
                <span><b>Progress bar</b> · a line along the bottom that keeps people watching</span>
              </label>
              <div v-if="form.progressOn" class="swatches" role="radiogroup" aria-label="Progress bar colour">
                <label v-for="color in FRAME_COLORS" :key="color" class="swatch" :style="{ '--swatch': color }">
                  <input v-model="form.progressColor" type="radio" name="progress-color" :value="color" :aria-label="color" />
                  <span></span>
                </label>
              </div>
            </div>
          </fieldset>

          <fieldset class="option">
            <legend>Watermark</legend>
            <div class="watermark-field">
              <input v-model="form.watermarkText" type="text" maxlength="40" placeholder="@yourname" aria-label="Watermark text" />
              <label v-if="form.watermarkText.trim()">
                <span>Opacity</span>
                <input v-model.number="form.watermarkOpacity" type="range" min="0.1" max="1" step="0.05" />
              </label>
              <small v-if="form.watermarkText.trim()" class="option-note">Drag the watermark on the preview to move it.</small>
            </div>
          </fieldset>

          <dl class="summary">
            <template v-for="[name, value] in summary" :key="name">
              <dt>{{ name }}</dt>
              <dd>{{ value }}</dd>
            </template>
          </dl>

          <label class="rights">
            <input v-model="form.rightsConfirmed" type="checkbox" />
            <span>I own this video or have permission to clip it.</span>
          </label>
          <p v-if="error && step === 4" class="field-error" role="alert">{{ error }}</p>
          <button class="button big" type="submit" :disabled="sending">{{ sending ? 'Starting…' : 'Make reels' }}</button>
        </div>

        <div class="step-nav">
          <button v-if="step > 1" type="button" class="copy-button" @click="go(step - 1)">← Back</button>
          <span class="step-count"><b>{{ shortSummary }}</b><br />Step {{ step }} of 4 · Ctrl+Enter makes the reels</span>
          <button v-if="step < 4" type="button" class="button quiet" @click="go(step + 1)">Next →</button>
        </div>
      </form>
    </section>

    <div class="stage-wrap">
    <span class="sticker sticker-a" aria-hidden="true">🔥 Best moments</span>
    <span class="sticker sticker-b" aria-hidden="true">Auto captions</span>
    <span class="sticker sticker-c" aria-hidden="true">9:16 · 1080p</span>
    <CaptionPreview
      :position="form.captionPosition"
      :size="form.captionSize"
      :split="form.captionLayout === 'split'"
      :big-words="form.bigWords"
      :show-title="form.reelTitle"
      :show-captions="form.captionsOn"
      :effect="form.captionEffect"
      :animation="form.captionAnimation"
      :watermark-text="form.watermarkText"
      :watermark-x="form.watermarkX"
      :watermark-y="form.watermarkY"
      :watermark-opacity="form.watermarkOpacity"
      @update:watermark="({ x, y }) => Object.assign(form, { watermarkX: x, watermarkY: y })"
      @update:position="setPosition"
      :uppercase="uppercase"
      :text-color="form.textColor"
      :highlight-color="form.highlightColor"
      :align="form.captionAlign"
      :font-family="fontFamily"
    />
    </div>
  </div>
</template>

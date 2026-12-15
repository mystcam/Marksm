<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps({
  uppercase: { type: Boolean, required: true },
  textColor: { type: String, required: true },
  highlightColor: { type: String, required: true },
  position: { type: Number, required: true },
  align: { type: String, required: true },
  fontFamily: { type: String, default: '' },
  size: { type: String, required: true },
  split: { type: Boolean, required: true },
  bigWords: { type: Boolean, required: true },
  showTitle: { type: Boolean, required: true },
  showCaptions: { type: Boolean, default: true },
  effect: { type: String, default: 'none' },
  animation: { type: String, default: 'pop' },
  watermarkText: { type: String, default: '' },
  watermarkX: { type: Number, default: 50 },
  watermarkY: { type: Number, default: 92 },
  watermarkOpacity: { type: Number, default: 0.5 },
});
const emit = defineEmits(['update:position', 'update:watermark']);

// The watermark is dragged on its own, without moving the caption.
function markTo(event) {
  const box = event.currentTarget.parentElement.getBoundingClientRect();
  const share = (value, start, size) => Math.round(Math.min(100, Math.max(0, ((value - start) / size) * 100)));
  emit('update:watermark', { x: share(event.clientX, box.left, box.width), y: share(event.clientY, box.top, box.height) });
}
function grabMark(event) {
  event.currentTarget.setPointerCapture(event.pointerId);
  markTo(event);
}
function dragMark(event) {
  if (event.currentTarget.hasPointerCapture(event.pointerId)) markTo(event);
}

const SCALE = { medium: 1, big: 116 / 92, huge: 140 / 92 };
const JUSTIFY = { left: 'flex-start', center: 'center', right: 'flex-end' };
const lines = [
  ['WATCH', 'THIS', 'PART'],
  ['EVERY', 'WORD', 'LANDS'],
  ['RIGHT', 'ON', 'TIME'],
];
const tick = ref(0);
let timer;

const words = computed(() => {
  const line = lines[Math.floor(tick.value / 3) % lines.length];
  return props.uppercase ? line : line.map((word) => word[0] + word.slice(1).toLowerCase());
});
const active = computed(() => tick.value % 3);
const lineNumber = computed(() => Math.floor(tick.value / 3));
const shownPosition = computed(() => {
  const top = Math.max(props.split ? 24 : props.position, props.showTitle ? 26 : 0);
  if (props.split) return lineNumber.value % 2 ? top : 72;
  return top;
});
const bigIndex = computed(() =>
  props.bigWords ? words.value.reduce((best, word, i, all) => (word.length > all[best].length ? i : best), 0) : -1,
);
const titleInk = computed(() => {
  const value = (start) => Number.parseInt(props.highlightColor.slice(start, start + 2), 16);
  return value(1) * 0.299 + value(3) * 0.587 + value(5) * 0.114 > 150 ? '#000000' : '#ffffff';
});

function moveTo(event) {
  const box = event.currentTarget.getBoundingClientRect();
  const percent = Math.round(((event.clientY - box.top) / box.height) * 100);
  emit('update:position', Math.min(85, Math.max(10, percent)));
}

function startDrag(event) {
  event.currentTarget.setPointerCapture(event.pointerId);
  moveTo(event);
}

function drag(event) {
  if (event.currentTarget.hasPointerCapture(event.pointerId)) moveTo(event);
}

onMounted(() => {
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    timer = setInterval(() => (tick.value += 1), 420);
  }
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <figure
    class="stage"
    style="margin: 0"
    aria-label="Caption preview"
    @pointerdown="startDrag"
    @pointermove="drag"
  >
    <p
      v-if="showTitle"
      class="stage-title"
      :style="{ '--caption-active': highlightColor, '--title-ink': titleInk, fontFamily: fontFamily || undefined }"
      aria-hidden="true"
    >
      <span>{{ uppercase ? 'YEH BAAT KOI NAHI BATATA' : 'Yeh baat koi nahi batata' }}</span>
    </p>
    <div
      v-if="showCaptions"
      class="stage-words"
      :class="[`effect-${effect}`, `anim-${animation}`]"
      :style="{
        '--caption-text': textColor,
        '--caption-active': highlightColor,
        '--caption-y': `${shownPosition}%`,
        '--caption-scale': SCALE[size],
        '--caption-justify': JUSTIFY[align],
        fontFamily: fontFamily || undefined,
        fontWeight: fontFamily ? 400 : undefined,
      }"
      aria-hidden="true"
    >
      <b v-for="(word, index) in words" :key="index" :class="{ on: index === active || index === bigIndex, big: index === bigIndex }">{{ word }}</b>
    </div>
    <span
      v-if="watermarkText.trim()"
      class="stage-mark"
      :style="{ left: `${watermarkX}%`, top: `${watermarkY}%`, opacity: watermarkOpacity, fontFamily: fontFamily || undefined }"
      @pointerdown.stop="grabMark"
      @pointermove.stop="dragMark"
    >{{ watermarkText.trim() }}</span>
    <figcaption>{{ watermarkText.trim() ? 'Drag the caption or the watermark to move them' : 'Drag the caption to move it' }}</figcaption>
  </figure>
</template>

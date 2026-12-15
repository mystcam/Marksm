<script setup>
import { ref } from 'vue';
import { readPrompt } from '../prompt.js';

// Type what you want, or tap a suggestion; the settings are set for you and listed back.
const props = defineProps({
  title: { type: String, default: 'Tell marksm what you want' },
  placeholder: { type: String, default: 'e.g. 5 short gaming reels, yellow captions with bounce' },
  suggestions: { type: Array, default: () => [] },
  // Receives the changes; returns the keys it could not use here, so they are not shown as done.
  apply: { type: Function, required: true },
});

const text = ref('');
const done = ref([]);
const skipped = ref([]);
const missed = ref(false);

async function run(value = text.value) {
  const request = String(value || '').trim();
  if (!request) return;
  text.value = request;
  const { changes, items } = readPrompt(request);
  if (!items.length) {
    missed.value = true;
    done.value = [];
    skipped.value = [];
    return;
  }
  missed.value = false;
  const unused = new Set((await props.apply(changes)) || []);
  done.value = items.filter((item) => !unused.has(item.key)).map((item) => item.label);
  skipped.value = items.filter((item) => unused.has(item.key)).map((item) => item.label);
}
</script>

<template>
  <section class="prompt-bar" aria-label="Quick settings by typing">
    <div class="prompt-head">
      <span class="prompt-spark" aria-hidden="true">✦</span>
      <b>{{ title }}</b>
      <small>English or Roman Urdu</small>
    </div>
    <form class="prompt-row" @submit.prevent="run()">
      <input v-model="text" type="text" :placeholder="placeholder" aria-label="What you want" autocomplete="off" />
      <button class="button" type="submit" :disabled="!text.trim()">Do it</button>
    </form>
    <div class="prompt-chips" role="list" aria-label="Suggestions">
      <button v-for="item in suggestions" :key="item" type="button" class="prompt-chip" role="listitem" @click="run(item)">{{ item }}</button>
    </div>
    <p v-if="done.length" class="prompt-done" role="status">
      <span v-for="label in done" :key="label">✓ {{ label }}</span>
    </p>
    <p v-if="skipped.length" class="prompt-skipped">Not available here: {{ skipped.join(', ') }}</p>
    <p v-if="missed" class="prompt-missed" role="status">
      Didn't catch that. Try words like "5 short reels", "yellow captions", "bounce", "gaming" or "remove silences", or tap a suggestion.
    </p>
  </section>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';

// Your own pictures (game logos, characters, memes) with the words that bring them up, and music by mood.
const items = ref([]);
const form = reactive({ words: '', mood: 'hype', busy: false, error: '', note: '' });
const pictures = computed(() => items.value.filter((item) => item.kind === 'picture'));
const tracks = computed(() => items.value.filter((item) => item.kind === 'music'));

async function load() {
  try {
    items.value = (await (await fetch('/api/library')).json()).items || [];
  } catch {
    items.value = [];
  }
}

async function add(kind, file) {
  if (!file) return;
  if (kind === 'picture' && !form.words.trim()) {
    form.error = 'Type the words first (like: gta, gta 6, franklin), then pick the picture.';
    return;
  }
  Object.assign(form, { busy: true, error: '', note: '' });
  try {
    const query = new URLSearchParams({ kind, name: file.name, words: kind === 'picture' ? form.words : '', mood: form.mood });
    const response = await fetch(`/api/library?${query}`, { method: 'POST', body: file });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    form.note = kind === 'picture' ? `Added. It pops up when someone says: ${data.words.join(', ')}` : `Added ${data.name} as ${data.mood} music.`;
    if (kind === 'picture') form.words = '';
    await load();
  } catch (failure) {
    form.error = failure.message || 'That file could not be added.';
  } finally {
    form.busy = false;
  }
}

async function remove(item) {
  await fetch(`/api/library/${item.id}`, { method: 'DELETE' }).catch(() => {});
  await load();
}

onMounted(load);
</script>

<template>
  <article class="settings-card library">
    <h2>My library</h2>
    <p class="reframe-hint">
      Add game logos, characters and memes with the words that should bring them up. When those words are said in a reel, Auto style pops the picture up;
      a logo whose word is in the video title opens each reel. Use pictures you made or are allowed to use.
    </p>

    <div class="library-add">
      <label class="library-field">
        <span>Words (comma separated)</span>
        <input v-model="form.words" type="text" maxlength="200" placeholder="gta, gta 6, franklin" />
      </label>
      <input id="library-picture" type="file" accept="image/png,image/jpeg,image/webp" class="visually-hidden" @change="add('picture', $event.target.files[0]); $event.target.value = ''" />
      <label for="library-picture" class="button" :aria-disabled="form.busy">{{ form.busy ? 'Adding…' : '+ Add picture' }}</label>
    </div>

    <div v-if="pictures.length" class="library-grid">
      <figure v-for="item in pictures" :key="item.id" class="library-item">
        <img :src="`/api/library/${item.id}/file`" :alt="item.name" loading="lazy" />
        <figcaption>{{ item.words.join(', ') }}</figcaption>
        <button type="button" class="timeline-remove" :aria-label="`Remove ${item.name}`" @click="remove(item)">✕</button>
      </figure>
    </div>

    <h3>Music</h3>
    <p class="reframe-hint">Turn on "Add music from my library" when making reels: hype reels get hype music, calm ones get calm music. The voice stays on top.</p>
    <div class="library-add">
      <div class="choices" role="radiogroup" aria-label="Music mood">
        <label v-for="mood in ['hype', 'calm', 'any']" :key="mood" class="choice">
          <input v-model="form.mood" type="radio" name="library-mood" :value="mood" />
          <span>{{ mood }}</span>
        </label>
      </div>
      <input id="library-music" type="file" accept="audio/*" class="visually-hidden" @change="add('music', $event.target.files[0]); $event.target.value = ''" />
      <label for="library-music" class="button quiet">+ Add music</label>
    </div>
    <ul v-if="tracks.length" class="layer-list">
      <li v-for="item in tracks" :key="item.id">
        <span class="copy-button">🎵 {{ item.name }} · {{ item.mood }}</span>
        <button type="button" class="copy-button" :aria-label="`Remove ${item.name}`" @click="remove(item)">×</button>
      </li>
    </ul>

    <p v-if="form.note" class="clip-meta" role="status">{{ form.note }}</p>
    <p v-if="form.error" class="error-text" role="alert">{{ form.error }}</p>
  </article>
</template>

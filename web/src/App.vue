<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import Composer from './components/Composer.vue';
import EditorPage from './components/EditorPage.vue';
import HelpPage from './components/HelpPage.vue';
import JobView from './components/JobView.vue';
import MyReels from './components/MyReels.vue';
import SettingsPage from './components/SettingsPage.vue';

const route = ref('');
const server = ref({ library: false, keepHours: 48 });
const readRoute = () => {
  route.value = location.hash;
};
const jobId = computed(() => route.value.match(/^#\/clips\/([\w-]+)$/)?.[1] || '');
const page = computed(() => route.value.replace(/\?.*$/, ''));
// #/edit opens the editor's start page; #/edit/<job>/<reel> opens one reel in it.
const editing = computed(() => {
  const match = page.value.match(/^#\/edit(?:\/([\w-]+)\/(\d+))?$/);
  return match ? { jobId: match[1] || '', index: Number(match[2] || 0) } : null;
});
const keepText = computed(() => {
  const hours = server.value.keepHours;
  return hours >= 48 ? `${Math.round(hours / 24)} days` : `${hours} hours`;
});

// A hidden credit: tap the logo five times quickly, or type "markade" anywhere.
const egg = ref(false);
let taps = [];
let typed = '';
function tapLogo() {
  const now = Date.now();
  taps = [...taps.filter((time) => now - time < 1600), now];
  if (taps.length >= 5) {
    taps = [];
    egg.value = true;
  }
}
console.log('%cmarksm%c  crafted by a web guy at markadehub', 'font:800 16px sans-serif;color:#ff3d8b', 'color:#999');

const openJob = (id) => {
  location.hash = `#/clips/${id}`;
};
const openReels = () => {
  location.hash = '#/reels';
};

// Shortcut keys work anywhere except while typing in a box.
function onKey(event) {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable;
  if (event.key === 'Escape' && egg.value) {
    egg.value = false;
    return;
  }
  if (!typing && event.key.length === 1) {
    typed = (typed + event.key.toLowerCase()).slice(-7);
    if (typed === 'markade') {
      egg.value = true;
      return;
    }
    // While the secret word is being typed, its letters do not trigger shortcuts (the "r" in it would open My reels).
    for (let size = Math.min(typed.length, 6); size >= 2; size -= 1) {
      if ('markade'.startsWith(typed.slice(-size))) return;
    }
  }
  if (event.key === 'Escape') {
    window.dispatchEvent(new CustomEvent('yx:escape'));
    return;
  }
  if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === '?') location.hash = '#/help';
  else if (event.key.toLowerCase() === 'r' && server.value.library) openReels();
  else if (event.key.toLowerCase() === 'n') location.hash = '#/';
  else if (event.key === '/') {
    event.preventDefault();
    if (location.hash && location.hash !== '#/') location.hash = '#/';
    setTimeout(() => document.querySelector('.link-row input')?.focus(), 50);
  } else return;
}

// Draws the pop-up emoji this PC does not have yet and keeps them on the server, for Auto style pop-ups.
async function fillEmojiPack() {
  try {
    const { have } = await (await fetch('/api/emoji-pack')).json();
    const { ALL_EMOJI, emojiId, emojiPicture } = await import('./pop-words.js');
    const known = new Set(have);
    for (const emoji of ALL_EMOJI) {
      const id = emojiId(emoji);
      if (known.has(id)) continue;
      const picture = await emojiPicture(emoji);
      if (picture) await fetch(`/api/emoji-pack/${id}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: picture });
    }
  } catch {
    // Pop-ups are skipped until the pack can be made.
  }
}

onMounted(async () => {
  readRoute();
  window.addEventListener('hashchange', readRoute);
  window.addEventListener('keydown', onKey);
  try {
    server.value = await (await fetch('/api/health')).json();
    if (server.value.library) fillEmojiPack();
  } catch {
    // The defaults are enough when the server cannot be reached yet.
  }
});
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', readRoute);
  window.removeEventListener('keydown', onKey);
});
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <a class="wordmark" href="#/" aria-label="marksm home" @click="tapLogo">marksm</a>
      <nav class="top-nav" aria-label="Main">
        <a class="nav-link" href="#/" :aria-current="page === '#/' || page === '' ? 'page' : undefined">New reels</a>
        <a v-if="server.library" class="nav-link" href="#/reels" :aria-current="page === '#/reels' ? 'page' : undefined">My reels</a>
        <a v-if="server.library" class="nav-link" href="#/edit" :aria-current="page.startsWith('#/edit') ? 'page' : undefined">Editor</a>
        <a class="nav-link" href="#/help" :aria-current="page === '#/help' ? 'page' : undefined">Help</a>
        <a v-if="server.library" class="nav-link" href="#/settings" :aria-current="page === '#/settings' ? 'page' : undefined">Settings</a>
      </nav>
    </header>
    <div v-if="page === '#/' || page === ''" class="ticker" aria-hidden="true">
      <div class="ticker-track">
        <span v-for="n in 2" :key="n">Best moments ✦ Auto captions ✦ Roman Urdu ✦ Cam on top, game below ✦ Pop-ups ✦ 4K ✦ Live streams ✦ Edit anything ✦&nbsp;</span>
      </div>
    </div>
    <main>
      <MyReels v-if="page === '#/reels'" />
      <HelpPage v-else-if="page === '#/help'" />
      <EditorPage v-else-if="editing" :job-id="editing.jobId" :index="editing.index" />
      <SettingsPage v-else-if="page === '#/settings'" />
      <JobView v-else-if="jobId" :key="jobId" :job-id="jobId" />
      <Composer v-else :library="server.library" @created="openJob" @created-many="openReels" />
    </main>
    <Transition name="egg">
      <div v-if="egg" class="egg" role="dialog" aria-modal="true" aria-label="About marksm" @click.self="egg = false">
        <div class="egg-card">
          <span class="egg-spark" aria-hidden="true"></span>
          <p class="egg-word">marksm</p>
          <p class="egg-line">crafted by a web guy at</p>
          <p class="egg-studio">markadehub</p>
          <button type="button" class="copy-button" @click="egg = false">Close</button>
        </div>
      </div>
    </Transition>
    <footer class="footer">Finished reels are kept for {{ keepText }}. Press ? for help and shortcut keys.</footer>
  </div>
</template>

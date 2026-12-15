<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import ClipCard from './ClipCard.vue';

const jobs = ref(null);
const error = ref('');
let timer;
let stopped = false;

const isWorking = (job) => ['queued', 'running'].includes(job.status) || job.clips.some((clip) => clip.busy);
const statusText = (job) => {
  if (job.status === 'queued' && job.retryAt) return `${job.stage}. YouTube is blocking this video from your connection right now; you can wait, press Try now, or upload the video file instead.`;
  if (job.status === 'queued') return `Number ${job.queuePosition} in line`;
  if (job.status === 'running') return `${job.stage} · ${Math.round(job.progress * 100)}%`;
  if (job.status === 'failed') return job.error;
  return `${job.clips.length} ${job.clips.length === 1 ? 'reel' : 'reels'}`;
};
async function cancelJob(job) {
  if (!window.confirm('Stop making these reels? Reels already finished are kept.')) return;
  await fetch(`/api/jobs/${job.id}/cancel`, { method: 'POST' }).catch(() => {});
  refresh();
}

async function retryJob(job) {
  await fetch(`/api/jobs/${job.id}/retry`, { method: 'POST' }).catch(() => {});
  refresh();
}
const isEmpty = computed(() => jobs.value?.length === 0);
const search = ref('');
const reelCount = computed(() => (jobs.value || []).reduce((sum, job) => sum + job.clips.length, 0));
// Search matches the video title and each reel's title.
const shownJobs = computed(() => {
  const words = search.value.trim().toLowerCase();
  const list = jobs.value || [];
  if (!words) return list;
  return list.filter((job) => [job.title, ...job.clips.map((clip) => clip.title)].join(' ').toLowerCase().includes(words));
});

async function load() {
  try {
    const response = await fetch('/api/jobs');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    jobs.value = data.jobs;
    error.value = '';
  } catch {
    error.value = 'Your reels could not be loaded. Is marksm still running?';
  }
  if (!stopped) timer = setTimeout(load, jobs.value?.some(isWorking) ? 2000 : 10000);
}

function refresh() {
  clearTimeout(timer);
  load();
}

onMounted(load);
onBeforeUnmount(() => {
  stopped = true;
  clearTimeout(timer);
});
</script>

<template>
  <section>
    <header class="page-head">
      <div>
        <h1 class="page-title">My <span>reels</span></h1>
        <p class="page-sub">
          <span class="stat"><b>{{ reelCount }}</b> {{ reelCount === 1 ? 'reel' : 'reels' }}</span>
          <span class="stat"><b>{{ (jobs || []).length }}</b> {{ (jobs || []).length === 1 ? 'video' : 'videos' }}</span>
          <span class="stat">Kept for 2 days</span>
        </p>
      </div>
      <div class="job-actions">
        <input v-if="(jobs || []).length > 1" v-model="search" class="page-search" type="search" placeholder="Search your reels" aria-label="Search your reels" />
        <a class="button" href="#/">+ New reels</a>
      </div>
    </header>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    <div v-else-if="isEmpty" class="empty-state">
      <p class="empty-icon" aria-hidden="true">🎬</p>
      <h2>No reels yet</h2>
      <p>Paste a YouTube or Facebook Reel link, or upload a video, and your reels show up here.</p>
      <a class="button" href="#/">Make your first reels</a>
    </div>

    <section v-for="job in shownJobs" :key="job.id" class="library-job">
      <div class="library-head">
        <a class="library-title" :href="`#/clips/${job.id}`">{{ job.title || 'Getting your video' }}</a>
        <span class="status-chip" :class="[job.status, { waiting: job.retryAt }]">{{ job.status === 'done' ? `${job.clips.length} ${job.clips.length === 1 ? 'reel' : 'reels'}` : job.status === 'failed' ? 'Failed' : job.retryAt ? 'Waiting on YouTube' : job.status === 'queued' ? 'In line' : 'Making…' }}</span>
        <a v-if="job.status === 'done' && job.clips.length > 1" class="copy-button" :href="`/api/jobs/${job.id}/zip`">Download all</a>
      </div>
      <p :class="{ 'error-text': job.status === 'failed' }" class="library-status">{{ statusText(job) }}</p>
      <button v-if="job.status === 'failed'" class="button quiet" type="button" @click="retryJob(job)">Try again</button>
      <button v-if="job.retryAt" class="button quiet" type="button" @click="retryJob(job)">Try now</button>
      <div v-if="['queued', 'running'].includes(job.status) && !job.retryAt" class="meter" aria-hidden="true">
        <div :style="{ transform: `scaleX(${job.progress})` }"></div>
      </div>
      <button v-if="['queued', 'running'].includes(job.status)" class="button quiet stop-button" type="button" @click="cancelJob(job)">■ Cancel</button>
      <div v-if="job.clips.length" class="clips">
        <ClipCard v-for="clip in job.clips" :key="clip.index" :clip="clip" :job-id="job.id" screen="compact" @reframing="refresh" />
      </div>
    </section>
  </section>
</template>

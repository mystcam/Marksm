<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import ClipCard from './ClipCard.vue';

const props = defineProps({ jobId: { type: String, required: true } });
const job = ref(null);
const loadError = ref('');
let timer;
let stopped = false;
let misses = 0;

async function poll() {
  try {
    const response = await fetch(`/api/jobs/${props.jobId}`);
    const data = await response.json();
    if (!response.ok) {
      loadError.value = data.error;
      return;
    }
    misses = 0;
    job.value = data;
    const reframing = data.clips.some((clip) => clip.busy);
    if ((data.status === 'done' || data.status === 'failed') && !reframing) return;
  } catch {
    misses += 1;
    if (misses >= 20) {
      loadError.value = 'The server stopped responding. Refresh to check again.';
      return;
    }
  }
  if (!stopped) timer = setTimeout(poll, 1500);
}

async function cancelJob() {
  if (!window.confirm('Stop making these reels? Reels already finished are kept.')) return;
  await fetch(`/api/jobs/${props.jobId}/cancel`, { method: 'POST' }).catch(() => {});
  clearTimeout(timer);
  poll();
}

async function retryJob() {
  await fetch(`/api/jobs/${props.jobId}/retry`, { method: 'POST' }).catch(() => {});
  clearTimeout(timer);
  poll();
}

// A reel being reframed needs checking again until it is ready.
function restart(data) {
  job.value = data;
  clearTimeout(timer);
  timer = setTimeout(poll, 1500);
}

onMounted(poll);
onBeforeUnmount(() => {
  stopped = true;
  clearTimeout(timer);
});

const percent = computed(() => Math.round((job.value?.progress || 0) * 100));
const working = computed(() => ['queued', 'running'].includes(job.value?.status));
const heading = computed(() => {
  if (loadError.value) return 'These clips are gone';
  if (!job.value) return 'Loading';
  if (job.value.status === 'failed') return 'That one did not work';
  return job.value.title || 'Getting your video';
});
const status = computed(() => {
  const current = job.value;
  if (!current) return '';
  if (current.status === 'queued' && current.retryAt) return `${current.stage}. YouTube is blocking this video from your connection right now; you can wait, press Try now, or upload the video file instead.`;
  if (current.status === 'queued') return `Number ${current.queuePosition} in line`;
  if (current.status === 'running') return `${current.stage} · ${percent.value}%`;
  if (current.status === 'done') {
    const count = current.clips.length;
    return `${count} ${count === 1 ? 'reel' : 'reels'} ready.`;
  }
  return '';
});
</script>

<template>
  <section>
    <div class="job-head">
      <h1>{{ heading }}</h1>
      <p v-if="job?.detected" class="detected-chip">✨ Detected: <b>{{ job.detected.label }}</b> · style matched to it</p>
      <p v-if="loadError" class="error-text" role="alert">{{ loadError }}</p>
      <div v-else-if="job?.status === 'failed'" class="failed-box">
        <p class="error-text" role="alert">{{ job.error }}</p>
        <button class="button" type="button" @click="retryJob">Try again</button>
      </div>
      <p v-else aria-live="polite">{{ status }}</p>
      <div
        v-if="working"
        class="meter"
        role="progressbar"
        aria-label="Progress"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="percent"
      >
        <div :style="{ transform: `scaleX(${job.progress})` }"></div>
      </div>
      <button v-if="job?.retryAt" class="button stop-button" type="button" @click="retryJob">Try now</button>
      <button v-if="working && ['queued', 'running'].includes(job?.status)" class="button quiet stop-button" type="button" @click="cancelJob">■ Cancel</button>
      <div v-if="job || loadError" class="job-actions">
        <a class="button quiet" href="#/">Clip another video</a>
        <a v-if="job?.clips?.length" class="button quiet" :href="`/api/jobs/${jobId}/zip`" download>Download all (ZIP)</a>
      </div>
    </div>

    <div v-if="job?.clips.length" class="clips">
      <ClipCard v-for="clip in job.clips" :key="clip.index" :clip="clip" :job-id="job.id" @reframing="restart" />
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import ClipCard from './ClipCard.vue';

// The editing screen: one reel with every tool, or a start page to upload a raw video or pick a reel.
const props = defineProps({
  jobId: { type: String, default: '' },
  index: { type: Number, default: 0 },
});

const job = ref(null);
const error = ref('');
let timer;
let stopped = false;

const clip = computed(() => job.value?.clips?.find((item) => item.index === props.index) || null);

async function load() {
  clearTimeout(timer);
  if (!props.jobId) return;
  try {
    const response = await fetch(`/api/jobs/${props.jobId}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    job.value = data;
    error.value = '';
  } catch (failure) {
    error.value = failure.message || 'This reel could not be loaded.';
  }
  // Keep checking while the reel is still being made, or made again after an edit.
  const working = ['queued', 'running'].includes(job.value?.status) || job.value?.clips?.some((item) => item.busy);
  if (!stopped && !error.value && (working || !clip.value)) timer = setTimeout(load, 1500);
}

// Raw video: upload, make it into one reel without picking moments, then open it here.
const raw = reactive({ busy: false, progress: 0, error: '', rights: false, stage: '', over: false });
const recent = ref([]);

function uploadRaw(file) {
  if (!file) return;
  if (!raw.rights) {
    raw.error = 'Tick that you own this video or have permission to edit it.';
    return;
  }
  Object.assign(raw, { busy: true, progress: 0, error: '', stage: 'Uploading' });
  const request = new XMLHttpRequest();
  request.open('POST', `/api/uploads?name=${encodeURIComponent(file.name)}`);
  request.setRequestHeader('Content-Type', 'application/octet-stream');
  request.upload.onprogress = (event) => {
    if (event.lengthComputable) raw.progress = event.loaded / event.total;
  };
  request.onerror = () => Object.assign(raw, { busy: false, error: 'The upload failed. Check marksm is still running.' });
  request.onload = async () => {
    let data = {};
    try {
      data = JSON.parse(request.responseText);
    } catch {
      // Handled below.
    }
    if (request.status >= 300) {
      Object.assign(raw, { busy: false, error: data.error || 'The upload failed.' });
      return;
    }
    raw.stage = 'Preparing the video';
    const response = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        upload: data.id, uploadName: data.name, clips: 1, length: 'whole', framing: 'center', cameraZoom: 'off',
        liveLayout: 'off', reelTitle: false, rightsConfirmed: true,
      }),
    });
    const created = await response.json();
    if (!response.ok) {
      Object.assign(raw, { busy: false, error: created.error });
      return;
    }
    location.hash = `#/edit/${created.id}/0`;
  };
  request.send(file);
}

async function cancelJob() {
  if (!window.confirm('Stop preparing this video?')) return;
  await fetch(`/api/jobs/${props.jobId}/cancel`, { method: 'POST' }).catch(() => {});
  load();
}

async function loadRecent() {
  try {
    const data = await (await fetch('/api/jobs')).json();
    recent.value = (data.jobs || [])
      .filter((item) => item.status === 'done')
      .flatMap((item) => item.clips.map((reel) => ({ ...reel, jobId: item.id, jobTitle: item.title })))
      .slice(0, 12);
  } catch {
    recent.value = [];
  }
}

watch(() => [props.jobId, props.index], () => {
  job.value = null;
  load();
});
onMounted(() => {
  if (props.jobId) load();
  else loadRecent();
});
onBeforeUnmount(() => {
  stopped = true;
  clearTimeout(timer);
});
</script>

<template>
  <section class="editor-screen">
    <template v-if="jobId">
      <div class="editor-head">
        <div>
          <h1>Editor</h1>
          <p class="clip-meta">{{ job?.title || 'Loading…' }}</p>
        </div>
        <div class="job-actions">
          <a class="button quiet" :href="`#/clips/${jobId}`">Back to reels</a>
          <a v-if="clip && !clip.busy" class="button" :href="clip.downloadUrl" download>Download</a>
        </div>
      </div>
      <p v-if="error" class="error-text" role="alert">{{ error }}</p>
      <div v-else-if="job && ['queued', 'running'].includes(job.status)" class="editor-wait">
        <p>{{ job.stage }} · {{ Math.round(job.progress * 100) }}%</p>
        <div class="meter" aria-hidden="true"><div :style="{ transform: `scaleX(${job.progress})` }"></div></div>
        <button class="button quiet stop-button" type="button" @click="cancelJob">■ Cancel</button>
        <p class="clip-meta">The editor opens as soon as the video is ready.</p>
      </div>
      <p v-else-if="job && job.status === 'failed'" class="error-text" role="alert">{{ job.error }}</p>
      <ClipCard v-else-if="clip" :key="`${jobId}-${index}`" :clip="clip" :job-id="jobId" screen="editor" @reframing="load" />
    </template>

    <template v-else>
      <h1 class="headline">Edit <span>anything.</span></h1>
      <p class="lede">Open one of your reels, or upload a raw video and edit it the same way: crop, captions, text, pictures, effects, music, voice and trim.</p>
      <div
        class="dropzone editor-upload"
        :class="{ over: raw.over }"
        @dragover.prevent="raw.over = true"
        @dragleave="raw.over = false"
        @drop.prevent="raw.over = false; uploadRaw($event.dataTransfer.files[0])"
      >
        <span class="drop-icon" aria-hidden="true">⬆</span>
        <b class="drop-title">{{ raw.over ? 'Drop it!' : 'Drag a video here to edit it' }}</b>
        <label class="rights">
          <input v-model="raw.rights" type="checkbox" />
          <span>I own this video or have permission to edit it.</span>
        </label>
        <input id="raw-video" type="file" accept="video/*,.mkv" class="visually-hidden" :disabled="raw.busy" @change="uploadRaw($event.target.files[0])" />
        <label for="raw-video" class="button">{{ raw.busy ? `${raw.stage}… ${Math.round(raw.progress * 100)}%` : 'Choose a video' }}</label>
        <div v-if="raw.busy" class="meter" aria-hidden="true"><div :style="{ transform: `scaleX(${raw.progress})` }"></div></div>
        <p class="clip-meta">Videos up to 3 minutes are edited whole. Longer ones keep their best 3 minutes.</p>
        <p v-if="raw.error" class="error-text" role="alert">{{ raw.error }}</p>
      </div>
      <h2 v-if="recent.length" class="editor-recent-title">Or open a reel</h2>
      <div class="editor-recent">
        <a v-for="reel in recent" :key="`${reel.jobId}-${reel.index}`" :href="`#/edit/${reel.jobId}/${reel.index}`" class="editor-recent-item">
          <img :src="reel.thumbUrl" alt="" loading="lazy" />
          <span>{{ reel.title }}</span>
        </a>
      </div>
    </template>
  </section>
</template>

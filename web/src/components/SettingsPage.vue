<script setup>
import { onMounted, reactive } from 'vue';
import LibraryPanel from './LibraryPanel.vue';

const state = reactive({ status: null, clientId: '', clientSecret: '', busy: false, error: '', notice: '' });

async function load() {
  try {
    state.status = await (await fetch('/api/youtube/status')).json();
  } catch {
    state.error = 'Settings could not be loaded. Is marksm still running?';
  }
  // Google sends people back here after signing in, with the result in the address.
  const result = new URLSearchParams(location.hash.split('?')[1] || '').get('youtube');
  if (result === 'connected') state.notice = 'Your YouTube channel is connected.';
  else if (result) state.error = result;
}

async function saveClient() {
  state.busy = true;
  state.error = '';
  try {
    const response = await fetch('/api/youtube/client', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: state.clientId, clientSecret: state.clientSecret }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    state.status = { ...state.status, ...data };
    state.clientSecret = '';
  } catch (failure) {
    state.error = failure.message;
  } finally {
    state.busy = false;
  }
}

async function disconnect() {
  const response = await fetch('/api/youtube/disconnect', { method: 'POST' });
  state.status = { ...state.status, ...(await response.json()) };
  state.notice = '';
}

onMounted(load);
</script>

<template>
  <section class="help settings">
    <header class="page-head">
      <div>
        <h1 class="page-title"><span>Settings</span></h1>
        <p class="page-sub">Connect YouTube and set how marksm works on this PC.</p>
      </div>
    </header>
    <article class="settings-card">
      <h2>YouTube</h2>
      <p v-if="state.notice" class="notice" role="status">{{ state.notice }}</p>
      <p v-if="state.error" class="error-text" role="alert">{{ state.error }}</p>

      <template v-if="state.status?.connected">
        <p>Connected to <b>{{ state.status.channel || 'your channel' }}</b>. Use Post to YouTube under any reel.</p>
        <button class="button quiet" type="button" @click="disconnect">Disconnect</button>
      </template>

      <template v-else-if="state.status?.configured">
        <p>Your Google app is set up. Sign in with the Google account that owns your channel.</p>
        <a class="button" href="/api/youtube/connect">Connect YouTube</a>
        <details class="fine-tune">
          <summary>Change the Google app</summary>
          <div class="settings-form">
            <label class="reframe-field"><span>Client ID</span><input v-model="state.clientId" type="text" autocomplete="off" /></label>
            <label class="reframe-field"><span>Client secret</span><input v-model="state.clientSecret" type="password" autocomplete="off" /></label>
            <button class="button quiet" type="button" :disabled="state.busy" @click="saveClient">Save</button>
          </div>
        </details>
      </template>

      <template v-else-if="state.status">
        <p>To post from marksm, YouTube needs a free Google app of your own. It takes about 5 minutes, once:</p>
        <ol class="settings-steps">
          <li>Open <a href="https://console.cloud.google.com/" target="_blank" rel="noopener">Google Cloud Console</a> and create a project.</li>
          <li>In APIs &amp; Services, enable <b>YouTube Data API v3</b>.</li>
          <li>Set up the OAuth consent screen (External) and add your Google account as a test user.</li>
          <li>Create Credentials → OAuth client ID → <b>Web application</b>, and add this redirect address:<br /><code>{{ state.status.redirectUri }}</code></li>
          <li>Paste the Client ID and Client secret below, then press Connect.</li>
        </ol>
        <div class="settings-form">
          <label class="reframe-field"><span>Client ID</span><input v-model="state.clientId" type="text" autocomplete="off" placeholder="….apps.googleusercontent.com" /></label>
          <label class="reframe-field"><span>Client secret</span><input v-model="state.clientSecret" type="password" autocomplete="off" /></label>
          <button class="button" type="button" :disabled="state.busy" @click="saveClient">{{ state.busy ? 'Saving…' : 'Save' }}</button>
        </div>
        <p class="reframe-hint">
          Google keeps videos from new, unreviewed apps private until the app passes Google's review. Until then,
          posted reels stay private on your channel and you publish them yourself in YouTube Studio.
        </p>
      </template>
      <p v-else class="reframe-hint">Loading…</p>
    </article>
    <LibraryPanel />
  </section>
</template>

// Uploads finished reels to the person's own YouTube channel, now or at a scheduled time.
// It uses their own Google sign-in (an OAuth client they create), stored only in this app's data folder.
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { config } from './config.js';
import { UserError } from './run.js';

const file = () => path.join(config.dataDir, 'youtube.json');
const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];
let pendingState = '';

async function load() {
  if (!existsSync(file())) return {};
  try {
    return JSON.parse(await readFile(file(), 'utf8'));
  } catch {
    return {};
  }
}
const save = (data) => writeFile(file(), JSON.stringify(data, null, 2));

export const redirectUri = (port) => `http://localhost:${port}/api/youtube/callback`;

export async function youtubeStatus() {
  const data = await load();
  return { configured: Boolean(data.clientId && data.clientSecret), connected: Boolean(data.tokens?.refresh_token), channel: data.channel || '' };
}

export async function setClient({ clientId, clientSecret }) {
  const id = String(clientId || '').trim();
  const secret = String(clientSecret || '').trim();
  if (!/\.apps\.googleusercontent\.com$/.test(id) || id.length > 200) throw new UserError('Paste the Client ID from Google Cloud. It ends with .apps.googleusercontent.com');
  if (!secret || secret.length > 200) throw new UserError('Paste the Client secret from Google Cloud.');
  await save({ clientId: id, clientSecret: secret });
}

export async function disconnect() {
  const data = await load();
  delete data.tokens;
  delete data.channel;
  await save(data);
}

// The Google sign-in page the person is sent to.
export async function signInUrl(port) {
  const data = await load();
  if (!data.clientId) throw new UserError('Add your Google Client ID and secret first.');
  pendingState = randomBytes(16).toString('hex');
  const params = new URLSearchParams({
    client_id: data.clientId,
    redirect_uri: redirectUri(port),
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state: pendingState,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

async function tokenRequest(fields) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new UserError(`Google said: ${body.error_description || body.error || response.status}`);
  return body;
}

// Google sends the person back here after they agree.
export async function finishSignIn({ code, state }, port) {
  if (!pendingState || state !== pendingState) throw new UserError('That sign-in link is old. Try connecting again.');
  pendingState = '';
  const data = await load();
  const token = await tokenRequest({
    code, client_id: data.clientId, client_secret: data.clientSecret, redirect_uri: redirectUri(port), grant_type: 'authorization_code',
  });
  data.tokens = { access_token: token.access_token, refresh_token: token.refresh_token, expires_at: Date.now() + (token.expires_in - 60) * 1000 };
  await save(data);
  try {
    const response = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
      headers: { Authorization: `Bearer ${data.tokens.access_token}` },
    });
    data.channel = (await response.json()).items?.[0]?.snippet?.title || '';
    await save(data);
  } catch {
    // The channel name is only shown for reassurance.
  }
}

async function accessToken() {
  const data = await load();
  if (!data.tokens?.refresh_token) throw new UserError('Connect your YouTube channel first.');
  if (data.tokens.expires_at > Date.now()) return data.tokens.access_token;
  const token = await tokenRequest({
    client_id: data.clientId, client_secret: data.clientSecret, refresh_token: data.tokens.refresh_token, grant_type: 'refresh_token',
  });
  data.tokens.access_token = token.access_token;
  data.tokens.expires_at = Date.now() + (token.expires_in - 60) * 1000;
  await save(data);
  return token.access_token;
}

// Checks what the person asked for, so only sensible uploads are sent.
export function checkPublish({ title, description = '', publishAt = null, privacy = 'private' }) {
  const name = String(title || '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 100) throw new UserError('YouTube titles need 1 to 100 characters.');
  if (String(description).length > 5000) throw new UserError('YouTube descriptions can be up to 5000 characters.');
  if (!['private', 'unlisted', 'public'].includes(privacy)) throw new UserError('Choose public, unlisted or private.');
  let when = null;
  if (publishAt) {
    when = new Date(publishAt);
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() + 60_000) throw new UserError('Pick a publish time in the future.');
  }
  // YouTube publishes a scheduled video by itself, which needs it to be private until then.
  const status = when ? { privacyStatus: 'private', publishAt: when.toISOString() } : { privacyStatus: privacy };
  return { snippet: { title: name, description: String(description), categoryId: '22' }, status: { ...status, selfDeclaredMadeForKids: false } };
}

// Uploads a reel file. Returns the video's address on YouTube.
export async function publishReel(videoFile, request) {
  const metadata = checkPublish(request);
  const token = await accessToken();
  const size = (await stat(videoFile)).size;
  const start = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify(metadata),
  });
  if (!start.ok) {
    const body = await start.json().catch(() => ({}));
    throw new UserError(`YouTube refused the upload: ${body.error?.message || start.status}`);
  }
  const upload = await fetch(start.headers.get('location'), {
    method: 'PUT',
    headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(size) },
    body: Readable.toWeb(createReadStream(videoFile)),
    duplex: 'half',
  });
  const video = await upload.json().catch(() => ({}));
  if (!upload.ok || !video.id) throw new UserError(`The upload to YouTube failed: ${video.error?.message || upload.status}`);
  return { id: video.id, url: `https://youtube.com/shorts/${video.id}`, publishAt: metadata.status.publishAt || null, privacy: metadata.status.privacyStatus };
}

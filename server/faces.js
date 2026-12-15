import { readFile } from 'node:fs/promises';
import * as ort from 'onnxruntime-web';
import { findPlay } from './play.js';
import { run } from './run.js';

ort.env.logLevel = 'error';

const W = 640;
const H = 480;
const FRAME = W * H * 3;
const DETECT_W = W / 2;
const DETECT_H = H / 2;
const FPS = 6;
const DETECT_EVERY = 3;
const STEP_SECONDS = DETECT_EVERY / FPS;
const AUDIO_RATE = 8000;
let sessionPromise;
let modelQueue = Promise.resolve();

const overlap = (a, b) => {
  const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.area + b.area - w * h);
};

function findFaces(boxes, scores) {
  const found = [];
  for (let i = 0; i < scores.length / 2; i += 1) {
    const confidence = scores[i * 2 + 1];
    if (confidence < 0.75) continue;
    const [x1, y1, x2, y2] = boxes.slice(i * 4, i * 4 + 4);
    const area = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    if (area >= 0.002) found.push({ x1, y1, x2, y2, area, confidence, x: (x1 + x2) / 2, y: (y1 + y2) / 2 });
  }
  found.sort((a, b) => b.confidence - a.confidence);
  const kept = [];
  for (const face of found) if (kept.every((other) => overlap(face, other) < 0.3)) kept.push(face);
  return kept;
}

function regionChange(previous, current, box, top, bottom) {
  const height = box.y2 - box.y1;
  const width = box.x2 - box.x1;
  const left = Math.max(0, Math.floor((box.x1 + width * 0.2) * W));
  const right = Math.min(W, Math.ceil((box.x2 - width * 0.2) * W));
  const first = Math.max(0, Math.floor((box.y1 + height * top) * H));
  const last = Math.min(H, Math.ceil((box.y1 + height * bottom) * H));
  let total = 0;
  let count = 0;
  for (let y = first; y < last; y += 1) {
    for (let x = left; x < right; x += 1) {
      total += Math.abs(current[y * W + x] - previous[y * W + x]);
      count += 1;
    }
  }
  return count ? total / count : 0;
}

// Mouth movement is the change around the mouth beyond the change around the eyes,
// so a nodding head or a moving camera does not look like talking.
function mouthMotion(grays, frame, box) {
  let total = 0;
  let pairs = 0;
  for (let i = frame + 1; i < Math.min(grays.length, frame + DETECT_EVERY + 1); i += 1) {
    const mouth = regionChange(grays[i - 1], grays[i], box, 0.6, 0.95);
    const eyes = regionChange(grays[i - 1], grays[i], box, 0.15, 0.45);
    total += Math.max(0, mouth - eyes);
    pairs += 1;
  }
  return pairs ? total / pairs : 0;
}

// Marks the steps where someone is audibly speaking. Unknown audio counts as speech.
export function findVoicedSteps(samples, stepCount, samplesPerStep) {
  const levels = Array.from({ length: stepCount }, (_, step) => {
    let sum = 0;
    let count = 0;
    const end = Math.min(samples.length, (step + 1) * samplesPerStep);
    for (let i = step * samplesPerStep; i < end; i += 1) {
      sum += samples[i] * samples[i];
      count += 1;
    }
    return count ? Math.sqrt(sum / count) : 0;
  });
  const loud = [...levels].sort((a, b) => a - b)[Math.floor(stepCount * 0.75)] || 0;
  return levels.map((level) => !loud || level >= loud * 0.35);
}

function assignTracks(steps) {
  const tracks = [];
  steps.forEach((step, index) => {
    // A face in a new shot is treated as new, even if it sits in the same place.
    const free = new Set(tracks.filter((track) => track.shot === step.shot && index - track.seen <= 6));
    [...step.faces]
      .sort((a, b) => b.area - a.area)
      .forEach((face) => {
        let best = null;
        for (const track of free) {
          if (Math.abs(track.x - face.x) < 0.1 && (!best || Math.abs(track.x - face.x) < Math.abs(best.x - face.x))) {
            best = track;
          }
        }
        if (best) free.delete(best);
        else {
          best = { id: tracks.length };
          tracks.push(best);
        }
        Object.assign(best, { x: face.x, seen: index, shot: step.shot });
        face.track = best.id;
      });
  });
}

// Picks who the camera should hold: the visible person whose mouth moves while voice is heard.
export function chooseSpeaker(steps, { reach = 2, margin = 1.5, minHold = 6, minScore = 1, maxMissing = 3 } = {}) {
  const score = (track, center) => {
    let total = 0;
    for (let i = Math.max(0, center - reach); i <= Math.min(steps.length - 1, center + reach); i += 1) {
      if (!steps[i].voiced) continue;
      total += steps[i].faces.find((face) => face.track === track)?.motion || 0;
    }
    return total;
  };
  let current = null;
  let since = 0;
  let missing = 0;
  let shot;
  return steps.map((step, index) => {
    if (step.shot !== shot) {
      shot = step.shot;
      current = null;
      missing = 0;
    }
    const ranked = step.faces
      .map((face) => ({ face, value: score(face.track, index) }))
      .sort((a, b) => b.value - a.value || b.face.area - a.face.area);
    const held = ranked.find(({ face }) => face.track === current);
    missing = held ? 0 : missing + 1;
    const best = ranked[0];
    const lost = current === null || missing > maxMissing;
    const louder =
      best && held && best.face.track !== current && index - since >= minHold &&
      best.value >= minScore && best.value > held.value * margin;
    if (best && (lost || louder)) {
      current = best.face.track;
      since = index;
      missing = 0;
    }
    const face = step.faces.find((item) => item.track === current);
    return {
      t: step.t,
      x: face?.x ?? null,
      y: face?.y ?? null,
      w: face ? face.x2 - face.x1 : null,
      h: face ? face.y2 - face.y1 : null,
      track: current,
      shot: step.shot,
    };
  });
}

// Finds the exact moments the video cuts to a new shot, in seconds from the clip start.
async function findSceneCuts(engines, source, start, duration, signal) {
  try {
    const { stdout } = await run(
      engines.ffmpeg,
      [
        '-v', 'error', '-ss', String(start), '-t', String(duration), '-i', source,
        '-an', '-vf', "scale=160:-2,select='gt(scene,0.3)',metadata=print:file=-", '-f', 'null', '-',
      ],
      { signal, keepStdout: true },
    );
    const cuts = [];
    for (const [, time] of stdout.matchAll(/pts_time:([\d.]+)/g)) {
      const t = Number(time);
      if (t > 0.2 && t < duration - 0.2 && (!cuts.length || t - cuts.at(-1) > 0.3)) cuts.push(t);
    }
    return cuts;
  } catch (error) {
    if (signal?.aborted) throw error;
    return [];
  }
}

async function readVoice(engines, source, start, duration, stepCount, signal) {
  const chunks = [];
  try {
    await run(
      engines.ffmpeg,
      [
        '-v', 'error', '-ss', String(start), '-t', String(duration), '-i', source,
        '-vn', '-ac', '1', '-ar', String(AUDIO_RATE), '-f', 's16le', 'pipe:1',
      ],
      { signal, onStdout: (chunk) => chunks.push(chunk) },
    );
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  const bytes = Buffer.concat(chunks);
  const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1);
  return findVoicedSteps(samples, stepCount, Math.round(AUDIO_RATE * STEP_SECONDS));
}

// Follows the person who is speaking. Returns positions as fractions of the frame, plus the video's cuts.
export async function trackFaces(engines, source, start, duration, signal) {
  sessionPromise ||= readFile(engines.faceModel).then((model) =>
    ort.InferenceSession.create(model, { executionProviders: ['wasm'], logSeverityLevel: 3 }),
  );
  const session = await sessionPromise;
  const grays = [];
  const detectFrames = [];
  let buffer = Buffer.alloc(0);

  const addFrame = (frame) => {
    const gray = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p += 1) {
      gray[p] = (frame[p * 3] * 77 + frame[p * 3 + 1] * 150 + frame[p * 3 + 2] * 29) >> 8;
    }
    if (grays.length % DETECT_EVERY === 0) {
      const small = Buffer.alloc(DETECT_W * DETECT_H * 3);
      for (let y = 0; y < DETECT_H; y += 1) {
        for (let x = 0; x < DETECT_W; x += 1) {
          frame.copy(small, (y * DETECT_W + x) * 3, (y * 2 * W + x * 2) * 3, (y * 2 * W + x * 2) * 3 + 3);
        }
      }
      detectFrames.push(small);
    }
    grays.push(gray);
  };

  // The sound and the scene cuts are read at the same time as the pictures, not one after another.
  const expected = Math.ceil((duration * FPS) / DETECT_EVERY) + 1;
  const voicing = readVoice(engines, source, start, duration, expected, signal);
  const cutting = findSceneCuts(engines, source, start, duration, signal);
  voicing.catch(() => {});
  cutting.catch(() => {});
  await run(
    engines.ffmpeg,
    [
      '-v', 'error', '-ss', String(start), '-t', String(duration), '-i', source,
      '-an', '-vf', `fps=${FPS},scale=${W}:${H}`,
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
    ],
    {
      signal,
      onStdout(chunk) {
        buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
        while (buffer.length >= FRAME) {
          addFrame(buffer.subarray(0, FRAME));
          buffer = buffer.subarray(FRAME);
        }
      },
    },
  );

  const voiced = await voicing;
  const cuts = await cutting;
  const steps = [];
  for (let index = 0; index < detectFrames.length; index += 1) {
    const t = index * STEP_SECONDS;
    const shot = cuts.filter((cut) => cut <= t).length;
    // A frame right beside a cut could belong to either shot, so it is not trusted.
    if (cuts.some((cut) => Math.abs(cut - t) < 0.1)) {
      steps.push({ t, shot, voiced: voiced[index], faces: [] });
      continue;
    }
    const frame = detectFrames[index];
    const input = new Float32Array(3 * DETECT_W * DETECT_H);
    for (let p = 0; p < DETECT_W * DETECT_H; p += 1) {
      for (let c = 0; c < 3; c += 1) input[c * DETECT_W * DETECT_H + p] = (frame[p * 3 + c] - 127) / 128;
    }
    // Reels render side by side, but the face model takes one request at a time.
    const turn = modelQueue.then(() => session.run({
      [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, DETECT_H, DETECT_W]),
    }));
    modelQueue = turn.catch(() => {});
    const output = await turn;
    const tensors = Object.values(output);
    const scores = tensors.find((t) => t.dims.at(-1) === 2).data;
    const boxes = tensors.find((t) => t.dims.at(-1) === 4).data;
    const faces = findFaces(boxes, scores);
    // Picture changes across a cut are not mouth movement.
    const crossesCut = cuts.some((cut) => cut > t && cut < t + STEP_SECONDS + 0.1);
    for (const face of faces) face.motion = crossesCut ? 0 : mouthMotion(grays, index * DETECT_EVERY, face);
    steps.push({ t, shot, voiced: voiced[index], faces, play: findPlay(frame, DETECT_W, DETECT_H) });
  }
  assignTracks(steps);
  const samples = chooseSpeaker(steps).map((sample, i) => ({ ...sample, play: steps[i].play?.x ?? null }));
  return { samples, cuts };
}

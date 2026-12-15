// Finds the lively parts of a recording from its sound: loud stretches and sudden bursts such as laughter or cheering.
import { run } from './run.js';

const RATE = 8000;
const STEP_SECONDS = 1;
const SPAN_SECONDS = 2;

const decibels = (level) => 20 * Math.log10(Math.max(level, 1) / 32768);

function rank(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (value) => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sorted[middle] < value) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  return values.map((value) => (sorted.length > 1 ? position(value) / (sorted.length - 1) : 0));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
}

// Turns one loudness level per second into a heat map with values from 0 to 1.
export function heatFromLevels(levels, stepSeconds = STEP_SECONDS) {
  if (levels.length < 2) return [];
  const db = levels.map(decibels);
  const quiet = median(db) - 18;
  // Loudness over a few seconds rewards sustained energy rather than one bang.
  const sustained = db.map((_, i) => {
    const near = db.slice(Math.max(0, i - 2), i + 3);
    return near.reduce((sum, value) => sum + value, 0) / near.length;
  });
  // A burst is how far a moment rises above the half minute around it.
  const bursts = db.map((value, i) => value - median(db.slice(Math.max(0, i - 15), i + 16)));
  const loud = rank(sustained);
  const sudden = rank(bursts);
  const values = db.map((value, i) => (value < quiet ? 0 : 0.55 * loud[i] + 0.45 * sudden[i]));

  const points = [];
  const per = Math.max(1, Math.round(SPAN_SECONDS / stepSeconds));
  for (let i = 0; i < values.length; i += per) {
    const part = values.slice(i, i + per);
    points.push({
      start_time: i * stepSeconds,
      end_time: (i + part.length) * stepSeconds,
      value: part.reduce((sum, value) => sum + value, 0) / part.length,
    });
  }
  return points;
}

export async function measureExcitement(engines, file, signal) {
  const levels = [];
  const perStep = RATE * STEP_SECONDS;
  let sum = 0;
  let count = 0;
  let carry = null;
  await run(
    engines.ffmpeg,
    ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'],
    {
      signal,
      onStdout(chunk) {
        const bytes = carry ? Buffer.concat([carry, chunk]) : chunk;
        const usable = bytes.length & ~1;
        carry = usable < bytes.length ? bytes.subarray(usable) : null;
        for (let i = 0; i < usable; i += 2) {
          const sample = bytes.readInt16LE(i);
          sum += sample * sample;
          count += 1;
          if (count === perStep) {
            levels.push(Math.sqrt(sum / count));
            sum = 0;
            count = 0;
          }
        }
      },
    },
  );
  if (count > perStep / 2) levels.push(Math.sqrt(sum / count));
  return heatFromLevels(levels);
}

// Joins several signals on one timeline. Each is a list of points, or { points, name, weight, boost }.
// Regular signals are averaged by weight; boost signals (comments, laughter) are silent most of the time,
// so they only ever lift a moment. Each point keeps its parts, so a pick can be explained.
export function blendHeat(...inputs) {
  const sources = inputs
    .map((input) => (Array.isArray(input) ? { points: input } : input))
    .filter((source) => source?.points?.length)
    .map((source) => ({
      weight: 1,
      ...source,
      // Replay data can top out below 1, so each source is scaled to its own peak first.
      peak: Math.max(...source.points.map((p) => p.value)) || 1,
      cursor: 0,
    }));
  if (sources.length === 1 && !sources[0].name) return sources[0].points;
  if (!sources.length) return [];
  const end = Math.max(...sources.map((source) => source.points.at(-1).end_time));
  // Scaling by the boosts' total keeps values from 0 to 1 while a boost can still lift a loud moment.
  const room = 1 + sources.filter((source) => source.boost).reduce((sum, source) => sum + source.weight, 0);
  const points = [];
  for (let t = 0; t < end; t += SPAN_SECONDS) {
    const middle = t + SPAN_SECONDS / 2;
    let total = 0;
    let weights = 0;
    let lift = 0;
    const parts = {};
    for (const source of sources) {
      const list = source.points;
      while (source.cursor < list.length - 1 && list[source.cursor].end_time <= middle) source.cursor += 1;
      const point = list[source.cursor];
      if (!(middle >= point.start_time && middle < point.end_time)) continue;
      const value = point.value / source.peak;
      if (source.name) parts[source.name] = value;
      if (source.boost) lift += value * source.weight;
      else {
        total += value * source.weight;
        weights += source.weight;
      }
    }
    const base = weights ? total / weights : 0;
    points.push({ start_time: t, end_time: t + SPAN_SECONDS, value: (base + lift) / room, parts });
  }
  return points;
}

// The signal that stands out most in a stretch compared with its usual level across the video, if any.
export function strongestPart(heat, start, end) {
  const usual = {};
  const values = {};
  for (const point of heat || []) {
    for (const [name, value] of Object.entries(point.parts || {})) (values[name] ||= []).push(value);
  }
  for (const [name, list] of Object.entries(values)) usual[name] = [...list].sort((x, y) => x - y)[list.length >> 1];
  const lift = {};
  for (const point of heat || []) {
    if (point.end_time <= start || point.start_time >= end) continue;
    for (const [name, value] of Object.entries(point.parts || {})) lift[name] = Math.max(lift[name] ?? -1, value - usual[name]);
  }
  const [name, value] = Object.entries(lift).sort((x, y) => y[1] - x[1])[0] || [];
  return value >= 0.3 ? name : null;
}

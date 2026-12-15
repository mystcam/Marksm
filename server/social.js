// Signals of what viewers found funny or exciting: timestamps in comments, bursts in live chat,
// and laughter marked in captions. Comment and chat text is only counted, never acted on.

const SPAN = 2;
// Laughing and hype in comments, chat and speech, including Hindi and Urdu ways of writing it.
export const FUNNY = /(😂|🤣|💀|😭|lol\b|lmao|lmfao|rofl|\bhaha|\bhehe|kekw|omegalul|lul\b|\bdead\b|crying|hilarious|funniest|i'm weak|bro what|wtf|clip (it|this|that)|hahaha|ہاہا|हाहा)/i;
const HYPE = /(🔥|insane|crazy|goat|no way|w+h*a+t+\?|omg|pog|let'?s go+|clutch|\bw\b)/i;
const REACTIONS = /(laugh|applause|cheer|hansi|ہنسی|हंसी|तालियां)/i;

// Finds times written like 1:23 or 1:02:03 in a comment, in seconds.
export function findTimestamps(text) {
  const times = [];
  for (const match of String(text).matchAll(/(?<![\d:])(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?![\d:])/g)) {
    const [, h, m, s] = match;
    if (Number(s) > 59 || (h && Number(m) > 59)) continue;
    times.push(Number(h || 0) * 3600 + Number(m) * 60 + Number(s));
  }
  return times;
}

function toPoints(bins) {
  const peak = Math.max(...bins, 0);
  if (!peak) return [];
  return bins.map((value, i) => ({ start_time: i * SPAN, end_time: (i + 1) * SPAN, value: value / peak }));
}

// Moments that people point to in comments, weighted by likes and by how funny the comment is.
export function commentHeat(comments, duration) {
  if (!duration || !comments?.length) return [];
  const bins = new Array(Math.ceil(duration / SPAN)).fill(0);
  let used = 0;
  for (const comment of comments) {
    const times = findTimestamps(comment.text).filter((t) => t < duration).slice(0, 3);
    if (!times.length) continue;
    used += 1;
    const likes = Math.log10(1 + Math.max(0, Number(comment.like_count) || 0));
    const weight = (1 + likes) * (FUNNY.test(comment.text) ? 2 : HYPE.test(comment.text) ? 1.5 : 1);
    for (const t of times) {
      // People write the time a moment starts, so the heat leans a little after it.
      for (let s = Math.max(0, t - 4); s <= Math.min(duration - 0.01, t + 14); s += SPAN) {
        const fade = s < t ? 0.6 : 1 - Math.max(0, s - t - 6) / 12;
        bins[Math.floor(s / SPAN)] += weight * fade;
      }
    }
  }
  return used >= 2 ? toPoints(bins) : [];
}

// Bursts of live chat compared with the chat around them; laughing and hype messages count double.
export function chatHeat(messages, duration) {
  if (!duration || (messages?.length || 0) < 20) return [];
  const counts = new Array(Math.ceil(duration / SPAN)).fill(0);
  for (const { t, text } of messages) {
    if (t < 0 || t >= duration) continue;
    counts[Math.floor(t / SPAN)] += FUNNY.test(text) || HYPE.test(text) ? 2 : 1;
  }
  // Chat answers a moment a few seconds late, so each burst is moved back to the moment itself.
  const shift = 3;
  const shifted = counts.map((_, i) => counts[i + shift] ?? 0);
  const sorted = (values) => [...values].sort((a, b) => a - b);
  const bursts = shifted.map((count, i) => {
    const around = sorted(shifted.slice(Math.max(0, i - 30), i + 31));
    const usual = around[around.length >> 1] || 0.5;
    return Math.max(0, count - usual) / (usual + 1);
  });
  return toPoints(bursts);
}

// Laughter and applause that YouTube marks in its captions, like [Laughter].
export function reactionHeat(times, duration) {
  if (!duration || !times?.length) return [];
  const bins = new Array(Math.ceil(duration / SPAN)).fill(0);
  for (const t of times) {
    for (let s = Math.max(0, t - 6); s <= Math.min(duration - 0.01, t + 4); s += SPAN) bins[Math.floor(s / SPAN)] += 1;
  }
  return toPoints(bins);
}

export const isReactionMark = (text) => /^\[.*\]$/.test(text) && REACTIONS.test(text);

// Reads YouTube's live chat replay file: one JSON object per line.
export function parseChatReplay(text) {
  const messages = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const replay = entry.replayChatItemAction;
    const t = Number(replay?.videoOffsetTimeMsec) / 1000;
    if (!Number.isFinite(t)) continue;
    for (const action of replay.actions || []) {
      const item = action.addChatItemAction?.item;
      const message = item?.liveChatTextMessageRenderer?.message || item?.liveChatPaidMessageRenderer?.message;
      if (!message?.runs) continue;
      const words = message.runs.map((run) => run.text ?? run.emoji?.shortcuts?.[0] ?? run.emoji?.emojiId ?? '').join('');
      messages.push({ t, text: words });
    }
  }
  return messages;
}

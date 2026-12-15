import { FUNNY } from './social.js';

// Shouting and screaming: hype words, ALL CAPS, stretched words (NOOO, BROOO) and the engine's scream marks.
const SCREAM = /\((scream|shout|yell|cheer|gasp)[a-z ]*\)|\b(no+ ?way|let'?s+ ?go+|oh+ ?my+ ?god|omg+|what+\?*!+|bro+o|no{3,}|ye+s{2,}|wtf|holy|clutch|insane|crazy|sheesh|bhai+|oye+|uff+|abe+|arre+|ya+r+)\b/i;
// Laughing: the engine's laugh marks and laughing words.
const LAUGH = /\((laugh|giggl|chuckl)[a-z ]*\)|\bha(ha)+\b|\bhe(he)+\b|\blo+l\b|\blmao\b/i;
// Spicy, cheeky or heated talk: swearing, roasting, drama, flirting, fights. English and Roman Urdu / Hindi.
export const SPICY = /\b(damn|hell|wtf|f+u+c*k+\w*|sh+i+t+\w*|bitch\w*|ass(hole)?|bastard|dumb|stupid|idiot|trash|clown|roast\w*|beef|drama|exposed|banned|cancel+ed|scam\w*|fight\w*|hate|toxic|rage|savage|sus|rizz|sexy|hot|kiss\w*|date|dating|girlfriend|boyfriend|crush|flirt\w*|bc|mc|saala|saali|kameena|kamina|harami|pagal|bakwas|chutiya\w*|gandu|bewakoof|ullu|tharki|jhagda|ladai|izzat|besharam)\b/i;

export const HOOKS =
  /\b(why|how|secret|truth|never|nobody|everyone|mistake|wrong|crazy|insane|shocking|actually|imagine|stop|biggest|best|worst|first|last|money|million|billion|free|hack|problem|lesson|realized|changed|kyun|kaise|raaz|sach|kabhi|galti|paisa|paise|sabse|zindagi|duniya|khatarnak)\b/i;
const OPENERS = /^(so|and|but|because|then|also|um|uh|like|yeah|right|okay|ok|to|aur|lekin|matlab|haan)\b/i;

export const LENGTHS = {
  short: { min: 15, target: 25, max: 35 },
  medium: { min: 25, target: 40, max: 55 },
  long: { min: 45, target: 70, max: 90 },
  // The whole video as one reel, for short uploads and clips.
  whole: { min: 1, target: 180, max: 180, whole: true },
};

export function toSentences(words) {
  const sentences = [];
  let current = [];
  let startsClean = true;
  const flush = (endsClean) => {
    if (!current.length) return;
    sentences.push({
      startsClean,
      endsClean,
      words: current,
      start: current[0].start,
      end: current.at(-1).end,
      text: current.map((w) => w.text).join(' '),
      closed: /[.!?。！？؟।]["')\]]*$/.test(current.at(-1).text),
    });
    current = [];
    startsClean = endsClean;
  };
  words.forEach((word, i) => {
    current.push(word);
    const next = words[i + 1];
    const gap = next ? next.start - word.end : Infinity;
    const clean = /[.!?。！？؟।]["')\]]*$/.test(word.text) || gap >= 0.65;
    if (clean || current.length >= 32) flush(clean);
  });
  flush(true);
  return sentences;
}

// How lively a stretch is: its average, plus a share of its single biggest moment,
// so one big reaction is not drowned out by the quiet around it.
function heatAt(heatmap, start, end) {
  if (!heatmap?.length) return 0;
  let total = 0;
  let span = 0;
  let peak = 0;
  for (const point of heatmap) {
    const overlap = Math.min(end, point.end_time) - Math.max(start, point.start_time);
    if (overlap > 0) {
      total += point.value * overlap;
      span += overlap;
      peak = Math.max(peak, point.value);
    }
  }
  return span ? 0.6 * (total / span) + 0.4 * peak : 0;
}

function scoreWindow(group, length, heatmap) {
  const start = group[0].start;
  const end = group.at(-1).end;
  const duration = end - start;
  const wordCount = group.reduce((sum, s) => sum + s.words.length, 0);
  const pace = wordCount / duration;
  const first = group[0];
  const allText = group.map((s) => s.text).join(' ');

  let hook = 0;
  if (HOOKS.test(first.text)) hook += 0.45;
  if (/\?/.test(first.text)) hook += 0.3;
  if (/\d/.test(first.text)) hook += 0.15;
  if (/\b(you|your)\b/i.test(first.text)) hook += 0.15;
  if (OPENERS.test(first.text)) hook -= 0.3;

  const keywords = (allText.match(new RegExp(HOOKS.source, 'gi')) || []).length;
  const substance = Math.min(1, keywords / (duration / 8));
  const energy = Math.max(0, 1 - Math.abs(pace - 2.8) / 2.2);
  const fit = Math.max(0, 1 - Math.abs(duration - length.target) / length.target);
  const ending = group.at(-1).closed ? 1 : 0.35;
  // Laughing and jokes in what is said make a moment worth sharing.
  const funny = Math.min(1, group.filter((sentence) => FUNNY.test(sentence.text) || LAUGH.test(sentence.text)).length / 2);
  // A streamer screaming or shouting is often the best part of a stream.
  const screams = Math.min(1, (allText.match(new RegExp(SCREAM.source, 'gi')) || []).length / 3);
  // Spicy, cheeky or heated talk gets people commenting.
  const spicy = Math.min(1, (allText.match(new RegExp(SPICY.source, 'gi')) || []).length / 2);
  const heat = heatAt(heatmap, start, end);

  const speech =
    0.24 * Math.max(0, hook) + 0.11 * substance + 0.13 * energy + 0.1 * fit + 0.08 * ending + 0.14 * funny + 0.12 * screams + 0.08 * spicy;
  const score = heatmap?.length ? 0.5 * speech + 0.5 * heat : speech;
  return { start, end, score };
}

const TAG_SKIP = new Set(
  'about after again because being could every their there these thing think those which would really people should nahi kuch aapka hamara mujhe tumhe unhone isliye lekin kyunki matlab apne apni wahan yahan hain raha rahi rahe'.split(
    ' ',
  ),
);

const GREETING = /\b(kaise hain|kaise ho|khairiyat|assalam|salam|shukriya|welcome|hello|thank you)\b/i;
const capitalize = (text) => (text ? `${text[0].toLocaleUpperCase()}${text.slice(1)}` : '');
const wordsIn = (words, start, end) => words.filter((w) => w.start >= start && w.end <= end + 0.05);

// Picks the most gripping short line in a clip to use as its title.
export function writeHook(words, start, end) {
  const sentences = toSentences(wordsIn(words, start, end));
  let best = null;
  let bestScore = -Infinity;
  sentences.forEach((sentence, index) => {
    const count = sentence.words.length;
    let score = HOOKS.test(sentence.text) ? 2 : 0;
    if (/\?/.test(sentence.text)) score += 1.5;
    if (/\d/.test(sentence.text)) score += 1;
    if (count >= 3 && count <= 9) score += 1;
    if (count < 4) score -= 2;
    if (GREETING.test(sentence.text)) score -= 4;
    if (OPENERS.test(sentence.text)) score -= 1;
    score -= index * 0.08;
    if (score > bestScore) {
      best = sentence;
      bestScore = score;
    }
  });
  if (!best) return '';
  const text = best.words.slice(0, 9).map((w) => w.text).join(' ').replace(/[,;:.!…]+$/, '');
  return capitalize(text);
}

// Writes ready-to-post text to go with the title: one supporting line and hashtags from what is said.
export function writePostCaption(words, start, end, hook) {
  if (!hook) return '';
  const inside = wordsIn(words, start, end);
  const counts = new Map();
  for (const word of inside) {
    const tag = word.text.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (tag.length >= 5 && !TAG_SKIP.has(tag)) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  const topics = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([tag]) => `#${tag}`);
  const support = toSentences(inside)
    .map((sentence) => sentence.text)
    .find((text) => !text.toLowerCase().startsWith(hook.toLowerCase().slice(0, 12)) && text.split(' ').length >= 5);
  const line = support ? capitalize(support.split(' ').slice(0, 22).join(' ')) : '';
  return [line, [...topics, '#reels', '#shorts'].join(' ')].filter(Boolean).join('\n\n');
}

function pickNonOverlapping(candidates, count) {
  const picked = [];
  for (const candidate of [...candidates].sort((a, b) => b.score - a.score)) {
    if (picked.length === count) break;
    if (picked.every((p) => candidate.end + 2 < p.start || candidate.start > p.end + 2)) {
      picked.push(candidate);
    }
  }
  return picked;
}

function evenWindows(duration, length, heatmap) {
  const clipLength = Math.min(length.target, duration);
  const windows = [];
  for (let start = 0; start + clipLength <= duration + 0.01; start += Math.max(5, clipLength / 2)) {
    const end = start + clipLength;
    windows.push({ start, end, score: heatAt(heatmap, start, end) });
  }
  return windows;
}

// "Auto" looks for up to one moment per minute and a half (at most 8), then keeps only the strong ones.
export const AUTO_MAX = 8;
export function findHighlights({ words, duration, count, length, heatmap }) {
  const auto = count === 'auto';
  if (auto) count = Math.max(1, Math.min(AUTO_MAX, Math.ceil(duration / 90)));
  // With no transcript (silent video, or speech recognition unavailable), use a
  // few evenly spaced windows. The normal overlap filter can reject every window
  // when the requested count is larger than a short video's capacity.
  if (!words?.length) {
    const clipLength = Math.min(length.target, duration);
    if (!(clipLength > 0)) return [];
    const possible = Math.max(1, Math.floor((duration + 2) / (clipLength + 2)));
    const wanted = Math.min(count, possible);
    return Array.from({ length: wanted }, (_, index) => {
      const start = wanted === 1 ? Math.max(0, (duration - clipLength) / 2) : index * (duration - clipLength) / (wanted - 1);
      const end = Math.min(duration, start + clipLength);
      return { start, end, score: 50, hook: '', title: `Clip ${index + 1}`, postCaption: '' };
    });
  }
  const sentences = toSentences(words);
  const candidates = [];
  sentences.forEach((_, first) => {
    for (let last = first; last < sentences.length; last += 1) {
      const span = sentences[last].end - sentences[first].start;
      if (span > length.max) break;
      if (span >= length.min) {
        const group = sentences.slice(first, last + 1);
        candidates.push({
          ...scoreWindow(group, length, heatmap),
          clean: group[0].startsClean && group.at(-1).endsClean,
        });
      }
    }
  });

  // Clips that begin and end on a natural break win, and the rest only fill remaining slots.
  let picked = pickNonOverlapping(candidates.filter((c) => c.clean), count);
  const rest = candidates.filter((c) => picked.every((p) => c.end + 2 < p.start || c.start > p.end + 2));
  picked = [...picked, ...pickNonOverlapping(rest, count - picked.length)];
  if (picked.length < (auto ? 1 : count)) {
    const fallback = evenWindows(duration, length, heatmap).filter((w) =>
      picked.every((p) => w.end + 2 < p.start || w.start > p.end + 2),
    );
    picked = [...picked, ...pickNonOverlapping(fallback, count - picked.length)];
  }

  picked.sort((a, b) => b.score - a.score);
  if (auto && picked.length) {
    // Weak moments are left out: each reel must score at least 60% of the best one, and longer videos keep at least 2.
    const best = picked[0].score || 1;
    const strong = picked.filter((clip, i) => i === 0 || clip.score >= best * 0.6);
    picked = strong.length < 2 && duration > 300 ? picked.slice(0, 2) : strong;
  }
  return picked
    .map((clip, i) => {
      const hook = writeHook(words, clip.start, clip.end);
      return {
        ...clip,
        start: Math.max(0, clip.start - 0.12),
        end: Math.min(duration, clip.end + 0.3),
        score: Math.round(Math.min(1, clip.score + 0.25) * 100),
        hook,
        title: hook || `Clip ${i + 1}`,
        postCaption: writePostCaption(words, clip.start, clip.end, hook),
      };
    });
}

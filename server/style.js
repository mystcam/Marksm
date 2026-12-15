// Works out what kind of video this is and how the person talks, then picks a reel style to match:
// gaming streams get the cam on top and loud, bouncy captions; podcasts get calm, clean ones; and so on.

const GAMES = /\b(gaming|gameplay|gamer|let'?s play|walkthrough|speedrun|ranked|minecraft|fortnite|valorant|gta|roblox|pubg|bgmi|free ?fire|call of duty|warzone|apex|cs ?2|csgo|league of legends|lol|dota|fifa|ea fc|rocket league|elden ring|among us|clash|cod|rust|overwatch|horror game|stream highlights?|twitch)\b/i;
const PODCAST = /\b(podcast|episode|ep\.? ?\d+|interview|conversation|sit ?down|talk show)\b/i;
const SPORTS = /\b(sports?|football|soccer|cricket|nba|nfl|ufc|boxing|match|goal|highlights|world cup|premier league|ipl|psl)\b/i;
const MUSIC = /\b(music video|official video|song|lyrics?|remix|cover|concert|live performance)\b/i;

// Words people shout when something big happens.
export const HYPE = /^(no+ ?way|let'?s+ ?go+|lets+go+|omg+|oh+ ?my+ ?god|bro+|yo+|what+|wow+|insane|crazy|clutch|gg|yes+|nooo+|wait+|bruh+|holy|dude|sheesh|haha+|lmao+|bhai+|yaar|kya|oye+|wah+|uff+|abe+|arre+)$/i;

const plain = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, '');

// What the video is, from what YouTube says about it (title, tags, category, whether it was live).
export function detectKind(info = {}) {
  const categories = (info.categories || []).join(' ');
  const title = [info.title, info.channel || info.uploader].filter(Boolean).join(' ');
  const tags = info.tags || [];
  const wasLive = Boolean(info.is_live || ['is_live', 'was_live', 'post_live'].includes(info.live_status));
  const gamer = () => (wasLive ? 'stream' : 'gaming');
  // YouTube's own category is the most reliable, then the title; tags are often stuffed, so they need two hits.
  if (/gaming/i.test(categories)) return gamer();
  if (/music/i.test(categories)) return 'music';
  if (/sports/i.test(categories)) return 'sports';
  if (GAMES.test(title)) return gamer();
  if (PODCAST.test(title)) return 'podcast';
  if (SPORTS.test(title)) return 'sports';
  if (MUSIC.test(title)) return 'music';
  const hits = (pattern) => tags.filter((tag) => pattern.test(tag)).length;
  if (hits(GAMES) >= 2) return gamer();
  if (hits(PODCAST) >= 2) return 'podcast';
  if (wasLive) return 'stream';
  return 'talking';
}

// How the person talks: fast, loud and shouty is "hype"; slow and steady is "calm".
export function speakingStyle(words = []) {
  if (words.length < 12) return 'normal';
  // Words per second while talking, ignoring long pauses.
  let speaking = 0;
  for (let i = 1; i < words.length; i += 1) speaking += Math.min(1, Math.max(0, words[i].start - words[i - 1].start));
  const pace = words.length / Math.max(1, speaking);
  const hype = words.filter((word) => HYPE.test(plain(word.text)) || /!$/.test(word.text)).length / words.length;
  const shouting = words.filter((word) => /[A-Z]{3,}/.test(word.text) && word.text === word.text.toUpperCase()).length / words.length;
  const score = (pace - 2.4) * 1.2 + hype * 25 + shouting * 10;
  if (score >= 1) return 'hype';
  if (score <= -0.3) return 'calm';
  return 'normal';
}

const NAMES = {
  stream: 'Live stream',
  gaming: 'Gaming video',
  podcast: 'Podcast',
  sports: 'Sports',
  music: 'Music',
  talking: 'Someone talking',
};
const TALK = { hype: 'hype talker', calm: 'calm talker', normal: 'normal pace' };

// The style for a kind of video and way of talking: layout, camera, captions and effects.
export function styleFor(kind, energy) {
  const gamer = kind === 'stream' || kind === 'gaming';
  const caption = gamer
    ? energy === 'calm'
      ? { font: 'Montserrat', size: 'big', animation: 'pop', effect: 'outline', highlight: '#39ff88' }
      : { font: 'Luckiest Guy', size: 'huge', animation: 'bounce', effect: 'box', highlight: '#ffe600' }
    : kind === 'podcast'
      ? { font: 'Inter', size: 'big', animation: energy === 'hype' ? 'pop' : 'typewriter', effect: 'shadow', highlight: '#ffffff' }
      : kind === 'sports'
        ? { font: 'Anton', size: 'huge', animation: 'flash', effect: 'outline', highlight: '#ffe600' }
        : kind === 'music'
          ? { font: 'Bebas Neue', size: 'big', animation: 'fade', effect: 'neon', highlight: '#ff3d8b' }
          : energy === 'hype'
            ? { font: 'Bangers', size: 'huge', animation: 'jelly', effect: 'retro', highlight: '#ff3d8b' }
            : energy === 'calm'
              ? { font: 'Poppins', size: 'big', animation: 'fade', effect: 'shadow', highlight: '#39c6ff' }
              : { font: 'Poppins', size: 'big', animation: 'pop', effect: 'none', highlight: '#ff3d8b' };
  return {
    label: `${NAMES[kind]} · ${TALK[energy]}`,
    kind,
    energy,
    // Gaming: the streamer's cam on top and the whole game below, for every reel.
    // Gaming always stacks; everything else looks at each clip and stacks only when a real facecam is there.
    liveLayout: gamer ? 'all' : 'smart',
    zoom: kind === 'podcast' || kind === 'sports' ? 'subtle' : gamer ? 'off' : energy === 'hype' ? 'punchy' : 'subtle',
    caption: { ...caption, text: '#ffffff', bigWords: kind !== 'podcast' },
    // A quick flash on shouted words, for loud gaming and hype videos.
    impacts: energy === 'hype' && kind !== 'podcast' && kind !== 'music',
    // Emoji pop-ups on spoken words, except for calm podcasts and music.
    popups: kind !== 'podcast' && kind !== 'music',
  };
}

// Big meme-style words for shouted moments, shown for a second over the reel.
const REACTIONS = [
  [/^no+ ?way$/, 'NO WAY!!'], [/^no+$/, 'NOOO!!'], [/^bro+$/, 'BROOO!!'], [/^let'?s+$|^lets+go+$/, "LET'S GOOO!!"],
  [/^what+$/, 'WHAT?!'], [/^omg+$|^oh+ ?my+ ?god$/, 'OMG!!'], [/^haha+$|^lmao+$/, 'HAHAHA'], [/^insane$/, 'INSANE!!'],
  [/^crazy$/, 'CRAZY!!'], [/^wait+$/, 'WAIT WHAT?!'], [/^clutch$/, 'CLUTCH!!'], [/^bhai+$/, 'BHAIII!!'], [/^yaar$/, 'YAAR!!'],
  [/^wow+$/, 'WOW!!'], [/^yes+$/, 'YESSS!!'], [/^bruh+$/, 'BRUH'], [/^sheesh$/, 'SHEESH!!'], [/^gg$/, 'GG!!'],
];
const COLORS = ['#ffe600', '#ff3d8b', '#39ff88', '#39c6ff'];

export function reactionTexts(words = [], length = 60) {
  const texts = [];
  let last = -9;
  for (const word of words) {
    const said = plain(word.text);
    const found = REACTIONS.find(([pattern]) => pattern.test(said));
    if (!found || word.start - last < 4 || word.start > length - 0.5) continue;
    texts.push({ text: found[1], x: 50, y: 22, size: 120, color: COLORS[texts.length % COLORS.length], start: Math.round(word.start * 10) / 10, end: Math.round(Math.min(length, word.start + 1.1) * 10) / 10, anim: 'pop' });
    last = word.start;
    if (texts.length >= 4) break;
  }
  return texts;
}

// The times of shouted words in a reel, at most one every 3 seconds and 5 in all, for impact flashes.
export function impactTimes(words = []) {
  const times = [];
  for (const word of words) {
    if (!HYPE.test(plain(word.text)) && !/!{1,}$/.test(word.text)) continue;
    if (times.length && word.start - times.at(-1) < 3) continue;
    times.push(word.start);
    if (times.length >= 5) break;
  }
  return times;
}

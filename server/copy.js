// Writes the words that go with a reel: a short title on the video, a post title, and a post caption
// with a question for comments and hashtags. Rules only, so it works offline and costs nothing.
import { HOOKS, toSentences } from './highlights.js';
import { FUNNY } from './social.js';

// Topics found in the video's title and tags, each with hashtags people search.
const TOPICS = [
  { test: /football|soccer|fifa|uefa|premier league|la ?liga|champions|messi|ronaldo|neymar|goal|كرة|مباراة/i, tags: ['#football', '#soccer', '#goals'] },
  { test: /cricket|ipl|psl|t20|odi|babar|virat|kohli/i, tags: ['#cricket', '#cricketlovers'] },
  { test: /gta|valorant|minecraft|fortnite|pubg|bgmi|free ?fire|warzone|call of duty|\bcod\b|apex|roblox|gaming|gameplay|gamer/i, tags: ['#gaming', '#gamer', '#gameplay'] },
  { test: /\b(live|stream|streamer|kick|twitch)\b/i, tags: ['#streamer', '#livestream'] },
  { test: /podcast|interview|episode|\bep\.?\s?\d|ft\.|feat/i, tags: ['#podcast', '#motivation'] },
  { test: /funny|comedy|prank|roast|meme/i, tags: ['#funny', '#comedy'] },
  { test: /reaction|reacts?|reacting/i, tags: ['#reaction'] },
  { test: /music|song|rap|cover|official audio/i, tags: ['#music'] },
];

// Games people search for by name, each with the hashtags its fans follow.
const GAMES = [
  [/gta ?(6|vi)\b/i, ['#gta6', '#gtavi', '#gta']],
  [/\bgta ?(5|v)\b|\bgta\b/i, ['#gta', '#gtav', '#gtaonline']],
  [/valorant/i, ['#valorant', '#valorantclips']],
  [/minecraft/i, ['#minecraft']],
  [/fortnite/i, ['#fortnite']],
  [/\bpubg\b|\bbgmi\b/i, ['#pubg', '#bgmi']],
  [/free ?fire/i, ['#freefire']],
  [/warzone|call of duty|\bcod\b/i, ['#warzone', '#callofduty']],
  [/roblox/i, ['#roblox']],
  [/\bapex\b/i, ['#apexlegends']],
  [/elden ring/i, ['#eldenring']],
  [/\bfifa\b|ea ?fc/i, ['#eafc', '#fifa']],
  [/among us/i, ['#amongus']],
  [/rocket league/i, ['#rocketleague']],
];

// The creator's name as a hashtag: "Kai Cenat" -> #KaiCenat.
const creatorTag = (name = '') => {
  const words = String(name).replace(/\b(official|tv|live|gaming|yt|channel)\b/gi, '').match(/[\p{L}\p{N}]+/gu) || [];
  const tag = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  return tag.length >= 3 && tag.length <= 24 ? `#${tag}` : '';
};

// Words that are no use as hashtags, in English and Roman Urdu.
const SKIP = new Set(
  'about after again also because being could every their there these thing think those which would really people should video shorts reels official full part episode live stream nahi kuch aapka hamara mujhe tumhe unhone isliye lekin kyunki matlab apne apni wahan yahan hain raha rahi rahe karna karte kiya hota hoti tha thi bhai yaar'.split(' '),
);

// Weak words a short title should not end on.
const LOOSE_END = /^(the|a|an|and|or|but|to|of|in|on|for|with|is|are|was|my|your|his|her|ka|ki|ke|ko|se|aur|ya|hai|hain|tha|to|bhi|ne|و|في|من|على|يا)$/i;
const OPENERS = /^(so|and|but|because|then|also|um|uh|huh|oh|yo|ah|ayy|hmm|like|yeah|yep|right|okay|ok|well|aur|lekin|matlab|haan|toh|to|yaar|bhai)\b[\s,!.]*/i;

// The mood of a moment decides the emoji and the wording around it.
const MOODS = {
  funny: { emoji: '😂', screen: ['YOU WON\'T STOP LAUGHING', 'WAIT FOR IT...', 'I CAN\'T 😂'] },
  hype: { emoji: '😱', screen: ['WAIT FOR IT...', 'NOBODY EXPECTED THIS', 'THIS REACTION...'] },
  talked: { emoji: '👀', screen: ['EVERYONE\'S TALKING ABOUT THIS', 'THE MOMENT EVERYONE CLIPPED', 'WATCH TILL THE END'] },
  replay: { emoji: '🔁', screen: ['THE PART EVERYONE REWATCHES', 'WATCH IT TWICE', 'WAIT FOR IT...'] },
  deep: { emoji: '🤯', screen: ['NOBODY TALKS ABOUT THIS', 'THIS CHANGED MY MIND', 'LISTEN TO THIS'] },
};

const ASK = {
  en: {
    funny: ['Who else replayed this? 😂👇', 'Tag a friend who laughs like this 😂', 'Rate this from 1 to 10 😂👇'],
    hype: ['Would you have done the same? 👇', 'Did you see that coming? 😱👇', 'Rate this moment 1 to 10 🔥👇'],
    talked: ['Everyone is talking about this. What do you think? 👇', 'Agree or disagree? 👇', 'Tag someone who needs to see this 👀'],
    replay: ['How many times did you watch this? 🔁👇', 'Tell me this isn\'t the best part 👇'],
    deep: ['Agree or disagree? 👇', 'Save this for later 📌', 'Send this to someone who needs it 💯'],
  },
  roman: {
    funny: ['Kis kis ne isay dobara dekha? 😂👇', 'Us dost ko tag karo jo aise hansta hai 😂', '1 se 10 tak rating do 😂👇'],
    hype: ['Aap hote to kya karte? 👇', 'Kisi ne socha tha aisa hoga? 😱👇', 'Is moment ko 1 se 10 tak rate karo 🔥👇'],
    talked: ['Sab is pe baat kar rahe hain, aap ka kya khayal hai? 👇', 'Agree ya disagree? 👇', 'Jis ko yeh dekhna chahiye usay tag karo 👀'],
    replay: ['Kitni baar dekha? 🔁👇', 'Sach batao, yeh best part hai na? 👇'],
    deep: ['Agree ya disagree? 👇', 'Baad ke liye save kar lo 📌', 'Jis ko zaroorat hai usay bhejo 💯'],
  },
};
ASK.ar = {
  funny: ['مين شافها أكتر من مرة؟ 😂👇', 'منشن صاحبك اللي بيضحك كده 😂'],
  hype: ['كنت هتعمل إيه مكانه؟ 👇', 'حد كان متوقع كده؟ 😱👇', 'قيم اللحظة دي من 1 لـ 10 🔥👇'],
  talked: ['الكل بيتكلم عن اللحظة دي، رأيك إيه؟ 👇', 'منشن حد لازم يشوف ده 👀'],
  replay: ['شفتها كام مرة؟ 🔁👇'],
  deep: ['متفق ولا لا؟ 👇', 'احفظه لبعدين 📌'],
};
const FOLLOW = { en: 'Follow for more 🔥', roman: 'Aise aur clips ke liye follow karo 🔥', ar: 'تابع لمزيد من المقاطع 🔥' };

const capitalize = (text) => (text ? `${text[0].toLocaleUpperCase()}${text.slice(1)}` : '');
// The same reel always gets the same wording, while different reels get different wording.
const pick = (list, seed) => list[Math.abs(Math.floor(seed)) % list.length];

export function moodOf(reason, said) {
  if (/laugh|funny/i.test(reason) || FUNNY.test(said)) return 'funny';
  if (/comment|chat/i.test(reason)) return 'talked';
  if (/replayed/i.test(reason)) return 'replay';
  if (/reaction/i.test(reason)) return 'hype';
  return 'deep';
}

// Trims a spoken line into a short, strong title: no filler at the start, no weak word at the end.
export function tidyQuote(text, maxWords = 8) {
  let trimmed = text.replace(/\s+/g, ' ').trim();
  // Filler often comes in a row, like "aur matlab", so it is trimmed until none is left.
  while (OPENERS.test(trimmed) && trimmed.replace(OPENERS, '').split(' ').length >= 3) trimmed = trimmed.replace(OPENERS, '');
  let words = trimmed.split(' ').filter(Boolean);
  const cut = words.length > maxWords;
  words = words.slice(0, maxWords);
  while (words.length > 3 && LOOSE_END.test(words.at(-1).replace(/[^\p{L}]/gu, ''))) words.pop();
  const line = words.join(' ').replace(/[,;:.…]+$/, '');
  return capitalize(cut && !/[?!]$/.test(line) ? `${line}...` : line);
}

// The line from a clip most worth putting on screen.
function bestLine(words, start, end) {
  const inside = words.filter((w) => w.start >= start && w.end <= end + 0.05);
  let best = null;
  let bestScore = -Infinity;
  // Auto captions often have no full stops, so long stretches are also tried as shorter overlapping pieces.
  const candidates = toSentences(inside).flatMap((sentence) => {
    if (sentence.words.length <= 14) return [sentence];
    const pieces = [];
    for (let size = 5; size <= 8; size += 1) {
      for (let i = 0; i + size <= sentence.words.length; i += 1) {
        const words = sentence.words.slice(i, i + size);
        pieces.push({ words, text: words.map((w) => w.text).join(' ') });
      }
    }
    return pieces;
  });
  candidates.forEach((sentence, index) => {
    const count = sentence.words.length;
    let score = HOOKS.test(sentence.text) ? 2 : 0;
    if (FUNNY.test(sentence.text)) score += 2;
    if (/\?/.test(sentence.text)) score += 1.5;
    if (/!/.test(sentence.text)) score += 0.8;
    if (/\d/.test(sentence.text)) score += 1;
    if (count >= 4 && count <= 10) score += 1;
    if (count < 4) score -= 2;
    // A line that keeps repeating one word ("never never never") makes a poor title.
    const distinct = new Set(sentence.words.map((w) => w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))).size;
    if (count >= 4 && distinct / count < 0.6) score -= 4;
    score -= (count - distinct) * 0.8;
    // Reactions people say out loud make lines worth quoting.
    if (/\b(oh my god|omg|no way|what the|wait|bro|yaar|ya allah|wallah)\b/i.test(sentence.text)) score += 1.5;
    if (/\b(kaise hain|kaise ho|assalam|salam|shukriya|welcome|hello|thank you|subscribe)\b/i.test(sentence.text)) score -= 4;
    // Earlier lines win ties, since the start of a reel is what people see first.
    score -= Math.max(0, sentence.words[0].start - start) * 0.03;
    if (OPENERS.test(sentence.text)) score -= 1;
    if (score > bestScore) {
      best = sentence;
      bestScore = score;
    }
  });
  return { line: best?.text || '', inside };
}

function shortTitle(title) {
  const clean = String(title).replace(/#[\p{L}\p{N}_]+/gu, '').replace(/\s*[|｜]\s*[^|｜]*$/u, '').replace(/\s+/g, ' ').trim();
  return clean.length > 60 ? `${clean.slice(0, 57).trim()}...` : clean;
}

function hashtags({ said, videoTitle = '', tags = [], creator = '' }) {
  const out = [];
  const add = (tag) => {
    const clean = tag.replace(/[^#\p{L}\p{N}]/gu, '');
    if (clean.length > 2 && !out.some((t) => t.toLowerCase() === clean.toLowerCase())) out.push(clean);
  };
  const about = `${videoTitle} ${tags.join(' ')}`;
  // Most specific first: the creator, then the game, then the topic, and the general ones last.
  if (creatorTag(creator)) add(creatorTag(creator));
  for (const [test, list] of GAMES) {
    if (test.test(about)) {
      list.forEach(add);
      break;
    }
  }
  for (const topic of TOPICS) if (topic.test.test(about) || topic.test.test(said)) topic.tags.forEach(add);
  // Hashtags the creator already used in the title are the ones their audience follows.
  (videoTitle.match(/#[\p{L}\p{N}_]+/gu) || []).slice(0, 3).forEach(add);
  tags.filter((tag) => tag.length >= 3 && tag.length <= 18 && !/\s{2,}/.test(tag)).slice(0, 3).forEach((tag) => add(`#${tag}`));
  const counts = new Map();
  for (const word of said.split(/\s+/)) {
    const key = word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (key.length >= 5 && !SKIP.has(key)) counts.set(key, (counts.get(key) || 0) + 1);
  }
  // Only words said more than once are the clip's real topic.
  [...counts].filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1]).slice(0, 2).forEach(([word]) => add(`#${word}`));
  ['#viral', '#fyp', '#reels', '#shorts'].forEach(add);
  return out.slice(0, 13).join(' ');
}

// Everything written for one reel. `hook` is the title shown on the video (no emoji, since video fonts lack them),
// `title` is the post title, and `caption` is the text to post with it.
// `variant` is the reel's place in the job, so reels of one video get different wording.
export function writeCopy({ words, start, end, reason = '', videoTitle = '', tags = [], language = '', variant = 0, creator = '', handle = '' }) {
  const { line, inside } = bestLine(words, start, end);
  const said = inside.map((w) => w.text).join(' ');
  const mood = moodOf(reason, said);
  const { emoji, screen } = MOODS[mood];
  const roman = /^(hi|ur)/.test(language);
  const lang = roman ? 'roman' : /^ar/.test(language) ? 'ar' : 'en';
  const quote = line ? tidyQuote(line) : '';

  const hook = quote || pick(screen, variant);
  const title = quote ? `${quote} ${emoji}` : `${capitalize(pick(screen, variant).toLowerCase())} ${emoji}`.replace(/\.\.\. /, '... ');

  const support = toSentences(inside)
    .map((sentence) => sentence.text)
    .find((text) => text !== line && text.split(' ').length >= 5);
  // Where the clip comes from, in a few words: "From Kai Cenat's stream: BEATING GTA 6 FINALE".
  const from = creator && videoTitle
    ? (lang === 'roman' ? `${creator} ki video se: ${shortTitle(videoTitle)}` : `From ${creator}: ${shortTitle(videoTitle)}`)
    : '';
  // Credit to the creator, so the clip is fair to share.
  const at = handle && /^@?[\w.-]{3,40}$/.test(handle) ? ` (${handle.startsWith('@') ? handle : `@${handle}`})` : '';
  const credit = creator ? `🎥 Credit: ${creator}${at} on YouTube` : '';
  const lines = [
    support ? tidyQuote(support, 18) : '',
    from,
    pick(ASK[lang][mood], variant + 1),
    FOLLOW[lang],
    credit,
    hashtags({ said, videoTitle, tags, creator }),
  ].filter(Boolean);
  return { hook, title, caption: lines.join('\n\n'), mood };
}

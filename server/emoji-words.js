// Words that make an emoji pop up when they are said. English and Roman Urdu / Hindi.
// Shared by the server (Auto style) and the editor.
export const GROUPS = [
  ['🔥', 'fire lit hot burning flames aag garam'],
  ['😂', 'lol lmao haha hahaha funny joke hilarious hasi mazak'],
  ['💀', 'dead died dying skull rip mar mara'],
  ['😱', 'shocked shock scary omg oh my god'],
  ['😭', 'cry crying sad tears rona ro'],
  ['❤️', 'love heart pyar ishq mohabbat dil'],
  ['💔', 'heartbreak breakup broken'],
  ['💰', 'money cash rich paisa paise paisay dollars rupees bucks'],
  ['🤑', 'millionaire billionaire'],
  ['🏆', 'win won winner champion trophy jeet jeeta'],
  ['👑', 'king queen goat boss baadshah'],
  ['🎉', 'party celebrate birthday congrats mubarak'],
  ['🎮', 'game gaming gamer controller'],
  ['🔫', 'gun shoot shot sniper'],
  ['💥', 'boom explosion blast bomb'],
  ['⚡', 'fast speed quick lightning tez jaldi'],
  ['🚗', 'car cars drive driving gaari gadi'],
  ['🏎️', 'race racing ferrari lamborghini'],
  ['✈️', 'plane flight airport travel'],
  ['🏠', 'home house ghar'],
  ['🍕', 'pizza'],
  ['🍔', 'burger food khana hungry bhook'],
  ['☕', 'coffee tea chai'],
  ['🍗', 'chicken biryani'],
  ['💪', 'strong gym workout power muscle taqat'],
  ['🧠', 'brain smart genius idea dimagh'],
  ['🤯', 'mindblowing insane crazy unbelievable pagal'],
  ['😡', 'angry mad rage gussa'],
  ['😴', 'sleep tired sleepy neend'],
  ['👀', 'dekho'],
  ['🤫', 'secret'],
  ['🙏', 'thanks shukriya pray dua'],
      ['❌', 'wrong'],
  ['✅', 'correct'],
  ['⏰', 'late clock'],
  ['📱', 'phone mobile iphone'],
  ['💻', 'computer laptop pc'],
  ['📸', 'photo picture camera selfie'],
  ['🎵', 'music song songs gaana'],
  ['⚽', 'football soccer goal'],
  ['🏏', 'cricket'],
  ['🏀', 'basketball'],
  ['🐐', 'legend legendary'],
  ['🐶', 'dog dogs kutta'],
  ['🐱', 'cat cats billi'],
  ['🦁', 'lion sher'],
  ['🌙', 'night raat chand'],
  ['☀️', 'sun sunny morning subah'],
  ['🌧️', 'rain baarish'],
  ['❄️', 'cold snow winter thand'],
  ['💯', 'hundred percent facts'],
  ['🚀', 'rocket launch moon'],
  ['🎁', 'gift present tohfa'],
  ['👻', 'ghost bhoot'],
  ['🤡', 'clown joker'],
  ['😎', 'cool swag'],
  ['🤔', 'hmm'],
  ['🥶', 'freezing frozen'],
  ['🤮', 'disgusting gross'],
  ['💩', 'trash garbage poop'],
  ['🎂', 'cake'],
  ['🍦', 'icecream'],
  ['📚', 'study school exam books padhai'],
  ['💼', 'job office'],
  ['🛒', 'shopping buy'],
  ['💍', 'marriage wedding shaadi ring'],
  ['👶', 'baby bacha'],
  ['🚨', 'alert police emergency warning'],
  ['🏥', 'hospital doctor'],
  ['💊', 'medicine'],
  ['🌍', 'world earth duniya'],
  ['🇵🇰', 'pakistan'],
  ['🇮🇳', 'india'],
  ['🇺🇸', 'america usa'],
];

export const POP_WORDS = new Map();
// Short and everyday words inside phrases ("oh my god") never bring up an emoji on their own.
const COMMON = new Set(['my', 'oh', 'god', 'the', 'and', 'you', 'are', 'is', 'so', 'it', 'no', 'go', 'up', 'in', 'on', 'ho', 'ro', 'ko', 'mar', 'mara', 'real', 'old']);
for (const [emoji, words] of GROUPS) {
  for (const word of words.split(' ')) if (word.length >= 3 && !COMMON.has(word)) POP_WORDS.set(word, emoji);
}

// The plain form of a spoken word, so "Fire!" and "fires" both match "fire".
export function plainWord(text) {
  return String(text).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
}

export function emojiFor(text, own = new Map()) {
  const word = plainWord(text);
  if (!word) return null;
  for (const form of [word, word.replace(/(es|s)$/, ''), word.replace(/(ing|ed)$/, '')]) {
    if (own.has(form)) return { own: own.get(form), word: form };
    if (POP_WORDS.has(form)) return { emoji: POP_WORDS.get(form), word: form };
  }
  return null;
}

// Draws an emoji to a see-through PNG, so it can be used like any picture.

// The emoji's code points, used as its picture's name: 🔥 -> emoji-1f525.
export const emojiId = (emoji) => `emoji-${[...emoji].map((c) => c.codePointAt(0).toString(16)).join('-')}`;

// Every emoji in the list, once.
export const ALL_EMOJI = [...new Set(GROUPS.map(([emoji]) => emoji))];

// Where pop-ups go in a reel: an emoji right when its word is said, at most one every 1.5 s, up to 12.
export function popupTimes(words, length, own = new Map()) {
  const found = [];
  let last = -9;
  for (const word of words || []) {
    if (found.length >= 12) break;
    if (word.start < 0 || word.start > length - 0.3 || word.start - last < 1.5) continue;
    const match = emojiFor(word.text, own);
    if (!match) continue;
    found.push({ at: word.start, match });
    last = word.start;
  }
  return found;
}

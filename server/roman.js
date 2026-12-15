// Writes Hindi (Devanagari) and Urdu (Arabic script) words in Roman Urdu, keeping their timings.
import { HINGLISH, URDU_SPELLING } from './roman-words.js';
import { EXTRA_SPELLING } from './roman-extra.js';
const COMMON_BASE = {
  है: 'hai', हैं: 'hain', नहीं: 'nahi', में: 'mein', मैं: 'main', यह: 'yeh', ये: 'ye', वह: 'woh', वो: 'wo',
  हम: 'hum', कुछ: 'kuch', अच्छा: 'acha', अच्छी: 'achi', अच्छे: 'ache', पहले: 'pehle', ज्यादा: 'zyada',
  ज़्यादा: 'zyada', बच्चे: 'bache', बच्चा: 'bacha', लोग: 'log', एक: 'aik', हां: 'haan', हाँ: 'haan',
  क्यों: 'kyun', कैसे: 'kaise', ऐसा: 'aisa', ऐसे: 'aise', उसके: 'uske', इसके: 'iske', सच: 'sach',
  ठीक: 'theek', बहुत: 'bohat', कहा: 'kaha', जैसे: 'jaise', तुम्हें: 'tumhein', उन्हें: 'unhein', हमें: 'humein',
  है: 'hai', और: 'aur', भी: 'bhi', तो: 'to', जो: 'jo', कि: 'ke', की: 'ki', का: 'ka', के: 'ke', को: 'ko',
  'ہے': 'hai', 'ہیں': 'hain', 'نہیں': 'nahi', 'میں': 'mein', 'یہ': 'yeh', 'وہ': 'woh', 'ہم': 'hum', 'آپ': 'aap',
  'تم': 'tum', 'کیا': 'kya', 'کیوں': 'kyun', 'کیسے': 'kaise', 'اور': 'aur', 'بھی': 'bhi', 'تو': 'to', 'جو': 'jo',
  'کہ': 'ke', 'کی': 'ki', 'کا': 'ka', 'کے': 'ke', 'کو': 'ko', 'سے': 'se', 'پر': 'par', 'نے': 'ne', 'ہو': 'ho',
  'ہوں': 'hoon', 'تھا': 'tha', 'تھی': 'thi', 'تھے': 'thay', 'گا': 'ga', 'گی': 'gi', 'گے': 'ge', 'اب': 'ab',
  'سب': 'sab', 'کچھ': 'kuch', 'ایک': 'aik', 'لیکن': 'lekin', 'اگر': 'agar', 'بہت': 'bohat', 'اچھا': 'acha',
  'مجھے': 'mujhe', 'میرا': 'mera', 'میری': 'meri', 'میرے': 'mere', 'آپکا': 'aapka', 'ہمارا': 'hamara',
  'لوگ': 'log', 'کر': 'kar', 'کرنا': 'karna', 'کرتے': 'karte', 'رہا': 'raha', 'رہی': 'rahi', 'رہے': 'rahe',
  'ہاں': 'haan', 'پھر': 'phir', 'یہاں': 'yahan', 'وہاں': 'wahan', 'کب': 'kab', 'کہاں': 'kahan', 'بات': 'baat',
  'اللہ': 'Allah', 'پاکستان': 'Pakistan', 'زندگی': 'zindagi', 'پیسے': 'paise', 'دن': 'din', 'وقت': 'waqt',
};

const COMMON = { ...COMMON_BASE, ...EXTRA_SPELLING, ...URDU_SPELLING };

const CONSONANTS = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd',
  ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y',
  र: 'r', ल: 'l', ळ: 'l', व: 'w', श: 'sh', ष: 'sh', स: 's', ह: 'h',
};
const NUKTA = { क: 'q', ख: 'kh', ग: 'gh', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f' };
const VOWELS = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e',
};
const MATRAS = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ॉ': 'o', 'ॅ': 'e',
};
const VIRAMA = '्';
const NUKTA_SIGN = '़';
const NASALS = new Set(['ं', 'ँ']);

function parseDevanagari(word) {
  const parts = [];
  const chars = [...word];
  for (let i = 0; i < chars.length; i += 1) {
    const char = chars[i];
    const last = parts.at(-1);
    if (CONSONANTS[char]) {
      const dotted = chars[i + 1] === NUKTA_SIGN;
      parts.push({ sound: dotted ? NUKTA[char] || CONSONANTS[char] : CONSONANTS[char], vowel: 'a', inherent: true, after: '' });
      if (dotted) i += 1;
    } else if (VOWELS[char]) parts.push({ sound: '', vowel: VOWELS[char], inherent: false, after: '' });
    else if (MATRAS[char] && last) Object.assign(last, { vowel: MATRAS[char], inherent: false });
    else if (char === VIRAMA && last) Object.assign(last, { vowel: '', inherent: false });
    else if (NASALS.has(char) && last) last.after += 'n';
    else if (char === 'ः' && last) last.after += 'h';
    else if (char === '।' || char === '॥') parts.push({ sound: '.', vowel: '', inherent: false, after: '' });
    else if (char >= '०' && char <= '९') {
      parts.push({ sound: String(char.charCodeAt(0) - 0x966), vowel: '', inherent: false, after: '' });
    } else parts.push({ sound: char, vowel: '', inherent: false, after: '' });
  }
  return parts;
}

function devanagariToRoman(word) {
  const parts = parseDevanagari(word);
  const letters = parts.filter((part) => /^[a-z]/.test(part.sound) || part.vowel);
  // Hindi drops the written "a" at the end of a word and between a vowel and a following vowel-bearing letter.
  const lastLetter = letters.at(-1);
  if (letters.length > 1 && lastLetter?.inherent && !lastLetter.after) lastLetter.vowel = '';
  for (let i = letters.length - 2; i > 0; i -= 1) {
    const part = letters[i];
    if (part.inherent && !part.after && !letters[i - 1].after && letters[i - 1].vowel && letters[i + 1].vowel && letters[i + 1].sound) {
      part.vowel = '';
    }
  }
  let text = parts
    .map((part, i) => {
      const next = parts[i + 1]?.sound || '';
      const nasal = part.after.replace(/^n/, /^(p|b|m)/.test(next) ? 'm' : 'n');
      return part.sound + part.vowel + nasal;
    })
    .join('');
  text = text.replace(/chchh/g, 'cch').replace(/chh/g, 'ch');
  // A "ph" closing a syllable is an f in Urdu words (sirf, taraf).
  text = text.replace(/ph(?=$|[^aeiouy])/g, 'f');
  // Roman Urdu writes a long a as "aa" only at the start of a word or in one-syllable words (aap, baat, kaam).
  if ((text.match(/[aeiou]+/g) || []).length > 1) text = text.replace(/(?!^)aa/g, 'a');
  // Roman Urdu usually ends words with a single a or i.
  return text
    .replace(/a{2,}(?=[^a-z]*$)/, 'a')
    .replace(/ee(?=[^a-z]*$)/, 'i')
    .replace(/([ia])e(?=[^a-z]*$)/, '$1ye')
    .replace(/^allah?a?h?$/, 'Allah');
}

const ARABIC = {
  ا: 'a', آ: 'aa', أ: 'a', ب: 'b', پ: 'p', ت: 't', ٹ: 't', ث: 's', ج: 'j', چ: 'ch', ح: 'h', خ: 'kh', د: 'd', ڈ: 'd',
  ذ: 'z', ر: 'r', ڑ: 'r', ز: 'z', ژ: 'zh', س: 's', ش: 'sh', ص: 's', ض: 'z', ط: 't', ظ: 'z', ع: 'a', غ: 'gh', ف: 'f',
  ق: 'q', ک: 'k', ك: 'k', گ: 'g', ل: 'l', م: 'm', ن: 'n', ں: 'n', ہ: 'h', ه: 'h', ھ: 'h', ء: '', ئ: 'i', ؤ: 'o',
  '،': ',', '۔': '.', '؟': '?', '؛': ';',
};
const MARKS = /[ً-ٰٟ]/g;
const isVowelText = (text) => /[aeiou]$/.test(text);

function arabicToRoman(word) {
  const chars = [...word.replace(MARKS, '')];
  let text = '';
  chars.forEach((char, i) => {
    const first = i === 0;
    const last = i === chars.length - 1;
    let sound;
    if (char === 'و') sound = first ? 'w' : 'o';
    else if (char === 'ی' || char === 'ي') sound = first ? 'y' : last ? 'i' : 'ai';
    else if (char === 'ے') sound = 'e';
    else if ((char === 'ہ' || char === 'ه') && last && i > 0) sound = 'a';
    else sound = ARABIC[char] ?? char;
    // Short vowels are not written in Urdu, so a soft "a" keeps consonant runs readable.
    if (i === 1 && /^[a-z]+$/.test(text) && !isVowelText(text) && /^[bcdfghjklmnpqrstvwxyz]/.test(sound) && char !== 'ھ') {
      text += 'a';
    }
    text += sound;
  });
  return text;
}

const PUNCTUATION = /^([^\p{L}\p{M}\p{N}]*)(.*?)([^\p{L}\p{M}\p{N}]*)$/su;
const cleanMarks = (text) => text.replace(/[।॥۔]/g, '.').replace(/،/g, ',').replace(/؟/g, '?');

// YouTube sometimes joins two words in one timed piece, so each is converted on its own.
export const romanizeWord = (input) =>
  input.split(/([\s-]+)/).map((piece, i) => (i % 2 ? piece : romanizeSingle(piece))).join('');

function romanizeSingle(input) {
  const word = input.normalize('NFC');
  const isHindi = /[ऀ-ॿ]/.test(word);
  const isUrdu = /[؀-ۿ]/.test(word);
  if (!isHindi && !isUrdu) return input;
  const [, before, core, after] = word.match(PUNCTUATION);
  const roman = COMMON[core] ?? URDU_SPELLING[core] ?? HINGLISH[core] ?? (isHindi ? devanagariToRoman(core) : arabicToRoman(core));
  return cleanMarks(before) + roman + cleanMarks(after);
}

export const romanizeWords = (words) => words.map((word) => ({ ...word, text: romanizeWord(word.text) }));

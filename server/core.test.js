import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAss, chunkWords, parseCaptionOptions } from './captions.js';
import { decorate, gameFocus, keepSpeech, buildCameraPath, buildSplitFilter, splitCrops, buildStackFilter, buildZoomPath, cropGeometry, findFacecam } from './camera.js';
import { chooseSpeaker, findVoicedSteps } from './faces.js';
import { isFontName, readFontName } from './fonts.js';
import { findHighlights, LENGTHS, writeHook, writePostCaption } from './highlights.js';
import { chooseLiveFormats, findEarliest, nextLimit, parsePlaylist, pickRecent, pieceAddress, sampleStep, sequencesFor, spreadHeat } from './live.js';
import { blendHeat, heatFromLevels, strongestPart } from './excitement.js';
import { romanizeWord, romanizeWords } from './roman.js';
import { parseWhisperJson } from './transcribe.js';
import { autoCamera, buildAudioFilter, keyframeCamera, selectClipWindows, trimTimes } from './pipeline.js';
import { checkEdits, EditError } from './edits.js';
import { timeWords } from './voice.js';
import { findPlay } from './play.js';
import { tidyQuote, writeCopy } from './copy.js';
import { chatHeat, commentHeat, findTimestamps, parseChatReplay } from './social.js';
import { parseJson3, parseYouTubeUrl, parseVideoUrl, pickCaptionTrack } from './youtube.js';

const speech = (count, gap = 0.4) =>
  Array.from({ length: count }, (_, i) => ({
    text: i % 12 === 11 ? 'done.' : i % 12 === 0 ? 'Why' : 'word',
    start: i * gap,
    end: i * gap + gap - 0.05,
  }));

test('accepts YouTube links and rebuilds them', () => {
  for (const link of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=abc',
    'https://youtu.be/dQw4w9WgXcQ?t=4',
    'https://m.youtube.com/shorts/dQw4w9WgXcQ',
  ]) {
    assert.equal(parseYouTubeUrl(link).url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  }
});

test('rejects other hosts and malformed ids', () => {
  for (const link of [
    'https://evil.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
    'http://169.254.169.254/latest',
    'https://www.youtube.com/watch?v=--exec=calc',
    'file:///etc/passwd',
    'nonsense',
  ]) {
    assert.equal(parseYouTubeUrl(link), null, link);
  }
});

test('accepts public Facebook Reel URLs while rejecting unrelated and deceptive hosts', () => {
  for (const link of [
    'https://www.facebook.com/reel/123456789012345',
    'https://m.facebook.com/reels/video/123456789012345',
    'https://www.facebook.com/watch/?v=123456789012345',
    'https://fb.watch/abcDEF123/',
  ]) assert.equal(parseVideoUrl(link)?.platform, 'facebook', link);
  for (const link of ['https://facebook.com.evil.com/reel/123', 'https://evil.com/reel/123', 'https://facebook.com/profile.php?id=12', 'file:///reel/123']) {
    assert.equal(parseVideoUrl(link), null, link);
  }
  assert.equal(parseVideoUrl('https://youtu.be/dQw4w9WgXcQ').platform, 'youtube');
});

test('highlights respect count, length and do not overlap', () => {
  const words = speech(900);
  const clips = findHighlights({ words, duration: 360, count: 3, length: LENGTHS.short, heatmap: [] });
  assert.equal(clips.length, 3);
  for (const clip of clips) assert.ok(clip.end - clip.start <= LENGTHS.short.max + 1);
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  sorted.slice(1).forEach((clip, i) => assert.ok(clip.start > sorted[i].end));
});

test('videos without speech still produce clips', () => {
  const clips = findHighlights({ words: [], duration: 120, count: 2, length: LENGTHS.short });
  assert.equal(clips.length, 2);
});

test('uploaded videos get returned clip windows when speech is unavailable', () => {
  const clips = selectClipWindows({ words: [], duration: 150, count: 'auto', length: LENGTHS.medium, heatmap: [] });
  assert.equal(clips.length, 2);
  assert.ok(clips.every((clip) => clip.end > clip.start));
});

test('a three minute whole video stays one complete clip without a transcript', () => {
  const clips = findHighlights({ words: [], duration: 180, count: 1, length: { min: 60, target: 150, max: 180, whole: true } });
  assert.equal(clips.length, 1);
  assert.equal(clips[0].start, 15);
  assert.equal(clips[0].end, 165);
});

test('captions stay short and escape override characters', () => {
  const words = [
    { text: 'a{\\pos(1,1)}b', start: 0, end: 0.3 },
    { text: 'second', start: 0.3, end: 0.6 },
    { text: 'third', start: 0.6, end: 0.9 },
    { text: 'fourth', start: 0.9, end: 1.2 },
  ];
  assert.ok(chunkWords(words).every((chunk) => chunk.length <= 3));
  assert.ok(!buildAss(words).includes('\\pos'));
});

test('only one caption is on screen at a time', () => {
  const words = [
    { text: 'one', start: 0, end: 0.5 },
    { text: 'two.', start: 0.5, end: 1 },
    { text: 'three', start: 1.05, end: 1.5 },
  ];
  const seconds = (s) => s.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  const events = buildAss(words).split('\n').filter((l) => l.startsWith('Dialogue')).map((l) => l.split(','));
  events.slice(1).forEach((event, i) => assert.ok(seconds(event[1]) >= seconds(events[i][2])));
});

test('caption colours and placement reach the subtitle file', () => {
  const words = [{ text: 'hello', start: 0, end: 0.5 }, { text: 'there', start: 0.5, end: 1 }];
  const options = parseCaptionOptions({
    textColor: '#102030', highlightColor: '#a0b0c0', captionPosition: 20, captionAlign: 'left', captionSize: 'medium',
  });
  const ass = buildAss(words, options);
  assert.ok(ass.includes('\\c&H302010&'));
  assert.ok(ass.includes('\\c&HC0B0A0&'));
  assert.match(ass, /,1,7,3,7,70,70,324,1$/m);
  const bottom = buildAss(words, parseCaptionOptions({ captionPosition: 80, captionAlign: 'right', captionSize: 'medium' }));
  assert.match(bottom, /,1,7,3,3,70,70,324,1$/m);
});

test('caption options reject unsafe values', () => {
  for (const bad of [
    { textColor: '#fff}{\\pos(1,1)' },
    { highlightColor: ['#ffffff'] },
    { captionPosition: 2 },
    { captionPosition: 50.5 },
    { captionAlign: 'constructor' },
    { captionStyle: 'toString' },
  ]) {
    assert.equal(parseCaptionOptions(bad), null, JSON.stringify(bad));
  }
});

test('Hindi and Urdu captions become Roman Urdu', () => {
  const expected = {
    'नहीं': 'nahi', 'क्या': 'kya', 'करना': 'karna', 'समझना': 'samajhna', 'आप': 'aap', 'मुझे': 'mujhe',
    'ज़िंदगी': 'zindagi', 'बात।': 'baat.', 'हूँ': 'hoon', 'गया': 'gaya', 'کیا': 'kya', 'نہیں،': 'nahi,',
    'زندگی': 'zindagi', hello: 'hello',
  };
  for (const [word, roman] of Object.entries(expected)) assert.equal(romanizeWord(word), roman, word);
  assert.ok(!/[\u0900-\u097F\u0600-\u06FF]/.test(romanizeWord('پاکستانی')));
  assert.deepEqual(romanizeWords([{ text: 'है', start: 1, end: 2 }]), [{ text: 'hai', start: 1, end: 2 }]);
});

test('the camera follows the face that moves its mouth while voice is heard', () => {
  const steps = Array.from({ length: 24 }, (_, i) => ({
    t: i / 2,
    voiced: true,
    faces: [
      { track: 0, x: 0.25, y: 0.4, area: 0.05, motion: i < 12 ? 4 : 0.2 },
      { track: 1, x: 0.75, y: 0.4, area: 0.03, motion: i < 12 ? 0.2 : 4 },
    ],
  }));
  const path = chooseSpeaker(steps);
  assert.equal(path[3].x, 0.25);
  assert.equal(path[20].x, 0.75);
  assert.ok(path.slice(1).filter((p, i) => p.x !== path[i].x).length === 1);
});

test('mouth movement during silence does not move the camera', () => {
  const steps = Array.from({ length: 20 }, (_, i) => ({
    t: i / 2,
    voiced: false,
    faces: [
      { track: 0, x: 0.25, y: 0.4, area: 0.05, motion: 0 },
      { track: 1, x: 0.75, y: 0.4, area: 0.03, motion: 5 },
    ],
  }));
  assert.ok(chooseSpeaker(steps).every((p) => p.x === 0.25));
  const voiced = findVoicedSteps(Int16Array.from([0, 0, 900, 900, 1000, 1000, 0, 0]), 4, 2);
  assert.deepEqual(voiced, [false, true, true, false]);
});

test('font names are checked and read from font files', () => {
  assert.ok(isFontName('Bebas Neue'));
  for (const bad of ['../evil', 'a&family=b', '', 'x'.repeat(61), ['Anton']]) assert.ok(!isFontName(bad));
  const text = Buffer.from('Anton', 'utf16le').swap16();
  const font = Buffer.alloc(12 + 16 + 18 + text.length);
  font.writeUInt16BE(1, 4);
  font.write('name', 12, 'latin1');
  font.writeUInt32BE(28, 20);
  font.writeUInt16BE(1, 30);
  font.writeUInt16BE(18, 32);
  font.writeUInt16BE(3, 34);
  font.writeUInt16BE(4, 40);
  font.writeUInt16BE(text.length, 42);
  text.copy(font, 46);
  assert.equal(readFontName(font), 'Anton');
  assert.match(buildAss([], parseCaptionOptions({ captionFont: 'Anton' }), 'Anton'), /Style: Caption,Anton,116,/);
});

test('reels get a title, big words and top and bottom captions', () => {
  const words = ['Why', 'nobody', 'understands', 'money.', 'Then', 'we', 'started', 'again.'].map((text, i) => ({
    text, start: i * 0.4, end: i * 0.4 + 0.35,
  }));
  const hook = writeHook(words, 0, 3.2);
  assert.equal(hook, 'Why nobody understands money');
  const post = writePostCaption(words, 0, 3.2, hook);
  assert.ok(!post.includes(hook));
  assert.match(post, /#reels #shorts$/);
  const ass = buildAss(words, parseCaptionOptions({ captionLayout: 'split', captionSize: 'huge' }), 'Anton', { title: hook, duration: 3.2 });
  assert.match(ass, /Style: CaptionTop,Anton,140,/);
  assert.match(ass, /Dialogue: 1,0:00:00\.00,0:00:03\.20,Title,,0,0,0,,WHY NOBODY/);
  assert.ok(ass.includes('\\fs189'));
  assert.ok(ass.includes(',CaptionTop,,'));
  assert.equal(parseCaptionOptions({ captionSize: 'giant' }), null);
  assert.equal(parseCaptionOptions({ reelTitle: 'yes' }), null);
});

test('clips start on natural breaks when the text has no punctuation', () => {
  const words = Array.from({ length: 300 }, (_, i) => {
    const start = i * 0.4 + Math.floor(i / 40) * 1;
    return { text: 'word', start, end: start + 0.35 };
  });
  const [clip] = findHighlights({ words, duration: 150, count: 1, length: LENGTHS.short });
  const first = words.findIndex((w) => w.start >= clip.start);
  assert.equal(first % 40, 0);
});

test('camera ignores small drift and cuts on big jumps', () => {
  const samples = Array.from({ length: 20 }, (_, i) => ({
    t: i / 2,
    x: i < 10 ? 0.3 + (i % 2) * 0.01 : 0.75,
    y: 0.4,
  }));
  const path = buildCameraPath(samples);
  assert.equal(path.moves.length, 1);
  assert.ok(path.moves[0].dur < 0.1);
});

test('camera cuts exactly with the video and with speaker changes', () => {
  const samples = Array.from({ length: 24 }, (_, i) => {
    const t = i / 2;
    if (t < 4) return { t, x: 0.3, y: 0.4, track: 0, shot: 0 };
    if (t < 8) return { t, x: 0.34, y: 0.6, track: 1, shot: 1 };
    return { t, x: 0.7, y: 0.6, track: 2, shot: 1 };
  });
  const path = buildCameraPath(samples, { cuts: [3.77] });
  assert.equal(path.moves.length, 2);
  assert.ok(Math.abs(path.moves[0].at - (3.77 - 0.034)) < 0.001);
  assert.ok(path.moves.every((move) => move.dur < 0.1));
  assert.equal(path.focusMoves.length, 1);
});

test('a new shot picks its speaker straight away', () => {
  const face = (track, motion) => ({ track, x: track % 2 ? 0.75 : 0.25, y: 0.4, area: 0.04, motion });
  const steps = Array.from({ length: 12 }, (_, i) => ({
    t: i / 2,
    shot: i < 6 ? 0 : 1,
    voiced: true,
    faces: i < 6 ? [face(0, 4)] : [face(2, 0), face(3, 4)],
  }));
  const path = chooseSpeaker(steps);
  assert.equal(path[5].x, 0.25);
  assert.equal(path[6].x, 0.75);
});

test('zoom can be turned off or kept subtle', () => {
  const words = Array.from({ length: 60 }, (_, i) => ({ text: 'important', start: i / 2, end: i / 2 + 0.4 }));
  assert.deepEqual(buildZoomPath(words, 30, { level: 'off' }), { base: 1, moves: [] });
  const biggest = (level) => Math.max(...buildZoomPath(words, 30, { level }).moves.map((move) => move.delta));
  assert.ok(biggest('subtle') < biggest('punchy'));
  const withCut = buildZoomPath(words, 30, { cuts: [3.5] }).moves;
  assert.ok(withCut.some((move) => move.delta < 0 && move.dur < 0.1));
});

test('live recording keeps video and audio pieces matched', () => {
  const list = (first, count) =>
    `#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:${first}\n${Array.from({ length: count }, (_, i) => `#EXTINF:2.0,\nseg/${first + i}.ts`).join('\n')}\n`;
  const toMap = (text) => new Map(parsePlaylist(text, 'https://example.com/a/list.m3u8').map((s) => [s.sequence, s]));
  const video = toMap(list(100, 10));
  const audio = toMap(list(102, 10));
  assert.equal(video.get(100).url, 'https://example.com/a/seg/100.ts');
  const recent = pickRecent(video, audio, 6);
  assert.deepEqual(recent.sequences, [107, 108, 109]);
  assert.equal(recent.total, 6);
  assert.equal(pickRecent(video, audio, 600).sequences[0], 102);
  const picked = chooseLiveFormats([
    { format_id: '232', protocol: 'm3u8_native', vcodec: 'avc1', acodec: 'none', width: 1280, height: 720 },
    { format_id: '231', protocol: 'm3u8_native', vcodec: 'avc1', acodec: 'none', width: 854, height: 480 },
    { format_id: '233', protocol: 'm3u8_native', vcodec: 'none', acodec: 'mp4a' },
    { format_id: '234', protocol: 'm3u8_native', vcodec: 'none', acodec: 'mp4a' },
  ]);
  assert.equal(picked.video.format_id, '232');
  assert.equal(picked.audio.format_id, '234');
  const muxed = chooseLiveFormats([
    { format_id: '91', protocol: 'm3u8_native', vcodec: 'avc1', acodec: 'mp4a', width: 256, height: 144, tbr: 290 },
    { format_id: '96', protocol: 'm3u8_native', vcodec: 'avc1', acodec: 'mp4a', width: 1920, height: 1080, tbr: 4500 },
  ]);
  assert.equal(muxed.video.format_id, '96');
  assert.equal(muxed.scout.format_id, '91');
  const blank = chooseLiveFormats([
    { format_id: '233', protocol: 'm3u8_native', vcodec: 'none' },
    { format_id: '232', protocol: 'm3u8_native', vcodec: 'avc1', acodec: 'none', width: 1280, height: 720, tbr: 2448 },
  ]);
  assert.equal(blank.audio.format_id, '233');
  assert.equal(blank.scout.format_id, '233');
});

test('a live moment is saved from the pieces that cover it', () => {
  const sequences = [10, 11, 12, 13, 14];
  const durations = new Map(sequences.map((key) => [key, 5]));
  assert.deepEqual(sequencesFor(sequences, durations, 7, 16), { sequences: [11, 12, 13], offset: 5 });
  assert.deepEqual(sequencesFor(sequences, durations, 0, 3), { sequences: [10], offset: 0 });
});

test('the sound points to the lively part of a stream', () => {
  // Quiet talk for two minutes, with a loud burst of cheering in the middle.
  const levels = Array.from({ length: 120 }, (_, i) => (i >= 60 && i < 75 ? 9000 : 1500 + (i % 7) * 40));
  const heat = heatFromLevels(levels);
  const hottest = heat.reduce((best, point) => (point.value > best.value ? point : best));
  assert.ok(hottest.start_time >= 60 && hottest.start_time < 75);
  assert.ok(heat.every((point) => point.value >= 0 && point.value <= 1));
  const [clip] = findHighlights({ words: [], duration: 120, count: 1, length: LENGTHS.short, heatmap: heat });
  assert.ok(clip.start <= 65 && clip.end >= 70, `clip ${clip.start}-${clip.end} should cover the cheering`);
});

test('a small steady facecam gets the game stream layout', () => {
  const at = (x, y, w) => Array.from({ length: 20 }, (_, i) => ({ t: i / 2, x, y, w, h: w * 1.6 }));
  const cam = findFacecam(at(0.88, 0.8, 0.06), 1920, 1080);
  assert.ok(cam && cam.x + cam.w <= 1920 && cam.y + cam.h <= 1080);
  assert.ok(Math.abs(cam.x + cam.w / 2 - 0.88 * 1920) <= 2, 'the face is in the middle of the crop');
  const corner = findFacecam(at(0.07, 0.75, 0.05), 1920, 1080);
  assert.ok(corner.x >= 0 && Math.abs(corner.x + corner.w / 2 - 0.07 * 1920) <= 2, 'a cam in the corner stays centred on the face');
  assert.ok([cam.w, cam.h, cam.x, cam.y].every((n) => n % 2 === 0));
  assert.equal(findFacecam(at(0.5, 0.4, 0.3), 1920, 1080), null, 'a big face is a normal camera stream');
  assert.equal(findFacecam(at(null, null, null), 1920, 1080), null);
  assert.match(buildStackFilter({ width: 1920, height: 1080, facecam: cam, hasCaptions: true }), /vstack=2.*ass=/);
});

test('tiny faces in sports footage keep the camera in the middle', () => {
  const players = Array.from({ length: 20 }, (_, i) => ({ t: i / 2, x: i % 2 ? 0.15 : 0.85, y: 0.5, w: 0.02, h: 0.03, track: i % 2, shot: 0 }));
  const camera = autoCamera(players, []);
  assert.equal(camera.startX, 0.5);
  assert.deepEqual(camera.moves, []);
  const speaker = Array.from({ length: 20 }, (_, i) => ({ t: i / 2, x: 0.3, y: 0.4, w: 0.12, h: 0.2, track: 0, shot: 0 }));
  assert.equal(autoCamera(speaker, []).startX, 0.3);
});

test('on a pitch the camera goes where the players are', () => {
  const w = 320;
  const h = 240;
  const pitch = (blobs) => {
    const frame = new Uint8Array(w * h * 3);
    for (let p = 0; p < w * h; p += 1) frame.set(p < w * 30 ? [30, 30, 40] : [40, 140, 50], p * 3);
    for (const [bx, by] of blobs) {
      for (let y = by; y < by + 14; y += 1) for (let x = bx; x < bx + 6; x += 1) frame.set([200, 30, 30], (y * w + x) * 3);
    }
    return frame;
  };
  // Players crowd the goal on the right; one stands alone on the left.
  const near = findPlay(pitch([[250, 120], [262, 140], [275, 110], [285, 150], [270, 170], [30, 120]]), w, h);
  assert.ok(near.x > 0.7, `play at ${near.x} should be on the right`);
  const empty = new Uint8Array(w * h * 3).fill(90);
  assert.equal(findPlay(empty, w, h), null, 'no pitch, no play');
  const wide = Array.from({ length: 20 }, (_, i) => ({ t: i / 2, x: null, y: null, w: null, h: null, track: null, shot: 0, play: 0.8 }));
  assert.ok(Math.abs(autoCamera(wide, []).startX - 0.8) < 0.01);
});

test('the camera glides between chosen points', () => {
  const camera = keyframeCamera([{ t: 4, x: 0.8 }, { t: 0, x: 0.2 }, { t: 6, x: 0.8 }]);
  assert.equal(camera.startX, 0.2);
  assert.deepEqual(camera.moves.map((m) => [m.at, m.dur, Number(m.delta.toFixed(2))]), [[0, 4, 0.6]]);
});

test('replay data and sound excitement are blended', () => {
  const replay = [{ start_time: 0, end_time: 10, value: 0.1 }, { start_time: 10, end_time: 20, value: 0.5 }];
  const sound = [{ start_time: 0, end_time: 10, value: 1 }, { start_time: 10, end_time: 20, value: 0 }];
  const blended = blendHeat(replay, sound);
  assert.equal(blended.length, 10);
  assert.ok(Math.abs(blended[0].value - 0.6) < 1e-9, 'replay is scaled to its own peak before blending');
  assert.ok(Math.abs(blended[9].value - 0.5) < 1e-9);
  assert.equal(blendHeat(null, sound), sound);
});

test('a hand-made top and bottom split stays inside the frame', () => {
  const crops = splitCrops(1920, 1080, { top: { x: 0.9, y: 0.9, w: 0.3 }, bottom: { x: 0.2, y: 0, w: 1 } });
  for (const box of [crops.top, crops.bottom]) {
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= 1920 && box.y + box.h <= 1080);
    assert.ok([box.x, box.y, box.w, box.h].every((n) => n % 2 === 0));
  }
  assert.ok(Math.abs(crops.top.w / crops.top.h - 1080 / 640) < 0.02, 'top keeps the panel shape');
  assert.ok(Math.abs(crops.bottom.w / crops.bottom.h - 1080 / 1280) < 0.02, 'bottom keeps the panel shape');
  assert.match(buildSplitFilter({ width: 1920, height: 1080, split: { top: { x: 0, y: 0, w: 0.3 }, bottom: { x: 0.3, y: 0, w: 0.4 } }, hasCaptions: false }), /vstack=2/);
});

test('timestamps in comments point to the moment people talk about', () => {
  assert.deepEqual(findTimestamps('lmao 3:45 and 1:02:03, not 99:99 or 12:345'), [225, 3723]);
  const comments = [
    { text: '3:45 I am dead 😂😂', like_count: 900 },
    { text: '3:46 bro what', like_count: 200 },
    { text: 'great video', like_count: 5000 },
    { text: '1:10 nice', like_count: 1 },
  ];
  const heat = commentHeat(comments, 600);
  const hottest = heat.reduce((best, point) => (point.value > best.value ? point : best));
  assert.ok(hottest.start_time >= 224 && hottest.start_time <= 240, `hottest at ${hottest.start_time}`);
  assert.deepEqual(commentHeat([{ text: 'no times here' }], 600), []);
});

test('a burst of laughing in chat marks the moment before it', () => {
  const messages = [];
  for (let t = 0; t < 300; t += 3) messages.push({ t, text: 'hello' });
  for (let i = 0; i < 40; i += 1) messages.push({ t: 152 + (i % 4), text: 'KEKW 😂' });
  const heat = chatHeat(messages, 300);
  const hottest = heat.reduce((best, point) => (point.value > best.value ? point : best));
  assert.ok(hottest.start_time >= 144 && hottest.start_time <= 154, `hottest at ${hottest.start_time}`);
  const line = JSON.stringify({ replayChatItemAction: { videoOffsetTimeMsec: '61500', actions: [{ addChatItemAction: { item: { liveChatTextMessageRenderer: { message: { runs: [{ text: 'LOL ' }, { emoji: { shortcuts: [':joy:'] } }] } } } } }] } });
  assert.deepEqual(parseChatReplay(`${line}\nnot json\n`), [{ t: 61.5, text: 'LOL :joy:' }]);
});

test('a pick is explained by the signal that lifted it', () => {
  const flat = Array.from({ length: 30 }, (_, i) => ({ start_time: i * 2, end_time: i * 2 + 2, value: 0.3 }));
  const comments = flat.map((p) => ({ ...p, value: p.start_time >= 20 && p.start_time < 30 ? 1 : 0 }));
  const heat = blendHeat({ points: flat, name: 'sound' }, { points: comments, name: 'comments', boost: true, weight: 0.6 });
  assert.equal(strongestPart(heat, 18, 32), 'comments');
  assert.ok(heat[11].value > heat[2].value, 'comments lift the moment');
});

test('the text watermark sits where it was dragged, at its opacity', () => {
  const options = parseCaptionOptions({ watermarkText: '@marksm', watermarkX: 50, watermarkY: 92, watermarkOpacity: 0.5 });
  const ass = buildAss([], options, 'Poppins', { duration: 10 });
  assert.match(ass, /Style: Watermark,/);
  assert.ok(ass.includes('{\\an5\\pos(540,1766)\\alpha&H80&}@marksm'), 'watermark at the dragged spot, half see-through');
  assert.equal(parseCaptionOptions({ watermarkOpacity: 0 }), null);
  assert.equal(parseCaptionOptions({ watermarkText: 'x'.repeat(41) }), null);
  assert.doesNotMatch(buildAss([], parseCaptionOptions({}), 'Poppins', { duration: 10 }), /Watermark/);
});

test('titles are trimmed into short, strong lines', () => {
  assert.equal(tidyQuote('aur matlab yeh sach hai ke koi nahi batata ke paisa kaise'), 'Yeh sach hai ke koi nahi batata...');
  assert.equal(tidyQuote('so why did nobody tell me this?'), 'Why did nobody tell me this?');
  assert.ok(!/ (the|and|ka)\.\.\.$/.test(tidyQuote('this is the best thing that happened to the')), 'no weak last word');
});

test('each reel gets a viral title and a caption with a question and hashtags', () => {
  const said = 'why did nobody tell me this before? haha I was dead after that one'.split(' ');
  const words = said.map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.35 }));
  const copy = writeCopy({ words, start: 0, end: 10, reason: 'Big reaction', videoTitle: 'Messi goal vs Egypt #worldcup2026' });
  assert.equal(copy.mood, 'funny');
  assert.ok(copy.title.endsWith('😂'));
  assert.ok(!/[😂😱👀🔥]/u.test(copy.hook), 'no emoji on the video, where fonts lack them');
  assert.match(copy.caption, /👇|📌|💯|👀|Tag /u, 'a line that invites comments or shares');
  assert.match(copy.caption, /#football/);
  assert.match(copy.caption, /#worldcup2026/);
  const silent = writeCopy({ words: [], start: 40, end: 70, reason: 'Big reaction', videoTitle: 'GTA 6 live' });
  assert.ok(silent.hook.length > 3 && silent.title.endsWith('😱'));
  assert.match(silent.caption, /#gaming/);
  const urdu = writeCopy({ words, start: 0, end: 10, language: 'ur' });
  assert.match(urdu.caption, /follow karo/);
});

test('captions follow the spoken language, not a dubbed track', () => {
  const tracks = (keys) => Object.fromEntries(keys.map((key) => [key, []]));
  // A dubbed English video: Arabic's original track comes first in the list.
  const dubbed = {
    language: 'en-US',
    automatic_captions: tracks(['ar-orig', 'de-DE-orig', 'en', 'en-orig', 'es-US-orig', 'fr']),
    formats: [
      { acodec: 'opus', language: 'ar', language_preference: -1 },
      { acodec: 'opus', language: 'en-US', language_preference: 10 },
    ],
  };
  assert.equal(pickCaptionTrack(dubbed), 'en-orig');
  // No language given, but the original audio says Urdu.
  assert.equal(pickCaptionTrack({ automatic_captions: tracks(['ar-orig', 'ur-orig']), formats: [{ acodec: 'mp4a', language: 'ur', language_preference: 10 }] }), 'ur-orig');
  // Nothing tells the language and several originals exist: no guess.
  assert.equal(pickCaptionTrack({ automatic_captions: tracks(['ar-orig', 'en-orig']) }), null);
  assert.equal(pickCaptionTrack({ automatic_captions: tracks(['hi-orig', 'en']) }), 'hi-orig');
});

test('edits to a reel are checked before anything is rendered', () => {
  const clip = { duration: 20, title: 'Old' };
  const edits = checkEdits({
    title: '  New   title ', showCaptions: false, trim: { start: 2, end: 12 }, audio: { volume: 0.4 },
    words: [{ text: 'Hello ', start: 1, end: 1.4 }, { text: '', start: 2, end: 2.2 }],
    voice: { text: 'Hi there', name: 'Microsoft Zira Desktop', at: 1 },
  }, clip);
  assert.equal(edits.title, 'New title');
  assert.equal(edits.showCaptions, false);
  assert.deepEqual(edits.trim, { start: 2, end: 12 });
  assert.deepEqual(edits.words, [{ text: 'Hello', start: 1, end: 1.4 }]);
  assert.equal(edits.voice.asCaptions, true);
  assert.equal(checkEdits({ voice: null }, clip).voice, null);
  assert.throws(() => checkEdits({ trim: { start: 5, end: 5.5 } }, clip), EditError);
  assert.throws(() => checkEdits({ audio: { volume: 9 } }, clip), EditError);
  assert.throws(() => checkEdits({ words: [{ text: 'x', start: 50, end: 51 }] }, clip), EditError);
});

test('trimming moves every time to the new start', () => {
  const words = [{ text: 'a', start: 1, end: 2 }, { text: 'b', start: 5, end: 6 }, { text: 'c', start: 14, end: 15 }];
  assert.deepEqual(trimTimes(words, 4, 8).map((w) => [w.text, w.start, w.end]), [['b', 1, 2]]);
});

test('the reel sound mixes the original and a voice', () => {
  assert.deepEqual(buildAudioFilter({ hasOriginal: false }), []);
  assert.match(buildAudioFilter({ hasOriginal: true, volume: 0 })[0], /volume=0,/);
  const mixed = buildAudioFilter({ hasOriginal: true, volume: 0.3, voice: { at: 1.5, volume: 1 } }).join(';');
  assert.match(mixed, /\[0:a\]volume=0.3/);
  assert.match(mixed, /adelay=1500\|1500/);
  assert.match(mixed, /amix=inputs=2/);
  assert.match(buildAudioFilter({ hasOriginal: false, voice: { at: 0 } }).join(';'), /apad\[vo\];\[vo\]aresample/);
  // Music ducks under speech, and pauses are cut from the sound as well as the picture.
  const music = buildAudioFilter({ hasOriginal: true, music: { input: 1, volume: 0.3 }, keep: [[0, 2], [3, 5]] }).join(';');
  assert.match(music, /\[1:a\]aresample=48000,volume=0.3\[mu\]/);
  assert.match(music, /sidechaincompress/);
  assert.match(music, /aselect='between\(t,0.000,2.000\)\+between\(t,3.000,5.000\)'/);
  assert.doesNotMatch(buildAudioFilter({ hasOriginal: true, music: { input: 1, duck: false } }).join(';'), /sidechaincompress/);
});

test('voice word times fit inside the recording', () => {
  const words = timeWords([{ text: 'one', start: 0.1 }, { text: 'two', start: 2 }, { text: 'three', start: 5 }], 4.6);
  assert.ok(words.at(-1).start < 4.6 && words.at(-1).end <= 4.6 + 0.01);
  assert.ok(words.every((w, i) => i === 0 || w.start >= words[i - 1].start));
});

test('frames go over the picture and under the captions', () => {
  const picture = '[0:v]fps=30,format=yuv420p[v]';
  const neon = decorate(picture, { style: 'neon', color: '#39ff88', hasCaptions: true });
  assert.ok(neon.includes('[base]drawbox=') && neon.includes('0x39ff88') && neon.endsWith('[v]'));
  assert.ok(neon.indexOf('drawbox') < neon.indexOf('ass=captions.ass'), 'captions are drawn after the frame');
  assert.ok(decorate(picture, { style: 'box', color: '#ffffff', hasCaptions: false }).includes('overlay=(W-w)/2:(H-h)/2'));
  assert.ok(decorate(picture, { style: 'none', hasCaptions: false }).endsWith('[base]format=yuv420p[v]'));
  assert.match(decorate(picture, { style: 'border', color: 'not a colour', hasCaptions: false }), /0xFF3D8B/);
});

test('long pauses between words are cut, short ones stay', () => {
  const words = [
    { text: 'one', start: 0.2, end: 0.6 },
    { text: 'two', start: 0.8, end: 1.2 },
    { text: 'three', start: 3.2, end: 3.6 },
    { text: 'four', start: 3.7, end: 4.1 },
  ];
  const keep = keepSpeech(words, 8);
  assert.equal(keep.length, 2, 'one long pause, so two kept parts');
  assert.ok(Math.abs(keep[0][1] - 1.32) < 0.01 && Math.abs(keep[1][0] - 3.08) < 0.01, 'a short breath stays on each side');
  assert.ok(Math.abs(keep[1][1] - 4.55) < 0.01, 'the quiet ending is trimmed');
  assert.equal(keepSpeech([{ text: 'a', start: 0, end: 0.4 }], 1), null, 'too few words to judge');
  const bar = decorate('[0:v]null[v]', { style: 'none', hasCaptions: false, progress: { on: true, color: '#ffffff' }, total: 12, keep });
  assert.ok(bar.indexOf("select='between") < bar.indexOf('drawbox'), 'the bar is drawn after the cuts, so it fills the cut reel');
  assert.ok(bar.includes("w='iw*min(1,t/12.000)'"));
});

test('the whole stream starts at the oldest piece YouTube still has', async () => {
  let asked = 0;
  const earliest = await findEarliest(0, 14000, async (sq) => {
    asked += 1;
    return sq >= 9137;
  });
  assert.equal(earliest, 9137);
  assert.ok(asked <= 16, 'found with a handful of checks');
  assert.equal(await findEarliest(0, 500, async () => true), 0, 'a stream kept from the start');
  assert.equal(pieceAddress('https://x/videoplayback/sq/120/lmt/9', 120, 7), 'https://x/videoplayback/sq/7/lmt/9');
});

test('long streams are scanned by sampling, and the heat lands back in the right place', () => {
  assert.equal(sampleStep(20 * 60), 1);
  assert.equal(sampleStep(90 * 60), 2);
  assert.equal(sampleStep(5 * 3600), 3);
  // Every second 2-second piece was heard; the loud one was the third heard piece (seconds 8 to 10 of the stream).
  const pieces = [0, 1, 2, 3].map((i) => ({ sampledStart: i * 2, sampledEnd: i * 2 + 2, fullStart: i * 4, fullEnd: i * 4 + 4 }));
  const heard = [0, 1, 2, 3].map((i) => ({ start_time: i * 2, end_time: i * 2 + 2, value: i === 2 ? 1 : 0.1 }));
  const full = spreadHeat(heard, pieces);
  assert.equal(full.length, 4);
  assert.deepEqual([full[2].start_time, full[2].end_time, full[2].value], [8, 12, 1]);
  assert.equal(full.at(-1).end_time, 16, 'the heat covers the whole stream');
});

test('downloads speed up steadily and back off when YouTube is busy', () => {
  const bounds = { low: 3, high: 24 };
  assert.equal(nextLimit(12, { busy: false, streak: 15 }, bounds), 14);
  assert.equal(nextLimit(12, { busy: false, streak: 7 }, bounds), 12);
  assert.equal(nextLimit(24, { busy: false, streak: 30 }, bounds), 24);
  assert.equal(nextLimit(12, { busy: true, streak: 0 }, bounds), 6);
  assert.equal(nextLimit(4, { busy: true, streak: 0 }, bounds), 3);
});

test('the gaming layout always has something on top', () => {
  const none = gameFocus([]);
  assert.ok(none.x >= 0 && none.x + none.w <= 1 && none.y + none.h <= 1, 'the middle of the game, inside the frame');
  const face = gameFocus([1, 2, 3, 4].map(() => ({ x: 0.85, y: 0.2, w: 0.1, h: 0.18 })));
  assert.ok(face.x + face.w <= 1 && face.x > 0.5, 'around the face, kept inside the frame');
  const big = [1, 2, 3, 4, 5].map(() => ({ x: 0.5, y: 0.4, w: 0.22, h: 0.4 }));
  assert.equal(findFacecam(big, 1920, 1080), null, 'strict: a big face is a camera stream');
  assert.ok(findFacecam(big, 1920, 1080, { loose: true }), 'gaming layout: the same face is used on top');
});

test('Roman Urdu reads the way people write it', () => {
  const cases = {
    भाई: 'bhai', चाहिए: 'chahiye', सिर्फ: 'sirf', मैंने: 'maine', जिंदगी: 'zindagi', जरूरी: 'zaroori', हमारे: 'hamare',
    वाले: 'wale', गलत: 'ghalat', क्योंकि: 'kyunke', दे: 'de', कम: 'kam', टाइम: 'time', प्लीज: 'please', वेबसाइट: 'website',
    कुरान: 'Quran', बात: 'baat', आपका: 'aapka', खाना: 'khana', तरफ: 'taraf',
  };
  for (const [hindi, roman] of Object.entries(cases)) assert.equal(romanizeWord(hindi), roman, hindi);
});

test('the title can be moved and resized, and captions resized, in Edit reel', () => {
  const edits = checkEdits({ titleY: 72.5, titleScale: 1.4, captionSize: 'huge' }, { duration: 20, title: 'x' });
  assert.deepEqual([edits.titleY, edits.titleScale, edits.captionSize], [72.5, 1.4, 'huge']);
  assert.equal(checkEdits({ titleY: null }, { duration: 20 }).titleY, null, 'back to the usual spot');
  assert.throws(() => checkEdits({ titleScale: 5 }, { duration: 20 }), EditError);
  assert.throws(() => checkEdits({ captionSize: 'giant' }, { duration: 20 }), EditError);
  const ass = buildAss([], { ...parseCaptionOptions({}), titleY: 50, titleScale: 1.5 }, 'Poppins', { title: 'Moved title', duration: 5 });
  assert.ok(ass.includes('{\\an8\\pos(540,960)}MOVED TITLE'), 'placed halfway down');
  assert.match(ass, /Style: Title,Poppins,105,/);
});

test('crop is 9:16 with even dimensions', () => {
  assert.deepEqual(cropGeometry(1920, 1080), { w: 606, h: 1080 });
  assert.deepEqual(cropGeometry(1080, 1920), { w: 1080, h: 1920 });
});

test('parses caption sources', () => {
  const yt = parseJson3({ events: [{ tStartMs: 1000, segs: [{ utf8: 'hello' }, { utf8: ' there', tOffsetMs: 400 }] }] });
  assert.deepEqual(yt.map((w) => [w.text, w.start]), [['hello', 1], ['there', 1.4]]);
  const whisper = parseWhisperJson({
    transcription: [
      { text: ' Hello', offsets: { from: 0, to: 300 } },
      { text: ',', offsets: { from: 300, to: 320 } },
      { text: ' [Music]', offsets: { from: 400, to: 600 } },
    ],
  }, 10);
  assert.deepEqual(whisper.map((w) => [w.text, w.start]), [['Hello,', 10]]);
});

test('refine captions fixes Roman Urdu, drops tags and lines words up with the voice', async () => {
  const { tidyWords, syncToVoice, correctionsFrom } = await import('./refine.js');
  const tidy = tidyWords([
    { text: 'Bhae', start: 0, end: 0.2 }, { text: 'kia', start: 0.3, end: 0.5 }, { text: 'hy?', start: 0.5, end: 0.7 },
    { text: '[Music]', start: 1, end: 2 }, { text: 'galat', start: 2, end: 2.2 },
  ], { galat: 'ghalat' });
  assert.equal(tidy.map((w) => w.text).join(' '), 'Bhai kya hai? ghalat');
  const synced = syncToVoice([{ text: 'a', start: 3.3, end: 4.6 }, { text: 'b', start: 5, end: 7 }], [[2, 4], [6, 8]]);
  assert.deepEqual(synced.map((w) => [w.start, w.end]), [[4, 4.6], [5, 6]]);
  assert.deepEqual(correctionsFrom(['yeh he galat'], ['yeh hai galat']), [['he', 'hai']]);
});

test('caption animations and new effects are written into the captions', () => {
  const words = [{ text: 'this', start: 0, end: 0.3 }, { text: 'is', start: 0.3, end: 0.5 }];
  const lines = (options) => buildAss(words, parseCaptionOptions(options), 'Poppins', { duration: 2 }).split('\n').filter((l) => l.startsWith('Dialogue'));
  assert.equal(parseCaptionOptions({ captionAnimation: 'spin' }), null);
  assert.ok(lines({ captionAnimation: 'bounce' })[0].includes('\\fscy145'));
  assert.match(lines({ captionAnimation: 'typewriter' })[0], /\\alpha&HFF&[^}]*}IS/);
  assert.ok(lines({ captionAnimation: 'fade' })[0].includes('\\fad(180,0)'));
  const box = lines({ captionEffect: 'box' })[0];
  assert.ok(box.includes('\\bord23\\blur0'));
  assert.match(box, /\\3c&H000000&\\bord7[^}]*}IS/);
});

test('the prompt bar understands plain requests in English and Roman Urdu', async () => {
  const { readPrompt } = await import('../web/src/prompt.js');
  const pick = (text) => readPrompt(text).changes;
  assert.deepEqual(pick('5 short gaming reels'), { clips: 5, length: 'short', reelStyle: 'gaming' });
  assert.deepEqual(pick('3 chhoti reels banao peeli captions bounce ke saath'), { clips: 3, length: 'short', highlightColor: '#ffe600', captionAnimation: 'bounce' });
  assert.deepEqual(pick('Add emoji pop-ups'), { popups: true });
  assert.deepEqual(pick('Black and white, cinema bars'), { frameStyle: 'cinema', look: 'bw' });
  assert.equal(pick('captions band karo').captionsOn, false);
  assert.deepEqual(readPrompt('hello there').items, []);
});

test('auto style tells gaming, podcasts, sports and music apart and matches how the person talks', async () => {
  const { detectKind, speakingStyle, styleFor, impactTimes } = await import('./style.js');
  assert.equal(detectKind({ title: 'Never Gonna Give You Up (Official Video)', categories: ['Music'], tags: ['fortnite'] }), 'music');
  assert.equal(detectKind({ title: 'Valorant ranked clutch', live_status: 'was_live' }), 'stream');
  assert.equal(detectKind({ title: 'Diary of a CEO episode 12' }), 'podcast');
  assert.equal(detectKind({ title: 'my vlog' }), 'talking');
  const said = (text, gap) => text.split(' ').map((t, i) => ({ text: t, start: i * gap, end: i * gap + gap * 0.9 }));
  assert.equal(speakingStyle(said('bro no way lets go what this is insane bro omg yo bro wait', 0.28)), 'hype');
  assert.equal(speakingStyle(said('so today we are going to talk about how this works and why it matters in the long run for everyone', 0.5)), 'calm');
  const gaming = styleFor('stream', 'hype');
  assert.equal(gaming.liveLayout, 'all');
  assert.equal(gaming.impacts, true);
  assert.deepEqual(impactTimes(said('bro wait no this is bro', 1)), [0, 5]);
});

test('library pictures, title logos, music, reaction texts, auto count and creator credit', async () => {
  const { libraryPopups, titlePicture, pickMusic } = await import('./library.js');
  const { reactionTexts } = await import('./style.js');
  const { findHighlights } = await import('./highlights.js');
  const { writeCopy } = await import('./copy.js');
  const { emojiFor } = await import('./emoji-words.js');
  const said = (text, gap = 0.5) => text.split(' ').map((t, i) => ({ text: t, start: i * gap, end: i * gap + gap * 0.9 }));
  const pictures = [{ id: 'lib-a', kind: 'picture', words: ['gta 6', 'franklin'] }];
  assert.deepEqual(libraryPopups(said('we play gta 6 with franklin now'), 10, pictures).map((f) => f.at), [1, 2.5]);
  assert.equal(titlePicture('BEATING GTA 6 FINALE', pictures)?.id, 'lib-a');
  assert.equal(pickMusic([{ id: 'c', mood: 'calm' }, { id: 'h', mood: 'hype' }], 'hype', 0).id, 'h');
  assert.deepEqual(reactionTexts(said('bro no way this is insane', 1)).map((t) => t.text), ['BROOO!!', 'INSANE!!']);
  assert.equal(emojiFor('my'), null);
  const words = said(Array.from({ length: 300 }, (_, i) => (i % 12 === 11 ? 'end.' : 'word')).join(' '), 1);
  const picked = findHighlights({ words, duration: 300, count: 'auto', length: { min: 15, target: 25, max: 35 }, heatmap: [] });
  assert.ok(picked.length >= 1 && picked.length <= 4);
  const copy = writeCopy({ words: said('this is crazy bro we did it'), start: 0, end: 4, videoTitle: 'GTA 6 FINALE | Kai Cenat Live', creator: 'Kai Cenat', handle: '@KaiCenat' });
  assert.match(copy.caption, /Credit: Kai Cenat \(@KaiCenat\)/);
  assert.match(copy.caption, /#KaiCenat #gta6/);
});

test('caption words take their exact time from the speech engine token timing', async () => {
  const { parseWhisperTokens } = await import('./transcribe.js');
  const data = { transcription: [
    { text: ' hello there friend', offsets: { from: 0, to: 4000 }, tokens: [
      { text: '[_BEG_]', id: 50364, offsets: { from: 0 }, t_dtw: -1 },
      { text: ' hel', id: 100, offsets: { from: 0 }, t_dtw: 294 },
      { text: 'lo', id: 101, offsets: { from: 100 }, t_dtw: 310 },
      { text: ' there', id: 102, offsets: { from: 200 }, t_dtw: 350 },
      { text: ' friend', id: 103, offsets: { from: 300 }, t_dtw: 380 },
    ] },
    { text: '(laughs)', offsets: { from: 4000, to: 5000 }, tokens: [] },
  ] };
  const words = parseWhisperTokens(data, 10);
  assert.deepEqual(words.map((w) => [w.text, w.start]), [['hello', 12.94], ['there', 13.5], ['friend', 13.8], ['(laughs)', 14]]);
  assert.ok(words[0].end <= 13.5 && words[0].end > 12.94);
});

test('Roman Urdu spellings become the usual ones', async () => {
  const { usualSpelling } = await import('./transcribe.js');
  assert.equal(usualSpelling('Kia bataa thaa?'), 'Kya bata tha?');
  assert.equal(usualSpelling('flight'), 'flight');
});

// A cover picture (thumbnail) for a reel: one frame of the finished reel, with optional big text.
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_FONT, getFont } from './fonts.js';
import { run } from './run.js';

const clean = (text) => text.replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();
const bgr = (hex) => `${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();

// Big centred text in a coloured box, wrapped to at most three lines.
export function coverAss(text, fontName, highlight = '#FF3D8B') {
  const words = clean(text).toLocaleUpperCase().split(' ');
  const lines = [];
  for (const word of words) {
    if (lines.length && `${lines.at(-1)} ${word}`.length <= 16) lines[lines.length - 1] += ` ${word}`;
    else lines.push(word);
  }
  const box = `&H00${bgr(highlight)}`;
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cover,${fontName},118,&H00FFFFFF,&H00FFFFFF,${box},${box},0,0,0,0,100,100,0,0,3,22,0,5,60,60,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:10.00,Cover,,0,0,0,,${lines.slice(0, 3).join('\\N')}
`;
}

export async function makeCover(engines, job, clip, at, text) {
  const dir = path.join(job.dir, 'work', `cover-${clip.index}`);
  await mkdir(path.join(dir, 'fonts'), { recursive: true });
  const out = path.join(dir, 'cover.jpg');
  const filters = ['scale=1080:1920'];
  if (clean(text)) {
    const font = await getFont(engines, job.options.caption?.font || DEFAULT_FONT).catch(() => getFont(engines, DEFAULT_FONT));
    await copyFile(font.file, path.join(dir, 'fonts', path.basename(font.file)));
    await writeFile(path.join(dir, 'cover.ass'), `﻿${coverAss(text, font.name, job.options.caption?.highlight)}`);
    filters.push('ass=cover.ass:fontsdir=fonts');
  }
  await run(
    engines.ffmpeg,
    ['-y', '-v', 'error', '-ss', String(at), '-i', path.join(job.dir, clip.file), '-frames:v', '1', '-vf', filters.join(','), '-q:v', '2', out],
    { cwd: dir },
  );
  return out;
}

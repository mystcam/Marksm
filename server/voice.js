// Text to speech with the voices built into Windows. Works offline; other systems have no voices here.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, UserError } from './run.js';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'speak.ps1');
const POWERSHELL = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell';
let voicesPromise;

export function listVoices() {
  if (process.platform !== 'win32') return Promise.resolve([]);
  voicesPromise ||= run(
    POWERSHELL,
    [
      '-NoProfile', '-NonInteractive', '-Command',
      'Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ' +
        '$s.GetInstalledVoices() | Where-Object Enabled | ForEach-Object { $_.VoiceInfo.Name + "|" + $_.VoiceInfo.Gender + "|" + $_.VoiceInfo.Culture }; $s.Dispose()',
    ],
    { keepStdout: true },
  )
    .then(({ stdout }) =>
      stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const [name, gender, culture] = line.split('|');
          return { name: name.trim(), gender: gender?.trim() || '', language: culture?.trim() || '' };
        }),
    )
    .catch(() => []);
  return voicesPromise;
}

// Turns the spoken word positions into caption words with start and end times.
export function timeWords(progress, totalSeconds) {
  const list = (Array.isArray(progress) ? progress : [progress]).filter((item) => item && String(item.text || '').trim());
  // Windows reports word positions on a slightly longer clock than the file, so they are scaled to fit it.
  const lastStart = Number(list.at(-1)?.start) || 0;
  const scale = totalSeconds && lastStart + 0.3 > totalSeconds ? Math.max(0.5, (totalSeconds - 0.3) / lastStart) : 1;
  return list.map((item, i) => {
    const start = (Number(item.start) || 0) * scale;
    const next = list[i + 1];
    const nextStart = next ? (Number(next.start) || 0) * scale : null;
    const end = nextStart !== null ? Math.max(start + 0.12, nextStart) : Math.max(start + 0.3, totalSeconds || start + 0.6);
    return { text: String(item.text).trim(), start, end: Math.min(end, start + 1.5) };
  });
}

async function wavSeconds(file) {
  const data = await readFile(file);
  // A WAV header gives bytes per second at byte 28; the data size follows the "data" marker.
  const rate = data.readUInt32LE(28);
  const marker = data.indexOf('data');
  const size = marker > 0 ? data.readUInt32LE(marker + 4) : data.length - 44;
  return rate ? size / rate : 0;
}

// Speaks the text into `name.wav` inside `dir`. Returns the file, its length and when each word is said.
export async function speak({ text, voice = '', rate = 0, dir, name = 'voice', signal }) {
  if (process.platform !== 'win32') throw new UserError('Voices are only available on Windows.');
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new UserError('Write some text for the voice first.');
  const voices = await listVoices();
  if (voice && !voices.some((item) => item.name === voice)) throw new UserError('That voice is not installed on this PC.');
  const textFile = path.join(dir, `${name}.txt`);
  const out = path.join(dir, `${name}.wav`);
  const timings = path.join(dir, `${name}.json`);
  await writeFile(textFile, clean, 'utf8');
  await run(
    POWERSHELL,
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-TextFile', textFile, '-Out', out, '-Timings', timings, '-Voice', voice, '-Rate', String(Math.round(rate))],
    { signal },
  );
  const seconds = await wavSeconds(out);
  const raw = (await readFile(timings, 'utf8')).replace(/^﻿/, '').trim();
  return { file: out, seconds, words: timeWords(raw ? JSON.parse(raw) : [], seconds) };
}

import { spawn } from 'node:child_process';

// Runs a program without a shell, so user input can never be interpreted as a command.
export function run(command, args, { cwd, signal, onLine, onStdout, keepStdout = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, signal, windowsHide: true });
    let stdout = '';
    let stderrTail = '';
    let pending = '';

    const feed = (text) => {
      if (!onLine) return;
      pending += text;
      const lines = pending.split(/\r?\n|\r/);
      pending = lines.pop();
      lines.forEach(onLine);
    };

    child.stdout.on('data', (chunk) => {
      if (onStdout) onStdout(chunk);
      else {
        const text = chunk.toString('utf8');
        if (keepStdout) stdout += text;
        feed(text);
      }
    });
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stderrTail = (stderrTail + text).slice(-4000);
      feed(text);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr: stderrTail });
      else {
        const error = new Error(`${command} exited with code ${code}`);
        error.stderr = stderrTail;
        reject(error);
      }
    });
  });
}

// An error whose message is safe to show to site visitors.
export class UserError extends Error {}

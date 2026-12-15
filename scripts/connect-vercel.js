// Usage: npm run connect -- https://your-tunnel-address
// Creates the private .env for this PC and a vercel.json that sends /api requests to it.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(ROOT, '.env');

let tunnel;
try {
  tunnel = new URL(process.argv[2]);
} catch {
  tunnel = null;
}
if (!tunnel || tunnel.protocol !== 'https:') {
  console.error('Usage: npm run connect -- https://your-tunnel-address');
  process.exit(1);
}

let env = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
let secret = env.match(/^API_PATH_SECRET=(.+)$/m)?.[1]?.trim();
if (!secret) {
  secret = randomBytes(32).toString('hex');
  env = `${env}${env && !env.endsWith('\n') ? '\n' : ''}HOST=127.0.0.1\nPORT=8787\nAPI_PATH_SECRET=${secret}\n`;
  writeFileSync(envFile, env, { mode: 0o600 });
}

writeFileSync(
  path.join(ROOT, 'vercel.json'),
  `${JSON.stringify(
    {
      framework: 'vite',
      buildCommand: 'npm run build',
      outputDirectory: 'dist',
      rewrites: [
        { source: '/api/:path*', destination: `${tunnel.origin}/${secret}/api/:path*` },
      ],
    },
    null,
    2,
  )}\n`,
);
console.log('Created .env and vercel.json. Keep both private.');

// Checks whether a Vercel Sandbox can read and download a public YouTube video.
// Usage: node --env-file=.env.local scripts/sandbox-check.js
import { Sandbox } from '@vercel/sandbox';

const VERSION = '2026.10.26';
const BASE = `https://github.com/yt-dlp/yt-dlp/releases/download/${VERSION}`;
const VIDEO = 'https://www.youtube.com/watch?v=yfmG9qmZn6Y';

const script = `
set -u
cd /tmp
curl -fsSL -o yt-dlp_linux ${BASE}/yt-dlp_linux || { echo "RESULT tool-download-failed"; exit 0; }
curl -fsSL ${BASE}/SHA2-256SUMS | grep ' yt-dlp_linux$' | sha256sum -c - >/dev/null || { echo "RESULT checksum-failed"; exit 0; }
chmod +x yt-dlp_linux
echo "machine: $(nproc) vCPU, ffmpeg: $(command -v ffmpeg || echo missing), node: $(node --version)"
if ./yt-dlp_linux --ignore-config --no-warnings --js-runtimes node --skip-download --print title '${VIDEO}' >info.txt 2>err.txt; then
  echo "RESULT info-ok: $(cat info.txt)"
else
  echo "RESULT info-blocked: $(tail -n 2 err.txt)"; exit 0
fi
if ./yt-dlp_linux --ignore-config --no-warnings --js-runtimes node -f worstaudio -o sample.bin '${VIDEO}' >out.txt 2>err.txt; then
  echo "RESULT download-ok: $(wc -c < sample.bin) bytes"
else
  echo "RESULT download-blocked: $(tail -n 2 err.txt)"
fi
`;

const sandbox = await Sandbox.create({ resources: { vcpus: 2 }, timeout: 5 * 60_000 });
try {
  const result = await sandbox.runCommand('sh', ['-c', script]);
  console.log(await result.stdout());
  const errors = await result.stderr();
  if (errors) console.error(errors.slice(-800));
} finally {
  await sandbox.stop();
  console.log('Sandbox stopped.');
}

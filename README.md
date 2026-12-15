# marksm

Paste a YouTube or Facebook Reel link and get vertical 1080×1920 reels with word-by-word captions, speaker framing and punch-in zooms. Downloads use the bundled, current yt-dlp engine with concurrent fragments for speed; no extra Node downloader is needed.

## Run locally

```bash
npm install
npm run setup
npm run build
npm start
```

Open http://localhost:8787. For frontend work, run `npm run dev:server` and `npm run dev` together.

On Windows, speech recognition needs the Microsoft Visual C++ runtime:

```bash
winget install Microsoft.VCRedist.2015+.x64
```

Without it, or while the speech model is still downloading, captions use YouTube's automatic word timings when a video has them.

## Share with Windows users

```bash
npm run package:windows
```

Give users the single `Marksm.cmd` file from the repository. It downloads and installs the latest verified GitHub release, creates one branded desktop shortcut, asks before applying future updates, then opens the browser app. Saved reels, settings and downloaded tools are preserved.

### Automatic Windows updates

The launcher checks `mystcam/Marksm` for a published GitHub Release. Publish `release/marksm-windows.zip` with a tag matching `package.json` (for example `v1.0.2`). The release asset must have a SHA-256 digest. The standalone launcher requires that first release to be published before new users can install.

```powershell
npm run package:windows
```

The launcher asks before applying a newer release. Downloads without a SHA-256 digest are refused.

The launcher and dialogs are branded MarkadeHub, but this build is unsigned. Windows will not show a verified MarkadeHub publisher until a trusted code-signing certificate is available.

## Deploy

```bash
docker build -t marksm .
docker run -p 8787:8787 -v marksm-data:/app/data marksm
```

Run one instance with a persistent `/app/data` volume, because jobs and clips are stored there. Rendering is CPU heavy, so start with at least 4 vCPUs and 8 GB of memory.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | HTTP port |
| `DATA_DIR` | `./data` | Job and clip storage |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of the app. Set this so hourly limits apply per visitor |
| `MAX_CONCURRENT_JOBS` | `1` | Videos processed at once |
| `MAX_QUEUED_JOBS` | `20` | Waiting jobs before new ones are refused |
| `JOBS_PER_HOUR_PER_IP` | `5` | Hourly limit per visitor |
| `MAX_VIDEO_MINUTES` | `180` | Longest accepted video |
| `JOB_TTL_HOURS` | `24` | When clips are deleted |
| `YT_PROXY` | none | Proxy for YouTube requests |
| `YT_COOKIES_FILE` | none | Cookies file for yt-dlp |

YouTube and Facebook availability depends on the source page, region, account and platform restrictions. Facebook may block some Reels or require login; private or unavailable posts cannot be processed. Review platform terms and copyright rules before offering this publicly.

## Tests

```bash
npm test
```

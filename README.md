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

Send `release/marksm-windows.zip`. The recipient extracts it and double-clicks `Start marksm.cmd`; the first start downloads the tools it needs. To update later, download the new ZIP and double-click `Update marksm.cmd`. Once a GitHub release source is configured, the updater checks and installs the newest verified release automatically. Downloaded tools and saved reels are preserved.

### Automatic Windows updates

At startup, marksm checks for a newer GitHub release and installs it only when the ZIP has a SHA-256 digest. This stays inactive until you configure a release repository. Set `MARKSM_GITHUB_REPO=owner/repository` when building the Windows ZIP, then publish `release/marksm-windows.zip` in a GitHub Release tagged with the same version as `package.json` (for example `v1.0.1`). Build it with:

```powershell
$env:MARKSM_GITHUB_REPO = 'owner/repository'
npm run package:windows
```

Newer versions install on startup. The Update shortcut checks immediately. If no release is available, the ZIP picker still works. The updater does not install unverified downloads.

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

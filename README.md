# CRAFTORIA Automation

A zero-budget-first YouTube workflow for the CRAFTORIA channel. Original AI scene generation is being validated on free Kaggle GPU sessions before production uploads are enabled.

**Brand:** CRAFTORIA — NO FACE. NO WORDS. JUST CRAFT.

## Content rules

- Workshop crafts only: woodworking, metalworking/forging, restoration/repair, DIY and upcycling.
- Hands, tools, materials and the workbench; no presenter or face-led scenes.
- No AI narration, no subtitles/captions, and no added background music.
- Preserve the source video's original workshop audio.
- One coherent project and one continuous source recording per main video; no unrelated stock-scene montage.
- Vertical 9:16 output. Main videos are 4 minutes (regular YouTube videos, not Shorts); the four follow-up Shorts are 60 seconds each.
- English-first metadata for an international audience.

## Publishing cycle

- Day 1: one 4-minute main workshop video, scheduled for 19:00 Europe/Istanbul after the user approves it.
- Day 2: four 60-second clips extracted from that exact main-video source, scheduled for 12:00, 15:00, 18:00 and 21:00 after approval.
- Day 3: next main project; repeat.
- Content pillars rotate across woodworking, metalworking, restoration/repair, creative upcycling and silent workshop ASMR.

The 4-minute source master is passed to the next-day Shorts job using a GitHub Actions artifact with a 7-day retention period. The same footage, project and audio remain consistent across the cycle.

## Footage rights and quality gates

Legacy stock-footage acquisition is disabled for CRAFTORIA. The free AI generation experiment is in `kaggle/craftoria-ai-scene-smoke.ipynb` and uses Wan 2.1 T2V 1.3B to produce one short, silent, vertical test scene. It does not upload to YouTube. A successful visual, runtime, and resource test is required before connecting its output to the production worker.

Before upload, the worker requires:
- A real video file with both video and audio streams.
- At least 3 minutes 55 seconds of source footage, with a four-minute rendered output.
- A four-minute rendered main video with audio.
- Four distinct 60-second Shorts from the saved master on the following day.
- Successful YouTube upload and processing verification.

If a suitable licensed source cannot be found, the job fails safely. It does not create fake workshop visuals, add robotic speech, substitute unrelated footage or upload a blank video.

## Architecture

- Web panel/API: React + Vite + Vercel
- Database and job queue: Supabase
- Script/metadata package: Gemini API (existing configured key; no paid video-generation provider)
- Open-license video sources: Wikimedia Commons and Internet Archive
- Rendering and audio normalization: FFmpeg
- Daily worker: GitHub Actions, no Termux required
- YouTube uploads and approval-based scheduling: YouTube Data API v3 + OAuth 2.0

TinyFish is not used. Kaggle is the selected free-GPU validation path; unattended Kaggle execution and artifact transfer are not yet enabled.

## Safety and schedule

- Uploads remain disabled until original AI scene generation, quality validation, and YouTube OAuth are ready.
- The worker waits for YouTube processing, checks the channel/video state, records the upload and places it in the approval queue.
- Public scheduling requires an explicit user action in the panel. The API checks the linked channel, unlisted status, processing result, main-video dependency and future Turkey-time schedule.
- Daily GitHub Actions check: 10:17 Europe/Istanbul.
- Automation is intentionally disabled until the AI scene test passes, the generated-audio/ASMR strategy is validated, the production artifact handoff is implemented, and the YouTube OAuth connection is renewed.

## Verification

Run locally or in GitHub Actions:

```bash
npm install
npm run check
npm test
npm run build
```

The manual Project verification workflow additionally installs FFmpeg and runs:

```bash
node scripts/runner.mjs --craftoria-source-smoke
```

This test searches for an actual reusable workshop video, downloads it, and verifies its duration and audio/video streams. It does not upload to YouTube.

No view, subscriber or revenue results are guaranteed.

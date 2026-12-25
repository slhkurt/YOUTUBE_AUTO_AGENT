# CRAFTORIA Automation

A zero-budget YouTube workflow for CRAFTORIA. Production is restricted to the free/default Agnes access tier. No paid API, alternate provider, credit purchase or automatic paid fallback is allowed.

**Brand:** CRAFTORIA — NO FACE. NO WORDS. JUST CRAFT.

## Content rules
- Workshop crafts only: woodworking, metalworking/forging, restoration/repair, DIY and upcycling.
- No faces, presenter, voiceover, robotic narration, subtitles or burned-in captions.
- Use authentic, appropriately licensed workshop/tool Foley.
- One coherent project per main video; avoid unrelated stock-scene montages.
- Vertical 9:16 output. The 4-minute main video is a regular YouTube video; follow-up Shorts are 60 seconds each.
- English-first metadata for an international audience.

## Intended publishing cycle
- Day 1: one 4-minute main workshop video, planned for 19:00 Europe/Istanbul.
- Day 2: four 60-second clips from that exact main-video master, planned for 12:00, 15:00, 18:00 and 21:00.
- Rotate woodworking, metalworking, restoration/repair and upcycling projects.

## AI generation and quality gates
The production provider is **Agnes Video 2.5 Flash** through `POST /v1/videos`, using only the free/default account access. The production workflow hard-locks this provider; paid/alternate providers are not selectable. It requests 5-second portrait clips and uses the existing checkpoint, duplicate-safe submission ledger, download validation, FFmpeg rendering and package handoff. Agnes free access has rate and capacity limits and is not guaranteed to be continuously available. Each downloaded scene is checked for file size, duration, portrait aspect ratio and SHA-256.

Add only the free/default Agnes `AGNES_API_KEY` and existing `AUTOMATION_SECRET` as GitHub Actions repository secrets. Keep them private; never commit them to source code. The production workflow is hard-locked to Agnes and rejects alternate providers. It also uses `AUTOMATION_SECRET` to request the protected CRAFTORIA brief and verified CC0 workshop audio.

Either provider can throttle or reject work when capacity is limited. Production and smoke tests use bounded exponential retry handling (including `Retry-After` where supplied), while authentication and other permanent errors fail immediately. Ambiguous network failures on video-creation POST requests are not blindly replayed, avoiding accidental duplicate provider jobs. A per-scene submission ledger preserves accepted Agnes task IDs so recovery resumes polling the same task; an ambiguous create outcome is marked for manual dashboard review and blocks a second submission.

If a production run fails after generating some scenes, the failure artifact preserves the original 48-scene brief, the checkpoint and completed MP4 scenes. To continue rather than regenerate them, open **Actions → CRAFTORIA original AI production (Agnes) → Run workflow**, enter the failed run ID in the optional `resume_run_id` field, and start the workflow. The runner rechecks each saved scene's SHA-256, duration, portrait aspect ratio and prompt before reuse; invalid or missing scenes alone are regenerated. Failure artifacts are retained for seven days. For a manual continuation, also set `resume_run_attempt` to the failed run attempt (normally `1`) and leave `resume_count` at `0` unless you are continuing an existing retry chain. The 15-minute recovery watchdog automatically continues a failed run only when its logs show a transient Agnes queue/network error and a compatible checkpoint exists. It allows at most twenty automatic continuations per chain; authentication, invalid-request and other permanent errors are not retried.

The FFmpeg renderer validates exactly 48 original portrait AI scenes (about five seconds each, totaling 240 seconds), verifies scene checksums, requires a continuous 239+ second commercially usable workshop recording with attribution, joins scenes to 720×1280/30 fps and checks the final video/audio streams. It creates one 4-minute master and four 60-second Shorts using the AI-selected highlight windows. The production workflow uploads a seven-day GitHub Actions artifact named `craftoria-ready-media-<run-id>`.

The daily cloud worker only starts when a successful production run for the current Istanbul calendar day has produced that exact artifact. It rejects stale packages, revalidates SHA-256 and media properties, and uploads only the verified master or its four pre-rendered Shorts. A failed or missing production package safely blocks publishing; it never falls back to yesterday's media.

## Architecture
- Web panel/API: React + Vite + Vercel.
- Database and job state: Supabase.
- Script and metadata: existing configured AI text service with validated fallback.
- Video generation: Agnes Video 2.5 Flash free/default access only; no paid provider or automatic fallback.
- Rendering/audio handling: FFmpeg on GitHub-hosted runners.
- Worker/retries: GitHub Actions; no Termux dependency.
- Publishing: YouTube Data API v3 + OAuth 2.0.

## Required setup and current limitation
1. Create a free Agnes account at https://platform.agnes-ai.com/ and obtain the free/default `AGNES_API_KEY`.
2. In GitHub: repository **Settings → Secrets and variables → Actions → New repository secret**.
3. Set the secret name to `AGNES_API_KEY` and paste the key as its value.
4. Keep the existing `AUTOMATION_SECRET` and YouTube OAuth connection intact.
5. Run **Actions → CRAFTORIA Agnes API smoke test**. It creates one 5-second portrait test clip and checks its media properties.
6. After the Agnes smoke test passes, run **Actions → CRAFTORIA original AI production (free Agnes tier only) → Run workflow** and verify the 48-scene artifact, 4-minute master and four Shorts.
7. Run **Actions → CRAFTORIA private YouTube upload test → Run workflow** with the successful production run ID. This uploads exactly one master as **private** and waits for YouTube processing to succeed.
8. Only after that private test is verified, open **Settings → Secrets and variables → Actions → Variables**, create `CRAFTORIA_PUBLIC_RELEASE_APPROVED`, and set its value to `true`. Without this explicit release gate, the daily worker will not upload or publish publicly.

The automation settings are enabled, but no new Agnes-generated production package or public release is claimed until the full API generation, rendering, artifact handoff and YouTube processing checks succeed. Agnes free quotas and BigModel CogVideoX-Flash account limits can change; check the provider's current quota before enabling repeated full production. No paid video service is part of this workflow. Production is explicitly locked to the free/default Agnes access tier. TinyFish is not used.

## Safety and schedule
- Public publishing remains gated on a fresh, successful, current-day production artifact.
- The worker cannot publish while the provider has not generated and validated the current day's media package.
- A successful build or unit-test run is not proof that video generation or YouTube upload succeeded.
- No views, subscribers or revenue are guaranteed.

## Verification
Run `npm install`, `npm run check`, `npm test` and `npm run build`.

Never mark production ready based on a smoke test alone; verify all 48 scenes, the 4-minute master, all four Shorts, artifact freshness and YouTube processing.

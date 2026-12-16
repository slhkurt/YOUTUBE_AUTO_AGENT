# CRAFTORIA Automation

A zero-budget-first YouTube workflow for CRAFTORIA. Original AI scene generation is being validated on free Kaggle GPU sessions before production uploads are enabled.

**Brand:** CRAFTORIA — NO FACE. NO WORDS. JUST CRAFT.

## Content rules
- Workshop crafts only: woodworking, metalworking/forging, restoration/repair, DIY and upcycling.
- No face, presenter, voiceover, robotic narration, subtitles or burned-in captions.
- Prefer authentic workshop/tool Foley. The current Wan smoke test is silent and is not publishable.
- One coherent project per main video; avoid unrelated stock-scene montages.
- Vertical 9:16 output. A 4-minute vertical main video is a regular YouTube video, not a Short. Follow-up Shorts are vertical and 60 seconds each.
- English-first metadata for an international audience.

## Intended publishing cycle
- Day 1: one 4-minute main workshop video, planned for 19:00 Europe/Istanbul.
- Day 2: four 60-second clips from that exact main-video master, planned for 12:00, 15:00, 18:00 and 21:00.
- Repeat with rotating woodworking, metalworking, restoration/repair and upcycling projects.

The renderer now requires four AI-selected 60-second highlight ranges (starts at least 30 seconds apart) with a hook for each Short; it no longer accepts arbitrary fixed 0/60/120/180 slices. The AI scene-generation stage still must supply and validate those highlight choices before production can be enabled. The source master and derivative clips remain linked to the same project.

## AI generation and quality gates
The free GPU experiment uses Wan 2.1 T2V 1.3B. `kaggle/craftoria-production.ipynb` and the manual `CRAFTORIA original AI production (Kaggle)` workflow connect a generated 48-scene brief, CC0 workshop audio, private Kaggle input dataset, GPU kernel, manifest/checksum validation and a 7-day GitHub artifact. This production workflow is still a manual validation path; it does not upload to YouTube or automatically feed the daily worker. The fast smoke notebook remains in kaggle/craftoria-ai-scene-smoke.ipynb. The fast smoke test generates approximately one second at 320×576, 17 frames and 8 inference steps. It is a compatibility/performance check, not a publishable sample. First-run model downloads can still take several gigabytes and are independent of generation steps.

A successful smoke test must produce a valid MP4 and JSON report. A separate quality test must then validate longer clips, hand/tool anatomy, motion continuity, flicker, resolution, frame consistency and generation time. The smoke output is silent; an authentic, rights-safe ASMR audio plan remains required.

The assembly module validates exactly 48 original portrait AI scenes (each 4–6 seconds, totaling 240 seconds), verifies every scene file and duration, requires a continuous 239+ second commercially usable workshop recording with attribution, normalizes and joins scenes to 720×1280/30 fps, and checks the final video/audio streams. The production workflow stamps each ready-media artifact with its source GitHub run ID. The cloud worker downloads the exact artifact recorded in the long-video job (or the latest successful package for a new long-video job), verifies SHA-256 checksums, all five media files, 9:16 aspect ratio, audio streams and durations, then uploads only the verified master or its four pre-rendered Shorts. Shorts must use the same package run ID as their source long video; a mismatch stops the worker before upload. Each production package can be attached to only one long-video job, preventing accidental duplicate uploads on later cycles. The API exposes one explicit CRAFTORIA_PIPELINE_READY gate, and the cloud worker receives that value only from the authenticated status endpoint; keep the Vercel Production variable false until a real 48-scene package has passed this workflow and the YouTube OAuth connection is renewed. The production workflow still does not upload to YouTube itself. It now feeds the daily worker through a seven-day GitHub Actions artifact handoff. It rejects short looping audio and invalid/overlapping Shorts plans. This is a tested assembly contract, not proof that Kaggle has generated the required scene pack.

Before production is enabled, the complete pipeline must provide:
- Repeatable original AI scenes, not downloaded stock footage.
- Enough coherent footage for a 4-minute 9:16 master.
- Authentic or appropriately licensed workshop sound.
- Scene-level resume, checkpointing and reliable artifact transfer across GitHub/Kaggle.
- Reliable rendering, audio/video stream checks, metadata validation and thumbnails.
- Four distinct Shorts selected from the master, not arbitrary consecutive slices.
- YouTube upload/processing validation, OAuth renewal and schedule reconciliation.
- An end-to-end dry run with no public upload.

## Architecture
- Web panel/API: React + Vite + Vercel.
- Database and job state: Supabase.
- Metadata: existing configured AI text service.
- AI video proof-of-concept: Wan 2.1 T2V 1.3B on Kaggle free GPU quota.
- Rendering/audio handling: FFmpeg.
- Worker/retries: GitHub Actions; no Termux dependency.
- Publishing: YouTube Data API v3 + OAuth 2.0.

Kaggle GPU quota and availability are account-dependent and not unlimited. No paid video-generation provider is connected. TinyFish is not used.

## Safety and schedule
- Production automation is intentionally disabled in Supabase (enabled=false).
- The API production pipeline gate is intentionally false until original AI scene generation is integrated and verified.
- GitHub scheduled/recovery workers must remain unable to publish while either gate is false.
- Public uploads are not enabled merely because a one-second smoke test succeeds.
- Google OAuth must be renewed from the management panel before analytics/upload workflows can be validated.
- No views, subscribers or revenue are guaranteed.

## Kaggle GitHub Actions setup
1. Create a Kaggle API key in Kaggle Account Settings → API.
2. Add repository Actions secrets KAGGLE_USERNAME and KAGGLE_KEY.
3. Run Actions → CRAFTORIA free Kaggle AI scene smoke test → Run workflow.
4. Each run uses its own private kernel slug to prevent overlapping tests overwriting one another.
5. A successful run downloads MP4/JSON and stores a GitHub artifact for 7 days. It never uploads to YouTube.

## Verification
Run npm install, npm run check, npm test and npm run build.

Do not enable the production worker until every gate above has passed.

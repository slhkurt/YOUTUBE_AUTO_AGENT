# CRAFTORIA free AI scene test (Kaggle)

## Goal
Validate whether a free Kaggle GPU session can generate original CRAFTORIA workshop footage with Wan 2.1 T2V 1.3B before the main automation is connected.

## Run
1. Sign in to Kaggle and open the repository notebook: `kaggle/craftoria-ai-scene-smoke.ipynb`.
2. Select **GPU T4** (or the free GPU accelerator available to your account) and enable Internet.
3. Run all cells. The notebook generates one approximately one-second 320×576 vertical clip (17 frames, 8 inference steps). This is a fast compatibility/performance smoke test, not a quality sample.
4. Download `craftoria_scene_test.mp4` and `craftoria_scene_test.json` from the notebook output.

## Acceptance checks
- The notebook reports `ok: true`.
- The output is a valid MP4 with a video stream and portrait aspect ratio.
- Inspect hand/tool anatomy, motion continuity, flicker, material realism and workshop framing manually.
- Record generation time and GPU model. Do not extrapolate a 4-minute daily production capacity from one sample.
- This smoke test is silent. It does not create authentic tool Foley/ASMR audio; do not publish it as a finished video.

## Safety / cost
- This path uses Kaggle's account-based free GPU quota and the open-weight Wan 2.1 T2V 1.3B model. Kaggle quotas and GPU availability are not guaranteed or unlimited.
- No paid API is called and no YouTube upload is attempted.
- Do not enable the production worker merely because this notebook ran. Production integration requires repeatable scene generation, audio strategy, resumable artifact transfer, 9:16/4-minute render validation, smart Shorts selection, and renewed YouTube OAuth.

## GitHub Actions connection

The repository includes a manual workflow: **Actions → CRAFTORIA free Kaggle AI scene smoke test → Run workflow**. Add two repository Actions secrets first:

- `KAGGLE_USERNAME`: your Kaggle username.
- `KAGGLE_KEY`: the API key generated in Kaggle Account Settings → API.

The workflow submits the notebook as a private Kaggle kernel, waits up to 90 minutes, downloads the MP4/JSON result and stores a 7-day GitHub Actions artifact. It does not publish to YouTube and does not turn on the daily worker. The notebook uses Kaggle's available free GPU quota; availability is account- and quota-dependent.


## Full production notebook and resumable batches

`craftoria-production.ipynb` is the separate 48-scene production template. It expects a Kaggle input dataset containing `craftoria_job.json` (the exact 48 Gemini prompts, four Shorts highlight windows and audio license metadata) plus a continuous 240-second `workshop-audio.wav` with commercial-use rights, source URL and attribution. It generates 1.06-second portrait source clips at 320×576 using 12 inference steps, bright workshop daylight prompts and a decoded-frame exposure gate, saves each clip with SHA-256, writes a manifest and report, and creates a ZIP batch. The FFmpeg renderer interpolates each accepted source clip into a 5-second segment for the final 4-minute master. Existing scene files are skipped on reruns within the same `/kaggle/working` session. For a new GitHub Actions run, copy the private `dataset_ref` from the previous run summary into `previous_batch_dataset`, then choose `scene_start` (inclusive) and `scene_end` (exclusive). Example batches: 0–8, 8–16, 16–24, 24–32, 32–40, 40–48. The workflow validates these values before submitting GPU work; the notebook reads them from the versioned `craftoria_job.json`, not from Kaggle environment variables. A partial batch is intentionally reported as incomplete but still persisted as a private dataset for the next run. Do not set `scene_start` above zero without a previous batch dataset. A partial batch now finishes its GitHub workflow successfully as a recovery checkpoint: the validator verifies every returned scene, its SHA-256, the manifest and the CC0 audio, but it deliberately skips FFmpeg rendering and media-package publication. The run summary contains the private `dataset_ref` and the exact `next_scene_start`; pass the dataset ref into the next run, set `scene_start` to that index, and set `scene_end` up to eight scenes later (for example, 0–8, then 8–16). Only the final run that completes all 48 scenes renders the 4-minute master and four Shorts.


## Wan 2.1 T4 compatibility

The pinned Wan 2.1 T2V 1.3B Diffusers VAE implementation does not expose `enable_tiling()`. The notebook now requests bright daylight workshop lighting, uses 12 inference steps, and rejects decoded scene frames whose mean luminance falls outside the 40–220 range, preventing near-black clips from entering a production package. The production notebook detects this capability at runtime and skips tiling when unsupported instead of aborting model initialization. The one-scene compatibility run is the gate before any multi-scene batch; do not infer GPU render success from a passing CI build alone.

## Failure diagnostics

The production notebook writes a complete traceback to `/kaggle/working/craftoria-production-error.log` if dependency installation or GPU execution fails. The GitHub Actions workflow downloads and prints the log (last 500 lines) and stores all root-level diagnostic logs/text/JSON as a 7-day artifact even when the Kaggle kernel exits with an error. The CI quality workflow parses every production notebook Python cell before running the JavaScript tests, so indentation or syntax regressions are caught before another GPU session is spent.

## Automated production workflow

The repository also has a manual GitHub Actions workflow, `CRAFTORIA original AI production (Kaggle)`. It calls the authenticated Vercel API endpoint to create the 48-scene Gemini brief, downloads the CC0 `Some woodwork tools` Freesound recording, trims a 240-second WAV, creates a private Kaggle input dataset, submits the Wan 2.1 production notebook to a Kaggle GPU, waits for completion, validates all 48 scene files and SHA-256 checksums, then extracts the package and runs the Node/FFmpeg renderer. The renderer creates a 4-minute 9:16 master and four 60-second 9:16 Shorts at the AI-selected highlight offsets, probes every output, and writes a metadata/attribution manifest. Both the original AI package and rendered media are retained as 7-day GitHub artifacts; a partial Kaggle batch is also persisted as a private dataset for resumption. This workflow still does not upload to YouTube or enable the daily worker. The rendered artifact is a verified handoff product: it carries the source workflow run ID, manifest, job brief, SHA-256 hashes and five validated media files. The daily cloud worker downloads the exact package referenced by the long-video job, verifies the package again, and uses its master or four pre-rendered Shorts. The API checkpoints the package ID before upload and refuses to reuse one package for a second long-video job. The Vercel `CRAFTORIA_PIPELINE_READY` flag remains false until a real 48-scene package and YouTube OAuth are validated end to end.

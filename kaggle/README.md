# CRAFTORIA free AI scene test (Kaggle)

## Goal
Validate whether a free Kaggle GPU session can generate original CRAFTORIA workshop footage with Wan 2.1 T2V 1.3B before the main automation is connected.

## Run
1. Sign in to Kaggle and open the repository notebook: `kaggle/craftoria-ai-scene-smoke.ipynb`.
2. Select **GPU T4** (or the free GPU accelerator available to your account) and enable Internet.
3. Run all cells. The notebook generates one approximately five-second 480×832 vertical clip.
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

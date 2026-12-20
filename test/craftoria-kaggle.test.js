import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("CRAFTORIA Kaggle smoke notebook is configured for free GPU validation only", () => {
  const notebook = JSON.parse(fs.readFileSync(new URL("../kaggle/craftoria-ai-scene-smoke.ipynb", import.meta.url), "utf8"));
  assert.equal(notebook.nbformat, 4);
  assert.equal(notebook.metadata.kaggle.isGpuEnabled, true);
  assert.equal(notebook.metadata.kaggle.isInternetEnabled, true);
  const source = notebook.cells.filter(cell => cell.cell_type === "code").flatMap(cell => cell.source).join("");
  assert.match(source, /Wan-AI\/Wan2\.1-T2V-1\.3B-Diffusers/);
  assert.match(source, /craftoria_scene_test\.mp4/);
  assert.match(source, /num_frames=17/);
  assert.match(source, /num_inference_steps=8/);
  assert.match(source, /height=576, width=320/);
  assert.match(source, /audio': False/);
  assert.doesNotMatch(source, /youtube\.videos\.insert|uploadVideo\(/i);
});

test("Kaggle workflow only runs manually and never uploads to YouTube", () => {
  const workflow = fs.readFileSync(new URL("../.github/workflows/kaggle-smoke.yml", import.meta.url), "utf8");
  assert.match(workflow, /workflow_dispatch/);
  assert.match(workflow, /KAGGLE_USERNAME/);
  assert.match(workflow, /KAGGLE_KEY/);
  assert.match(workflow, /github\.run_id/);
  assert.match(workflow, /KernelWorkerStatus/);
  assert.match(workflow, /upload-artifact/);
  assert.doesNotMatch(workflow, /youtube\.videos\.insert|scripts\/runner\.mjs/);
});
test("CRAFTORIA production notebook describes resumable 48-scene original AI generation",async()=>{
  const notebook=JSON.parse(fs.readFileSync(new URL("../kaggle/craftoria-production.ipynb",import.meta.url),"utf8"));
  const source=notebook.cells.flatMap(cell=>cell.source||[]).join("");
  assert.match(source,/Wan-AI\/Wan2\.1-T2V-1\.3B-Diffusers/);
  assert.match(source,/len\(prompts\) == 48/);
  assert.match(source,/sha256/);
  assert.match(source,/craftoria-production-batch/);
  assert.match(source,/workshop-audio\.wav/);
  assert.match(source,/START_SCENE = int\(job\.get\('scene_start', 0\)\)/);
  assert.match(source,/END_SCENE = int\(job\.get\('scene_end', 48\)\)/);
  assert.match(source,/pipe\.enable_model_cpu_offload\(\)/);
  assert.match(source,/pipe\.vae\.enable_tiling\(\)/);
  assert.match(source,/num_frames=33/);
  assert.match(source,/num_inference_steps=10/);
  assert.match(source,/Bright, evenly lit professional woodworking workshop/);
  assert.match(source,/signalstats,metadata=print/);
  assert.match(source,/mean luma must be between 40 and 220/);
  assert.match(source,/def frame_visual_range\(video_path\)/);
  assert.match(source,/for generation_attempt in range\(3\)/);
  assert.match(source,/Resuming the original CRAFTORIA prompt pack/);
  assert.match(source,/previous_audio_sha/);
  assert.match(source,/def mean_luminance\(video_path\)/);
  assert.match(source,/Discarding previously checkpointed scene that fails exposure\/visual-detail quality gate/);
  assert.match(source,/\-loglevel', 'info'/);
  assert.match(source,/height=576, width=320/);
  assert.match(source,/torch\.backends\.cuda\.matmul\.allow_tf32 = True/);
  assert.match(source,/youtube/i);
});

test("CRAFTORIA production workflow creates a private Kaggle input dataset and never publishes",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.match(workflow,/workflow_dispatch/);
  assert.match(workflow,/Validate production notebook before spending Kaggle GPU quota/);
  assert.match(workflow,/ast\.parse/);
  assert.match(workflow,/"GPU" in str\(notebook\.get\("metadata", \{\}\)\.get\("kaggle", \{\}\)\.get\("accelerator"/);
  assert.match(workflow,/scene_start:/);
  assert.match(workflow,/scene_end:/);
  assert.match(workflow,/scene_start above zero requires previous_batch_dataset/);
  assert.match(workflow,/KAGGLE_USERNAME/);
  assert.match(workflow,/KAGGLE_KEY/);
  assert.match(workflow,/AUTOMATION_SECRET/);
  assert.match(workflow,/craftoria\/production-brief/);
  assert.match(workflow,/kaggle datasets create/);
  assert.match(workflow,/--connect-timeout 20 --max-time 180/);
  assert.match(workflow,/const title = "CRAFTORIA Production Input " \+ process\.env\.GITHUB_RUN_ID \+ "-" \+ process\.env\.GITHUB_RUN_ATTEMPT/);
  assert.match(workflow,/const title = "CRAFTORIA Production Output " \+ process\.env\.GITHUB_RUN_ID \+ "-" \+ process\.env\.GITHUB_RUN_ATTEMPT/);
  assert.match(workflow,/kaggle datasets files/);
  assert.match(workflow,/Verifying previous private checkpoint dataset/);
  assert.ok(workflow.includes("PREVIOUS_FILES") && workflow.includes("craftoria-production-batch.zip"));
  assert.match(workflow,/required files are not indexed yet/);
  assert.match(workflow,/KERNEL_SLUG: craftoria-original-ai-production-/);
  assert.match(workflow,/const title = "CRAFTORIA Original AI Production "/);
  assert.match(workflow,/PUSH_OUTPUT="\$\(kaggle kernels push -p \. --accelerator NvidiaTeslaT4 2>&1\)"/);
  assert.match(workflow,/machine_shape: "NvidiaTeslaT4"/);
  assert.match(workflow,/slugify\(title\) !== process\.env\.DATASET_SLUG/);
  assert.match(workflow,/slugify\(title\) !== process\.env\.KERNEL_SLUG/);
  assert.match(workflow,/slugify\(title\) !== slug/);
  assert.match(workflow,/PUSH_URL=/);
  assert.match(workflow,/ACTUAL_KERNEL_SLUG.*KERNEL_SLUG/);
  assert.match(workflow,/not valid dataset sources\|title does not resolve to the specified id/);
  assert.match(workflow,/attempt.*-le 12/);
  assert.match(workflow,/kaggle kernels push/);
  assert.match(workflow,/craftoria-production-batch\.zip/);
  assert.match(workflow,/upload-artifact/);
  assert.doesNotMatch(workflow,/youtube\.videos\.insert|scripts\/runner\.mjs/);
});
test("CRAFTORIA production notebook pins compatible Wan Diffusers packages and checkpoints scenes",()=>{
  const notebook=JSON.parse(fs.readFileSync(new URL("../kaggle/craftoria-production.ipynb",import.meta.url),"utf8"));
  const source=notebook.cells.flatMap(cell=>cell.source||[]).join("");
  assert.match(notebook.cells[1].source.join(""),/diffusers==0\.33\.1/);
  assert.match(source,/Resuming the original CRAFTORIA prompt pack from the previous checkpoint/);
  assert.match(source,/Recoverable batch archive refreshed/);
  assert.match(source,/audio_sha256/);
});
test("CRAFTORIA production brief endpoint is automation-secret protected and uses a verified CC0 woodwork recording",()=>{
  const api=fs.readFileSync(new URL("../api/index.js",import.meta.url),"utf8");
  assert.match(api,/craftoria\/production-brief/);
  assert.match(api,/if\(!requireAutomation\(req,res\)\)return/);
  assert.match(api,/walthamstow_walker\/sounds\/564163/);
  assert.match(api,/license:"CC0"/);
  assert.match(api,/ai_scene_prompts/);
});
test("CRAFTORIA runner normalizes Gemini start_seconds before the Shorts renderer reads start",()=>{
  const runner=fs.readFileSync(new URL("../scripts/runner.mjs",import.meta.url),"utf8");
  assert.match(runner,/start:Number\(item\?\.start\?\?item\?\.start_seconds\)/);
  assert.match(runner,/script\.short_segments=normalizeCraftoriaShortSegments\(readyPackage\.job\.short_segments\|\|readyPackage\.metadata\.shorts\)/);
  assert.match(runner,/readyPackage\.files\.shorts\[i\]/);
  assert.match(runner,/duration!==60/);
  assert.match(runner,/en az 30 saniye farklı/);
});

test("CRAFTORIA package is attached to the rendering job before any YouTube upload",()=>{
  const api=fs.readFileSync(new URL("../api/index.js",import.meta.url),"utf8");
  const runner=fs.readFileSync(new URL("../scripts/runner.mjs",import.meta.url),"utf8");
  assert.match(api,/automation\/attach-craftoria-package/);
  assert.match(api,/job\.status!=="rendering"\|\|job\.content_type!=="long"/);
  assert.match(api,/existingPackageId&&existingPackageId!==packageRunId/);
  assert.match(api,/script_json->>package_run_id/);
  assert.match(api,/Bu CRAFTORIA üretim paketi başka bir ana video işinde kullanılmış/);
  assert.match(runner,/api\/automation\/attach-craftoria-package/);
  assert.match(runner,/attachedData\.attached!==true/);
});

test("CRAFTORIA daily worker rejects stale production packages from another calendar day",()=>{
  const runner=fs.readFileSync(new URL("../scripts/runner.mjs",import.meta.url),"utf8");
  assert.match(runner,/expectedJobDate=String\(job\.job_date\|\|""\)/);
  assert.match(runner,/packageCreatedAt=Date\.parse\(readyPackage\.metadata\.created_at/);
  assert.match(runner,/packageDate!==expectedJobDate/);
  assert.match(runner,/eski paketle tekrar yayın yapılmayacak/);
});

test("CRAFTORIA Kaggle status polling fails fast on permission errors and retries only transient failures",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.match(workflow,/permission\.\*denied\|forbidden\|access denied\|not authorized/);
  assert.match(workflow,/not found\|404\|429\|500\|502\|503\|504\|temporarily unavailable\|timed out\|connection reset/);
  assert.match(workflow,/permission failures are not transient/);
});

test("CRAFTORIA partial Kaggle batches are validated, checkpointed and never rendered",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  const validator=fs.readFileSync(new URL("../lib/craftoria-batch-validation.js",import.meta.url),"utf8");
  assert.match(workflow,/id: validate/);
  assert.match(workflow,/validateCraftoriaBatch/);
  assert.match(workflow,/next_scene_start=/);
  assert.match(workflow,/result\.nextSceneStart/);
  assert.match(workflow,/steps\.validate\.outputs\.full == 'true'/);
  assert.match(workflow,/Persist private Kaggle production batch for future resume/);
  assert.match(workflow,/previous_batch_dataset/);
  assert.match(validator,/completed \+ missing\.length !== 48/);
  assert.match(validator,/const isFull = completed === 48/);
  assert.match(validator,/expectedMissing/);
  assert.match(validator,/CRAFTORIA scene checksum mismatch/);
  assert.match(validator,/audio\.license !== "CC0"/);
});

test("CRAFTORIA production notebook preserves dependency and runtime tracebacks as Kaggle output artifacts",()=>{
  const notebook=JSON.parse(fs.readFileSync(new URL("../kaggle/craftoria-production.ipynb",import.meta.url),"utf8"));
  const source=notebook.cells.filter(cell=>cell.cell_type==="code").flatMap(cell=>cell.source||[]).join("");
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.ok(source.includes("craftoria-production-error.log"));
  assert.ok(source.includes("PIP INSTALL FAILURE"));
  assert.ok(source.includes("traceback.format_exc()"));
  assert.ok(source.includes("CUDA available"));
  assert.ok(source.includes("hasattr(pipe.vae, 'enable_tiling')"), "Wan VAE tiling must be guarded for unsupported model implementations");
  assert.ok(workflow.includes("Preserve Kaggle diagnostics on success or failure"));
  assert.ok(workflow.includes("craftoria-production-output/*.log"));
  assert.ok(workflow.includes("tail -n 500"));
});

test("CRAFTORIA brief uses supported Gemini 3.x models and retries retired-model responses",()=>{
  const api=fs.readFileSync(new URL("../api/index.js",import.meta.url),"utf8");
  assert.match(api,/gemini-3\.5-flash-lite/);
  assert.match(api,/gemini-3\.5-flash/);
  assert.match(api,/gemini-3\.8-flash/);
  assert.match(api,/no longer available to new users/);
  assert.match(api,/Gemini model attempt/);
  assert.doesNotMatch(api,/gemini-2\.5-flash(?:-lite)?/);
});

test("CRAFTORIA brief has a validated deterministic fallback when Gemini is unavailable",()=>{
 const api=fs.readFileSync(new URL("../api/index.js",import.meta.url),"utf8");
 assert.match(api,/function buildFallbackCraftoriaBrief\(topic\)/);
 assert.match(api,/generationDeadline=Date\.now\(\)\+22000/);
 assert.match(api,/AbortSignal\.timeout\(Math\.min\(9000,remainingMs\)\)/);
 assert.match(api,/Gemini brief unavailable; using deterministic validated CRAFTORIA fallback/);
 assert.match(api,/fallbackIssues=validateYoutubeMetadata\(fallback/);
});

test("CRAFTORIA production notebook corrects mild exposure drift without relaxing quality limits and checkpoints every accepted scene",()=>{
  const notebook=JSON.parse(fs.readFileSync(new URL("../kaggle/craftoria-production.ipynb",import.meta.url),"utf8"));
  const source=notebook.cells.flatMap(cell=>cell.source||[]).join("");
  assert.match(source,/def correct_exposure\(video_path\)/);
  assert.match(source,/eq=brightness=/);
  assert.match(source,/if 40 <= luminance <= 220/);
  assert.match(source,/if not 40 <= final_luminance <= 220/);
  assert.match(source,/Persist after EVERY accepted scene/);
  assert.match(source,/Recoverable batch archive refreshed:/);
  assert.doesNotMatch(source,/completed_scene_count.*% 4/);
});
test("CRAFTORIA production workflow starts a full run when the production notebook changes",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.match(workflow,/paths:[\s\S]*kaggle\/craftoria-production\.ipynb/);
  assert.match(workflow,/contains\(github\.event\.head_commit\.message, '\[craftoria-full\]'\)/);
});
test("CRAFTORIA brief rejects fragmented words before AI scenes can enter production",()=>{
  const api=fs.readFileSync(new URL("../api/index.js",import.meta.url),"utf8");
  assert.match(api,/hasBrokenWordSpacing/);
  assert.match(api,/fragmented or corrupted words/);
  assert.match(api,/parsed\.topic=topic/);
});

test("CRAFTORIA private YouTube smoke upload remains an explicit manual test after validation",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-test-upload.yml",import.meta.url),"utf8");
  assert.match(workflow,/workflow_dispatch:/);
  assert.doesNotMatch(workflow,/workflow_run:/);
  assert.match(workflow,/source_run_id/);
  assert.match(workflow,/craftoria-ready-media-/);
  assert.match(workflow,/ready=false/);
  assert.match(workflow,/node scripts\/craftoria-test-upload\.mjs/);
  assert.match(workflow,/No complete 48-scene/);
});
test("CRAFTORIA production runs daily and only resumes incomplete scene checkpoints",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.match(workflow,/schedule:[\s\S]*cron: "0 0 \* \* \*"/);
  assert.match(workflow,/github\.event_name == 'schedule'/);
  assert.match(workflow,/sceneCount > 0 && sceneCount < 48/);
  assert.match(workflow,/Ignoring complete or invalid checkpoint/);
  assert.match(workflow,/Select a fresh daily CRAFTORIA workshop topic/);
});
test("CRAFTORIA test upload is private, channel-verified, and does not enable scheduled publishing",()=>{
  const script=fs.readFileSync(new URL("../scripts/craftoria-test-upload.mjs",import.meta.url),"utf8");
  assert.match(script,/privacyStatus:"private"/);
  assert.match(script,/testOnly:true/);
  assert.match(script,/snippet\?\.channelId!==auth\.channelId/);
  assert.match(script,/processingStatus==="succeeded"/);
  assert.match(script,/notifySubscribers:false/);
  assert.doesNotMatch(script,/automation\/settings/);
  const api=fs.readFileSync(new URL("../api/index.js",import.meta.url),"utf8");
  assert.match(api,/automation\/test-upload-token/);
  assert.match(api,/b\.testOnly!==true/);
  assert.match(api,/YouTube kanal sahipliği doğrulanamadı/);
});

test("CRAFTORIA worker only installs and uploads after today's verified production artifact exists",()=>{
  const worker=fs.readFileSync(new URL("../.github/workflows/cloud-runner.yml",import.meta.url),"utf8");
  assert.match(worker,/Verify today's fresh CRAFTORIA production artifact/);
  assert.match(worker,/status=success&per_page=100/);
  assert.match(worker,/craftoria-ready-media-/);
  assert.match(worker,/steps\.package\.outputs\.ready == 'true'/);
  assert.match(worker,/Bugüne ait başarılı AI üretim paketi yok/);
});
test("CRAFTORIA watchdog does not dispatch workers while today's AI package is missing or production is queued",()=>{
  const recovery=fs.readFileSync(new URL("../.github/workflows/recovery.yml",import.meta.url),"utf8");
  assert.match(recovery,/productionResponse/);
  assert.match(recovery,/activeToday/);
  assert.match(recovery,/Bugünün AI üretimi hâlâ çalışıyor\/kuyrukta/);
  assert.match(recovery,/if \(!readyProductionRun\)/);
  assert.match(recovery,/process\.exit\(0\)/);
});

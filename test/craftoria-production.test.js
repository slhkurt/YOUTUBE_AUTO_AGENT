import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("CRAFTORIA production supports Agnes and BigModel directly and contains no Kaggle runtime dependency",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  const script=fs.readFileSync(new URL("../scripts/craftoria-agnes-production.mjs",import.meta.url),"utf8");
  assert.match(workflow,/name: CRAFTORIA original AI production \(Agnes \/ BigModel\)/);
  assert.match(workflow,/AGNES_API_KEY: \$\{\{ secrets\.AGNES_API_KEY \}\}/);
  assert.match(workflow,/ZHIPU_API_KEY: \$\{\{ secrets\.ZHIPU_API_KEY \}\}/);
  assert.match(workflow,/video_provider/);
  assert.match(workflow,/Generate 48 original vertical AI scenes with Agnes/);
  assert.match(workflow,/craftoria-ready-media-/);
  assert.match(script,/agnes-video-2\.5-flash/);
  assert.match(script,/seconds: "5"/);
  assert.match(script,/aspect_ratio: "9:16"/);
  assert.match(script,/video_id/);
  assert.match(script,/scene-checkpoint\.json/);
  assert.doesNotMatch(workflow,/KAGGLE_USERNAME|KAGGLE_KEY|kaggle kernels|kaggle datasets|Wan 2\.1/i);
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

test("CRAFTORIA Agnes runner validates generated vertical clips and records resumable diagnostics",()=>{
  const script=fs.readFileSync(new URL("../scripts/craftoria-agnes-production.mjs",import.meta.url),"utf8");
  assert.match(script,/48 scene prompts/);
  assert.match(script,/65000/);
  assert.match(script,/duration < 4\.8/);
  assert.match(script,/width \/ height - 9 \/ 16/);
  assert.match(script,/sha256/);
  assert.match(script,/failed|error|cancelled/);
});
test("CRAFTORIA Agnes workflow preserves diagnostics without depending on Kaggle",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.match(workflow,/Preserve resumable Agnes scenes after a failed production run/);
  assert.match(workflow,/craftoria-agnes-diagnostics-/);
  assert.match(workflow,/if: failure\(\)/);
  assert.match(workflow,/craftoria_job\.json/);
  assert.match(workflow,/scene-checkpoint\.json/);
  assert.match(workflow,/scenes\//);
  assert.doesNotMatch(workflow,/KAGGLE_USERNAME|KAGGLE_KEY|kaggle kernels|kaggle datasets/i);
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

test("CRAFTORIA production workflow starts full Agnes generation only for explicit full commits or schedule",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.match(workflow,/paths:[\s\S]*scripts\/craftoria-agnes-production\.mjs/);
  assert.match(workflow,/contains\(github\.event\.head_commit\.message, '\[craftoria-full\]'\)/);
  assert.doesNotMatch(workflow,/kaggle/i);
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
test("CRAFTORIA Agnes production runs daily without Kaggle checkpoints",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.match(workflow,/schedule:[\s\S]*cron: "0 0 \* \* \*"/);
  assert.match(workflow,/Generate 48 original vertical AI scenes with Agnes/);
  assert.match(workflow,/AGNES_API_KEY/);
  assert.doesNotMatch(workflow,/kaggle/i);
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

test("CRAFTORIA has a manual one-clip Agnes API smoke test before full production",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-agnes-smoke.yml",import.meta.url),"utf8");
  const script=fs.readFileSync(new URL("../scripts/craftoria-agnes-smoke.mjs",import.meta.url),"utf8");
  assert.match(workflow,/workflow_dispatch/);
  assert.match(workflow,/AGNES_API_KEY/);
  assert.match(workflow,/craftoria-agnes-smoke-/);
  assert.match(script,/agnes-video-2\.5-flash/);
  assert.match(script,/seconds: "5"/);
  assert.match(script,/aspect_ratio: "9:16"/);
  assert.match(script,/duration < 4\.8/);
});

test("CRAFTORIA Agnes production shares bounded queue retries and restores verified scene checkpoints",()=>{
  const script=fs.readFileSync(new URL("../scripts/craftoria-agnes-production.mjs",import.meta.url),"utf8");
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  const retry=fs.readFileSync(new URL("../lib/agnes-api.js",import.meta.url),"utf8");
  assert.match(script,/requestAgnesJson/);
  assert.match(script,/validateSavedScene/);
  assert.match(script,/saveCheckpoint/);
  assert.match(script,/version: 2/);
  assert.ok(workflow.includes("checkpoint.version !== 2"));
  assert.ok(workflow.includes("job.package_run_id"));
  assert.ok(workflow.includes("job.package_run_attempt"));
  assert.ok(workflow.includes("checkpoint.completed"));
  assert.match(script,/Restored verified AI scene/);
  assert.ok(script.includes("submission-ledger.json"));
  assert.match(script,/status: "unknown"/);
  assert.match(script,/status: "submitted"/);
  assert.match(script,/submission ledger could not be parsed/);
  assert.match(script,/ledger.version !== 1/);
  assert.match(script,/Resuming existing .* task without creating a duplicate/);
  assert.match(script,/automatic resubmission is blocked/);
  assert.match(script,/Ambiguous provider task linked to its existing task ID/);
  assert.match(script,/User confirmed no provider task exists/);
  assert.match(workflow,/resolved_scene_index/);
  assert.match(workflow,/resolved_video_id/);
  assert.match(workflow,/resolved_scene_index requires resolved_video_id/);
  assert.match(workflow,/confirm_ambiguous_submission_retry/);
  assert.match(workflow,/Ambiguous Agnes resolution inputs require resume_run_id/);
  assert.ok(workflow.includes("submission-ledger.json"));
  assert.match(retry,/video_queue_full/);
  assert.match(retry,/retryNetworkErrors/);
  assert.match(retry,/retry budget exhausted/);
  assert.match(workflow,/resume_run_id/);
  assert.match(workflow,/actions\/download-artifact@v4/);
  assert.match(workflow,/merge-multiple: true/);
  assert.ok(workflow.includes('sourceRun.path !== ".github/workflows/craftoria-production.yml"'));
  assert.ok(workflow.includes('sourceRun.conclusion !== "failure"'));
  assert.ok(workflow.includes('sourceRun.head_branch !== "main"'));
  assert.match(workflow,/Source run has no unexpired resumable Agnes checkpoint artifact/);
  assert.match(workflow,/craftoria-agnes-diagnostics-/);
  assert.match(workflow,/scenes\//);
  assert.match(workflow,/if: failure\(\)/);
  assert.match(workflow,/craftoria_job\.json/);
});
test("CRAFTORIA smoke test uses the same bounded Agnes retry policy as production",()=>{
  const smoke=fs.readFileSync(new URL("../scripts/craftoria-agnes-smoke.mjs",import.meta.url),"utf8");
  assert.match(smoke,/requestAgnesJson/);
  assert.match(smoke,/maxAttempts: 7/);
  assert.match(smoke,/maxElapsedMs: 8 \* 60 \* 1000/);
});

test("CRAFTORIA watchdog automatically resumes only transient Agnes failures with bounded retries",()=>{
  const recovery=fs.readFileSync(new URL("../.github/workflows/recovery.yml",import.meta.url),"utf8");
  const production=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.match(recovery,/Resume failed Agnes production after transient provider queue errors/);
  assert.match(recovery,/video_queue_full/);
  assert.match(recovery,/video_provider: process\.env\.CRAFTORIA_VIDEO_PROVIDER \|\| detectedProvider/);
  assert.ok(recovery.includes("(?:Agnes|BigModel) video create scene .*HTTP (408|425|429|500|502|503|504)"));
  assert.ok(recovery.includes("(?:Agnes|BigModel) video poll scene .*HTTP (408|425|429|500|502|503|504)|(?:Agnes|BigModel) video poll scene .* (fetch failed|network|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|timeout)|(?:Agnes|BigModel) scene .* (did not complete with a downloadable URL|download failed: HTTP (408|425|429|500|502|503|504)|download network error)"));
  assert.match(recovery,/resumeCount >= 2/);
  assert.match(recovery,/resume_run_id/);
  assert.match(recovery,/resume_run_attempt/);
  assert.match(recovery,/actions\/workflows\/craftoria-production\.yml\/dispatches/);
  assert.match(recovery,/latest\.conclusion !== "failure"/);
  assert.match(recovery,/\["schedule", "workflow_dispatch"\]\.includes\(run\.event\)/);
  assert.match(recovery,/Ignore skipped push-triggered workflow runs/);
  assert.match(production,/resume_count/);
  assert.match(production,/resume_run_attempt/);
  assert.match(production,/craftoria-agnes-diagnostics-/);
});

test("CRAFTORIA public worker is blocked until the private YouTube test is approved",()=>{
  const worker=fs.readFileSync(new URL("../.github/workflows/cloud-runner.yml",import.meta.url),"utf8");
  const privateTest=fs.readFileSync(new URL("../.github/workflows/craftoria-test-upload.yml",import.meta.url),"utf8");
  const privateUploadScript=fs.readFileSync(new URL("../scripts/craftoria-test-upload.mjs",import.meta.url),"utf8");
  assert.match(worker,/CRAFTORIA_PUBLIC_RELEASE_APPROVED: \$\{\{ vars\.CRAFTORIA_PUBLIC_RELEASE_APPROVED \}\}/);
  assert.match(worker,/process\.env\.CRAFTORIA_PUBLIC_RELEASE_APPROVED !== "true"/);
  assert.match(worker,/enabled=false\\npipeline_ready=false/);
  assert.match(worker,/özel YouTube test yüklemesi tamamlanıp/);
  assert.match(privateTest,/workflow_dispatch/);
  assert.match(privateTest,/source_run_id/);
  assert.match(privateUploadScript,/privacyStatus:"private"/);
  assert.match(privateUploadScript,/processingStatus==="succeeded"/);
});

test("CRAFTORIA BigModel provider has a manual smoke workflow and uses the documented async API",()=>{
  const workflow=fs.readFileSync(new URL("../.github/workflows/craftoria-bigmodel-smoke.yml",import.meta.url),"utf8");
  const script=fs.readFileSync(new URL("../scripts/craftoria-bigmodel-smoke.mjs",import.meta.url),"utf8");
  const production=fs.readFileSync(new URL("../scripts/craftoria-agnes-production.mjs",import.meta.url),"utf8");
  assert.match(workflow,/workflow_dispatch/);
  assert.match(workflow,/ZHIPU_API_KEY/);
  assert.match(script,/cogvideox-flash/);
  assert.match(script,/videos\/generations/);
  assert.match(script,/async-result/);
  assert.match(script,/video_result\?\.\[0\]\?\.url/);
  assert.match(production,/https:\/\/open\.bigmodel\.cn\/api\/paas\/v4\/videos\/generations/);
  assert.match(production,/https:\/\/open\.bigmodel\.cn\/api\/paas\/v4\/async-result/);
  assert.match(production,/provider, video_id/);
  assert.match(production,/selectedProvider/);
  assert.ok(production.includes('existingSubmission ? "agnes"'));
  const productionWorkflow=fs.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.ok(productionWorkflow.includes("vars.CRAFTORIA_VIDEO_PROVIDER"));
});

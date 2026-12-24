import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { requestAgnesJson } from "../lib/agnes-api.js";

const BASE = (process.env.AGNES_BASE_URL || "https://apihub.agnes-ai.com/v1").replace(/\/$/, "");
const MODEL = "agnes-video-2.5-flash";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = async file => crypto.createHash("sha256").update(await fs.readFile(file)).digest("hex");

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => stdout += chunk);
    child.stderr.on("data", chunk => stderr += chunk);
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve(stdout) : reject(new Error(stderr || command + " exited " + code)));
  });
}

async function requestJson(url, options = {}, label = "Agnes API") {
  return requestAgnesJson(url, options, {
    label,
    maxAttempts: 7,
    baseDelayMs: 10000,
    maxDelayMs: 120000,
    maxElapsedMs: 8 * 60 * 1000,
    timeoutMs: 90000,
    retryNetworkErrors: String(options.method || "GET").toUpperCase() !== "POST",
    onRetry: event => console.warn("Agnes geçici kapasite/ağ hatası; güvenli tekrar denenecek:", {
      label, attempt: event.attempt, nextAttempt: event.nextAttempt,
      delaySeconds: Math.ceil(event.delayMs / 1000), status: event.status, code: event.providerCode
    })
  });
}

function findVideoId(data) {
  return data?.video_id || data?.data?.video_id || data?.id || data?.data?.id || data?.task_id || data?.data?.task_id || "";
}

const promptHash = value => crypto.createHash("sha256").update(String(value)).digest("hex");

async function saveSubmissionLedger(file, ledger) {
  const temporary = file + ".tmp";
  await fs.writeFile(temporary, JSON.stringify(ledger, null, 2));
  await fs.rename(temporary, file);
}

async function validateSavedScene(scene, prompt, expectedFile, outputDir) {
  if (!scene || scene.file !== expectedFile || scene.prompt !== prompt || !/^[a-f0-9]{64}$/i.test(String(scene.sha256 || ""))) return null;
  const file = path.join(outputDir, "scenes", expectedFile);
  try {
    const stat = await fs.stat(file);
    if (stat.size < 10000 || await hash(file) !== scene.sha256) return null;
    const raw = await run("ffprobe", ["-v","error","-show_entries","format=duration:stream=codec_type,width,height","-of","json",file]);
    const probe = JSON.parse(raw), stream = (probe.streams || []).find(item => item.codec_type === "video");
    const duration = Number(probe.format?.duration || 0);
    const width = Number(stream?.width || 0), height = Number(stream?.height || 0);
    if (!stream || duration < 4.8 || duration > 5.2 || !height || Math.abs(width / height - 9 / 16) > 0.03) return null;
    return scene;
  } catch {
    return null;
  }
}

async function saveCheckpoint(file, scenes) {
  const temporary = file + ".tmp";
  await fs.writeFile(temporary, JSON.stringify({ version: 2, completed: scenes.filter(Boolean).length, total: 48, scenes }, null, 2));
  await fs.rename(temporary, file);
}

async function generateOne(prompt, index, outputFile, _apiKey, ledger, ledgerPath, existingSubmission = null) {
  const provider = existingSubmission?.provider || (existingSubmission ? "agnes" : (process.env.VIDEO_PROVIDER || "agnes"));
  if (process.env.CRAFTORIA_FREE_ONLY === "true" && provider !== "agnes") throw new Error("CRAFTORIA_FREE_ONLY is enabled; saved alternate-provider tasks cannot be resumed.");
  if (!["agnes", "bigmodel"].includes(provider)) throw new Error("Unsupported CRAFTORIA VIDEO_PROVIDER: " + provider);
  const providerKey = provider === "bigmodel" ? process.env.ZHIPU_API_KEY : process.env.AGNES_API_KEY;
  if (!providerKey) throw new Error(provider === "bigmodel"
    ? "ZHIPU_API_KEY secret is missing. Add the BigModel API key before selecting the BigModel provider."
    : "AGNES_API_KEY secret is missing. Add the Agnes API key before selecting the Agnes provider.");
  const key = String(index);
  const digest = promptHash(prompt);
  const videoId = existingSubmission?.video_id || "";
  const model = provider === "bigmodel" ? "cogvideox-flash" : "agnes-video-2.5-flash";
  const providerSuffix = ". Vertical 9:16 realistic workshop macro; hands/tools only; no faces, text, logos or watermark.";
  const maxBigModelPromptLength = 512 - providerSuffix.length;
  const bigModelBasePrompt = prompt.length > maxBigModelPromptLength
    ? prompt.slice(0, maxBigModelPromptLength).replace(/\s+\S*$/, "").trimEnd()
    : prompt;
  const providerPrompt = provider === "bigmodel"
    ? bigModelBasePrompt + providerSuffix
    : prompt + ". Vertical 9:16 portrait composition, realistic documentary macro cinematography, authentic workshop, natural hands and tools only, no faces, no text, no logos, no watermark.";
  if (provider === "bigmodel" && providerPrompt.length > 512) throw new Error("BigModel CogVideoX-Flash prompt length exceeded the documented 512-character limit.");

  if (existingSubmission && (existingSubmission.status !== "submitted" || existingSubmission.prompt_sha256 !== digest || !videoId)) {
    throw new Error("CRAFTORIA scene " + index + " has an unresolved/invalid " + provider + " submission record; inspect the provider dashboard before clearing the submission ledger.");
  }

  if (!videoId) {
    ledger.scenes[key] = { status: "submitting", provider, prompt_sha256: digest, submitted_at: new Date().toISOString() };
    await saveSubmissionLedger(ledgerPath, ledger);
    let created;
    try {
      const createUrl = provider === "bigmodel"
        ? "https://open.bigmodel.cn/api/paas/v4/videos/generations"
        : BASE + "/videos";
      const body = provider === "bigmodel"
        ? { model, prompt: providerPrompt, size: "1080x1920", fps: 30 }
        : { model, prompt: providerPrompt, mode: "text", seconds: "5", size: "720P", aspect_ratio: "9:16", n: 1 };
      created = await requestJson(createUrl, {
        method: "POST",
        headers: { Authorization: "Bearer " + providerKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body)
      }, provider + " video create scene " + index);
    } catch (error) {
      const message = String(error?.message || error);
      if (/video_queue_full|HTTP 429|HTTP 503/i.test(message)) {
        delete ledger.scenes[key];
        console.warn(provider + " rejected scene submission due to queue/rate limit; safe to retry after cooldown:", index);
      } else {
        ledger.scenes[key] = { status: "unknown", provider, prompt_sha256: digest, submitted_at: ledger.scenes[key].submitted_at, reason: message.slice(0, 500) };
        console.error(provider + " scene submission outcome is ambiguous; this scene will not be submitted again automatically:", index);
      }
      await saveSubmissionLedger(ledgerPath, ledger);
      throw error;
    }

    const acceptedId = findVideoId(created);
    if (!acceptedId) {
      ledger.scenes[key] = { status: "unknown", provider, prompt_sha256: digest, submitted_at: ledger.scenes[key].submitted_at, reason: provider + " create response did not contain a task ID." };
      await saveSubmissionLedger(ledgerPath, ledger);
      throw new Error(provider + " scene " + index + " response did not include a task ID; refusing an automatic duplicate submission: " + JSON.stringify(created).slice(0, 1200));
    }

    ledger.scenes[key] = { status: "submitted", provider, video_id: acceptedId, prompt_sha256: digest, submitted_at: ledger.scenes[key].submitted_at };
    await saveSubmissionLedger(ledgerPath, ledger);
    console.log(provider + " job accepted:", index + "/48", "task_id:", acceptedId);
    return await pollAndDownload(provider, model, providerKey, acceptedId, prompt, index, outputFile, ledger, ledgerPath);
  }

  console.log("Resuming existing " + provider + " task without creating a duplicate:", index + "/48", "task_id:", videoId);
  return await pollAndDownload(provider, model, providerKey, videoId, prompt, index, outputFile, ledger, ledgerPath);
}

async function pollAndDownload(provider, model, providerKey, videoId, prompt, index, outputFile, ledger, ledgerPath) {
  const key = String(index);
  const deadline = Date.now() + 18 * 60 * 1000;
  let result = null;
  while (Date.now() < deadline) {
    await sleep(12000);
    try {
      const pollUrl = provider === "bigmodel"
        ? "https://open.bigmodel.cn/api/paas/v4/async-result/" + encodeURIComponent(videoId)
        : "https://apihub.agnes-ai.com/agnesapi?video_id=" + encodeURIComponent(videoId) + "&model_name=" + encodeURIComponent(model);
      result = await requestJson(pollUrl, {
        headers: { Authorization: "Bearer " + providerKey, Accept: "application/json" }
      }, provider + " video poll scene " + index);
    } catch (error) {
      throw new Error(provider + " video poll scene " + index + " failed while checking existing task " + videoId + ": " + String(error?.message || error));
    }
    const rawStatus = provider === "bigmodel"
      ? result?.task_status
      : (result?.status || result?.data?.status);
    const status = String(rawStatus || "").toLowerCase();
    if (provider === "bigmodel" ? status === "success" : ["completed", "success", "succeeded"].includes(status)) break;
    if (provider === "bigmodel" ? status === "fail" : ["failed", "error", "cancelled"].includes(status)) {
      delete ledger.scenes[key];
      await saveSubmissionLedger(ledgerPath, ledger);
      throw new Error(provider + " scene " + index + " reached terminal status " + status + "; a new generation may be attempted on the next run: " + JSON.stringify(result).slice(0, 1500));
    }
    console.log(provider + " scene status:", index + "/48", status || "pending");
  }
  const videoUrl = provider === "bigmodel"
    ? (result?.video_result?.[0]?.url || "")
    : (result?.url || result?.data?.url || result?.video_url || result?.data?.video_url || "");
  if (!videoUrl) throw new Error(provider + " scene " + index + " did not complete with a downloadable URL. Existing task ID is preserved for safe continuation: " + JSON.stringify(result).slice(0, 1500));
  let response;
  try {
    response = await fetch(videoUrl, { signal: AbortSignal.timeout(180000) });
  } catch (error) {
    throw new Error(provider + " scene " + index + " download network error for existing task " + videoId + ": " + String(error?.message || error));
  }
  if (!response.ok) throw new Error(provider + " scene " + index + " download failed: HTTP " + response.status + ". Existing task ID is preserved for safe continuation.");
  await fs.writeFile(outputFile, Buffer.from(await response.arrayBuffer()));
  const stat = await fs.stat(outputFile);
  if (stat.size < 10000) throw new Error(provider + " scene " + index + " file is unexpectedly small (" + stat.size + " bytes). Existing task ID is preserved.");
  const probeRaw = await run("ffprobe", ["-v","error","-show_entries","format=duration:stream=codec_type,width,height","-of","json",outputFile]);
  const probe = JSON.parse(probeRaw), stream = (probe.streams || []).find(item => item.codec_type === "video");
  const duration = Number(probe.format?.duration || 0);
  const width = Number(stream?.width || 0), height = Number(stream?.height || 0);
  if (!stream || duration < 4.8 || duration > 5.2 || !height || Math.abs(width / height - 9 / 16) > 0.03) {
    delete ledger.scenes[key];
    await saveSubmissionLedger(ledgerPath, ledger);
    throw new Error(provider + " scene " + index + " failed media validation; terminal asset discarded and may be regenerated: " + JSON.stringify({ duration, width, height, bytes: stat.size }));
  }
  return { file: path.basename(outputFile), duration_seconds: 5, prompt, sha256: await hash(outputFile) };
}

const arg = name => { const i = process.argv.indexOf("--" + name); return i >= 0 ? process.argv[i + 1] : ""; };
const jobPath = path.resolve(arg("job"));
const outputDir = path.resolve(arg("output"));
const audioPath = path.resolve(arg("audio"));
const selectedProvider = process.env.VIDEO_PROVIDER || "agnes";
if (process.env.CRAFTORIA_FREE_ONLY === "true" && selectedProvider !== "agnes") throw new Error("CRAFTORIA_FREE_ONLY is enabled; alternate/paid providers are blocked.");
if (!["agnes", "bigmodel"].includes(selectedProvider)) throw new Error("Unsupported VIDEO_PROVIDER.");
const apiKey = selectedProvider === "bigmodel" ? process.env.ZHIPU_API_KEY : process.env.AGNES_API_KEY;
if (!apiKey) throw new Error(selectedProvider === "bigmodel"
  ? "ZHIPU_API_KEY secret is missing. Add the BigModel API key to GitHub Actions secrets."
  : "AGNES_API_KEY secret is missing. Add the Agnes API key to GitHub Actions secrets.");
if (!jobPath || !outputDir || !audioPath) throw new Error("Usage: node scripts/craftoria-agnes-production.mjs --job PATH --audio PATH --output DIR");
const job = JSON.parse(await fs.readFile(jobPath, "utf8"));
if (!Array.isArray(job.ai_scene_prompts) || job.ai_scene_prompts.length !== 48) throw new Error("CRAFTORIA requires exactly 48 scene prompts.");
if (!Array.isArray(job.short_segments) || job.short_segments.length !== 4) throw new Error("CRAFTORIA requires exactly four Shorts highlights.");
await fs.mkdir(path.join(outputDir, "scenes"), { recursive: true });
await fs.copyFile(audioPath, path.join(outputDir, "workshop-audio.wav"));
const savedJobPath = path.join(outputDir, "craftoria_job.json");
await fs.copyFile(jobPath, savedJobPath);
const checkpointPath = path.join(outputDir, "scene-checkpoint.json");
const submissionLedgerPath = path.join(outputDir, "submission-ledger.json");
const audioInfo = job.audio || {};
const savedCheckpoint = await fs.readFile(checkpointPath, "utf8").then(JSON.parse).catch(() => null);
const savedScenes = Array.isArray(savedCheckpoint?.scenes) ? savedCheckpoint.scenes : [];
let ledger;
try {
  ledger = JSON.parse(await fs.readFile(submissionLedgerPath, "utf8"));
} catch (error) {
  if (error?.code !== "ENOENT") throw new Error("CRAFTORIA submission ledger could not be parsed; refusing unsafe scene resubmission: " + String(error?.message || error));
  ledger = { version: 1, scenes: {} };
}
if (ledger.version !== 1 || !ledger.scenes || typeof ledger.scenes !== "object" || Array.isArray(ledger.scenes)) {
  throw new Error("CRAFTORIA submission ledger is invalid or unsupported; refusing unsafe scene resubmission.");
}
const unresolved = Object.entries(ledger.scenes).filter(([, entry]) => entry?.status === "unknown" || entry?.status === "submitting");
const resolvedSceneIndex = String(process.env.RESOLVED_SCENE_INDEX || "");
const resolvedVideoId = String(process.env.RESOLVED_VIDEO_ID || "");
const confirmNoTaskExists = process.env.CONFIRM_AMBIGUOUS_SUBMISSION_RETRY === "true";
if (unresolved.length) {
  if (resolvedVideoId) {
    if (unresolved.length !== 1 || unresolved[0][0] !== resolvedSceneIndex || !/^[A-Za-z0-9_-]{6,256}$/.test(resolvedVideoId)) {
      throw new Error("Manual provider resolution must identify the single unresolved scene and its existing task ID.");
    }
    ledger.scenes[resolvedSceneIndex] = {
      ...ledger.scenes[resolvedSceneIndex],
      status: "submitted",
      video_id: resolvedVideoId,
      provider: ledger.scenes[resolvedSceneIndex]?.provider || "agnes",
      manually_resolved_at: new Date().toISOString()
    };
    console.log("Ambiguous provider task linked to its existing task ID; continuing without a new generation request:", resolvedSceneIndex);
  } else if (confirmNoTaskExists) {
    if (unresolved.length !== 1) throw new Error("Manual retry confirmation only supports one unresolved Agnes scene at a time.");
    delete ledger.scenes[unresolved[0][0]];
    console.warn("User confirmed no provider task exists for unresolved scene; a new generation submission is now permitted:", unresolved[0][0]);
  } else {
    throw new Error("Ambiguous provider task outcome requires manual resolution: provide the existing scene/video_id or confirm that the selected provider dashboard contains no task.");
  }
} else if (resolvedVideoId || resolvedSceneIndex || confirmNoTaskExists) {
  throw new Error("Manual ambiguous-task resolution inputs were supplied, but the restored checkpoint has no unresolved Agnes submission.");
}
await saveSubmissionLedger(submissionLedgerPath, ledger);
const scenes = [];
for (let i = 0; i < job.ai_scene_prompts.length; i++) {
  const prompt = String(job.ai_scene_prompts[i] || "").trim();
  if (prompt.length < 20 || !/no faces?/i.test(prompt) || !/no text/i.test(prompt)) throw new Error("CRAFTORIA scene prompt " + (i + 1) + " is missing no-face/no-text safety constraints.");
  const key = String(i + 1);
  const expectedFile = "scene-" + String(i + 1).padStart(3, "0") + ".mp4";
  const cached = await validateSavedScene(savedScenes[i], prompt, expectedFile, outputDir);
  if (cached) {
    scenes[i] = cached;
    delete ledger.scenes[key];
    console.log("Restored verified AI scene:", (i + 1) + "/48", cached.sha256);
    continue;
  }
  const pending = ledger.scenes[key];
  if (pending && pending.prompt_sha256 !== promptHash(prompt)) throw new Error("CRAFTORIA scene " + (i + 1) + " submission ledger belongs to a different prompt; manual review required.");
  if (pending && (pending.status === "unknown" || pending.status === "submitting")) {
    throw new Error("CRAFTORIA scene " + (i + 1) + " has an ambiguous provider submission outcome. Check the selected provider task dashboard before clearing submission-ledger.json; automatic resubmission is blocked to prevent duplicate quota usage.");
  }
  if (pending && (pending.status !== "submitted" || !pending.video_id)) throw new Error("CRAFTORIA scene " + (i + 1) + " has an invalid provider submission ledger entry.");
}
await saveCheckpoint(checkpointPath, scenes);
await saveSubmissionLedger(submissionLedgerPath, ledger);
let lastSubmissionAt = 0;
for (let i = 0; i < job.ai_scene_prompts.length; i++) {
  const prompt = String(job.ai_scene_prompts[i] || "").trim();
  const key = String(i + 1);
  const expectedFile = "scene-" + String(i + 1).padStart(3, "0") + ".mp4";
  if (scenes[i]?.file === expectedFile && scenes[i]?.prompt === prompt) continue;
  const existingSubmission = ledger.scenes[key] || null;
  const wait = existingSubmission ? 0 : Math.max(0, 65000 - (Date.now() - lastSubmissionAt));
  if (wait) await sleep(wait);
  const file = path.join(outputDir, "scenes", expectedFile);
  if (!existingSubmission) lastSubmissionAt = Date.now();
  const scene = await generateOne(prompt, i + 1, file, apiKey, ledger, submissionLedgerPath, existingSubmission);
  scenes[i] = scene;
  await saveCheckpoint(checkpointPath, scenes);
  delete ledger.scenes[key];
  await saveSubmissionLedger(submissionLedgerPath, ledger);
  console.log("Validated AI scene:", i + 1 + "/48", scene.duration_seconds.toFixed(2) + "s", scene.sha256);
}
const audioFile = path.join(outputDir, "workshop-audio.wav");
const audioStat = await fs.stat(audioFile);
if (audioStat.size < 10000) throw new Error("CRAFTORIA workshop audio is missing or empty.");
const manifest = {
  project: "CRAFTORIA",
  format: "9:16",
  target_duration_seconds: 240,
  scenes,
  shorts: job.short_segments.map(item => ({ start_seconds: Number(item.start_seconds ?? item.start), hook: String(item.hook || "") })),
  audio: {
    file: "workshop-audio.wav",
    sha256: await hash(audioFile),
    license: audioInfo.license || "CC0",
    source_url: audioInfo.source_url || "",
    attribution: audioInfo.attribution || "CC0 workshop recording; no attribution required."
  }
};
await fs.writeFile(path.join(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2));
const finalJob = { ...job, package_run_id: String(process.env.GITHUB_RUN_ID || Date.now()), package_run_attempt: Number(process.env.GITHUB_RUN_ATTEMPT || 1) };
await fs.writeFile(path.join(outputDir, "craftoria_job.json"), JSON.stringify(finalJob, null, 2));
console.log("CRAFTORIA " + selectedProvider + " AI scene generation completed:", scenes.length + "/48");

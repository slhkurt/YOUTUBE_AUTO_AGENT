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

async function generateOne(prompt, index, outputFile, apiKey, ledger, ledgerPath, existingSubmission = null) {
  const body = {
    model: MODEL,
    prompt: prompt + ". Vertical 9:16 portrait composition, realistic documentary macro cinematography, authentic woodworking workshop, natural hands and tools only, no faces, no text, no logos, no watermark.",
    mode: "text",
    seconds: "5",
    size: "720P",
    aspect_ratio: "9:16",
    n: 1
  };
  const key = String(index);
  const digest = promptHash(prompt);
  let videoId = existingSubmission?.video_id || "";

  if (existingSubmission && (existingSubmission.status !== "submitted" || existingSubmission.prompt_sha256 !== digest || !videoId)) {
    throw new Error("CRAFTORIA scene " + index + " has an unresolved/invalid Agnes submission record; inspect the Agnes dashboard before clearing the submission ledger.");
  }

  if (!videoId) {
    ledger.scenes[key] = { status: "submitting", prompt_sha256: digest, submitted_at: new Date().toISOString() };
    await saveSubmissionLedger(ledgerPath, ledger);
    let created;
    try {
      created = await requestJson(BASE + "/videos", {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body)
      }, "Agnes video create scene " + index);
    } catch (error) {
      const message = String(error?.message || error);
      if (/video_queue_full|HTTP 429/i.test(message)) {
        delete ledger.scenes[key];
        console.warn("Agnes rejected scene submission due to queue/rate limit; safe to retry after cooldown:", index);
      } else {
        ledger.scenes[key] = { status: "unknown", prompt_sha256: digest, submitted_at: ledger.scenes[key].submitted_at, reason: message.slice(0, 500) };
        console.error("Agnes scene submission outcome is ambiguous; this scene will not be submitted again automatically:", index);
      }
      await saveSubmissionLedger(ledgerPath, ledger);
      throw error;
    }

    videoId = findVideoId(created);
    if (!videoId) {
      ledger.scenes[key] = { status: "unknown", prompt_sha256: digest, submitted_at: ledger.scenes[key].submitted_at, reason: "Agnes create response did not contain video_id." };
      await saveSubmissionLedger(ledgerPath, ledger);
      throw new Error("Agnes scene " + index + " response did not include video_id; refusing an automatic duplicate submission: " + JSON.stringify(created).slice(0, 1200));
    }

    ledger.scenes[key] = { status: "submitted", video_id: videoId, prompt_sha256: digest, submitted_at: ledger.scenes[key].submitted_at };
    await saveSubmissionLedger(ledgerPath, ledger);
    console.log("Agnes job accepted:", index + "/48", "video_id:", videoId);
  } else {
    console.log("Resuming existing Agnes task without creating a duplicate:", index + "/48", "video_id:", videoId);
  }

  const deadline = Date.now() + 18 * 60 * 1000;
  let result = null;
  while (Date.now() < deadline) {
    await sleep(12000);
    try {
      result = await requestJson("https://apihub.agnes-ai.com/agnesapi?video_id=" + encodeURIComponent(videoId) + "&model_name=" + encodeURIComponent(MODEL), {
        headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" }
      }, "Agnes video poll scene " + index);
    } catch (error) {
      throw new Error("Agnes video poll scene " + index + " failed while checking the existing video_id " + videoId + ": " + String(error?.message || error));
    }
    const status = String(result?.status || result?.data?.status || "").toLowerCase();
    if (status === "completed" || status === "success" || status === "succeeded") break;
    if (status === "failed" || status === "error" || status === "cancelled") {
      delete ledger.scenes[key];
      await saveSubmissionLedger(ledgerPath, ledger);
      throw new Error("Agnes scene " + index + " reached terminal status " + status + "; a new generation may be attempted on the next run: " + JSON.stringify(result).slice(0, 1500));
    }
    console.log("Agnes scene status:", index + "/48", status || "pending");
  }
  const videoUrl = result?.url || result?.data?.url || result?.video_url || result?.data?.video_url;
  if (!videoUrl) throw new Error("Agnes scene " + index + " did not complete with a downloadable URL. Existing video_id is preserved for safe continuation: " + JSON.stringify(result).slice(0, 1500));
  let response;
  try {
    response = await fetch(videoUrl, { signal: AbortSignal.timeout(180000) });
  } catch (error) {
    throw new Error("Agnes scene " + index + " download network error for existing video_id " + videoId + ": " + String(error?.message || error));
  }
  if (!response.ok) throw new Error("Agnes scene " + index + " download failed: HTTP " + response.status + ". Existing video_id is preserved for safe continuation.");
  await fs.writeFile(outputFile, Buffer.from(await response.arrayBuffer()));
  const stat = await fs.stat(outputFile);
  if (stat.size < 10000) throw new Error("Agnes scene " + index + " file is unexpectedly small (" + stat.size + " bytes). Existing video_id is preserved.");
  const probeRaw = await run("ffprobe", ["-v","error","-show_entries","format=duration:stream=codec_type,width,height","-of","json",outputFile]);
  const probe = JSON.parse(probeRaw), stream = (probe.streams || []).find(item => item.codec_type === "video");
  const duration = Number(probe.format?.duration || 0);
  const width = Number(stream?.width || 0), height = Number(stream?.height || 0);
  if (!stream || duration < 4.8 || duration > 5.2 || !height || Math.abs(width / height - 9 / 16) > 0.03) {
    delete ledger.scenes[key];
    await saveSubmissionLedger(ledgerPath, ledger);
    throw new Error("Agnes scene " + index + " failed media validation; terminal asset discarded and may be regenerated: " + JSON.stringify({ duration, width, height, bytes: stat.size }));
  }
  return { file: path.basename(outputFile), duration_seconds: 5, prompt, sha256: await hash(outputFile) };
}

const arg = name => { const i = process.argv.indexOf("--" + name); return i >= 0 ? process.argv[i + 1] : ""; };
const jobPath = path.resolve(arg("job"));
const outputDir = path.resolve(arg("output"));
const audioPath = path.resolve(arg("audio"));
const apiKey = process.env.AGNES_API_KEY;
if (!apiKey) throw new Error("AGNES_API_KEY secret is missing. Add a free Agnes API key to GitHub Actions secrets.");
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
      throw new Error("Manual Agnes resolution must identify the single unresolved scene and its existing video_id.");
    }
    ledger.scenes[resolvedSceneIndex] = {
      ...ledger.scenes[resolvedSceneIndex],
      status: "submitted",
      video_id: resolvedVideoId,
      manually_resolved_at: new Date().toISOString()
    };
    console.log("Ambiguous Agnes task linked to its existing video_id; continuing without a new generation request:", resolvedSceneIndex);
  } else if (confirmNoTaskExists) {
    if (unresolved.length !== 1) throw new Error("Manual retry confirmation only supports one unresolved Agnes scene at a time.");
    delete ledger.scenes[unresolved[0][0]];
    console.warn("User confirmed no Agnes task exists for unresolved scene; a new generation submission is now permitted:", unresolved[0][0]);
  } else {
    throw new Error("Ambiguous Agnes task outcome requires manual resolution: provide the existing scene/video_id or confirm that the Agnes dashboard contains no task.");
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
    throw new Error("CRAFTORIA scene " + (i + 1) + " has an ambiguous Agnes submission outcome. Check the Agnes task dashboard before clearing submission-ledger.json; automatic resubmission is blocked to prevent duplicate quota usage.");
  }
  if (pending && (pending.status !== "submitted" || !pending.video_id)) throw new Error("CRAFTORIA scene " + (i + 1) + " has an invalid Agnes submission ledger entry.");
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
console.log("CRAFTORIA Agnes AI scene generation completed:", scenes.length + "/48");

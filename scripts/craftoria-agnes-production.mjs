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
  await fs.writeFile(temporary, JSON.stringify({ completed: scenes.length, total: 48, scenes }, null, 2));
  await fs.rename(temporary, file);
}

async function generateOne(prompt, index, outputFile, apiKey) {
  const body = {
    model: MODEL,
    prompt: prompt + ". Vertical 9:16 portrait composition, realistic documentary macro cinematography, authentic woodworking workshop, natural hands and tools only, no faces, no text, no logos, no watermark.",
    mode: "text",
    seconds: "5",
    size: "720P",
    aspect_ratio: "9:16",
    n: 1
  };
  const created = await requestJson(BASE + "/videos", {
    method: "POST",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body)
  }, "Agnes video create scene " + index);
  const videoId = findVideoId(created);
  if (!videoId) throw new Error("Agnes scene " + index + " response did not include video_id: " + JSON.stringify(created).slice(0, 1200));
  console.log("Agnes job accepted:", index + "/48", "video_id:", videoId);
  const deadline = Date.now() + 18 * 60 * 1000;
  let result = null;
  while (Date.now() < deadline) {
    await sleep(12000);
    result = await requestJson("https://apihub.agnes-ai.com/agnesapi?video_id=" + encodeURIComponent(videoId) + "&model_name=" + encodeURIComponent(MODEL), {
      headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" }
    }, "Agnes video poll scene " + index);
    const status = String(result?.status || result?.data?.status || "").toLowerCase();
    if (status === "completed" || status === "success" || status === "succeeded") break;
    if (status === "failed" || status === "error" || status === "cancelled") {
      throw new Error("Agnes scene " + index + " failed: " + JSON.stringify(result).slice(0, 1500));
    }
    console.log("Agnes scene status:", index + "/48", status || "pending");
  }
  const videoUrl = result?.url || result?.data?.url || result?.video_url || result?.data?.video_url;
  if (!videoUrl) throw new Error("Agnes scene " + index + " did not complete with a downloadable URL: " + JSON.stringify(result).slice(0, 1500));
  const response = await fetch(videoUrl, { signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error("Agnes scene " + index + " download failed: HTTP " + response.status);
  await fs.writeFile(outputFile, Buffer.from(await response.arrayBuffer()));
  const stat = await fs.stat(outputFile);
  if (stat.size < 10000) throw new Error("Agnes scene " + index + " file is unexpectedly small (" + stat.size + " bytes)");
  const probeRaw = await run("ffprobe", ["-v","error","-show_entries","format=duration:stream=codec_type,width,height","-of","json",outputFile]);
  const probe = JSON.parse(probeRaw), stream = (probe.streams || []).find(item => item.codec_type === "video");
  const duration = Number(probe.format?.duration || 0);
  const width = Number(stream?.width || 0), height = Number(stream?.height || 0);
  if (!stream || duration < 4.8 || duration > 5.2 || !height || Math.abs(width / height - 9 / 16) > 0.03) {
    throw new Error("Agnes scene " + index + " failed media validation: " + JSON.stringify({ duration, width, height, bytes: stat.size }));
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
const audioInfo = job.audio || {};
const savedCheckpoint = await fs.readFile(checkpointPath, "utf8").then(JSON.parse).catch(() => null);
const savedScenes = Array.isArray(savedCheckpoint?.scenes) ? savedCheckpoint.scenes : [];
const scenes = [];
for (let i = 0; i < job.ai_scene_prompts.length; i++) {
  const prompt = String(job.ai_scene_prompts[i] || "").trim();
  if (prompt.length < 20 || !/no faces?/i.test(prompt) || !/no text/i.test(prompt)) throw new Error("CRAFTORIA scene prompt " + (i + 1) + " is missing no-face/no-text safety constraints.");
  const expectedFile = "scene-" + String(i + 1).padStart(3, "0") + ".mp4";
  const cached = await validateSavedScene(savedScenes[i], prompt, expectedFile, outputDir);
  if (cached) {
    scenes.push(cached);
    console.log("Restored verified AI scene:", scenes.length + "/48", cached.sha256);
  }
}
await saveCheckpoint(checkpointPath, scenes);
let lastSubmissionAt = 0;
for (let i = 0; i < job.ai_scene_prompts.length; i++) {
  const prompt = String(job.ai_scene_prompts[i] || "").trim();
  const expectedFile = "scene-" + String(i + 1).padStart(3, "0") + ".mp4";
  if (scenes[i]?.file === expectedFile && scenes[i]?.prompt === prompt) continue;
  const wait = Math.max(0, 65000 - (Date.now() - lastSubmissionAt));
  if (wait) await sleep(wait);
  const file = path.join(outputDir, "scenes", expectedFile);
  lastSubmissionAt = Date.now();
  const scene = await generateOne(prompt, i + 1, file, apiKey);
  scenes[i] = scene;
  await saveCheckpoint(checkpointPath, scenes.filter(Boolean));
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

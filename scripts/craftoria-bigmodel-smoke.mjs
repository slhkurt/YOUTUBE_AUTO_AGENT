import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import { requestAgnesJson } from "../lib/agnes-api.js";

const key = process.env.ZHIPU_API_KEY;
if (!key) throw new Error("ZHIPU_API_KEY is missing.");
const base = "https://open.bigmodel.cn/api/paas/v4";
const model = "cogvideox-flash";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function requestJson(url, options = {}, label = "BigModel smoke test") {
  return requestAgnesJson(url, options, {
    label,
    maxAttempts: 6,
    baseDelayMs: 5000,
    maxDelayMs: 60000,
    maxElapsedMs: 5 * 60 * 1000,
    timeoutMs: 90000,
    retryNetworkErrors: String(options.method || "GET").toUpperCase() !== "POST",
    onRetry: event => console.warn("BigModel temporary capacity/rate error; retrying:", {
      attempt: event.attempt, nextAttempt: event.nextAttempt,
      delaySeconds: Math.ceil(event.delayMs / 1000), status: event.status, code: event.providerCode
    })
  });
}

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", x => out += x);
    child.stderr.on("data", x => err += x);
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve(out) : reject(new Error(err || command + " exited " + code)));
  });
}

const created = await requestJson(base + "/videos/generations", {
  method: "POST",
  headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify({
    model,
    prompt: "A realistic cinematic macro documentary shot of two hands carefully restoring a vintage wooden hand plane in a quiet woodworking workshop, brushing dust from the wooden body with a natural bristle brush, warm daylight, tactile wood grain, authentic hand tools, slow subtle camera movement, portrait composition, no face, no text, no logo, no watermark.",
    size: "1080x1920",
    fps: 30
  })
}, "BigModel CogVideoX-Flash create");

const taskId = created.id || created.task_id;
if (!taskId) throw new Error("BigModel did not return an async task id: " + JSON.stringify(created).slice(0, 1200));
console.log("BigModel accepted smoke-test task:", taskId);
const deadline = Date.now() + 18 * 60 * 1000;
let result;
while (Date.now() < deadline) {
  await sleep(10000);
  result = await requestJson(base + "/async-result/" + encodeURIComponent(taskId), {
    headers: { Authorization: "Bearer " + key, Accept: "application/json" }
  }, "BigModel CogVideoX-Flash poll");
  const status = String(result.task_status || "").toLowerCase();
  console.log("BigModel smoke-test status:", status || "pending");
  if (status === "success") break;
  if (status === "fail") throw new Error("BigModel smoke-test failed: " + JSON.stringify(result).slice(0, 1200));
}
const videoUrl = result?.video_result?.[0]?.url;
if (!videoUrl) throw new Error("BigModel smoke test did not return a completed video URL: " + JSON.stringify(result).slice(0, 1200));
const response = await fetch(videoUrl, { signal: AbortSignal.timeout(180000) });
if (!response.ok) throw new Error("BigModel smoke-test download failed: HTTP " + response.status);
await fs.mkdir("smoke-output", { recursive: true });
const output = "smoke-output/craftoria-bigmodel-smoke.mp4";
await fs.writeFile(output, Buffer.from(await response.arrayBuffer()));
const raw = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", output]);
const info = JSON.parse(raw), video = (info.streams || []).find(x => x.codec_type === "video");
const duration = Number(info.format?.duration || 0), width = Number(video?.width || 0), height = Number(video?.height || 0);
if (!video || duration < 4.8 || duration > 5.2 || !height || Math.abs(width / height - 9 / 16) > 0.03) {
  throw new Error("BigModel smoke-test media failed 5s/9:16 validation: " + JSON.stringify({ duration, width, height }));
}
await fs.writeFile("smoke-output/report.json", JSON.stringify({
  ok: true, provider: "BigModel", model, task_id: taskId, duration, width, height, aspect_ratio: "9:16"
}, null, 2));
console.log("BigModel smoke-test passed:", JSON.stringify({ duration, width, height }));

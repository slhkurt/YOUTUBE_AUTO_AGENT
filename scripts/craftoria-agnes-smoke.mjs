import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import { requestAgnesJson } from "../lib/agnes-api.js";

const key = process.env.AGNES_API_KEY;
if (!key) throw new Error("AGNES_API_KEY is missing.");
const base = (process.env.AGNES_BASE_URL || "https://apihub.agnes-ai.com/v1").replace(/\/$/, "");
const model = "agnes-video-2.5-flash";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function json(url, options = {}) {
  return requestAgnesJson(url, options, {
    label: "Agnes smoke test",
    maxAttempts: 7,
    baseDelayMs: 10000,
    maxDelayMs: 120000,
    maxElapsedMs: 8 * 60 * 1000,
    timeoutMs: 90000,
    retryNetworkErrors: String(options.method || "GET").toUpperCase() !== "POST",
    onRetry: event => console.warn("Agnes smoke test geçici kapasite/ağ hatası; tekrar denenecek:", {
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
const created = await json(base + "/videos", {
  method: "POST",
  headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify({
    model, mode: "text", seconds: "5", size: "720P", aspect_ratio: "9:16", n: 1,
    prompt: "A realistic cinematic macro documentary shot of two hands restoring a vintage wooden hand plane in a bright quiet woodworking workshop, gently brushing dust from the wooden body with a soft natural bristle brush, warm daylight, tactile wood grain, authentic tools, slow subtle camera push-in, vertical portrait 9:16, no face, no text, no logo, no watermark."
  })
});
const videoId = created.video_id || created.data?.video_id || created.id || created.data?.id || created.task_id || created.data?.task_id;
if (!videoId) throw new Error("Agnes did not return a video_id: " + JSON.stringify(created).slice(0, 1200));
console.log("Agnes accepted smoke-test video:", videoId);
const deadline = Date.now() + 18 * 60 * 1000;
let result;
while (Date.now() < deadline) {
  await sleep(12000);
  result = await json("https://apihub.agnes-ai.com/agnesapi?video_id=" + encodeURIComponent(videoId) + "&model_name=" + encodeURIComponent(model), {
    headers: { Authorization: "Bearer " + key, Accept: "application/json" }
  });
  const status = String(result.status || result.data?.status || "").toLowerCase();
  console.log("Smoke-test status:", status || "pending");
  if (["completed","success","succeeded"].includes(status)) break;
  if (["failed","error","cancelled"].includes(status)) throw new Error("Agnes smoke-test failed: " + JSON.stringify(result).slice(0, 1200));
}
const url = result?.url || result?.data?.url || result?.video_url || result?.data?.video_url;
if (!url) throw new Error("Agnes smoke-test did not return a completed video URL.");
const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
if (!response.ok) throw new Error("Smoke-test video download failed: HTTP " + response.status);
await fs.mkdir("smoke-output", { recursive: true });
const output = "smoke-output/craftoria-agnes-smoke.mp4";
await fs.writeFile(output, Buffer.from(await response.arrayBuffer()));
const raw = await run("ffprobe", ["-v","error","-show_entries","format=duration:stream=codec_type,width,height","-of","json",output]);
const info = JSON.parse(raw), video = (info.streams || []).find(x => x.codec_type === "video");
const duration = Number(info.format?.duration || 0), width = Number(video?.width || 0), height = Number(video?.height || 0);
if (!video || duration < 4.8 || duration > 5.2 || !height || Math.abs(width / height - 9 / 16) > 0.03) {
  throw new Error("Smoke-test media failed 5s/9:16 validation: " + JSON.stringify({ duration, width, height }));
}
await fs.writeFile("smoke-output/report.json", JSON.stringify({ ok: true, provider: "Agnes AI", model, video_id: videoId, duration, width, height, aspect_ratio: "9:16" }, null, 2));
console.log("Agnes smoke-test passed:", JSON.stringify({ duration, width, height }));

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { assembleCraftoriaMaster } from "./craftoria-ai-pipeline.js";

function runProcess(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(command + " exited " + code)));
  });
}

async function probeMedia(file) {
  const raw = await new Promise((resolve, reject) => {
    const child = spawn("ffprobe", ["-v","error","-show_entries","format=duration:stream=codec_type,width,height","-of","json",file]);
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => stdout += chunk);
    child.stderr.on("data", chunk => stderr += chunk);
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve(stdout) : reject(new Error(stderr || "ffprobe exited " + code)));
  });
  const data = JSON.parse(raw), streams = data.streams || [];
  const video = streams.find(stream => stream.codec_type === "video");
  const width = Number(video?.width || 0), height = Number(video?.height || 0);
  return { duration: Number(data.format?.duration || 0), hasVideo: Boolean(video), hasAudio: streams.some(stream => stream.codec_type === "audio"), width, height, aspectRatio: height ? width / height : 0 };
}

async function hashFile(file) {
  return crypto.createHash("sha256").update(await fs.readFile(file)).digest("hex");
}

export async function renderCraftoriaPackage({ manifestPath, outputDir, workDir, run = runProcess, probe = probeMedia }) {
  await fs.mkdir(outputDir, { recursive: true });
  await fs.mkdir(workDir, { recursive: true });
  const manifestDir = path.dirname(path.resolve(manifestPath));
  const jobPath = path.join(manifestDir, "craftoria_job.json");
  const job = JSON.parse(await fs.readFile(jobPath, "utf8"));
  if (!Array.isArray(job.ai_scene_prompts) || job.ai_scene_prompts.length !== 48) throw new Error("CRAFTORIA job brief must contain 48 scene prompts");
  const masterPath = path.join(outputDir, "craftoria-master.mp4");
  const media = await assembleCraftoriaMaster({
    manifestPath, destination: masterPath, workDir, run, probe,
    shortsPlan: job.short_segments, scenePrompts: job.ai_scene_prompts
  });
  const shorts = [];
  for (let index = 0; index < media.shorts.length; index++) {
    const plan = media.shorts[index];
    const destination = path.join(outputDir, "craftoria-short-" + (index + 1) + ".mp4");
    await run("ffmpeg", ["-y","-ss",String(plan.start),"-i",masterPath,"-t","60","-vf","scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30,format=yuv420p","-af","aresample=48000,loudnorm=I=-18:TP=-2:LRA=11","-c:v","libx264","-preset","veryfast","-crf","21","-c:a","aac","-b:a","160k","-t","60","-movflags","+faststart",destination]);
    const check = await probe(destination);
    if (!check.hasVideo || !check.hasAudio || check.duration < 59 || check.duration > 61 || Math.abs(check.aspectRatio - 9/16) > 0.02) throw new Error("CRAFTORIA Shorts " + (index + 1) + " failed 60-second 9:16 media validation");
    shorts.push({ ...plan, file: path.basename(destination), duration: check.duration, sha256: await hashFile(destination) });
  }
  const metadata = {
    schema_version: 1, project: "CRAFTORIA", package_run_id: String(job.package_run_id || ""), package_run_attempt: Number(job.package_run_attempt || 1), created_at: new Date().toISOString(),
    title: job.title || "", description: job.description || "", tags: job.tags || [],
    ai_scene_count: media.sceneCount, scene_prompts: media.prompts,
    audio: { attribution: media.attribution, source_url: media.audioSourceUrl, license: media.audioLicense },
    master: { file: path.basename(masterPath), duration: media.duration, width: media.width, height: media.height, sha256: await hashFile(masterPath) },
    shorts
  };
  await fs.writeFile(path.join(outputDir, "craftoria-production.json"), JSON.stringify(metadata, null, 2));
  await fs.copyFile(manifestPath, path.join(outputDir, "manifest.json"));
  await fs.copyFile(jobPath, path.join(outputDir, "craftoria_job.json"));
  return metadata;
}

export { probeMedia };

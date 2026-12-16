import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const PUBLIC_LICENSE = /^(CC0|CC BY(?: 4\.0| 3\.0)?|public domain|royalty-free with commercial use)$/i;
const safe = value => String(value || "").trim();

export async function validateCraftoriaManifest(manifestPath, { expectedDuration = 240 } = {}) {
  const absolute = path.resolve(manifestPath);
  const manifest = JSON.parse(await fs.readFile(absolute, "utf8"));
  if (manifest.schema_version !== 1) throw new Error("CRAFTORIA AI manifest schema_version 1 olmalı");
  if (!Array.isArray(manifest.scenes) || manifest.scenes.length < 2) throw new Error("AI manifest en az iki özgün sahne içermeli");
  const scenes = [];
  let total = 0;
  for (let i = 0; i < manifest.scenes.length; i++) {
    const item = manifest.scenes[i] || {};
    const file = path.resolve(path.dirname(absolute), safe(item.file));
    if (!item.file || !file.startsWith(path.resolve(path.dirname(absolute)) + path.sep)) throw new Error("AI sahne yolu manifest klasörü dışına çıkamaz");
    const stat = await fs.stat(file).catch(() => null);
    if (!stat?.isFile() || stat.size < 10000) throw new Error("AI sahne dosyası eksik veya çok küçük: " + item.file);
    const duration = Number(item.duration_seconds);
    if (!Number.isFinite(duration) || duration < 1 || duration > 30) throw new Error("Her AI sahnesi 1–30 saniye aralığında olmalı: " + item.file);
    const prompt = safe(item.prompt);
    if (prompt.length < 20) throw new Error("Her AI sahnesi için üretim promptu ve kaynak izi gerekli");
    const digest = crypto.createHash("sha256").update(await fs.readFile(file)).digest("hex");
    if (item.sha256 && item.sha256 !== digest) throw new Error("AI sahne SHA-256 doğrulaması başarısız: " + item.file);
    scenes.push({ file, duration, prompt, sha256: digest });
    total += duration;
  }
  if (Math.abs(total - expectedDuration) > 0.25) throw new Error("AI sahnelerinin toplam süresi " + expectedDuration + " saniye olmalı; bulunan: " + total);
  const audio = manifest.audio || {};
  const audioFile = path.resolve(path.dirname(absolute), safe(audio.file));
  if (!audio.file || !audioFile.startsWith(path.resolve(path.dirname(absolute)) + path.sep)) throw new Error("Doğal atölye ses dosyası manifest klasörü içinde tanımlanmalı");
  const audioStat = await fs.stat(audioFile).catch(() => null);
  if (!audioStat?.isFile() || audioStat.size < 10000) throw new Error("Atölye ses dosyası eksik veya çok küçük");
  if (!PUBLIC_LICENSE.test(safe(audio.license))) throw new Error("Atölye ses lisansı ticari kullanıma uygun ve doğrulanabilir olmalı");
  if (!/^https:\/\//i.test(safe(audio.source_url))) throw new Error("Atölye sesinin kaynak URL bilgisi zorunlu");
  if (safe(audio.attribution).length < 12) throw new Error("Atölye ses atıf metni zorunlu");
  return { manifest, scenes, totalDuration: total, audio: { file: audioFile, license: safe(audio.license), sourceUrl: safe(audio.source_url), attribution: safe(audio.attribution) } };
}

export async function assembleCraftoriaMaster({ manifestPath, destination, run, probe, workDir }) {
  const validated = await validateCraftoriaManifest(manifestPath);
  const normalized = [];
  for (let i = 0; i < validated.scenes.length; i++) {
    const scene = validated.scenes[i];
    const output = path.join(workDir, "craftoria-ai-scene-" + String(i + 1).padStart(3, "0") + ".mp4");
    await run("ffmpeg", ["-y", "-i", scene.file, "-t", String(scene.duration), "-an", "-vf", "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-an", "-movflags", "+faststart", output]);
    normalized.push(output);
  }
  const concatList = path.join(workDir, "craftoria-ai-concat.txt");
  const quote = value => "'" + value.replace(/'/g, "'\\''") + "'";
  await fs.writeFile(concatList, normalized.map(file => "file " + quote(file)).join("\n") + "\n");
  await run("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", concatList, "-stream_loop", "-1", "-i", validated.audio.file, "-t", "240", "-map", "0:v:0", "-map", "1:a:0", "-vf", "fps=30,format=yuv420p", "-af", "aresample=48000,loudnorm=I=-18:TP=-2:LRA=11,afade=t=out:st=236:d=4", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", destination]);
  const check = await probe(destination);
  if (!check.hasVideo || !check.hasAudio || check.duration < 239 || check.duration > 241 || Math.abs(check.aspectRatio - 9 / 16) > 0.02) throw new Error("AI master çıktı kalite kontrolü başarısız: 4 dakika, 9:16 ve ses zorunlu");
  return { ...check, attribution: validated.audio.attribution, audioSourceUrl: validated.audio.sourceUrl, audioLicense: validated.audio.license, sceneCount: validated.scenes.length, prompts: validated.scenes.map(scene => scene.prompt) };
}

export function buildCraftoriaManifestTemplate() {
  return { schema_version: 1, project: "CRAFTORIA", format: "9:16", target_duration_seconds: 240, scenes: [{ file: "scene-001.mp4", duration_seconds: 20, prompt: "Original AI-generated vertical woodworking close-up scene; no faces, no text, realistic hands and tools." }, { file: "scene-002.mp4", duration_seconds: 20, prompt: "Original AI-generated vertical woodworking detail scene; no faces, no text, realistic wood grain and tool motion." }], audio: { file: "workshop-audio.wav", license: "CC0", source_url: "https://example.org/replace-with-real-source", attribution: "Replace with the verified sound recording creator and license attribution." } };
}

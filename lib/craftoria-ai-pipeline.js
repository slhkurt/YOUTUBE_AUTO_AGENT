import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const PUBLIC_LICENSE = /^(CC0|CC BY(?: 4\.0| 3\.0)?|public domain|royalty-free with commercial use)$/i;
const safe = value => String(value || "").trim();

export async function validateCraftoriaManifest(manifestPath, { expectedDuration = 240, expectedSourceDuration = 99, expectedScenePrompts = null } = {}) {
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
    if (!Number.isFinite(duration) || duration < 1.9 || duration > 2.2) throw new Error("Wan 2.1 üretim sahnesi yaklaşık 2,06 saniye olmalı: " + item.file);
    const prompt = safe(item.prompt);
    if (prompt.length < 20 || !/no faces?/i.test(prompt) || !/no text/i.test(prompt)) throw new Error("Her AI sahnesi promptunda gerçekçi içerik yanında no face ve no text kısıtları bulunmalı");
    const digest = crypto.createHash("sha256").update(await fs.readFile(file)).digest("hex");
    if (!/^[a-f0-9]{64}$/i.test(String(item.sha256 || "")) || item.sha256 !== digest) throw new Error("AI sahne SHA-256 doğrulaması başarısız veya eksik: " + item.file);
    if (Array.isArray(expectedScenePrompts) && safe(expectedScenePrompts[i]) !== prompt) throw new Error("Üretilen AI sahne promptu onaylı proje promptuyla eşleşmiyor: " + item.file);
    scenes.push({ file, duration, prompt, sha256: digest });
    total += duration;
  }
  if (manifest.scenes.length !== 48) throw new Error("240 saniyelik CRAFTORIA videosu tam 48 özgün AI sahnesi içermeli");
  if (new Set(scenes.map(scene => scene.prompt.trim().toLowerCase())).size !== scenes.length) throw new Error("AI sahneleri tekrarlanmamalı; 48 farklı prompt zorunlu");
  if (Array.isArray(expectedScenePrompts) && (expectedScenePrompts.length !== 48 || manifest.scenes.length !== 48)) throw new Error("AI üretim paketi onaylı 48 sahnenin tamamını içermeli");
  if (Math.abs(total - expectedSourceDuration) > 0.25) throw new Error("AI sahnelerinin kaynak toplamı " + expectedSourceDuration + " saniye olmalı; bulunan: " + total);
  if (!Array.isArray(manifest.shorts) || manifest.shorts.length !== 4) throw new Error("Manifest dört ayrı AI tarafından seçilmiş Shorts bölümünü içermeli");
  const shorts = manifest.shorts.map((item, index) => { const start = Number(item?.start_seconds); const hook = safe(item?.hook); if (!Number.isInteger(start) || start < 0 || start > 180 || start + 60 > expectedDuration || hook.length < 12) throw new Error("Shorts " + (index + 1) + " bölümü geçersiz; 0–180 saniye aralığında başlangıç ve açıklayıcı hook gerekli"); return { start, duration: 60, hook }; });
  const sortedShorts = [...shorts].sort((a,b) => a.start - b.start);
  for (let i = 1; i < sortedShorts.length; i++) if (sortedShorts[i].start - sortedShorts[i-1].start < 30) throw new Error("Shorts öne çıkan bölümlerinin başlangıçları en az 30 saniye farklı olmalı");
  const audio = manifest.audio || {};
  const audioFile = path.resolve(path.dirname(absolute), safe(audio.file));
  if (!audio.file || !audioFile.startsWith(path.resolve(path.dirname(absolute)) + path.sep)) throw new Error("Doğal atölye ses dosyası manifest klasörü içinde tanımlanmalı");
  const audioStat = await fs.stat(audioFile).catch(() => null);
  if (!audioStat?.isFile() || audioStat.size < 10000) throw new Error("Atölye ses dosyası eksik veya çok küçük");
  if (!PUBLIC_LICENSE.test(safe(audio.license))) throw new Error("Atölye ses lisansı ticari kullanıma uygun ve doğrulanabilir olmalı");
  if (!/^https:\/\//i.test(safe(audio.source_url))) throw new Error("Atölye sesinin kaynak URL bilgisi zorunlu");
  if (safe(audio.attribution).length < 12) throw new Error("Atölye ses atıf metni zorunlu");
  return { manifest, scenes, shorts, totalDuration: total, audio: { file: audioFile, license: safe(audio.license), sourceUrl: safe(audio.source_url), attribution: safe(audio.attribution) } };
}

export async function assembleCraftoriaMaster({ manifestPath, destination, run, probe, workDir, shortsPlan = null, scenePrompts = null }) {
  const validated = await validateCraftoriaManifest(manifestPath, { expectedScenePrompts: scenePrompts });
  const selectedShorts = Array.isArray(shortsPlan) ? shortsPlan.map((item,index)=>({start:Number(item?.start_seconds ?? item?.start),duration:60,hook:safe(item?.hook)})) : validated.shorts;
  if (selectedShorts.length !== 4 || selectedShorts.some(item=>!Number.isInteger(item.start)||item.start<0||item.start>180||item.hook.length<12)) throw new Error("Dört AI seçilmiş Shorts bölümü geçersiz");
  const orderedSelected=[...selectedShorts].sort((a,b)=>a.start-b.start);
  for(let i=1;i<orderedSelected.length;i++) if(orderedSelected[i].start-orderedSelected[i-1].start<30) throw new Error("Shorts öne çıkan bölümlerinin başlangıçları en az 30 saniye farklı olmalı");
  const audioCheck = await probe(validated.audio.file);
  if (!audioCheck.hasAudio || !Number.isFinite(audioCheck.duration) || audioCheck.duration < 239) throw new Error("Atölye ses kaydı en az 239 saniye ve gerçek ses akışı içermeli; kısa sesi döngüye alarak doldurmak yasak");
  const normalized = [];
  for (let i = 0; i < validated.scenes.length; i++) {
    const scene = validated.scenes[i];
    const sourceCheck = await probe(scene.file);
    if (!sourceCheck.hasVideo || !Number.isFinite(sourceCheck.duration) || Math.abs(sourceCheck.duration - scene.duration) > 0.2 || Math.abs(sourceCheck.aspectRatio - 9 / 16) > 0.02) throw new Error("AI sahne süresi veya 9:16 görüntü doğrulaması başarısız: " + path.basename(scene.file));
    const output = path.join(workDir, "craftoria-ai-scene-" + String(i + 1).padStart(3, "0") + ".mp4");
    const slowFactor = 5 / scene.duration;
    await run("ffmpeg", ["-y", "-i", scene.file, "-t", "5", "-an", "-vf", "setpts=" + slowFactor.toFixed(6) + "*PTS,minterpolate=fps=30:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-an", "-movflags", "+faststart", output]);
    normalized.push(output);
  }
  const concatList = path.join(workDir, "craftoria-ai-concat.txt");
  const quote = value => "'" + value.replace(/'/g, "'\\''") + "'";
  await fs.writeFile(concatList, normalized.map(file => "file " + quote(file)).join("\n") + "\n");
  await run("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", concatList, "-i", validated.audio.file, "-t", "240", "-map", "0:v:0", "-map", "1:a:0", "-vf", "fps=30,format=yuv420p", "-af", "aresample=48000,apad=pad_dur=1,loudnorm=I=-18:TP=-2:LRA=11,afade=t=out:st=236:d=4", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", destination]);
  const check = await probe(destination);
  if (!check.hasVideo || !check.hasAudio || check.duration < 239 || check.duration > 241 || Math.abs(check.aspectRatio - 9 / 16) > 0.02) throw new Error("AI master çıktı kalite kontrolü başarısız: 4 dakika, 9:16 ve ses zorunlu");
  return { ...check, attribution: validated.audio.attribution, audioSourceUrl: validated.audio.sourceUrl, audioLicense: validated.audio.license, sceneCount: validated.scenes.length, prompts: validated.scenes.map(scene => scene.prompt), shorts: selectedShorts };
}


import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const API = "https://api.github.com";
const WORKFLOW = ".github/workflows/craftoria-production.yml";
const ARTIFACT_PREFIX = "craftoria-ready-media-";

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(command + " exited " + code)));
  });
}

async function request(url, token, fetchImpl, label) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const response = await fetchImpl(url, {
        headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
        signal: AbortSignal.timeout(45000)
      });
      if (response.ok) return response;
      const message = label + " HTTP " + response.status;
      if (![408, 425, 429, 500, 502, 503, 504].includes(response.status) || attempt === 4) throw new Error(message);
      lastError = new Error(message);
    } catch (error) {
      lastError = error;
      if (attempt === 4 || !/fetch failed|network|socket|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR|timeout/i.test(String(error?.message || error))) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, Math.min(12000, 1000 * 2 ** (attempt - 1))));
  }
  throw lastError;
}

async function findPackageFiles(root) {
  const found = {};
  const assignUnique = (key, value) => { if (found[key]) throw new Error("CRAFTORIA artifact içinde yinelenen paket dosyası bulundu: " + key); found[key] = value; };
  async function walk(dir, depth = 0) {
    if (depth > 5) return;
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(absolute, depth + 1);
      else if (entry.isFile()) {
        if (entry.name === "craftoria-production.json") assignUnique("metadata", absolute);
        if (entry.name === "craftoria_job.json") assignUnique("job", absolute);
        if (entry.name === "manifest.json") assignUnique("manifest", absolute);
        if (entry.name === "craftoria-master.mp4") assignUnique("master", absolute);
        const match = /^craftoria-short-([1-4])\.mp4$/.exec(entry.name);
        if (match) assignUnique("short" + match[1], absolute);
      }
    }
  }
  await walk(root);
  return found;
}

async function hashFile(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of await fs.open(file).then(handle => handle.createReadStream())) hash.update(chunk);
  return hash.digest("hex");
}

export async function validateCraftoriaReadyPackage({ directory, probe }) {
  const files = await findPackageFiles(path.resolve(directory));
  if (!files.metadata || !files.job || !files.manifest || !files.master || [1,2,3,4].some(i => !files["short" + i])) {
    throw new Error("CRAFTORIA paketi eksik: metadata, job brief, master veya dört Shorts dosyası bulunamadı");
  }
  const metadata = JSON.parse(await fs.readFile(files.metadata, "utf8"));
  const job = JSON.parse(await fs.readFile(files.job, "utf8"));
  const manifest = JSON.parse(await fs.readFile(files.manifest, "utf8"));
  if (metadata.schema_version !== 1 || metadata.project !== "CRAFTORIA" || metadata.ai_scene_count !== 48 || !metadata.package_run_id) {
    throw new Error("CRAFTORIA üretim metadata sürümü, proje kimliği, 48 sahne veya paket çalıştırma kimliği geçersiz");
  }
  if (!Array.isArray(metadata.scene_prompts) || metadata.scene_prompts.length !== 48 || !Array.isArray(metadata.shorts) || metadata.shorts.length !== 4) {
    throw new Error("CRAFTORIA üretim metadata'sında 48 sahne promptu ve dört Shorts planı zorunlu");
  }
  if (job.format !== "craftoria-v1" || job.package_run_id !== metadata.package_run_id || Number(job.package_run_attempt || 1) !== Number(metadata.package_run_attempt || 1) || !Array.isArray(job.ai_scene_prompts) || job.ai_scene_prompts.length !== 48 || !Array.isArray(job.short_segments) || job.short_segments.length !== 4 || !Array.isArray(job.short_videos) || job.short_videos.length !== 4) {
    throw new Error("CRAFTORIA job brief, video paketi veya dört Shorts içeriği birbiriyle eşleşmiyor");
  }
  if (manifest.project !== "CRAFTORIA" || manifest.format !== "9:16" || manifest.target_duration_seconds !== 240 || !Array.isArray(manifest.scenes) || manifest.scenes.length !== 48 || !Array.isArray(manifest.shorts) || manifest.shorts.length !== 4) {
    throw new Error("CRAFTORIA manifest 48 sahne, 240 saniye ve dört Shorts içeriğiyle uyumlu değil");
  }
  if (job.ai_scene_prompts.some((prompt, i) => prompt !== metadata.scene_prompts[i] || prompt !== manifest.scenes[i]?.prompt || !/no face/i.test(prompt) || !/no text/i.test(prompt))) {
    throw new Error("CRAFTORIA onaylı promptlar, üretim metadata'sı ve manifest arasında uyuşmuyor");
  }
  const selectedShorts = job.short_segments.map((item, i) => {
    const start = Number(item?.start_seconds ?? item?.start);
    const hook = String(item?.hook || "").trim();
    if (!Number.isInteger(start) || start < 0 || start > 180 || hook.length < 12 || Number(metadata.shorts[i]?.start) !== start || String(metadata.shorts[i]?.hook || "") !== hook || Number(manifest.shorts[i]?.start_seconds ?? manifest.shorts[i]?.start) !== start || String(manifest.shorts[i]?.hook || "") !== hook) {
      throw new Error("CRAFTORIA dört Shorts highlight seçimi job, manifest ve metadata arasında eşleşmiyor");
    }
    return { start, hook };
  });
  const orderedStarts = selectedShorts.map(item => item.start).sort((a,b) => a-b);
  if (orderedStarts.some((start, i) => i > 0 && start - orderedStarts[i - 1] < 30)) throw new Error("CRAFTORIA Shorts highlight başlangıçları en az 30 saniye farklı olmalı");
  if (!metadata.audio?.attribution || !/^https:\/\//i.test(String(metadata.audio?.source_url || "")) || !metadata.audio?.license || manifest.audio?.source_url !== metadata.audio.source_url || manifest.audio?.license !== metadata.audio.license || manifest.audio?.attribution !== metadata.audio.attribution || job.audio?.source_url !== metadata.audio.source_url || job.audio?.license !== metadata.audio.license) {
    throw new Error("CRAFTORIA atölye sesi kaynak, lisans veya atıf bilgisi paketler arasında tutarsız");
  }
  if (path.basename(String(metadata.master?.file || "")) !== "craftoria-master.mp4" || metadata.shorts.some((item, i) => path.basename(String(item.file || "")) !== "craftoria-short-" + (i + 1) + ".mp4")) {
    throw new Error("CRAFTORIA metadata dosya isimleri medya paketindeki dosyalarla eşleşmiyor");
  }
  const expectedFiles = [{ file: files.master, sha: metadata.master?.sha256, label: "master" }];
  for (let i = 1; i <= 4; i++) expectedFiles.push({ file: files["short" + i], sha: metadata.shorts[i - 1]?.sha256, label: "Shorts " + i });
  for (const item of expectedFiles) {
    if (!/^[a-f0-9]{64}$/i.test(String(item.sha || "")) || await hashFile(item.file) !== item.sha) {
      throw new Error("CRAFTORIA " + item.label + " SHA-256 doğrulaması başarısız");
    }
  }
  const masterCheck = await probe(files.master);
  if (!masterCheck.hasVideo || !masterCheck.hasAudio || masterCheck.duration < 239 || masterCheck.duration > 241 || Math.abs(masterCheck.aspectRatio - 9 / 16) > 0.02 || (masterCheck.width && masterCheck.width !== 720) || (masterCheck.height && masterCheck.height !== 1280)) {
    throw new Error("CRAFTORIA ana video 4 dakika, sesli ve 9:16 olma kalite kontrolünü geçemedi");
  }
  const shortChecks = [];
  for (let i = 1; i <= 4; i++) {
    const check = await probe(files["short" + i]);
    if (!check.hasVideo || !check.hasAudio || check.duration < 59 || check.duration > 61 || Math.abs(check.aspectRatio - 9 / 16) > 0.02 || (check.width && check.width !== 720) || (check.height && check.height !== 1280)) {
      throw new Error("CRAFTORIA Shorts " + i + " 60 saniye, ses ve 9:16 kalite kontrolünü geçemedi");
    }
    shortChecks.push(check);
  }
  return { directory: path.resolve(directory), files: { master: files.master, shorts: [1,2,3,4].map(i => files["short" + i]) }, metadata, job, masterCheck, shortChecks };
}

export async function downloadCraftoriaReadyPackage({
  repository, token, runId = null, outputDir = path.join(os.tmpdir(), "craftoria-ready-media"),
  fetchImpl = fetch, runProcess = run, probe
}) {
  if (!repository || !/^[^/]+\/[^/]+$/.test(repository)) throw new Error("CRAFTORIA paketi için GITHUB_REPOSITORY gerekli");
  if (!token) throw new Error("CRAFTORIA paketi için GH_TOKEN gerekli");
  if (typeof probe !== "function") throw new Error("CRAFTORIA paket ffprobe doğrulayıcısı gerekli");
  const headers = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  let selectedRunId = runId ? String(runId) : null;
  if (selectedRunId && !/^\d+$/.test(selectedRunId)) throw new Error("CRAFTORIA paket çalıştırma kimliği sayısal olmalı");
  if (!selectedRunId) {
    const runsResponse = await request(API + "/repos/" + repository + "/actions/workflows/craftoria-production.yml/runs?status=success&per_page=30", token, fetchImpl, "CRAFTORIA başarılı üretim listesi");
    const runs = (await runsResponse.json()).workflow_runs || [];
    for (const candidate of runs) {
      if (candidate.path !== WORKFLOW || candidate.conclusion !== "success") continue;
      const artifactsResponse = await request(API + "/repos/" + repository + "/actions/runs/" + candidate.id + "/artifacts?per_page=100", token, fetchImpl, "CRAFTORIA artifact listesi");
      const artifacts = (await artifactsResponse.json()).artifacts || [];
      if (artifacts.some(item => item.name === ARTIFACT_PREFIX + candidate.id && !item.expired)) {
        selectedRunId = String(candidate.id);
        break;
      }
    }
  }
  if (!selectedRunId) throw new Error("Başarılı ve süresi dolmamış CRAFTORIA üretim paketi bulunamadı");
  const runResponse = await request(API + "/repos/" + repository + "/actions/runs/" + selectedRunId, token, fetchImpl, "CRAFTORIA paket çalıştırma doğrulaması");
  const runInfo = await runResponse.json();
  if (runInfo.path !== WORKFLOW || runInfo.status !== "completed" || runInfo.conclusion !== "success") {
    throw new Error("CRAFTORIA paketi yalnızca başarılı production workflow çalıştırmasından alınabilir");
  }
  const artifactsResponse = await request(API + "/repos/" + repository + "/actions/runs/" + selectedRunId + "/artifacts?per_page=100", token, fetchImpl, "CRAFTORIA artifact doğrulaması");
  const artifacts = (await artifactsResponse.json()).artifacts || [];
  const artifact = artifacts.find(item => item.name === ARTIFACT_PREFIX + selectedRunId && !item.expired);
  if (!artifact) throw new Error("CRAFTORIA üretim artifact'i bulunamadı veya süresi dolmuş: " + selectedRunId);
  const downloadResponse = await request(artifact.archive_download_url, token, fetchImpl, "CRAFTORIA artifact indirme");
  await fs.rm(outputDir, { recursive: true, force: true });
  await fs.mkdir(outputDir, { recursive: true });
  const archivePath = path.join(path.dirname(outputDir), "craftoria-ready-media-" + selectedRunId + ".zip");
  await pipeline(Readable.fromWeb(downloadResponse.body), (await import("node:fs")).createWriteStream(archivePath));
  const listing = await new Promise((resolve, reject) => {
    const child = spawn("unzip", ["-Z1", archivePath]);
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => stdout += chunk);
    child.stderr.on("data", chunk => stderr += chunk);
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve(stdout) : reject(new Error(stderr || "CRAFTORIA artifact ZIP okunamadı")));
  });
  for (const name of String(listing).split(/\r?\n/).filter(Boolean)) {
    const normalized = name.replace(/\\/g, "/");
    if (normalized.startsWith("/") || normalized.split("/").includes("..")) throw new Error("CRAFTORIA artifact ZIP güvenli olmayan dosya yolu içeriyor");
  }
  await runProcess("unzip", ["-q", "-o", archivePath, "-d", outputDir]);
  await fs.rm(archivePath, { force: true });
  const validated = await validateCraftoriaReadyPackage({ directory: outputDir, probe });
  if (String(validated.metadata.package_run_id) !== selectedRunId || Number(validated.metadata.package_run_attempt || 1) !== Number(runInfo.run_attempt || 1)) throw new Error("İndirilen CRAFTORIA paketi beklenen GitHub çalıştırma kimliği/denemesiyle eşleşmiyor");
  return { ...validated, runId: selectedRunId };
}

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { createReadStream } from "node:fs";

async function sha256(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function findFirst(root, filename) {
  const pending = [{ directory: root, depth: 0 }];
  while (pending.length) {
    const current = pending.shift();
    if (current.depth > 5) continue;
    const entries = await fs.readdir(current.directory, { withFileTypes: true });
    for (const entry of entries) {
      const absolute = path.join(current.directory, entry.name);
      if (entry.isFile() && entry.name === filename) return absolute;
      if (entry.isDirectory()) pending.push({ directory: absolute, depth: current.depth + 1 });
    }
  }
  return null;
}

function safeChild(root, relativePath) {
  if (typeof relativePath !== "string" || !relativePath || path.isAbsolute(relativePath)) {
    throw new Error("CRAFTORIA batch contains an invalid relative media path");
  }
  const absolute = path.resolve(root, relativePath);
  if (!absolute.startsWith(path.resolve(root) + path.sep)) {
    throw new Error("CRAFTORIA batch media path escapes its package directory");
  }
  return absolute;
}

export async function validateCraftoriaBatch({ root, minimumArchiveBytes = 100000 }) {
  const packageRoot = path.resolve(root);
  const [reportFile, manifestFile, archiveFile] = await Promise.all([
    findFirst(packageRoot, "production-report.json"),
    findFirst(packageRoot, "manifest.json"),
    findFirst(packageRoot, "craftoria-production-batch.zip")
  ]);
  if (!reportFile || !manifestFile || !archiveFile) {
    throw new Error("Missing CRAFTORIA production report, manifest or recovery archive");
  }
  const archiveStat = await fs.stat(archiveFile);
  if (archiveStat.size < minimumArchiveBytes) throw new Error("CRAFTORIA recovery archive is unexpectedly small");
  const [report, manifest] = await Promise.all([
    fs.readFile(reportFile, "utf8").then(JSON.parse),
    fs.readFile(manifestFile, "utf8").then(JSON.parse)
  ]);
  if (manifest.project !== "CRAFTORIA" || manifest.format !== "9:16" ||
      manifest.target_duration_seconds !== 240 || !Array.isArray(manifest.shorts) ||
      manifest.shorts.length !== 4 || !Array.isArray(manifest.scenes)) {
    throw new Error("CRAFTORIA manifest project, portrait format, duration or Shorts plan is invalid");
  }
  const scenes = manifest.scenes;
  const completed = report.completed_scenes;
  const missing = report.missing_scenes;
  if (!Number.isInteger(completed) || completed !== scenes.length || !Array.isArray(missing) ||
      completed < 1 || completed > 48 || completed + missing.length !== 48) {
    throw new Error("CRAFTORIA production report and manifest scene counts disagree");
  }
  const seen = new Set();
  for (const item of scenes) {
    const match = /^scenes\/scene-(\d{3})\.mp4$/.exec(String(item?.file || ""));
    if (!match) throw new Error("Unexpected CRAFTORIA scene path: " + String(item?.file || ""));
    const sceneNumber = Number(match[1]);
    if (sceneNumber < 1 || sceneNumber > 48 || seen.has(sceneNumber)) {
      throw new Error("Duplicate or out-of-range CRAFTORIA scene number: " + sceneNumber);
    }
    seen.add(sceneNumber);
    const file = safeChild(path.dirname(manifestFile), item.file);
    const stat = await fs.stat(file).catch(() => null);
    if (!stat?.isFile() || stat.size < 10000) throw new Error("Missing or empty CRAFTORIA AI scene: " + item.file);
    if (await sha256(file) !== item.sha256) throw new Error("CRAFTORIA scene checksum mismatch: " + item.file);
  }
  const expectedMissing = Array.from({ length: 48 }, (_, i) => i + 1).filter(i => !seen.has(i));
  const normalizedMissing = [...missing].sort((a, b) => a - b);
  if (normalizedMissing.some((value, index) => !Number.isInteger(value) || value !== expectedMissing[index]) ||
      normalizedMissing.length !== expectedMissing.length) {
    throw new Error("CRAFTORIA missing-scene indexes do not match the manifest");
  }
  const isFull = completed === 48 && missing.length === 0;
  if (report.ok !== isFull) throw new Error("CRAFTORIA production completion flag is inconsistent");
  const audio = manifest.audio || {};
  const audioFile = safeChild(path.dirname(manifestFile), audio.file);
  const audioStat = await fs.stat(audioFile).catch(() => null);
  if (!audioStat?.isFile() || await sha256(audioFile) !== audio.sha256) {
    throw new Error("CRAFTORIA workshop audio is missing or its checksum is invalid");
  }
  if (audio.license !== "CC0" || !String(audio.source_url || "").startsWith("https://") ||
      String(audio.attribution || "").trim().length < 12) {
    throw new Error("CRAFTORIA workshop audio license, source or attribution is invalid");
  }
  return {
    full: isFull,
    completedScenes: completed,
    missingScenes: expectedMissing,
    nextSceneStart: expectedMissing.length ? expectedMissing[0] - 1 : 48,
    reportFile,
    manifestFile,
    archiveFile,
    packageRunId: String(report.package_run_id || ""),
    packageRunAttempt: Number(report.package_run_attempt || 1)
  };
}

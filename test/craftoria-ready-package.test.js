import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { validateCraftoriaReadyPackage } from "../lib/craftoria-ready-package.js";

async function fixture() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "craftoria-ready-package-"));
  const write = async (name, value) => {
    const file = path.join(directory, name);
    await fs.writeFile(file, value);
    return { file, sha256: crypto.createHash("sha256").update(value).digest("hex") };
  };
  const masterBytes = Buffer.alloc(16000, 1);
  const master = await write("craftoria-master.mp4", masterBytes);
  const shorts = [];
  for (let i = 1; i <= 4; i++) shorts.push(await write("craftoria-short-" + i + ".mp4", Buffer.alloc(12000 + i, i)));
  const prompts = Array.from({ length: 48 }, (_, i) => "Scene " + (i + 1) + ": detailed woodworking close-up, no face and no text.");
  const shortPlan = [0, 60, 120, 180].map((start, i) => ({ start, duration: 60, hook: "Distinct workshop highlight " + (i + 1) }));
  const metadata = {
    schema_version: 1, project: "CRAFTORIA", package_run_id: "123456789", package_run_attempt: 1,
    ai_scene_count: 48, scene_prompts: prompts,
    audio: { attribution: "CC0 workshop recording by test source.", source_url: "https://example.org/audio", license: "CC0" },
    master: { file: "craftoria-master.mp4", sha256: master.sha256 },
    shorts: shorts.map((item, i) => ({ ...shortPlan[i], file: path.basename(item.file), sha256: item.sha256 }))
  };
  const job = {
    format: "craftoria-v1", package_run_id: "123456789", package_run_attempt: 1,
    audio: { attribution: "CC0 workshop recording by test source.", source_url: "https://example.org/audio", license: "CC0" },
    title: "Restoring a wooden hand plane", topic: "Restoring a wooden hand plane",
    description: "Silent woodworking restoration.", tags: ["woodworking"],
    ai_scene_prompts: prompts, short_segments: shortPlan.map(item => ({ start_seconds: item.start, hook: item.hook })),
    short_videos: shortPlan.map((item, i) => ({ title: "Workshop short " + (i + 1), description: item.hook, tags: ["woodworking"] }))
  };
  const manifest = { project: "CRAFTORIA", format: "9:16", target_duration_seconds: 240, scenes: prompts.map((prompt, i) => ({ file: "scene-" + (i + 1) + ".mp4", prompt, duration_seconds: 5 })), shorts: shortPlan.map(item => ({ start_seconds: item.start, hook: item.hook })), audio: { attribution: "CC0 workshop recording by test source.", source_url: "https://example.org/audio", license: "CC0" } };
  await fs.writeFile(path.join(directory, "manifest.json"), JSON.stringify(manifest));
  await fs.writeFile(path.join(directory, "craftoria-production.json"), JSON.stringify(metadata));
  await fs.writeFile(path.join(directory, "craftoria_job.json"), JSON.stringify(job));
  return { directory, metadata, job, master, shorts };
}

const probe = async file => file.includes("master")
  ? { hasVideo: true, hasAudio: true, duration: 240, width: 720, height: 1280, aspectRatio: 9 / 16 }
  : { hasVideo: true, hasAudio: true, duration: 60, width: 720, height: 1280, aspectRatio: 9 / 16 };

test("CRAFTORIA ready package verifies run identity, 48 scenes, checksums and all five videos", async () => {
  const data = await fixture();
  try {
    const result = await validateCraftoriaReadyPackage({ directory: data.directory, probe });
    assert.equal(result.metadata.package_run_id, "123456789");
    assert.equal(result.job.ai_scene_prompts.length, 48);
    assert.equal(result.files.shorts.length, 4);
    assert.equal(result.masterCheck.duration, 240);
    assert.equal(result.shortChecks.length, 4);
  } finally {
    await fs.rm(data.directory, { recursive: true, force: true });
  }
});

test("CRAFTORIA ready package rejects altered video bytes", async () => {
  const data = await fixture();
  try {
    await fs.appendFile(data.shorts[2].file, Buffer.from("tampered"));
    await assert.rejects(
      validateCraftoriaReadyPackage({ directory: data.directory, probe }),
      /SHA-256/
    );
  } finally {
    await fs.rm(data.directory, { recursive: true, force: true });
  }
});

test("CRAFTORIA ready package rejects a job brief from a different production run", async () => {
  const data = await fixture();
  try {
    data.job.package_run_id = "different-run";
    await fs.writeFile(path.join(data.directory, "craftoria_job.json"), JSON.stringify(data.job));
    await assert.rejects(
      validateCraftoriaReadyPackage({ directory: data.directory, probe }),
      /eşleşmiyor/
    );
  } finally {
    await fs.rm(data.directory, { recursive: true, force: true });
  }
});

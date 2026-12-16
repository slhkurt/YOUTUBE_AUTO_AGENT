import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { validateCraftoriaBatch } from "../lib/craftoria-batch-validation.js";

async function fixture(sceneNumbers) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "craftoria-batch-"));
  const packageDir = path.join(root, "output");
  const scenesDir = path.join(packageDir, "scenes");
  await fs.mkdir(scenesDir, { recursive: true });
  const sceneManifest = [];
  for (const number of sceneNumbers) {
    const name = "scene-" + String(number).padStart(3, "0") + ".mp4";
    const bytes = Buffer.alloc(12000, number);
    await fs.writeFile(path.join(scenesDir, name), bytes);
    sceneManifest.push({
      file: "scenes/" + name,
      prompt: "No face, no text, close-up woodworking scene " + number,
      sha256: crypto.createHash("sha256").update(bytes).digest("hex")
    });
  }
  const audio = Buffer.from("CC0 workshop ambience source audio");
  await fs.writeFile(path.join(packageDir, "workshop-audio.wav"), audio);
  await fs.writeFile(path.join(packageDir, "craftoria-production-batch.zip"), Buffer.alloc(100100, 7));
  const missing = Array.from({ length: 48 }, (_, i) => i + 1).filter(i => !sceneNumbers.includes(i));
  const manifest = {
    project: "CRAFTORIA",
    format: "9:16",
    target_duration_seconds: 240,
    scenes: sceneManifest,
    shorts: [0, 1, 2, 3].map(i => ({ start_seconds: i * 45, hook: "A distinct workshop moment " + i })),
    audio: {
      file: "workshop-audio.wav",
      license: "CC0",
      source_url: "https://example.org/cc0-workshop-audio",
      attribution: "CC0 workshop ambience test source",
      sha256: crypto.createHash("sha256").update(audio).digest("hex")
    }
  };
  const report = {
    ok: sceneNumbers.length === 48,
    completed_scenes: sceneNumbers.length,
    missing_scenes: missing
  };
  await fs.writeFile(path.join(packageDir, "manifest.json"), JSON.stringify(manifest));
  await fs.writeFile(path.join(packageDir, "production-report.json"), JSON.stringify(report));
  return { root, packageDir, manifest };
}

test("CRAFTORIA batch validator accepts partial batches as recovery checkpoints", async () => {
  const data = await fixture([1, 2, 3, 4]);
  try {
    const result = await validateCraftoriaBatch({ root: data.root });
    assert.equal(result.full, false);
    assert.equal(result.completedScenes, 4);
    assert.equal(result.nextSceneStart, 4);
    assert.deepEqual(result.missingScenes.slice(0, 3), [5, 6, 7]);
    assert.equal(result.missingScenes.length, 44);
  } finally {
    await fs.rm(data.root, { recursive: true, force: true });
  }
});

test("CRAFTORIA batch validator marks only a complete 48-scene package as renderable", async () => {
  const data = await fixture(Array.from({ length: 48 }, (_, i) => i + 1));
  try {
    const result = await validateCraftoriaBatch({ root: data.root });
    assert.equal(result.full, true);
    assert.equal(result.completedScenes, 48);
    assert.deepEqual(result.missingScenes, []);
  } finally {
    await fs.rm(data.root, { recursive: true, force: true });
  }
});

test("CRAFTORIA batch validator rejects a corrupted scene checksum", async () => {
  const data = await fixture([1, 2]);
  try {
    await fs.writeFile(path.join(data.packageDir, "scenes", "scene-001.mp4"), Buffer.alloc(12000, 99));
    await assert.rejects(validateCraftoriaBatch({ root: data.root }), /checksum mismatch/);
  } finally {
    await fs.rm(data.root, { recursive: true, force: true });
  }
});

test("CRAFTORIA batch validator rejects unsafe scene paths", async () => {
  const data = await fixture([1]);
  try {
    data.manifest.scenes[0].file = "scenes/../../escape.mp4";
    await fs.writeFile(path.join(data.packageDir, "manifest.json"), JSON.stringify(data.manifest));
    await assert.rejects(validateCraftoriaBatch({ root: data.root }), /Unexpected CRAFTORIA scene path/);
  } finally {
    await fs.rm(data.root, { recursive: true, force: true });
  }
});

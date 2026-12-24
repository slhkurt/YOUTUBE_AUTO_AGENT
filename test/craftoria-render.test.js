import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { renderCraftoriaPackage } from "../lib/craftoria-render.js";

test("CRAFTORIA package renderer creates a verified master and four highlight Shorts", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "craftoria-render-test-"));
  const input = path.join(root, "input"), output = path.join(root, "output"), work = path.join(root, "work");
  await fs.mkdir(path.join(input, "scenes"), { recursive: true });
  const scenes = [];
  for (let i = 0; i < 48; i++) {
    const file = "scene-" + String(i + 1).padStart(3, "0") + ".mp4";
    const bytes = Buffer.alloc(12000, i + 1);
    await fs.writeFile(path.join(input, "scenes", file), bytes);
    scenes.push({ file: "scenes/" + file, duration_seconds: 5, prompt: "Scene " + (i + 1) + ": realistic woodworking close-up, no face and no text.", sha256: crypto.createHash("sha256").update(bytes).digest("hex") });
  }
  await fs.writeFile(path.join(input, "workshop-audio.wav"), Buffer.alloc(12000, 9));
  const shorts = [0, 60, 120, 180].map((start, i) => ({ start_seconds: start, hook: "Distinct woodworking highlight " + (i + 1) }));
  const manifest = { schema_version: 1, scenes, shorts, audio: { file: "workshop-audio.wav", license: "CC0", source_url: "https://example.org/audio", attribution: "Original workshop sounds released under CC0." } };
  const prompts = scenes.map(scene => scene.prompt);
  await fs.writeFile(path.join(input, "manifest.json"), JSON.stringify(manifest));
  await fs.writeFile(path.join(input, "craftoria_job.json"), JSON.stringify({ format: "craftoria-v1", package_run_id: "123456789", package_run_attempt: 1, title: "Restoring a hand plane", description: "Original workshop restoration.", tags: ["woodworking"], ai_scene_prompts: prompts, short_segments: shorts, short_videos: shorts.map((item, i) => ({ title: "Workshop short " + (i + 1), description: item.hook, tags: ["woodworking"] })) }));
  const commands = [];
  try {
    const result = await renderCraftoriaPackage({
      manifestPath: path.join(input, "manifest.json"), outputDir: output, workDir: work,
      run: async (_command, args) => { commands.push(args); await fs.writeFile(args.at(-1), Buffer.alloc(12000, commands.length)); },
      probe: async file => file.endsWith("workshop-audio.wav")
        ? { hasVideo: false, hasAudio: true, duration: 240, width: 0, height: 0, aspectRatio: 0 }
        : { hasVideo: true, hasAudio: !file.includes("scene-"), duration: file.includes("short-") ? 60 : file.includes("master") ? 240 : 5, width: 720, height: 1280, aspectRatio: 9 / 16 }
    });
    assert.equal(result.ai_scene_count, 48);
    assert.equal(result.package_run_id, "123456789");
    assert.equal(result.shorts.length, 4);
    assert.deepEqual(result.shorts.map(item => item.start), [0, 60, 120, 180]);
    assert.equal(commands.length, 53);
    for (const file of ["craftoria-master.mp4", "craftoria-short-1.mp4", "craftoria-short-2.mp4", "craftoria-short-3.mp4", "craftoria-short-4.mp4", "craftoria-production.json", "manifest.json", "craftoria_job.json"]) {
      assert.ok((await fs.stat(path.join(output, file))).size > 0, file + " should exist");
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("CRAFTORIA production workflow renders and retains a validated master plus four Shorts",()=>{
  const workflow=fsSync.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.match(workflow,/setup-node@v7/);
  assert.match(workflow,/node-version: 22/);
  assert.match(workflow,/assemble-craftoria-package\.mjs/);
  assert.match(workflow,/craftoria-ready-media-/);
  assert.match(workflow,/craftoria-short-4\.mp4/);
  assert.match(workflow,/craftoria-production\.json/);
  assert.match(workflow,/Generate 48 original vertical AI scenes with Agnes/);
  assert.match(workflow,/overwrite: true/);
  const recoveryStep=workflow.indexOf("Preserve resumable Agnes scenes after a failed production run");
  assert.ok(recoveryStep>=0);
  assert.ok(workflow.indexOf("if: failure()",recoveryStep)>recoveryStep);
  assert.match(workflow,/craftoria_job\\.json/);
  assert.match(workflow,/scene-checkpoint\\.json/);
  assert.match(workflow,/AGNES_API_KEY/);
  assert.doesNotMatch(workflow,/KAGGLE_USERNAME|KAGGLE_KEY|kaggle kernels|kaggle datasets/i);
});

test("CRAFTORIA API and cloud worker share explicit readiness and package handoff gates",()=>{
  const api=fsSync.readFileSync(new URL("../api/index.js",import.meta.url),"utf8");
  const runner=fsSync.readFileSync(new URL("../scripts/runner.mjs",import.meta.url),"utf8");
  const workflow=fsSync.readFileSync(new URL("../.github/workflows/cloud-runner.yml",import.meta.url),"utf8");
  const production=fsSync.readFileSync(new URL("../.github/workflows/craftoria-production.yml",import.meta.url),"utf8");
  assert.match(api,/CRAFTORIA_PIPELINE_READY=process\.env\.CRAFTORIA_PIPELINE_READY==="true"/);
  assert.match(runner,/downloadCraftoriaReadyPackage/);
  assert.match(runner,/script\.package_run_id/);
  assert.match(runner,/readyPackage\.files\.shorts\[i\]/);
  assert.match(workflow,/GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(workflow,/GITHUB_REPOSITORY: \$\{\{ github\.repository \}\}/);
  assert.match(workflow,/pipeline_ready=true/);
  assert.match(workflow,/CRAFTORIA_PIPELINE_READY: \$\{\{ steps\.automation\.outputs\.pipeline_ready \}\}/);
  assert.match(production,/package_run_id: process\.env\.GITHUB_RUN_ID/);
});

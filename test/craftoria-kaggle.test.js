import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("CRAFTORIA Kaggle smoke notebook is configured for free GPU validation only", () => {
  const notebook = JSON.parse(fs.readFileSync(new URL("../kaggle/craftoria-ai-scene-smoke.ipynb", import.meta.url), "utf8"));
  assert.equal(notebook.nbformat, 4);
  assert.equal(notebook.metadata.kaggle.isGpuEnabled, true);
  assert.equal(notebook.metadata.kaggle.isInternetEnabled, true);
  const source = notebook.cells.filter(cell => cell.cell_type === "code").flatMap(cell => cell.source).join("");
  assert.match(source, /Wan-AI\/Wan2\.1-T2V-1\.3B-Diffusers/);
  assert.match(source, /craftoria_scene_test\.mp4/);
  assert.match(source, /num_frames=17/);
  assert.match(source, /num_inference_steps=8/);
  assert.match(source, /height=576, width=320/);
  assert.match(source, /audio': False/);
  assert.doesNotMatch(source, /youtube\.videos\.insert|uploadVideo\(/i);
});

test("Kaggle workflow only runs manually and never uploads to YouTube", () => {
  const workflow = fs.readFileSync(new URL("../.github/workflows/kaggle-smoke.yml", import.meta.url), "utf8");
  assert.match(workflow, /workflow_dispatch/);
  assert.match(workflow, /KAGGLE_USERNAME/);
  assert.match(workflow, /KAGGLE_KEY/);
  assert.match(workflow, /github\.run_id/);
  assert.match(workflow, /KernelWorkerStatus/);
  assert.match(workflow, /upload-artifact/);
  assert.doesNotMatch(workflow, /youtube\.videos\.insert|scripts\/runner\.mjs/);
});
test("CRAFTORIA production notebook describes resumable 48-scene original AI generation",async()=>{
  const notebook=JSON.parse(await fs.readFile(new URL("../kaggle/craftoria-production.ipynb",import.meta.url),"utf8"));
  const source=notebook.cells.flatMap(cell=>cell.source||[]).join("");
  assert.match(source,/Wan-AI\/Wan2\.1-T2V-1\.3B-Diffusers/);
  assert.match(source,/len\(prompts\) == 48/);
  assert.match(source,/sha256/);
  assert.match(source,/craftoria-production-batch/);
  assert.match(source,/workshop-audio\.wav/);
  assert.match(source,/CRAFTORIA_SCENE_START/);
  assert.match(source,/CRAFTORIA_SCENE_END/);
  assert.match(source,/youtube/i);
});
test("CRAFTORIA production notebook describes resumable 48-scene original AI generation",async()=>{
  const notebook=JSON.parse(await fs.readFile(new URL("../kaggle/craftoria-production.ipynb",import.meta.url),"utf8"));
  const source=notebook.cells.flatMap(cell=>cell.source||[]).join("");
  assert.match(source,/Wan-AI\/Wan2\.1-T2V-1\.3B-Diffusers/);
  assert.match(source,/len\(prompts\) == 48/);
  assert.match(source,/sha256/);
  assert.match(source,/craftoria-production-batch/);
  assert.match(source,/workshop-audio\.wav/);
  assert.match(source,/CRAFTORIA_SCENE_START/);
  assert.match(source,/CRAFTORIA_SCENE_END/);
  assert.match(source,/youtube/i);
});

import path from "node:path";
import { renderCraftoriaPackage } from "../lib/craftoria-render.js";

function arg(name) {
  const index = process.argv.indexOf("--" + name);
  return index >= 0 ? process.argv[index + 1] : "";
}
const manifestArg = arg("manifest");
const outputArg = arg("output");
if (!manifestArg || !outputArg) throw new Error("Usage: node scripts/assemble-craftoria-package.mjs --manifest PATH --output DIR [--work DIR]");
const manifestPath = path.resolve(manifestArg);
const outputDir = path.resolve(outputArg);
const workDir = path.resolve(arg("work") || path.join(outputDir, "work"));
const result = await renderCraftoriaPackage({ manifestPath, outputDir, workDir });
console.log(JSON.stringify({ ok: true, master: result.master, shorts: result.shorts.map(item => item.file), sceneCount: result.ai_scene_count }, null, 2));

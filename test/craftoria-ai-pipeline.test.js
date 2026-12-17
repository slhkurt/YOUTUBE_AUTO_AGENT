import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { validateCraftoriaManifest, assembleCraftoriaMaster } from "../lib/craftoria-ai-pipeline.js";

async function fixture({lastDuration=1.0625,license="CC0",sha256}={}) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"craftoria-ai-test-"));
  const scenes=[];
  for(let i=0;i<48;i++){const file="scene-"+String(i+1).padStart(2,"0")+".mp4";const bytes=Buffer.alloc(12000,i+1);await fs.writeFile(path.join(dir,file),bytes);scenes.push({file,duration_seconds:i===47?lastDuration:1.0625,prompt:"Scene "+(i+1)+": original AI woodworking close-up, realistic hands sanding walnut with a hand tool from a distinct chronological angle, no face and no text.",sha256:i===0&&sha256?sha256:crypto.createHash("sha256").update(bytes).digest("hex")});}
  await fs.writeFile(path.join(dir,"workshop.wav"),Buffer.alloc(12000,3));
  const manifest={schema_version:1,project:"CRAFTORIA",format:"9:16",target_duration_seconds:240,scenes,shorts:[{start_seconds:0,hook:"Close-up wood shaping detail"},{start_seconds:60,hook:"Precision toolwork in progress"},{start_seconds:120,hook:"Fine sanding texture reveal"},{start_seconds:180,hook:"Final workshop finish reveal"}],audio:{file:"workshop.wav",license,source_url:"https://archive.org/details/example-sound",attribution:"Workshop recording by Example Creator, CC0."}};
  const manifestPath=path.join(dir,"manifest.json");await fs.writeFile(manifestPath,JSON.stringify(manifest));
  return {dir,manifestPath,manifest};
}
test("CRAFTORIA manifest accepts valid 240-second original AI scene pack and commercial-use sound",async()=>{
  const f=await fixture();
  try{const result=await validateCraftoriaManifest(f.manifestPath);assert.equal(result.scenes.length,48);assert.equal(result.totalDuration,51);assert.equal(result.audio.license,"CC0");assert.match(result.scenes[0].sha256,/^[a-f0-9]{64}$/);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA manifest rejects wrong total duration",async()=>{
  const f=await fixture({lastDuration:1.3});
  try{await assert.rejects(()=>validateCraftoriaManifest(f.manifestPath),/kaynak toplamı/);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA manifest rejects non-commercial sound licenses",async()=>{
  const f=await fixture({license:"CC BY-NC 4.0"});
  try{await assert.rejects(()=>validateCraftoriaManifest(f.manifestPath),/lisansı ticari kullanıma uygun/);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA manifest rejects path traversal",async()=>{
  const f=await fixture();f.manifest.scenes[0].file="../outside.mp4";await fs.writeFile(f.manifestPath,JSON.stringify(f.manifest));
  try{await assert.rejects(()=>validateCraftoriaManifest(f.manifestPath),/dışına çıkamaz/);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA manifest rejects tampered scene checksums",async()=>{
  const f=await fixture({sha256:"0".repeat(64)});
  try{await assert.rejects(()=>validateCraftoriaManifest(f.manifestPath),/SHA-256/);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA assembler normalizes each AI scene and mixes attributed workshop sound",async()=>{
  const f=await fixture();const commands=[];
  try{
    const result=await assembleCraftoriaMaster({manifestPath:f.manifestPath,destination:path.join(f.dir,"master.mp4"),workDir:f.dir,run:async(cmd,args)=>{commands.push({cmd,args});},probe:async(file)=>({hasVideo:!file.endsWith("workshop.wav"),hasAudio:!file.includes("scene-"),duration:file.endsWith("workshop.wav")?240:file.includes("scene-")?1.0625:240,width:720,height:1280,aspectRatio:9/16})});
    assert.equal(result.sceneCount,48);assert.equal(result.audioLicense,"CC0");assert.equal(commands.length,49);
    assert.ok(commands[0].args.includes("scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30,format=yuv420p"));
    assert.ok(commands[48].args.some(arg=>String(arg).includes("workshop.wav")));
  }finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA assembler refuses landscape AI scenes before rendering",async()=>{
  const f=await fixture();
  try{await assert.rejects(()=>assembleCraftoriaMaster({manifestPath:f.manifestPath,destination:path.join(f.dir,"master.mp4"),workDir:f.dir,run:async()=>{},probe:async(file)=>file.endsWith("workshop.wav")?({hasVideo:false,hasAudio:true,duration:240,width:0,height:0,aspectRatio:0}):({hasVideo:true,hasAudio:false,duration:5,width:1280,height:720,aspectRatio:16/9})}),/9:16 görüntü doğrulaması/);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA manifest rejects overlapping Shorts selections",async()=>{
  const f=await fixture();f.manifest.shorts[1].start_seconds=29;await fs.writeFile(f.manifestPath,JSON.stringify(f.manifest));
  try{await assert.rejects(()=>validateCraftoriaManifest(f.manifestPath),/en az 30 saniye farklı/);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA assembly rejects short or missing workshop audio rather than looping it",async()=>{
  const f=await fixture();
  try{await assert.rejects(()=>assembleCraftoriaMaster({manifestPath:f.manifestPath,destination:path.join(f.dir,"master.mp4"),workDir:f.dir,run:async()=>{},probe:async(file)=>({hasVideo:!file.endsWith("workshop.wav"),hasAudio:!file.includes("scene-"),duration:file.endsWith("workshop.wav")?30:file.includes("scene-")?5:240,width:720,height:1280,aspectRatio:9/16})}),/en az 239 saniye/);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA assembly rejects short workshop audio rather than looping it",async()=>{
  const f=await fixture();
  try{await assert.rejects(()=>assembleCraftoriaMaster({manifestPath:f.manifestPath,destination:path.join(f.dir,"master.mp4"),workDir:f.dir,run:async()=>{},probe:async(file)=>({hasVideo:!file.endsWith("workshop.wav"),hasAudio:!file.includes("scene-"),duration:file.endsWith("workshop.wav")?30:file.includes("scene-")?5:240,width:720,height:1280,aspectRatio:9/16})}),/en az 239 saniye/);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA runner uploads only the run-matched, checksum-verified media package",async()=>{
  const runner=await fs.readFile(new URL("../scripts/runner.mjs",import.meta.url),"utf8");
  assert.match(runner,/CRAFTORIA_PIPELINE_READY!=="true"/);
  assert.match(runner,/readyPackage\.files\.master/);
  assert.match(runner,/readyPackage\.files\.shorts\[i\]/);
  assert.match(runner,/normalizeCraftoriaShortSegments\(readyPackage\.job\.short_segments\|\|readyPackage\.metadata\.shorts\)/);
  assert.match(runner,/script\.package_run_id/);
  assert.match(runner,/CRAFTORIA package checkpoint/);
  assert.doesNotMatch(runner,/renderCraftoriaShort\(source,file,plan\.start\)/);
});
test("CRAFTORIA assembly prefers Gemini editorial highlight windows over default manifest ranges",async()=>{
  const f=await fixture();
  const selected=[{start_seconds:15,hook:"Detailed first shaping cut"},{start_seconds:70,hook:"Precise joinery close-up"},{start_seconds:130,hook:"Sanding transformation detail"},{start_seconds:180,hook:"Finished walnut surface reveal"}];
  try{const result=await assembleCraftoriaMaster({manifestPath:f.manifestPath,destination:path.join(f.dir,"master.mp4"),workDir:f.dir,shortsPlan:selected,run:async()=>{},probe:async(file)=>({hasVideo:!file.endsWith("workshop.wav"),hasAudio:!file.includes("scene-"),duration:file.endsWith("workshop.wav")?240:file.includes("scene-")?5:240,width:720,height:1280,aspectRatio:9/16})});assert.deepEqual(result.shorts.map(x=>x.start),[15,70,130,180]);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});
test("CRAFTORIA Gemini brief requests four AI-selected Shorts highlight windows",async()=>{
  const api=await fs.readFile(new URL("../api/index.js",import.meta.url),"utf8");
  assert.match(api,/"short_segments":\[\{"start_seconds":integer,"hook":string\} x4\]/);
  assert.match(api,/shortSegments|short_segments/);
  assert.match(api,/highlightStarts/);
});
test("CRAFTORIA manifest rejects a scene that does not match the approved AI prompt set",async()=>{
  const f=await fixture();const expected=Array(48).fill("Different AI prompt, no face, no text, same workshop scene.");
  try{await assert.rejects(()=>validateCraftoriaManifest(f.manifestPath,{expectedScenePrompts:expected}),/promptuyla eşleşmiyor/);}
  finally{await fs.rm(f.dir,{recursive:true,force:true});}
});

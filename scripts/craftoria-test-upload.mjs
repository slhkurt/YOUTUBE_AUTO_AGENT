import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { google } from "googleapis";
import { downloadCraftoriaReadyPackage } from "../lib/craftoria-ready-package.js";

const base=(process.env.APP_BASE_URL||"").replace(/\/$/,"");
const secret=process.env.AUTOMATION_SECRET;
const repository=process.env.GITHUB_REPOSITORY;
const runId=String(process.env.CRAFTORIA_SOURCE_RUN_ID||"");
const runAttempt=Number(process.env.CRAFTORIA_SOURCE_RUN_ATTEMPT||1);
const token=process.env.GH_TOKEN;

async function probe(file){
 const raw=await new Promise((resolve,reject)=>{
  const child=spawn("ffprobe",["-v","error","-show_entries","format=duration:stream=codec_type,width,height","-of","json",file]);
  let stdout="",stderr="";
  child.stdout.on("data",chunk=>stdout+=chunk);
  child.stderr.on("data",chunk=>stderr+=chunk);
  child.on("error",reject);
  child.on("close",code=>code===0?resolve(stdout):reject(new Error(stderr||"ffprobe exited "+code)));
 });
 const data=JSON.parse(raw),streams=data.streams||[],video=streams.find(item=>item.codec_type==="video");
 const width=Number(video?.width||0),height=Number(video?.height||0);
 return {duration:Number(data.format?.duration||0),hasVideo:Boolean(video),hasAudio:streams.some(item=>item.codec_type==="audio"),width,height,aspectRatio:height?width/height:0};
}

async function main(){
 if(!base||!secret||!repository||!token||!/^\d{5,}$/.test(runId)||!Number.isInteger(runAttempt)||runAttempt<1)throw new Error("Private CRAFTORIA test upload configuration is incomplete.");
 const ready=await downloadCraftoriaReadyPackage({repository,token,runId,outputDir:path.join(os.tmpdir(),"craftoria-private-test-"+runId),probe});
 if(Number(ready.metadata.package_run_attempt||1)!==runAttempt)throw new Error("Production package attempt does not match the completed workflow.");
 const authResponse=await fetch(base+"/api/automation/test-upload-token",{
  method:"POST",
  headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json",Accept:"application/json"},
  body:JSON.stringify({testOnly:true,packageRunId:runId,packageRunAttempt:runAttempt}),
  signal:AbortSignal.timeout(55000)
 });
 const auth=await authResponse.json().catch(()=>({}));
 if(!authResponse.ok||auth.ok!==true||auth.testOnly!==true||auth.privacyStatus!=="private"||!auth.accessToken||!auth.channelId)throw new Error(auth.error||"YouTube private test authorization failed.");
 const oauth=new google.auth.OAuth2();
 oauth.setCredentials({access_token:auth.accessToken});
 const youtube=google.youtube({version:"v3",auth:oauth});
 const title=("[PRIVATE TEST] "+String(ready.metadata.title||"CRAFTORIA workshop restoration")).slice(0,100);
 const attribution=ready.metadata.audio?.attribution||"";
 const source=ready.metadata.audio?.source_url||"";
 const description=[
  String(ready.metadata.description||"").slice(0,3500),
  "PRIVATE TEST UPLOAD — This video is uploaded only to validate the CRAFTORIA production and YouTube transfer pipeline. It is not a public release.",
  "Production run: "+runId+" / attempt "+runAttempt,
  attribution,
  source
 ].filter(Boolean).join("\n\n").slice(0,4900);
 const tags=(Array.isArray(ready.metadata.tags)?ready.metadata.tags:[]).map(String).filter(Boolean).slice(0,15);
 const uploaded=await youtube.videos.insert({
  part:["snippet","status"],
  notifySubscribers:false,
  requestBody:{
   snippet:{title,description,tags,categoryId:"26",defaultLanguage:"en",defaultAudioLanguage:"en"},
   status:{privacyStatus:"private",selfDeclaredMadeForKids:false}
  },
  media:{body:(await import("node:fs")).createReadStream(ready.files.master)}
 });
 const videoId=uploaded.data.id;
 if(!videoId)throw new Error("YouTube did not return a video id after the private test upload.");
 console.log("Private test upload accepted by YouTube:",videoId);
 let finalVideo=null,lastStatus="processing";
 const deadline=Date.now()+20*60*1000;
 while(Date.now()<deadline){
  const check=await youtube.videos.list({part:["snippet","status","processingDetails"],id:[videoId]});
  finalVideo=(check.data.items||[])[0]||null;
  if(finalVideo){
   const status=finalVideo.status||{},processing=finalVideo.processingDetails?.processingStatus;
   if(finalVideo.snippet?.channelId!==auth.channelId)throw new Error("Uploaded test video does not belong to the connected CRAFTORIA channel.");
   if(status.privacyStatus!=="private")throw new Error("Test upload privacy unexpectedly changed; expected private.");
   if(status.uploadStatus==="rejected"||status.uploadStatus==="failed"||processing==="failed"||processing==="terminated")throw new Error("YouTube processing failed: "+(status.rejectionReason||processing||status.uploadStatus));
   if(processing==="succeeded"||status.uploadStatus==="processed")break;
   lastStatus="uploadStatus="+(status.uploadStatus||"unknown")+", processing="+(processing||"unknown");
  }
  await new Promise(resolve=>setTimeout(resolve,20000));
 }
 if(!finalVideo||!(finalVideo.processingDetails?.processingStatus==="succeeded"||finalVideo.status?.uploadStatus==="processed"))throw new Error("YouTube private test upload was accepted but processing was not verified within 20 minutes. Last state: "+lastStatus+"; videoId="+videoId);
 console.log("CRAFTORIA PRIVATE YOUTUBE TEST PASSED");
 console.log("Channel:",auth.channelTitle);
 console.log("Video:", "https://www.youtube.com/watch?v="+videoId);
 console.log("Privacy:",finalVideo.status.privacyStatus);
 console.log("Processing:",finalVideo.processingDetails?.processingStatus||finalVideo.status.uploadStatus);
 console.log("Duration:",(await probe(ready.files.master)).duration.toFixed(1),"seconds");
}
main().catch(error=>{console.error("CRAFTORIA private YouTube test failed:",String(error?.stack||error));process.exitCode=1;});

import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { google } from "googleapis";

const base=(process.env.APP_BASE_URL||"").replace(/\/$/,"");
const secret=process.env.AUTOMATION_SECRET;\nconst bypass=process.env.VERCEL_AUTOMATION_BYPASS_SECRET;\nconst apiHeaders={"Authorization":"Bearer "+secret,"Content-Type":"application/json",...(bypass?{"x-vercel-protection-bypass":bypass}:{})};
const font=process.env.FONT_PATH||"/system/fonts/Roboto-Bold.ttf";
const work=await fs.mkdtemp(path.join(os.tmpdir(),"yaa-"));
const run=(cmd,args)=>new Promise((resolve,reject)=>{const p=spawn(cmd,args,{stdio:"inherit"});p.on("error",reject);p.on("close",c=>c===0?resolve():reject(new Error(cmd+" exited "+c)));});
const safeText=s=>String(s||"").replace(/[\r\n]+/g," ").trim().slice(0,420);
async function commonsImage(query,dest){
 try{
  const u=new URL("https://commons.wikimedia.org/w/api.php");u.searchParams.set("action","query");u.searchParams.set("generator","search");u.searchParams.set("gsrsearch","filetype:bitmap "+query);u.searchParams.set("gsrnamespace","6");u.searchParams.set("gsrlimit","1");u.searchParams.set("prop","imageinfo");u.searchParams.set("iiprop","url|extmetadata");u.searchParams.set("iiurlwidth","1280");u.searchParams.set("format","json");
  const r=await fetch(u,{headers:{"User-Agent":"YouTubeAutoAgent/1.0 (personal content automation)"} });if(!r.ok)return null;const j=await r.json();const page=Object.values(j.query?.pages||{})[0];const info=page?.imageinfo?.[0];if(!info?.thumburl)return null;
  const license=info.extmetadata?.LicenseShortName?.value||"License not specified";if(license.toUpperCase().includes("NC")||license.toUpperCase().includes("ND")||(!license.toUpperCase().includes("CC0")&&!license.toLowerCase().includes("public domain")&&!license.toUpperCase().includes("CC BY")))return null;const author=info.extmetadata?.Artist?.value||"Author not listed";const source=info.descriptionurl||info.url;
  const img=await fetch(info.thumburl);if(!img.ok)return null;await fs.writeFile(dest,Buffer.from(await img.arrayBuffer()));
  return {path:dest,credit:"Image: "+page.title+" — "+author+" — "+license+" — "+source};
 }catch{return null;}
}
async function render(scenes,aspect,language,title,attributions){
 const parts=[];
 for(let i=0;i<scenes.length;i++){
  const scene=scenes[i],stem=path.join(work,aspect+"-"+i),audio=stem+".wav",image=stem+".jpg",caption=stem+".txt",video=stem+".mp4";
  const narration=safeText(scene.narration);if(!narration)continue;
  await run("espeak",["-v",language==="tr"?"tr":"en-us","-s",language==="tr"?"158":"165","-w",audio,narration]);
  let found=await commonsImage(scene.visual_query||title,image);
  if(!found){await run("ffmpeg",["-y","-f","lavfi","-i",aspect==="short"?"color=c=#172235:s=720x1280":"color=c=#172235:s=1280x720","-frames:v","1",image]);}
  if(found)attributions.add(found.credit);
  const words=narration.replaceAll(":"," ").replaceAll("%"," ").split(/\s+/);const wrapped=[];let line="";for(const word of words){if((line+" "+word).trim().length>40){wrapped.push(line);line=word;}else{line=(line+" "+word).trim();}}if(line)wrapped.push(line);await fs.writeFile(caption,wrapped.join("\n"));
  const scale=aspect==="short"?"scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280":"scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720";
  const vf=scale+",drawtext=fontfile="+font+":textfile="+caption+":fontcolor=white:fontsize="+(aspect==="short"?"32":"38")+":line_spacing=10:box=1:boxcolor=black@0.58:boxborderw=18:x=(w-text_w)/2:y=h-text_h-65";
  await run("ffmpeg",["-y","-loop","1","-i",image,"-i",audio,"-vf",vf,"-c:v","libx264","-tune","stillimage","-c:a","aac","-b:a","128k","-shortest","-pix_fmt","yuv420p","-r","30",video]);
  parts.push(video);
 }
 if(!parts.length)throw new Error("Video sahnesi oluşturulamadı");
 const list=path.join(work,aspect+"-concat.txt");await fs.writeFile(list,parts.map(p=>"file '"+p.replace(/'/g,"'\\''")+"'").join("\n"));
 const output=path.join(work,aspect+".mp4");await run("ffmpeg",["-y","-f","concat","-safe","0","-i",list,"-c","copy",output]);return output;
}
async function uploadVideo(youtube,file,script,privacy,short=false){
 const title=(short?(script.short_title||script.title)+" #Shorts":script.title).slice(0,100);
 const description=(short?(script.short_description||script.description):(script.description||"")).slice(0,4800);
 const tags=(script.tags||[]).filter(x=>typeof x==="string").slice(0,20);
 const result=await youtube.videos.insert({part:["snippet","status"],notifySubscribers:false,requestBody:{snippet:{title,description,tags,categoryId:"24",defaultLanguage:script.language==="en"?"en":"tr"},status:{privacyStatus:"unlisted",selfDeclaredMadeForKids:false}},media:{body:(await import("node:fs")).createReadStream(file)}});
 return result.data.id;
}
async function main(){
 if(!base||!secret||!bypass)throw new Error("APP_BASE_URL, AUTOMATION_SECRET ve VERCEL_AUTOMATION_BYPASS_SECRET ayarlanmalı");
 const r=await fetch(base+"/api/automation/prepare",{method:"POST",headers:apiHeaders,body:"{}"});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Hazırlık isteği başarısız");
 if(data.alreadyDone){console.log("Bugünün işi zaten tamamlanmış.");return;}
 const {job,script,accessToken,visibility}=data;if(!job?.id||!accessToken||!script)throw new Error("Sunucu eksik üretim verisi döndürdü");script.language=job.language;
 const auth=new google.auth.OAuth2();auth.setCredentials({access_token:accessToken});const youtube=google.youtube({version:"v3",auth});
 const attributions=new Set();let uploadedLongId=null;const uploadedShortIds=[];
 try{
  if(data.contentType==="long"){
   const longFile=await render(script.scenes||[],"long",job.language,script.title,attributions);
   script.description=(script.description||"")+"\n\nImage attributions:\n"+[...attributions].join("\n");
   const longId=await uploadVideo(youtube,longFile,script,"unlisted",false);uploadedLongId=longId;
   try{const thumb=path.join(work,"thumbnail.jpg"),caption=path.join(work,"thumbnail.txt");await fs.writeFile(caption,String(script.thumbnail_text||script.title).replaceAll(":"," ").replaceAll("\\"," "));await run("ffmpeg",["-y","-i",path.join(work,"long-0.jpg"),"-vf","scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,drawtext=fontfile="+font+":textfile="+caption+":fontcolor=white:fontsize=64:box=1:boxcolor=black@0.6:boxborderw=24:x=(w-text_w)/2:y=h-text_h-60","-frames:v","1",thumb]);await youtube.thumbnails.set({videoId:longId,media:{mimeType:"image/jpeg",body:(await import("node:fs")).createReadStream(thumb)}});}catch(e){console.warn("Özel kapak yüklenemedi:",e.message)}
   const done=await fetch(base+"/api/automation/complete",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId:job.id,longVideoId:longId,shortVideoIds:[]})});
   if(!done.ok)throw new Error("Uzun video yüklendi ancak kayıt güncellenemedi");
   console.log("Uzun video liste dışı yüklendi; panelde onay bekliyor:",longId);
  }else{
   const items=script.short_videos||[];if(items.length!==4)throw new Error("Shorts üretimi 4 ayrı video içermiyor");
   const ids=[];
   for(let i=0;i<items.length;i++){
    const item=items[i],shortPayload={...script,title:item.title,description:item.description,short_title:item.title,short_description:item.description,tags:script.tags||[]};
    const file=await render(item.scenes||[],"short",job.language,item.title,attributions);
    const id=await uploadVideo(youtube,file,shortPayload,"unlisted",true);ids.push(id);uploadedShortIds.push(id);
   }
   const done=await fetch(base+"/api/automation/complete",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId:job.id,shortVideoIds:ids})});
   if(!done.ok)throw new Error("Shorts videoları yüklendi ancak kayıt güncellenemedi");
   console.log("Dört ayrı Shorts liste dışı yüklendi; panelde onay bekliyor:",ids.join(", "));
  }
 }catch(e){await fetch(base+"/api/automation/complete",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId:job.id,error:e.message,longVideoId:uploadedLongId,shortVideoIds:uploadedShortIds})}).catch(()=>{});throw e;}
}
try{await main();}finally{await fs.rm(work,{recursive:true,force:true});}

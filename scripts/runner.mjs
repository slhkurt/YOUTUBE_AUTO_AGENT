import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { google } from "googleapis";
import { assertVideoDuration as assertDuration, buildAtempoFilter } from "../lib/video-duration.js";
import { captionChunks, cleanCaptionText } from "../lib/captions.js";
import { splitScenesIntoParts } from "../lib/long-video-parts.js";
import { downloadCraftoriaReadyPackage } from "../lib/craftoria-ready-package.js";
import { sanitizeYoutubeDescription, cleanMetadataText, validateYoutubeMetadata, fitYoutubeTitle, repairCraftoriaShortMetadata } from "../lib/youtube-metadata.js";

const base=(process.env.APP_BASE_URL||"").replace(/\/$/,"");
const secret=process.env.AUTOMATION_SECRET;
const apiHeaders={"Authorization":"Bearer "+secret,"Content-Type":"application/json"};
async function fetchWithRetry(url, options = {}, label = "API request") {
 let lastError;
 for (let attempt=1;attempt<=4;attempt++) {
  try {
   const response=await fetch(url,{...options,signal:options.signal||AbortSignal.timeout(55000)});
   if(response.ok||![408,425,429,500,502,503,504].includes(response.status)||attempt===4)return response;
   lastError=new Error(label+" HTTP "+response.status);
  } catch(error) {
   lastError=error;
   if(attempt===4||!(/fetch failed|network|socket|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR|timeout/i.test(String(error?.message||error))))throw error;
  }
  const delay=Math.min(20000,1500*2**(attempt-1));
  console.warn(label+" geçici bağlantı hatası; "+delay+" ms sonra tekrar ("+attempt+"/4).");
  await new Promise(resolve=>setTimeout(resolve,delay));
 }
 throw lastError;
}
const font=process.env.FONT_PATH||(process.platform==="android"?"/system/fonts/Roboto-Bold.ttf":"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf");
const work=await fs.mkdtemp(path.join(os.tmpdir(),"yaa-"));
const run=(cmd,args)=>new Promise((resolve,reject)=>{const p=spawn(cmd,args,{stdio:"inherit"});p.on("error",reject);p.on("close",c=>c===0?resolve():reject(new Error(cmd+" exited "+c)));});
const capture=(cmd,args)=>new Promise((resolve,reject)=>{let out="",err="";const p=spawn(cmd,args);p.stdout.on("data",x=>out+=x);p.stderr.on("data",x=>err+=x);p.on("error",reject);p.on("close",c=>c===0?resolve(out.trim()):reject(new Error(err||cmd+" exited "+c)));});
const probeDuration=async file=>Number(await capture("ffprobe",["-v","error","-show_entries","format=duration","-of","default=noprint_wrappers=1:nokey=1",file]));

async function waitForYoutubeProcessing(youtube,videoId,timeoutMs=20*60*1000){
 const deadline=Date.now()+timeoutMs;
 let missingCount=0,lastState="YouTube API henüz video kaydını göstermedi";
 while(Date.now()<deadline){
  let response;
  try{
   response=await youtube.videos.list({part:["status","processingDetails"],id:[videoId]});
  }catch(error){
   const message=String(error?.message||error);
   if(!/404|not found|backendError|service unavailable|temporar|rate limit|429|500|503/i.test(message))throw error;
   lastState=message.slice(0,240);
   await new Promise(resolve=>setTimeout(resolve,15000));
   continue;
  }
  const video=(response.data.items||[])[0];
  if(!video){
   missingCount++;
   lastState="YouTube API video kaydını henüz döndürmedi ("+missingCount+" kontrol)";
   console.warn(lastState+":",videoId);
   await new Promise(resolve=>setTimeout(resolve,15000));
   continue;
  }
  missingCount=0;
  const status=video.status||{},processing=video.processingDetails?.processingStatus;
  const reason=status.rejectionReason||"";
  if(["rejected","failed","deleted"].includes(status.uploadStatus)||["failed","terminated"].includes(processing)||reason){
   return {ok:false,tooLong:reason==="tooLong"||/too long|maximum duration/i.test(reason),reason:reason||status.uploadStatus||processing||"processing_failed"};
  }
  if(processing==="succeeded"||status.uploadStatus==="processed")return {ok:true};
  lastState="uploadStatus="+(status.uploadStatus||"unknown")+", processingStatus="+(processing||"unknown");
  await new Promise(resolve=>setTimeout(resolve,20000));
 }
 const error=new Error("YouTube yükleme/işleme doğrulaması 20 dakika içinde tamamlanmadı; son durum: "+lastState+"; video: "+videoId);error.videoId=videoId;throw error;
}

const safeText=s=>String(s||"").replace(/[\r\n]+/g," ").trim().slice(0,420);
function parseSrtCaptionCues(source,maxWords=7){
 const parseTime=value=>{const match=value.trim().match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/);return match?Number(match[1])*3600+Number(match[2])*60+Number(match[3])+Number(match[4])/1000:NaN;};
 const words=[];
 for(const block of String(source||"").replace(/^\uFEFF/,"").replace(/\r/g,"").split(/\n{2,}/)){
  const lines=block.split("\n"),index=lines.findIndex(line=>line.includes("-->"));
  if(index<0)continue;
  const [startText,endText]=lines[index].split("-->").map(x=>x.trim().split(/\s+/)[0]);
  const start=parseTime(startText),end=parseTime(endText),text=cleanCaptionText(lines.slice(index+1).join(" "));
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||!text)continue;
  const parts=text.split(/\s+/).filter(Boolean),span=(end-start)/Math.max(1,parts.length);
  for(let i=0;i<parts.length;i++)words.push({text:parts[i],start:start+i*span,end:start+(i+1)*span});
 }
 const cues=[];
 for(let i=0;i<words.length;i+=maxWords){
  const group=words.slice(i,i+maxWords);
  if(group.length)cues.push({text:group.map(x=>x.text).join(" "),start:group[0].start,end:group[group.length-1].end});
 }
 return cues;
}

const commonsImageCache=new Map();
async function commonsImage(query,dest,usedImages=new Set()){
 const key=String(query||"").trim().toLowerCase();if(!key)return null;
 let candidate=commonsImageCache.get(key);
 if(candidate&&usedImages.has(candidate.url)){commonsImageCache.delete(key);candidate=undefined;}
 if(candidate===undefined){
  candidate=null;
  try{
   const u=new URL("https://commons.wikimedia.org/w/api.php");u.searchParams.set("action","query");u.searchParams.set("generator","search");u.searchParams.set("gsrsearch","filetype:bitmap "+query);u.searchParams.set("gsrnamespace","6");u.searchParams.set("gsrlimit","8");u.searchParams.set("prop","imageinfo");u.searchParams.set("iiprop","url|extmetadata");u.searchParams.set("iiurlwidth","1280");u.searchParams.set("format","json");
   const r=await fetch(u,{headers:{"User-Agent":"YouTubeAutoAgent/1.0 (personal content automation)"},signal:AbortSignal.timeout(10000)});
   if(r.ok){
    const j=await r.json();
    for(const page of Object.values(j.query?.pages||{})){
     const info=page?.imageinfo?.[0];if(!info?.thumburl||usedImages.has(info.thumburl))continue;
     const license=cleanMetadataText(info.extmetadata?.LicenseShortName?.value||"License not specified");
     const permitted=/CC0|public domain|\bCC BY(?:-SA)?\b/i.test(license);
     if(!permitted||/\bNC\b|\bND\b/i.test(license))continue;
     const author=cleanMetadataText(info.extmetadata?.Artist?.value||"Author not listed");
     const source=String(info.descriptionurl||info.url||"").replace(/[<>\\u0000-\\u001f]/g,"");
     candidate={url:info.thumburl,credit:"Image: "+cleanMetadataText(page.title)+" — "+author+" — "+license+" — "+source};
     break;
    }
   }
  }catch{}
  commonsImageCache.set(key,candidate);
 }
 if(!candidate)return null;
 try{
  const img=await fetch(candidate.url,{signal:AbortSignal.timeout(15000)});
  if(!img.ok)return null;
  const bytes=Buffer.from(await img.arrayBuffer());
  if(bytes.length<2048||bytes.length>20*1024*1024)return null;
  await fs.writeFile(dest,bytes);
  usedImages.add(candidate.url);
  return {path:dest,credit:candidate.credit};
 }catch{return null;}
}
const nasaImageCache=new Map();
async function nasaImage(query,dest,usedImages=new Set()){
 const key=String(query||"").trim().toLowerCase();
 if(!key)return null;
 let candidate=nasaImageCache.get(key);
 if(candidate&&usedImages.has(candidate.url)){nasaImageCache.delete(key);candidate=undefined;}
 if(candidate===undefined){
  candidate=null;
  try{
   const search=new URL("https://images-api.nasa.gov/search");
   search.searchParams.set("q",query);search.searchParams.set("media_type","image");search.searchParams.set("page_size","8");
   const response=await fetch(search,{signal:AbortSignal.timeout(12000)});
   if(response.ok){
    const payload=await response.json();
    for(const item of payload.collection?.items||[]){
     const meta=item.data?.[0]||{},center=String(meta.center||"");
     if(!/^(NASA|JPL|JSC|KSC|GSFC|MSFC|ARC|GRC|LaRC|AFRC|SSC|HQ)$/i.test(center))continue;
     const description=String(meta.description||"")+" "+String(meta.title||"");
     if(/©|copyright|all rights reserved|used with permission|not for publication|third.party/i.test(description))continue;
     if(!item.href)continue;
     const assetsResponse=await fetch(item.href,{signal:AbortSignal.timeout(12000)});
     if(!assetsResponse.ok)continue;
     const assets=await assetsResponse.json();
     const urls=Array.isArray(assets)?assets:[];
     const imageUrls=urls.filter(url=>typeof url==="string"&&/^https:\/\//i.test(url)&&/\.(?:jpe?g|png)$/i.test(new URL(url).pathname)&&!/(?:thumb|small|medium|large)/i.test(new URL(url).pathname));
     const chosen=imageUrls[0]||urls.find(url=>typeof url==="string"&&/\.(?:jpe?g|png)(?:\?|$)/i.test(url));
     if(!chosen||usedImages.has(chosen))continue;
     const id=String(meta.nasa_id||"").replace(/[^A-Za-z0-9_-]/g,"");
     candidate={url:chosen,credit:"NASA Image and Video Library — "+cleanMetadataText(meta.photographer||meta.secondary_creator||center)+" — public domain unless otherwise noted — https://images.nasa.gov/details/"+id};
     break;
    }
   }
  }catch{}
  nasaImageCache.set(key,candidate);
 }
 if(!candidate)return null;
 try{
  const response=await fetch(candidate.url,{signal:AbortSignal.timeout(20000)});
  if(!response.ok)return null;
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length<2048||bytes.length>20*1024*1024)return null;
  await fs.writeFile(dest,bytes);
  usedImages.add(candidate.url);
  return {path:dest,credit:candidate.credit};
 }catch{return null;}
}
async function addBackgroundMusic(input,duration,title,aspect){
 const music=path.join(work,aspect+"-ambient-score.mp3"),mixed=path.join(work,aspect+"-with-music.mp4");
 const mood=/space|voyager|planet|universe|uzay|gezegen|evren|mystery|secret|sır|gizem|history|tarih|ancient|antik/i.test(title||"")?"mystery":/technology|science|bilim|robot|computer|teknoloji|gelecek/i.test(title||"")?"science":"documentary";
 const chords={
  mystery:[[146.83,174.61,220],[130.81,164.81,196],[110,146.83,174.61],[123.47,164.81,196]],
  science:[[164.81,196,246.94],[130.81,164.81,196],[146.83,174.61,220],[110,146.83,174.61]],
  documentary:[[164.81,196,246.94],[130.81,164.81,196],[146.83,174.61,220],[123.47,164.81,196]]
 }[mood];
 const frequency=index=>"if(lt(mod(t\\,32)\\,8)\\,"+chords[0][index]+"\\,if(lt(mod(t\\,32)\\,16)\\,"+chords[1][index]+"\\,if(lt(mod(t\\,32)\\,24)\\,"+chords[2][index]+"\\,"+chords[3][index]+")))";
 const expression=chords[0].map((_,i)=>"0.035*sin(2*PI*("+frequency(i)+")*t)+0.009*sin(2*PI*(("+frequency(i)+")*2.002)*t)").join("+")+"+0.012*sin(2*PI*(("+frequency(0)+")/2)*t)";
 const source="aevalsrc="+expression+":s=44100:d="+duration.toFixed(3)+":c=mono";
 const scoreFilter="highpass=f=55,lowpass=f=2400,chorus=0.5:0.9:50|60:0.4|0.3:0.25|0.3:2|3,aecho=0.8:0.7:60|120:0.25|0.15,volume=0.8,afade=t=in:st=0:d=3,afade=t=out:st="+Math.max(0,duration-5).toFixed(3)+":d=5";
 await run("ffmpeg",["-y","-f","lavfi","-i",source,"-af",scoreFilter,"-c:a","libmp3lame","-q:a","5",music]);
 await run("ffmpeg",["-y","-i",input,"-i",music,"-filter_complex","[1:a]aresample=44100,volume=0.9[m];[m][0:a]sidechaincompress=threshold=0.05:ratio=8:attack=20:release=650:makeup=1[ducked];[0:a][ducked]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,alimiter=limit=0.95[a]","-map","0:v:0","-map","[a]","-c:v","copy","-c:a","aac","-b:a","192k","-shortest","-movflags","+faststart",mixed]);
 return mixed;
}
async function createFreeIllustration(scene,title,aspect,index,dest){
 const width=aspect==="short"?360:640,height=aspect==="short"?640:360;
 const subject=String(scene.visual_query||"")+" "+String(scene.narration||"")+" "+String(title||"");
 const kind=/space|planet|voyager|universe|star|moon|mars|uzay|gezegen|evren|yıldız|ay|mars/i.test(subject)?"space":/computer|robot|chip|software|technology|ai\b|circuit|teknoloji|bilgisayar|yapay zekâ|yapay zeka/i.test(subject)?"tech":/history|ancient|empire|war|historical|tarih|antik|imparatorluk|savaş/i.test(subject)?"history":/science|molecule|atom|biology|physics|laboratory|bilim|molekül|atom|fizik|laboratuvar/i.test(subject)?"science":"documentary";
 const palettes={space:[[5,10,28],[12,32,67],[56,25,82],[105,65,130]],tech:[[4,17,26],[5,44,58],[10,86,98],[45,170,170]],history:[[28,18,14],[75,48,30],[124,88,50],[202,159,95]],science:[[5,19,30],[12,54,73],[20,105,111],[93,184,164]],documentary:[[13,18,35],[38,37,75],[83,52,98],[171,103,90]]};
 const colors=palettes[kind],pixels=Buffer.alloc(width*height*3);
 let seed=2166136261;for(const ch of subject+"|"+index)seed=Math.imul(seed^ch.charCodeAt(0),16777619);
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const t=y/(height-1),v=0.88+0.12*Math.sin(x/width*Math.PI),offset=(y*width+x)*3;
  for(let c=0;c<3;c++)pixels[offset+c]=Math.max(0,Math.min(255,Math.round((colors[0][c]*(1-t)+colors[1][c]*t)*v)));
 }
 const set=(x,y,color)=>{x=Math.round(x);y=Math.round(y);if(x<0||y<0||x>=width||y>=height)return;const p=(y*width+x)*3;for(let c=0;c<3;c++)pixels[p+c]=color[c];};
 const line=(x0,y0,x1,y1,color,thick=1)=>{x0=Math.round(x0);y0=Math.round(y0);x1=Math.round(x1);y1=Math.round(y1);let dx=Math.abs(x1-x0),sx=x0<x1?1:-1,dy=-Math.abs(y1-y0),sy=y0<y1?1:-1,err=dx+dy;for(;;){for(let ox=-thick;ox<=thick;ox++)for(let oy=-thick;oy<=thick;oy++)if(ox*ox+oy*oy<=thick*thick+1)set(x0+ox,y0+oy,color);if(x0===x1&&y0===y1)break;const e=2*err;if(e>=dy){err+=dy;x0+=sx;}if(e<=dx){err+=dx;y0+=sy;}}};
 const circle=(cx,cy,r,color,fill=false)=>{const r0=Math.max(1,Math.floor(r));for(let y=-r0;y<=r0;y++)for(let x=-r0;x<=r0;x++){const d=x*x+y*y;if(fill?d<=r0*r0:Math.abs(d-r0*r0)<r0*2)set(cx+x,cy+y,color);}};
 const ellipse=(cx,cy,rx,ry,color)=>{for(let t=0;t<Math.PI*2;t+=0.008)set(cx+Math.cos(t)*rx,cy+Math.sin(t)*ry,color);};
 for(let n=0;n<(kind==="space"?100:55);n++){const x=random()*width,y=random()*height;set(x,y,n%8===0?[115,196,220]:[150,171,190]);}
 if(kind==="space"){
  const cx=width*0.63,cy=height*0.52,r=Math.min(width,height)*0.24;
  for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){const d=Math.sqrt(x*x+y*y);if(d<r){const shade=1-d/r,light=Math.max(0,1-(Math.sqrt((x+r*.4)**2+(y+r*.4)**2)/(r*1.8)));set(cx+x,cy+y,[Math.round(22+52*shade+55*light),Math.round(65+70*shade+60*light),Math.round(118+72*shade+65*light)]);}}
  ellipse(cx,cy,r*1.55,r*0.43,[118,164,205]);ellipse(cx,cy,r*1.43,r*0.36,[65,117,167]);circle(cx-r*.25,cy-r*.3,r*.06,[195,215,230],true);
 }else if(kind==="tech"){
  for(let x=20;x<width;x+=28)line(x,0,x,height,[19,73,82]);for(let y=18;y<height;y+=28)line(0,y,width,y,[19,73,82]);
  for(let n=0;n<18;n++){let x=random()*width,y=random()*height,mid=x+(random()-.5)*80,ey=Math.max(8,Math.min(height-8,y+(random()-.5)*100));line(x,y,mid,y,[30,145,153],1);line(mid,y,mid,ey,[30,145,153],1);line(mid,ey,Math.min(width-4,mid+35),ey,[30,145,153],1);circle(mid,ey,4,[94,218,207],true);}
  circle(width*.5,height*.5,Math.min(width,height)*.17,[65,195,191]);circle(width*.5,height*.5,Math.min(width,height)*.1,[65,195,191]);
 }else if(kind==="history"){
  for(let n=0;n<13;n++){const cx=width*(.2+random()*.65),cy=height*(.2+random()*.6),rx=30+random()*140,ry=15+random()*70;ellipse(cx,cy,rx,ry,[120,89,58]);}
  line(width*.12,height*.72,width*.88,height*.72,[220,177,103],2);
  for(let n=0;n<6;n++){const x=width*(.15+n*.14);line(x,height*.68,x,height*.76,[228,188,121],2);circle(x,height*.72,4,[238,205,146],true);}
 }else if(kind==="science"){
  const nodes=[];for(let n=0;n<9;n++)nodes.push([width*(.2+random()*.6),height*(.2+random()*.6)]);
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++)if(random()>.52)line(nodes[i][0],nodes[i][1],nodes[j][0],nodes[j][1],[48,143,153],1);
  for(const [x,y] of nodes){circle(x,y,13,[93,207,187],true);circle(x,y,18,[36,116,140]);}
  ellipse(width*.5,height*.5,width*.31,height*.18,[67,155,167]);
 }else{
  for(let n=0;n<8;n++){const x=width*(.15+random()*.7),y=height*(.15+random()*.7),r=18+random()*65;circle(x,y,r,[119,102,164]);}
  for(let n=0;n<8;n++)line(random()*width,random()*height,random()*width,random()*height,[91,94,151],1);
 }
 const ppm=dest+".ppm";
 await fs.writeFile(ppm,Buffer.concat([Buffer.from("P6\n"+width+" "+height+"\n255\n"),pixels]));
 await run("ffmpeg",["-y","-i",ppm,dest]);
 await fs.rm(ppm,{force:true});
 return {path:dest,credit:"Original zero-cost procedural illustration created for this scene; not an archival photograph."};
}
async function render(scenes,aspect,language,title,attributions,options={}){
 const parts=[],usedImages=new Set();
 for(let i=0;i<scenes.length;i++){
  const scene=scenes[i],stem=path.join(work,aspect+"-"+i),audio=stem+".mp3",image=stem+".png",video=stem+".mp4";
  const narration=cleanCaptionText(safeText(scene.narration));if(!narration)continue;
  const voice=language==="tr"?"tr-TR-AhmetNeural":"en-US-GuyNeural",subtitleFile=stem+".srt";
  await run(process.platform==="android"?"python":"python3",["-m","edge_tts","--voice",voice,"--text",narration,"--write-media",audio,"--write-subtitles",subtitleFile]);
  let found=null;
  if(options.allowRemoteImages!==false){
   const visual=String(scene.visual_query||"").trim();
   const compact=visual.replace(/[^a-zA-Z0-9\s-]/g," ").split(/\s+/).filter(word=>word.length>2).slice(0,7).join(" ");
   const narrationTerms=narration.replace(/[^\p{L}\p{N}\s-]/gu," ").split(/\s+/).filter(word=>word.length>4).slice(0,6).join(" ");
   const voyagerAliases=/voyager\s*1/i.test(visual+" "+title+" "+narration)?["Voyager 1 spacecraft NASA","Voyager spacecraft NASA","Voyager mission spacecraft"]:[];
   const queries=[visual,compact,visual.split(/[,.]/)[0],narrationTerms,...voyagerAliases,title].filter((value,index,array)=>value&&array.indexOf(value)===index);
   for(const query of queries){found=await commonsImage(query,image,usedImages);if(!found)found=await nasaImage(query,image,usedImages);if(found)break;}
   if(!found){console.log("Arşiv fotoğrafı bulunamadı; sahneye özel ücretsiz vektör illüstrasyonu hazırlanıyor:",i+1);found=await createFreeIllustration(scene,title,aspect,i,image);}
  }
  if(!found&&options.allowRemoteImages===false){if(options.proceduralImages)found=await createFreeIllustration(scene,title,aspect,i,image);else await run("ffmpeg",["-y","-f","lavfi","-i",aspect==="short"?"color=c=#172235:s=720x1280":"color=c=#172235:s=1280x720","-frames:v","1",image]);}
  else if(!found)throw new Error("Sahne görseli bulunamadı; görselsiz video yüklenmeyecek: "+String(scene.visual_query||title).slice(0,120));
  if(found)attributions.add(found.credit);
  const audioDuration=await probeDuration(audio),subtitleText=await fs.readFile(subtitleFile,"utf8").catch(()=>""),timedCues=parseSrtCaptionCues(subtitleText,aspect==="short"?6:7);
  const chunks=captionChunks(narration,aspect==="short"?6:7),totalWords=chunks.reduce((sum,chunk)=>sum+chunk.split(/\s+/).length,0)||1,captionFilters=[];
  let elapsed=0;
  const captionItems=timedCues.length?timedCues:chunks.map(chunk=>{const count=chunk.split(/\s+/).length,start=elapsed,end=elapsed+audioDuration*count/totalWords;elapsed=end;return {text:chunk,start,end};});
  for(let ci=0;ci<captionItems.length;ci++){
   const item=captionItems[ci],chunk=cleanCaptionText(item.text),start=Math.max(0,item.start),end=Math.min(audioDuration,item.end);
   if(!chunk||end<=start)continue;
   const captionFile=stem+"-caption-"+ci+".txt",maxLine=aspect==="short"?22:35;
   let currentLine="",wrapped=[];
   for(const word of chunk.split(/\s+/)){
    if((currentLine+" "+word).trim().length>maxLine){wrapped.push(currentLine);currentLine=word;}
    else currentLine=(currentLine+" "+word).trim();
   }
   if(currentLine)wrapped.push(currentLine);
   await fs.writeFile(captionFile,wrapped.join("\n"),"utf8");
   captionFilters.push("drawtext=fontfile="+font+":textfile="+captionFile+":expansion=none:fontcolor=white:fontsize="+(aspect==="short"?"29":"35")+":line_spacing=8:box=1:boxcolor=black@0.62:boxborderw=14:x=(w-text_w)/2:y=h-text_h-"+(aspect==="short"?"145":"70")+":fix_bounds=1:enable='between(t\,"+start.toFixed(3)+"\,"+end.toFixed(3)+")'");
  }
  const scale=aspect==="short"?"scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280":"scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720";
  const pan=i%2===0?"sin(on/110)*iw*0.018":"0-sin(on/110)*iw*0.018";
  const motion="zoompan=z='min(zoom+0.00012,1.08)':x='iw/2-(iw/zoom/2)+"+pan+"':y='ih/2-(ih/zoom/2)+cos(on/130)*ih*0.012':d=1:s="+(aspect==="short"?"720x1280":"1280x720")+":fps=30";
  const vf=scale+","+motion+","+captionFilters.join(",");
  await run("ffmpeg",["-y","-loop","1","-i",image,"-i",audio,"-vf",vf,"-c:v","libx264","-tune","stillimage","-c:a","aac","-b:a","128k","-shortest","-pix_fmt","yuv420p","-r","30",video]);
  parts.push(video);
 }
 if(!parts.length)throw new Error("Video sahnesi oluşturulamadı");
 const list=path.join(work,aspect+"-concat.txt");
 await fs.writeFile(list,parts.map(p=>"file '"+p.replace(/'/g,"'\\''")+"'").join("\n"));
 const output=path.join(work,aspect+".mp4");
 await run("ffmpeg",["-y","-f","concat","-safe","0","-i",list,"-c","copy",output]);
 let duration=await probeDuration(output);
 const minimum=options.smoke?2:(aspect==="long"?300:45),maximum=options.smoke?600:(aspect==="long"?540:180);
 let calibrated=false,finalFile=output;
 if(duration<minimum||duration>maximum){
  const target=duration<minimum?(aspect==="long"?420:50):(aspect==="long"?420:170);
  const filter=buildAtempoFilter(duration/target),calibratedFile=path.join(work,aspect+"-calibrated.mp4");
  const videoFilters=duration<target?["-vf","tpad=stop_mode=clone:stop_duration="+(target-duration).toFixed(3)]:["-vf","setpts=PTS/"+(duration/target).toFixed(8)];
  console.log(aspect==="long"?"Uzun video":"Shorts","süre aralığı dışında; otomatik kalibrasyon:",duration.toFixed(1),"->",target,"sn");
  await run("ffmpeg",["-y","-i",output,"-map","0:v:0","-map","0:a:0",...videoFilters,"-filter:a",filter,"-c:v","libx264","-preset","veryfast","-crf","23","-c:a","aac","-b:a","160k","-shortest","-movflags","+faststart",calibratedFile]);
  duration=await probeDuration(calibratedFile);finalFile=calibratedFile;calibrated=true;
 }
 if(!options.smoke)assertDuration(duration,aspect==="long"?420:50,aspect==="long"?"Uzun video":"Shorts 1");
 const musicFile=await addBackgroundMusic(finalFile,duration,title,aspect);
 console.log("Ücretsiz özgün arka plan müziği eklendi; konuşma sırasında otomatik kısılıyor.");
 return {file:musicFile,duration,calibrated};
}
async function checkpointUploadedVideo(jobId,videoId){
 const response=await fetchWithRetry(base+"/api/automation/checkpoint",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId,videoId})},"YouTube upload checkpoint");
 const result=await response.json().catch(()=>({}));
 if(response.status===404){
  console.warn("Üretim API'sinde anlık kontrol noktası henüz dağıtılmamış; yüklenen kimlik iş sonu kaydında saklanacak.");
  return {ok:false,checkpointUnavailable:true};
 }
 if(!response.ok)throw new Error(result.error||"Yüklenen video kimliği güvenli biçimde kaydedilemedi");
 return result;
}
async function uploadVideo(youtube,file,script,privacy,short=false,onUploaded){
 const safeScript=short&&script.format==="craftoria-v1"?{...script,...repairCraftoriaShortMetadata({title:script.short_title||script.title,description:script.short_description||script.description,tags:script.tags},script)}:script;
 const rawTitle=String(short?(safeScript.short_title||safeScript.title):safeScript.title||"").replace(/[\r\n]+/g," ").replace(/\s+#Shorts$/i,"").trim();const fittedTitle=fitYoutubeTitle(rawTitle,short?91:100);const title=short?(fittedTitle+" #Shorts").slice(0,100):fittedTitle;
 const description=sanitizeYoutubeDescription(short?(safeScript.short_description||safeScript.description):(safeScript.description||""),4500);
 const tags=[...new Set((safeScript.tags||[]).filter(x=>typeof x==="string").map(x=>cleanMetadataText(x)).filter(Boolean))].slice(0,15);const metadataIssues=validateYoutubeMetadata({title,description,tags},{language:safeScript.language||"en",short});if(metadataIssues.length)throw new Error("Yükleme öncesi SEO metadata kalite kontrolü başarısız: "+metadataIssues.join("; "));
 const defaultLanguage=safeScript.format==="craftoria-v1"?"en":safeScript.language==="en"?"en":"tr";
 const insert=async input=>(await youtube.videos.insert({part:["snippet","status"],notifySubscribers:true,requestBody:{snippet:{title,description,tags,categoryId:"26",defaultLanguage,defaultAudioLanguage:defaultLanguage},status:{privacyStatus:privacy,selfDeclaredMadeForKids:false}},media:{body:(await import("node:fs")).createReadStream(input)}})).data.id;
 const insertAndVerify=async input=>{
  const id=await insert(input);if(!id)throw new Error("YouTube yüklemesi video kimliği döndürmedi");
  try{if(onUploaded)await onUploaded(id);}catch(error){error.videoId=id;throw error;}
  const processing=await waitForYoutubeProcessing(youtube,id);
  if(!processing.ok){const error=new Error("YouTube videoyu işleyemedi: "+processing.reason);error.videoId=id;error.youtubeReason=processing.reason;throw error;}
  return id;
 };
 try{return await insertAndVerify(file);}
 catch(error){
  const message=String(error?.message||error),originalDuration=await probeDuration(file).catch(()=>NaN);
  const isPlatformLengthLimit=error.youtubeReason==="tooLong"||/video too long|too long|maximum duration|longer than 15 minutes|videoTooLong/i.test(message);
  if(short||!isPlatformLengthLimit||!Number.isFinite(originalDuration)||originalDuration<=870)throw error;
  const target=870,speed=originalDuration/target,compatible=path.join(work,"long-youtube-15m-compatible.mp4");
  console.warn("YouTube 15 dakika sınırını işleme aşamasında bildirdi; video 14:30'a kalibre edilip yeniden yüklenecek.");
  await run("ffmpeg",["-y","-i",file,"-map","0:v:0","-map","0:a:0","-vf","setpts=PTS/"+speed.toFixed(8),"-filter:a",buildAtempoFilter(speed),"-c:v","libx264","-preset","veryfast","-crf","23","-c:a","aac","-b:a","160k","-movflags","+faststart",compatible]);
  const adjusted=await probeDuration(compatible);
  if(!Number.isFinite(adjusted)||adjusted<600||adjusted>870)throw new Error("YouTube 15 dakika sınırına göre yeniden kodlanan video geçerli değil: "+adjusted+" sn");
  console.log("Platform uyumlu video süresi:",adjusted.toFixed(1),"sn; yeniden yükleme ve işleme doğrulaması deneniyor.");
  return await insertAndVerify(compatible);
 }
}

async function probeCraftVideo(file){
 const raw=await capture("ffprobe",["-v","error","-show_entries","format=duration:stream=codec_type,width,height","-of","json",file]);
 const data=JSON.parse(raw),streams=data.streams||[],video=streams.find(stream=>stream.codec_type==="video");
 const width=Number(video?.width||0),height=Number(video?.height||0);
 return {duration:Number(data.format?.duration||0),hasVideo:Boolean(video),hasAudio:streams.some(stream=>stream.codec_type==="audio"),width,height,aspectRatio:height?width/height:0};
}
async function renderCraftoriaMaster(source,destination,focusMode){
 // CRAFTORIA main video: full-frame portrait 9:16, 4 minutes; no landscape letterboxing.
 await run("ffmpeg",["-y","-i",source,"-t","240","-vf","scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30,format=yuv420p","-af","aresample=48000,loudnorm=I=-18:TP=-2:LRA=11,apad=pad_dur=4,afade=t=out:st=236:d=4","-t","240","-c:v","libx264","-preset","veryfast","-crf","21","-c:a","aac","-b:a","192k","-movflags","+faststart",destination]);
 const check=await probeCraftVideo(destination);
 if(!check.hasVideo||!check.hasAudio||check.duration<239||check.duration>241||Math.abs(check.aspectRatio-9/16)>0.02)throw new Error("CRAFTORIA ana video kalite kontrolü başarısız: 4 dakika, 9:16 tam ekran dikey görüntü ve doğal ses zorunlu");
 return check;
}
async function renderCraftoriaShort(source,destination,start){
 await run("ffmpeg",["-y","-ss",String(start),"-i",source,"-t","60","-vf","scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30,format=yuv420p","-af","aresample=48000,loudnorm=I=-18:TP=-2:LRA=11","-c:v","libx264","-preset","veryfast","-crf","21","-c:a","aac","-b:a","160k","-t","60","-movflags","+faststart",destination]);
 const check=await probeCraftVideo(destination);
 if(!check.hasVideo||!check.hasAudio||check.duration<59||check.duration>61||Math.abs(check.aspectRatio-9/16)>0.02)throw new Error("CRAFTORIA Shorts kalite kontrolü başarısız: 60 saniye, 9:16 dikey görüntü ve doğal ses zorunlu: "+destination);
 return check;
}
async function craftoriaSourceSmoke(){
 const destination=path.join(work,"craftoria-source-smoke");
 const footage=await findCraftoriaFootage(["woodworking hand tools workshop pole carving natural sound","power carving wooden pole circular hand saw workshop","wood carving hands tools close-up natural workshop audio"],destination,probeCraftVideo);
 console.log("CRAFTORIA AÇIK LİSANSLI KAYNAK TESTİ BAŞARILI");
 console.log("Sağlayıcı:",footage.provider);
 console.log("Başlık:",footage.title);
 console.log("Lisans:",footage.license);
 console.log("Süre:",footage.duration.toFixed(1),"saniye");
 console.log("Kaynak:",footage.sourceUrl);
}
async function craftoriaRenderSmoke(){
 const source=path.join(work,"craftoria-render-source");
 const footage=await findCraftoriaFootage(["woodworking hand tools workshop pole carving natural sound","power carving wooden pole circular hand saw workshop","wood carving hands tools close-up natural workshop audio"],source,probeCraftVideo);
 console.log("Lisanslı kaynak doğrulandı:",footage.title,footage.license,footage.duration.toFixed(1),"s");
 const master=path.join(work,"craftoria-smoke-master.mp4");
 const masterCheck=await renderCraftoriaMaster(source,master,footage.focusMode);
 console.log("Ana video render testi:",masterCheck.duration.toFixed(1),"s;",masterCheck.width+"x"+masterCheck.height,"9:16 tam ekran dikey; görüntü + doğal ses");
 const starts=[0,60,120,180];
 for(let i=0;i<4;i++){
  const output=path.join(work,"craftoria-smoke-short-"+(i+1)+".mp4");
  const check=await renderCraftoriaShort(master,output,starts[i]);
  console.log("Shorts",i+1,":",check.duration.toFixed(1),"s; görüntü + doğal ses");
 }
 console.log("CRAFTORIA TAM RENDER TESTİ BAŞARILI — YouTube yüklemesi yapılmadı.");
}
function normalizeCraftoriaShortSegments(items){
 if(!Array.isArray(items)||items.length!==4)throw new Error("CRAFTORIA dört Shorts highlight planı gerektirir");
 const normalized=items.map(item=>({start:Number(item?.start??item?.start_seconds),duration:Number(item?.duration??60),hook:String(item?.hook||"").trim()}));
 if(normalized.some(item=>!Number.isInteger(item.start)||item.start<0||item.start>180||item.duration!==60||item.hook.length<12))throw new Error("CRAFTORIA Shorts highlight zamanları veya açıklamaları geçersiz");
 const ordered=[...normalized].sort((a,b)=>a.start-b.start);
 if(ordered.some((item,i)=>i>0&&item.start-ordered[i-1].start<30))throw new Error("CRAFTORIA Shorts highlight başlangıçları en az 30 saniye farklı olmalı");
 return normalized;
}
async function runCraftoriaJob({youtube,job,script,contentType,resumeLongVideoIds=[],resumeShortVideoIds=[],readyPackage}){
 if(process.env.CRAFTORIA_PIPELINE_READY!=="true")throw new Error("CRAFTORIA AI pipeline readiness environment gate is closed; no upload allowed.");
 if(!readyPackage?.files?.master||readyPackage.files.shorts?.length!==4)throw new Error("Doğrulanmış CRAFTORIA hazır medya paketi worker'a aktarılmadı.");
 const packageRunId=String(readyPackage.runId||readyPackage.metadata.package_run_id||"");
 if(!packageRunId||String(readyPackage.metadata.package_run_id)!==packageRunId)throw new Error("CRAFTORIA paket kimliği doğrulanamadı.");
 if(script.package_run_id&&String(script.package_run_id)!==packageRunId)throw new Error("Günlük işin paket kimliği indirilen CRAFTORIA paketiyle eşleşmiyor.");
 script.package_run_id=packageRunId;
 script.short_segments=normalizeCraftoriaShortSegments(readyPackage.job.short_segments||readyPackage.metadata.shorts);
 script.short_videos=readyPackage.job.short_videos;
 if(!Array.isArray(script.short_videos)||script.short_videos.length!==4)throw new Error("CRAFTORIA dört ayrı Shorts metadata kaydı içermiyor.");
 const master=readyPackage.files.master;
 const media={
  sceneCount:readyPackage.metadata.ai_scene_count,
  prompts:readyPackage.metadata.scene_prompts,
  attribution:readyPackage.metadata.audio.attribution,
  audioSourceUrl:readyPackage.metadata.audio.source_url,
  audioLicense:readyPackage.metadata.audio.license,
  shorts:script.short_segments
 };
 if(contentType==="long"){
  const finalScript={...script,ai_scene_count:media.sceneCount,audio_attribution:media.attribution,audio_source_url:media.audioSourceUrl,audio_license:media.audioLicense,ai_scene_prompts:media.prompts,short_segments:media.shorts,package_run_id:packageRunId};
  const uploadScript={...finalScript,description:(script.description||"")+"\n\nWorkshop sound attribution:\n"+media.attribution+"\nSource: "+media.audioSourceUrl+"\nLicense: "+media.audioLicense};
  const thumb=path.join(work,"craftoria-thumbnail.jpg");
  try{await run("ffmpeg",["-y","-ss","35","-i",master,"-vf","scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720","-frames:v","1",thumb]);}catch(error){console.warn("CRAFTORIA thumbnail render skipped:",String(error.message||error).slice(0,180));}
  const id=resumeLongVideoIds[0]||await uploadVideo(youtube,master,uploadScript,"private",false,id=>checkpointUploadedVideo(job.id,id));
  try{
   if(await fs.stat(thumb).then(()=>true).catch(()=>false)){try{await youtube.thumbnails.set({videoId:id,media:{mimeType:"image/jpeg",body:(await import("node:fs")).createReadStream(thumb)}});}catch(error){console.warn("YouTube custom thumbnail unavailable:",String(error.message||error).slice(0,160));}}
   const done=await fetchWithRetry(base+"/api/automation/complete",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId:job.id,longVideoId:id,longVideoIds:[id],scriptJson:finalScript})});
   const result=await done.json().catch(()=>({}));if(!done.ok)throw new Error(result.error||"CRAFTORIA ana video kaydı tamamlanamadı");
   console.log("CRAFTORIA doğrulanmış AI ana video özel olarak yüklendi ve yayın takvimine alındı:",id,"paket:",packageRunId);
  }catch(error){error.craftoriaLongIds=[id];throw error;}
  return;
 }
 const sourceCheck=await probeCraftVideo(master);
 if(!sourceCheck.hasVideo||!sourceCheck.hasAudio||sourceCheck.duration<239||sourceCheck.duration>241||Math.abs(sourceCheck.aspectRatio-9/16)>0.02)throw new Error("CRAFTORIA Shorts kaynağı olan ana video doğrulanamadı.");
 const items=script.short_videos||[];
 const segments=script.short_segments||[];
 const ids=[...resumeShortVideoIds];
 if(ids.length>4)throw new Error("Devam ettirilecek Shorts kimliği sayısı dört videoyu aşıyor");
 try{
  for(let i=ids.length;i<4;i++){
   const item=items[i],plan=segments[i],file=readyPackage.files.shorts[i];
   const relatedLongUrl=job.source_long_video_id?"https://www.youtube.com/watch?v="+encodeURIComponent(job.source_long_video_id):"";
   const shortDescription=[item.description||"",plan.hook,relatedLongUrl?"Watch the full workshop video: "+relatedLongUrl:"","Workshop sound attribution: "+(script.audio_attribution||"See the related main video.")].filter(Boolean).join("\n\n");
   const payload={...script,title:item.title,description:shortDescription,short_title:item.title,short_description:shortDescription,tags:item.tags||script.tags||[]};
   const id=await uploadVideo(youtube,file,payload,"private",true,id=>checkpointUploadedVideo(job.id,id));ids.push(id);
   console.log("CRAFTORIA doğrulanmış Shorts",i+1,"özel yüklendi:",id);
  }
  const done=await fetchWithRetry(base+"/api/automation/complete",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId:job.id,shortVideoIds:ids})});
  const result=await done.json().catch(()=>({}));if(!done.ok)throw new Error(result.error||"CRAFTORIA Shorts kayıtları tamamlanamadı");
  console.log("Dört CRAFTORIA AI Shorts planlandı:",ids.join(", "),"paket:",packageRunId);
 }catch(error){if(error.videoId&&!ids.includes(error.videoId))ids.push(error.videoId);error.craftoriaShortIds=ids;throw error;}
}

async function renderSmoke(){
 const scenes=[{narration:"Bu, Android üzerinde çalışan yerel bir video üretim denemesidir. Bu test YouTube hesabına bağlanmaz ve hiçbir video yüklemez.",visual_query:""},{narration:"Seslendirme, altyazı, FFmpeg birleştirme ve gerçek video süresi kontrol ediliyor. Test tamamlandığında dosya cihazın ana dizinine kaydedilecek.",visual_query:""}];
 const result=await render(scenes,"long","tr","Yerel render testi",new Set(),{allowRemoteImages:false,smoke:true,proceduralImages:true});
 if(!Number.isFinite(result.duration)||result.duration<2)throw new Error("Render testi geçersiz video süresi döndürdü");
 const destination=path.join(os.homedir(),"yaa-render-smoke.mp4");await fs.copyFile(result.file,destination);
 console.log("RENDER TESTİ BAŞARILI");console.log("Süre (sn):",result.duration.toFixed(1));console.log("Dosya:",destination);console.log("YouTube yüklemesi yapılmadı.");
}
async function main(){
 if(process.argv.includes("--render-smoke")){await renderSmoke();return;}
 if(process.argv.includes("--craftoria-source-smoke"))throw new Error("Legacy source-footage smoke test is disabled: CRAFTORIA now requires an original AI-generated scene provider.");
 if(process.argv.includes("--craftoria-render-smoke")){await craftoriaRenderSmoke();return;}
 if(!base||!secret)throw new Error("APP_BASE_URL ve AUTOMATION_SECRET ayarlanmalı");
 let r,responseText="",data={};
 for(let attempt=0;attempt<4;attempt++){
  r=await fetchWithRetry(base+"/api/automation/prepare",{method:"POST",headers:apiHeaders,body:JSON.stringify({}),signal:AbortSignal.timeout(55000)});
  responseText=await r.text();
  try{data=responseText?JSON.parse(responseText):{};}catch{data={};}
  if(r.ok||![429,500,502,503,504].includes(r.status)||attempt===3)break;
  console.warn("Hazırlık API geçici HTTP hatası:",r.status,"; güvenli tekrar deneniyor (",attempt+1,"/4).");
  await new Promise(resolve=>setTimeout(resolve,Math.min(20000,1500*2**attempt)));
 }
 if(responseText&&!Object.keys(data).length){throw new Error("Hazırlık API JSON yerine yanıt döndürdü (HTTP "+r.status+"): "+responseText.replace(/\\s+/g," ").slice(0,240));}
 if(!r.ok){if(r.status===409&&data.error==="Otomasyon panelden etkinleştirilmemiş"){console.log("Otomasyon panelden kapalı; bulut çalışanı güvenli biçimde durdu. Video yüklenmedi.");return;}throw new Error("Hazırlık API isteği başarısız (HTTP "+r.status+"): "+(data.error||"bilinmeyen sunucu hatası"));}
 if(data.alreadyDone){console.log("Bugünün işi zaten tamamlanmış.");return;}if(data.skipped){console.log("Otomasyon güvenli biçimde atlandı:",data.reason||"başlangıç tarihi henüz gelmedi");return;}
 const {job,accessToken,visibility,targetDurationSeconds,resumeLongVideoIds=[],resumeShortVideoIds=[]}=data;let script=data.script;if(!job?.id||!accessToken||!script)throw new Error("Sunucu eksik üretim verisi döndürdü");console.log("CRAFTORIA: 9:16 tam ekran dikey video; ana video 4 dakika, Shorts 60 saniye × 4.");script.language=job.language;
 const auth=new google.auth.OAuth2();auth.setCredentials({access_token:accessToken});const youtube=google.youtube({version:"v3",auth});
 const attributions=new Set();let uploadedLongId=null;const uploadedLongIds=[];const uploadedShortIds=[];
 try{
  if(script.format!=="craftoria-v1")throw new Error("Eski belgesel/seslendirme üretim motoru devre dışı. Yalnızca CRAFTORIA sessiz atölye paketi kabul edilir; video yüklenmedi.");
  const readyPackage=await downloadCraftoriaReadyPackage({repository:process.env.GITHUB_REPOSITORY,token:process.env.GH_TOKEN,runId:script.package_run_id||null,outputDir:path.join(process.env.RUNNER_TEMP||os.tmpdir(),"craftoria-ready-media"),probe:probeCraftVideo});
  const expectedJobDate=String(job.job_date||"");
  const packageCreatedAt=Date.parse(readyPackage.metadata.created_at||"");
  const packageDate=Number.isFinite(packageCreatedAt)?new Date(packageCreatedAt).toISOString().slice(0,10):"";
  if(!expectedJobDate||!packageDate||packageDate!==expectedJobDate)throw new Error("CRAFTORIA için bugünün tarihine ait yeni AI üretim paketi bulunamadı; eski paketle tekrar yayın yapılmayacak.");
  if(data.contentType==="long"){
   Object.assign(script,readyPackage.job);
   script.package_run_id=readyPackage.runId;
  }else if(String(script.package_run_id||"")!==readyPackage.runId){
   throw new Error("Shorts günü için ana videonun orijinal CRAFTORIA üretim paketi bulunamadı; başka bir projeye ait klipler kullanılmayacak.");
  }
  script.language=job.language;
  if(data.contentType==="long"){
   const attached=await fetchWithRetry(base+"/api/automation/attach-craftoria-package",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId:job.id,packageRunId:readyPackage.runId,scriptJson:script})},"CRAFTORIA package checkpoint");
   const attachedData=await attached.json().catch(()=>({}));
   if(!attached.ok||attachedData.attached!==true)throw new Error(attachedData.error||"CRAFTORIA üretim paketi iş kaydına bağlanamadı; YouTube yüklemesi yapılmadı.");
  }
  await runCraftoriaJob({youtube,job,script,contentType:data.contentType,resumeLongVideoIds,resumeShortVideoIds,readyPackage});return;
  if(data.contentType==="long"){
   let completed=false;
   for(let attempt=0;attempt<4;attempt++){
    const response=await fetchWithRetry(base+"/api/automation/complete-script",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId:job.id})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||"Uzun senaryo tamamlanamadı");
    if(result.script)Object.assign(script,result.script);
    script.language=job.language;
    console.log("Senaryo tamamlama:",result.spokenWords,"/",result.minimumWords,"kelime; sahne:",result.sceneCount);
    if(result.done){completed=true;break;}
   }
   if(!completed)throw new Error("Uzun senaryo dört aşamada gerekli kelime sayısına ulaşamadı; YouTube yüklemesi yapılmadı.");
  }
  if(data.contentType==="long"){
   const targetMinutes=Number(targetDurationSeconds||420)/60;
   const sceneParts=splitScenesIntoParts(script.scenes||[],{splitThresholdWords:Math.ceil(targetMinutes*145*1.2),maximumWords:Math.ceil(targetMinutes*145*2.5),minimumScenesPerPart:5}),longIds=[];
   for(let partIndex=0;partIndex<sceneParts.length;partIndex++){
    const partNumber=partIndex+1,partScript={...script,scenes:sceneParts[partIndex],title:sceneParts.length>1?`${script.title} | Bölüm ${partNumber}/${sceneParts.length}`:script.title,description:sceneParts.length>1?`${script.description||""}\n\nBu belgesel serisinin ${partNumber}. bölümüdür. ${partNumber===1?"Devamı: Bölüm 2.":"Önceki bölüm: Bölüm 1."}`:script.description};
    const partRender=await render(partScript.scenes,"long",job.language,partScript.title,attributions);assertDuration(partRender.duration,Number(targetDurationSeconds||600),"Uzun video Bölüm "+partNumber);
    const finalFile=path.join(work,"long-part-"+partNumber+".mp4");await fs.copyFile(partRender.file,finalFile);
    partScript.description=(partScript.description||"")+"\n\nImage attributions:\n"+[...attributions].join("\n");
    const id=await uploadVideo(youtube,finalFile,partScript,"private",false);longIds.push(id);uploadedLongIds.push(id);if(partIndex===0)uploadedLongId=id;
    if(partIndex===0){try{const thumb=path.join(work,"thumbnail.jpg"),caption=path.join(work,"thumbnail.txt");await fs.writeFile(caption,String(script.thumbnail_text||script.title).replaceAll(":"," ").replaceAll("\\"," "));await run("ffmpeg",["-y","-i",path.join(work,"long-0.png"),"-vf","scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,drawtext=fontfile="+font+":textfile="+caption+":fontcolor=white:fontsize=64:box=1:boxcolor=black@0.6:boxborderw=24:x=(w-text_w)/2:y=h-text_h-60","-frames:v","1",thumb]);await youtube.thumbnails.set({videoId:id,media:{mimeType:"image/jpeg",body:(await import("node:fs")).createReadStream(thumb)}});}catch(e){console.warn("Özel kapak yüklenemedi:",e.message)}}
   }
   const done=await fetchWithRetry(base+"/api/automation/complete",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId:job.id,longVideoIds:longIds,shortVideoIds:[]})});
   if(!done.ok)throw new Error("Uzun video bölümleri yüklendi ancak kayıt güncellenemedi");
   console.log("Uzun video bölümleri özel yüklendi; otomatik yayın takvimi oluşturuldu:",longIds.join(", "));
  }else{
   const items=script.short_videos||[];if(items.length!==4)throw new Error("Shorts üretimi 4 ayrı video içermiyor");
   const ids=[];
   for(let i=0;i<items.length;i++){
    const item=items[i],shortPayload={...script,title:item.title,description:item.description,short_title:item.title,short_description:item.description,tags:item.tags||script.tags||[]},shortAttributions=new Set();
    const shortRender=await render(item.scenes||[],"short",job.language,item.title,shortAttributions);assertDuration(shortRender.duration,Number(targetDurationSeconds||45),"Shorts "+(i+1));
    if(shortAttributions.size)shortPayload.description=(shortPayload.description||"")+"\n\nGörsel kaynakları:\n"+[...shortAttributions].join("\n");const id=await uploadVideo(youtube,shortRender.file,shortPayload,"private",true);ids.push(id);uploadedShortIds.push(id);
   }
   const done=await fetchWithRetry(base+"/api/automation/complete",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId:job.id,shortVideoIds:ids})});
   if(!done.ok)throw new Error("Shorts videoları yüklendi ancak kayıt güncellenemedi");
   console.log("Dört Shorts özel yüklendi; otomatik herkese açık yayın saatlerine planlandı:",ids.join(", "));
  }
 }catch(e){if(!uploadedLongId&&e.videoId)uploadedLongId=e.videoId;const failedLongIds=[...uploadedLongIds,...(e.craftoriaLongIds||[])],failedShortIds=[...uploadedShortIds,...(e.craftoriaShortIds||[])];await fetchWithRetry(base+"/api/automation/complete",{method:"POST",headers:apiHeaders,body:JSON.stringify({jobId:job.id,error:e.message,longVideoId:uploadedLongId||failedLongIds[0]||null,longVideoIds:failedLongIds,shortVideoIds:failedShortIds})}).catch(()=>{});throw e;}
}
try{await main();}finally{await fs.rm(work,{recursive:true,force:true});}

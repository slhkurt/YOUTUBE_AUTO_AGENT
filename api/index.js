import { countWords, normalizeChannelKeywords, validateShortVideos } from "../lib/content-validation.js";
import { aggregateReachRows, parseCsv, parseIsoDuration, selectThirtySecondRetention, summarizeShortsRow } from "../lib/youtube-analytics.js";
import { buildTurkeySchedule } from "../lib/turkey-schedule.js";
import { validateYoutubeMetadata, fitYoutubeTitle } from "../lib/youtube-metadata.js";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { google } from "googleapis";
import { isGoogleReauthRequired, GOOGLE_REAUTH_REQUIRED_MESSAGE } from "../lib/youtube-auth.js";

// Explicit feature flag: only enable after the verified Agnes AI package handoff and YouTube upload path pass end-to-end checks; legacy stock footage is never a fallback.
const CRAFTORIA_PIPELINE_READY=process.env.CRAFTORIA_PIPELINE_READY==="true";
const withTimeout=(promise,ms,label)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error(label+" zaman aşımı")),ms))]);
const json=(res,status,body)=>{res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(body));};
const redirect=(res,url)=>{res.statusCode=302;res.setHeader("Location",url);res.end();};
const parseCookies=(s="")=>Object.fromEntries(s.split(";").map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf("=");return [x.slice(0,i),decodeURIComponent(x.slice(i+1))];}));
const b64=b=>Buffer.from(b).toString("base64url");
const hmac=s=>crypto.createHmac("sha256",process.env.SESSION_SECRET||"").update(s).digest("base64url");
const timingSafe=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y);};
const supabase=()=>{const key=process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY;if(!process.env.SUPABASE_URL||!key)throw new Error("Supabase ortam değişkenleri eksik");return createClient(process.env.SUPABASE_URL,key,{auth:{persistSession:false}});};
const oauth=()=>new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID,process.env.GOOGLE_CLIENT_SECRET,process.env.GOOGLE_REDIRECT_URI||"https://"+process.env.VERCEL_URL+"/api/youtube/callback");
const encryptToken=value=>{const key=Buffer.from(process.env.TOKEN_ENCRYPTION_SECRET||"","hex");if(key.length!==32)throw new Error("TOKEN_ENCRYPTION_SECRET 32-byte hex olmalı");const iv=crypto.randomBytes(12),c=crypto.createCipheriv("aes-256-gcm",key,iv),cipher=Buffer.concat([c.update(value,"utf8"),c.final()]);return {refresh_token_ciphertext:cipher.toString("base64"),token_iv:iv.toString("base64"),token_tag:c.getAuthTag().toString("base64")};};
const decryptToken=row=>{const key=Buffer.from(process.env.TOKEN_ENCRYPTION_SECRET||"","hex");const d=crypto.createDecipheriv("aes-256-gcm",key,Buffer.from(row.token_iv,"base64"));d.setAuthTag(Buffer.from(row.token_tag,"base64"));return Buffer.concat([d.update(Buffer.from(row.refresh_token_ciphertext,"base64")),d.final()]).toString("utf8");};
const getBody=async req=>{if(req.body&&typeof req.body==="object")return req.body;let s="";for await(const c of req)s+=c;try{return s?JSON.parse(s):{};}catch{return {}; }};
const sessionOk=req=>{const c=parseCookies(req.headers.cookie).yaa_session||"";const [payload,sig]=c.split(".");if(!payload||!sig||!process.env.SESSION_SECRET)return false;let expires=0;try{expires=Number(Buffer.from(payload,"base64url").toString().split(":")[0]);}catch{return false;}return timingSafe(sig,hmac(payload))&&expires>Date.now();};
const setSession=(res)=>{const payload=b64(String(Date.now()+7*24*3600*1000)+":admin");res.setHeader("Set-Cookie","yaa_session="+payload+"."+hmac(payload)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800");};
const requireSession=(req,res)=>{if(!sessionOk(req)){json(res,401,{ok:false,error:"Oturum açmanız gerekiyor"});return false;}return true;};
const requireAutomation=(req,res)=>{const got=(req.headers.authorization||"").replace(/^Bearer\s+/i,"");if(!process.env.AUTOMATION_SECRET||!timingSafe(got,process.env.AUTOMATION_SECRET)){json(res,401,{ok:false,error:"Otomasyon yetkisi geçersiz"});return false;}return true;};
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const nextScheduledDate=()=>{const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Istanbul",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());const hour=Number(parts.find(x=>x.type==="hour")?.value||"0");const date=today();if(hour<10)return date;const next=new Date(date+"T00:00:00Z");next.setUTCDate(next.getUTCDate()+1);return next.toISOString().slice(0,10);};
async function getConnection(db){const {data,error}=await db.from("agent_youtube_connections").select("*").order("connected_at",{ascending:false}).limit(1).maybeSingle();if(error)throw error;return data;}
async function freshAccessToken(row){const client=oauth();client.setCredentials({refresh_token:decryptToken(row)});const {credentials}=await client.refreshAccessToken();if(!credentials.access_token)throw new Error("YouTube erişim anahtarı alınamadı");client.setCredentials(credentials);return {client,accessToken:credentials.access_token};}
async function getChannelDetails(connection){
 const {client}=await freshAccessToken(connection),yt=google.youtube({version:"v3",auth:client});
 const result=await yt.channels.list({part:["snippet","brandingSettings","statistics"],id:[connection.channel_id]});
 const channel=result.data.items?.[0];if(!channel)throw new Error("Bağlı YouTube kanalı bulunamadı");
 return {id:channel.id,title:channel.snippet?.title||"",description:channel.snippet?.description||"",customUrl:channel.snippet?.customUrl||"",keywords:channel.brandingSettings?.channel?.keywords||"",country:channel.brandingSettings?.channel?.country||"",viewCount:channel.statistics?.viewCount||"0",subscriberCount:channel.statistics?.subscriberCount||"0",videoCount:channel.statistics?.videoCount||"0"};
}
async function getChannelReachReport(client,channelId,startDate,endDate,titleMap={}){
 const reportTypeId="channel_reach_basic_a1",db=supabase(),reporting=google.youtubereporting({version:"v1",auth:client});
 try{
  const {data:stored,error:storedError}=await db.from("agent_youtube_reporting_jobs").select("job_id").eq("channel_id",channelId).eq("report_type_id",reportTypeId).maybeSingle();
  if(storedError)throw storedError;
  let jobId=stored?.job_id||"";
  if(!jobId){
   const available=await reporting.reportTypes.list({includeSystemManaged:false});
   const supported=(available.data.reportTypes||[]).find(type=>type.id===reportTypeId);
   if(!supported)throw new Error("YouTube Reporting API bu kanal için "+reportTypeId+" rapor türünü sunmuyor");
   const jobs=await reporting.jobs.list({});
   const existing=(jobs.data.jobs||[]).find(job=>job.reportTypeId===reportTypeId);
   if(existing)jobId=existing.id;
   else{
    const created=await reporting.jobs.create({requestBody:{reportTypeId,name:"Merak Küresi TV - Channel Reach"}});
    jobId=created.data.id;
   }
   if(!jobId)throw new Error("YouTube Reporting API rapor işi kimliği döndürmedi");
   const {error}=await db.from("agent_youtube_reporting_jobs").upsert({channel_id:channelId,report_type_id:reportTypeId,job_id:jobId},{onConflict:"channel_id,report_type_id"});
   if(error)throw error;
  }
  const reports=[];
  let pageToken;
  do{
   const response=await reporting.jobs.reports.list({jobId,startTimeAtOrAfter:startDate+"T00:00:00Z",startTimeBefore:endDate+"T23:59:59Z",pageSize:50,...(pageToken?{pageToken}:{})});
   reports.push(...(response.data.reports||[]));
   pageToken=response.data.nextPageToken||undefined;
  }while(pageToken&&reports.length<200);
  if(!reports.length)return {status:"pending",jobId,reportCount:0,impressions:0,ctrPercent:null,videos:[],message:"Rapor işi oluşturuldu; YouTube ilk günlük reach raporunu hazırlıyor."};
  const {token}=await client.getAccessToken();
  if(!token)throw new Error("Reporting API erişim anahtarı alınamadı");
  const rawRows=[];
  let latestEnd=null;
  for(const report of reports){
   if(!report.downloadUrl)continue;
   const response=await fetch(report.downloadUrl,{headers:{Authorization:"Bearer "+token}});
   if(!response.ok)throw new Error("Reach raporu indirilemedi: HTTP "+response.status);
   const parsed=parseCsv(await response.text());
   rawRows.push(...parsed.rows);
   if(report.endTime&&(!latestEnd||report.endTime>latestEnd))latestEnd=report.endTime;
  }
  const aggregate=aggregateReachRows(rawRows);
  const videos=aggregate.videos.map(item=>({...item,title:titleMap[item.videoId]||item.videoId}));
  const {error:syncError}=await db.from("agent_youtube_reporting_jobs").update({last_synced_at:new Date().toISOString(),last_report_end_time:latestEnd}).eq("channel_id",channelId).eq("report_type_id",reportTypeId);if(syncError)throw syncError;
  return {status:videos.length?"ready":"pending",jobId,reportCount:reports.length,impressions:aggregate.impressions,ctrPercent:aggregate.ctrPercent,videos,message:videos.length?"YouTube thumbnail impressions ve CTR raporu alındı.":"Rapor dosyaları henüz video reach satırı içermiyor."};
 }catch(error){
  console.warn("YouTube reach report unavailable:",error.message);
  return {status:"unavailable",jobId:null,reportCount:0,impressions:0,ctrPercent:null,videos:[],message:String(error.message||"Reporting API erişimi sağlanamadı").slice(0,240)};
 }
}
async function getChannelAnalytics(connection,{force=false}={}){
 const {client}=await freshAccessToken(connection),analytics=google.youtubeAnalytics({version:"v2",auth:client});
 const end=new Date(today()+"T00:00:00Z");end.setUTCDate(end.getUTCDate()-3);
 const start=new Date(end);start.setUTCDate(start.getUTCDate()-27);
 const iso=d=>d.toISOString().slice(0,10),startDate=iso(start),endDate=iso(end),db=supabase();
 const {data:cached,error:cacheError}=await db.from("agent_video_analytics").select("summary,top_videos,created_at").eq("snapshot_date",endDate).eq("channel_id",connection.channel_id).maybeSingle();
 if(cacheError)throw cacheError;
 if(!force&&cached&&Date.now()-new Date(cached.created_at).getTime()<12*60*60*1000)return {startDate,endDate,summary:cached.summary,topVideos:cached.top_videos,cached:true};
 const [summaryResult,topResult]=await Promise.all([
  analytics.reports.query({ids:"channel==MINE",startDate,endDate,metrics:"views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost,likes,comments,shares"}),
  analytics.reports.query({ids:"channel==MINE",startDate,endDate,metrics:"views,estimatedMinutesWatched,averageViewDuration",dimensions:"video",sort:"-views",maxResults:10})
 ]);
 let shortsResult={data:{columnHeaders:[],rows:[]}},shortsError="";
 try{shortsResult=await analytics.reports.query({ids:"channel==MINE",startDate,endDate,metrics:"views,engagedViews,estimatedMinutesWatched",dimensions:"creatorContentType"});}
 catch(error){shortsError=String(error.message||"Shorts raporu alınamadı").slice(0,180);}
 const summary={headers:summaryResult.data.columnHeaders||[],rows:summaryResult.data.rows||[]};
 const rawRows=topResult.data.rows||[],videoIds=rawRows.map(row=>row[0]).filter(Boolean);let titleMap={},durationMap={};
 if(videoIds.length){
  const yt=google.youtube({version:"v3",auth:client});
  const detail=await yt.videos.list({part:["snippet","contentDetails"],id:videoIds});
  for(const item of detail.data.items||[]){titleMap[item.id]=item.snippet?.title||item.id;durationMap[item.id]=parseIsoDuration(item.contentDetails?.duration);}
 }
 const topVideos={headers:[...(topResult.data.columnHeaders||[]).slice(0,1),{name:"title"},...(topResult.data.columnHeaders||[]).slice(1)],rows:rawRows.map(row=>[row[0],titleMap[row[0]]||row[0],...row.slice(1)])};
 const shorts=summarizeShortsRow(shortsResult.data.columnHeaders||[],shortsResult.data.rows||[]);if(!shorts.available&&shortsError)shorts.reason=shortsError;
 const reach=await getChannelReachReport(client,connection.channel_id,startDate,endDate,titleMap);
 const retentionVideos=await Promise.all(videoIds.slice(0,10).map(async videoId=>{
  const durationSeconds=durationMap[videoId]||0;
  if(durationSeconds<60)return {videoId,title:titleMap[videoId]||videoId,durationSeconds,available:false,reason:"30 saniye raporu için video en az 60 saniye olmalı"};
  try{
   const result=await analytics.reports.query({ids:"channel==MINE",startDate,endDate,dimensions:"elapsedVideoTimeRatio",metrics:"audienceWatchRatio,relativeRetentionPerformance",filters:"video=="+videoId});
   const sampled=selectThirtySecondRetention({headers:result.data.columnHeaders||[],rows:result.data.rows||[]},durationSeconds);
   return {videoId,title:titleMap[videoId]||videoId,durationSeconds,available:Boolean(sampled),...(sampled||{}),...(!sampled?{reason:"Bu video için yeterli izleyici tutma verisi henüz yok"}:{})};
  }catch(error){return {videoId,title:titleMap[videoId]||videoId,durationSeconds,available:false,reason:String(error.message||"Retention raporu alınamadı").slice(0,180)};}
 }));
 summary.shorts=shorts;
 summary.reach=reach;
 topVideos.retention=retentionVideos;
 const {error}=await db.from("agent_video_analytics").upsert({snapshot_date:endDate,channel_id:connection.channel_id,summary,top_videos:topVideos,created_at:new Date().toISOString()},{onConflict:"snapshot_date,channel_id"});
 if(error)throw error;
 return {startDate,endDate,summary,topVideos,cached:false};
}
function parseGeminiJson(raw){
 const text=String(raw||"").trim().replace(/^\uFEFF/,"").replace(/^\x60{3}(?:json)?\s*/i,"").replace(/\s*\x60{3}$/,"").trim();
 const start=text.indexOf("{"),end=text.lastIndexOf("}");
 if(start<0||end<=start)throw new SyntaxError("Gemini JSON nesnesi bulunamadı");
 return JSON.parse(text.slice(start,end+1));
}
async function generateScript(topic,language,settings,trends,analytics,seedOnly=false){
 const modelList=[...new Set([process.env.GEMINI_MODEL||"gemini-3.5-flash-lite","gemini-3.1-flash-lite","gemini-3.8-flash"])];
 const targetMinutes=Number(settings.long_video_minutes||7);
 const minimumWords=seedOnly?Math.min(700,Math.max(500,Math.ceil(targetMinutes*55))):Math.ceil(targetMinutes*140);
 const targetWords=seedOnly?minimumWords+100:Math.ceil(targetMinutes*145);
 const sceneRange=seedOnly?"10-16":"28-36";
 const stageInstruction=seedOnly?"This is a resumable opening segment, not the final full-length narration. Do not try to complete the full target duration in this call; the cloud worker will add continuation scenes before rendering.":"Write the complete full-length narration in this call.";
 const prompt=`Return ONLY valid JSON. Create a complete, high-retention original YouTube documentary package.
Narration language: ${language==="tr"?"Turkish":"English"} only. Topic: ${topic}. Target duration: ${targetMinutes} minutes. Required spoken narration: at least ${minimumWords} words; aim for ${targetWords}-${targetWords+150} words. This word count applies to the combined narration fields in scenes, not metadata.
Channel content pillars: ${JSON.stringify(settings.content_pillars||[])}. Channel SEO keywords: ${JSON.stringify(settings.seo_keywords||[])}. Trend signals are research leads only; never copy competitor titles, scripts, or distinctive phrasing. Use them to identify audience interest and create a genuinely original angle. Content pillar: ${settings.active_pillar||settings.content_pillars?.[0]||"general curiosity"}. Trend signals: ${JSON.stringify(trends).slice(0,5000)}. Recent channel analytics: ${JSON.stringify(analytics).slice(0,2500)}.
JSON schema: {"topic":string,"title":string,"description":string,"short_title":string,"short_description":string,"tags":string[],"thumbnail_text":string,"pinned_comment":string,"long_script":string,"short_script":string,"scenes":[{"narration":string,"visual_query":string}],"short_scenes":[{"narration":string,"visual_query":string}]}.
When narration language is Turkish, proofread every spoken narration scene for standard Turkish spelling, grammar, punctuation, natural word order, correct dotted/dotless I, diacritics, and apostrophes after proper nouns; do not use machine-translated phrasing. ${stageInstruction} Write the spoken narration in ${sceneRange} substantial narration scenes. Each scene should usually contain 40-65 spoken words and a distinct visual_query written as a short, searchable ENGLISH image-search phrase, even when narration is Turkish. Describe a concise search query for real documentary photographs, archival imagery, maps, diagrams or scientific illustrations that already exist. Prefer named people, missions, places, objects and specific historical periods. Avoid vague cinematic adjectives and fictional reconstructions. Do not invent facts. The combined scenes narration MUST be at least ${minimumWords} words for this generation stage. Do not provide an outline, summary, placeholders, or a shortened version. Make the first 10 seconds compelling, structure the story with a clear opening, detailed development, transitions and satisfying conclusion. Write original, factual, advertiser-safe content; avoid unsupported claims, fabricated facts, copyrighted scripts and celebrity impersonation. SEO METADATA IS A REQUIRED EDITORIAL DELIVERABLE AND MUST READ LIKE CAREFULLY EDITED HUMAN TURKISH/ENGLISH, NOT TEMPLATE OR KEYWORD SPAM. Before returning JSON, silently proofread every metadata field for grammar, spelling, punctuation, clarity, factual accuracy and consistency with the actual narration. BILINGUAL METADATA IS MANDATORY EVEN THOUGH SPOKEN NARRATION IS IN THE SELECTED LANGUAGE. Title: write a natural Turkish title, then " | ", then its natural English equivalent; total 100 characters maximum; name the real subject and the distinctive angle; place the primary search phrase naturally near the beginning. Use normal sentence/title capitalization, correct Turkish dotted/dotless I and diacritics, and no all-caps, emojis, keyword lists, generic openers, repeated phrases, fake urgency, or unsupported promises. Never copy a trending video title; trends are research leads only. Description: write a substantial bilingual description with a clearly labeled "Türkçe:" section first (2-3 natural Turkish paragraphs) and a clearly labeled "English:" section next (2-3 fluent English paragraphs). Each language must independently explain this exact video. Turkish must use correct spelling, dotted/dotless I, diacritics, suffix apostrophes for proper nouns, grammar and punctuation. English must be fluent and natural. Keep the full description under 3000 characters. Opening two lines must clearly tell viewers what this exact video explains and why it matters. Then summarize 3-5 specific points that genuinely appear in the narration, add useful context and one thoughtful viewer question. Use the primary phrase and 2-3 related search phrases naturally, without repetition. End with exactly 6 relevant hashtags on one final line: 3 Turkish topic hashtags and 3 English topic hashtags. Do not repeat the title verbatim, add generic channel boilerplate, or claim facts not established in the script. Tags: provide 8-12 distinct, highly relevant search phrases grounded in the narration, balanced between Turkish and English; mix the main subject, named concepts and natural viewer search wording. Use concise phrases, no duplicates, no unrelated popular terms, and no generic tags such as video, viral, fyp, youtube, like or subscribe. Thumbnail text: 2-5 short, readable words that accurately represent the video's central question or discovery without repeating the title. The topic, title, description, tags and thumbnail must all describe the same actual video. Never fabricate sources, statistics, quotes, or facts. Include a pinned_comment field with one specific discussion question. long_script must contain the same complete narration. Shorts must be self-contained, have distinct hooks and unique descriptions, and include the related long-video URL.`;
 let lastMetadataIssues=[],lastJsonError="";
 for(const model of modelList){
  const url="https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(process.env.GEMINI_API_KEY||"");
  let r,data;
  try{
   r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{responseMimeType:"application/json",thinkingConfig:{thinkingLevel:"MEDIUM"},maxOutputTokens:seedOnly?4096:8192}}),signal:AbortSignal.timeout(seedOnly?9000:25000)});
   data=await r.json().catch(()=>({}));
  }catch(error){
   lastJsonError=String(error?.name==="TimeoutError"?"Gemini "+model+" zaman aşımına uğradı":error.message||error).slice(0,180);
   console.warn("Gemini model attempt failed:",model,lastJsonError);
   continue;
  }
  if(r.ok){
   const raw=data.candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("")||"";
   let parsed;
   try{parsed=parseGeminiJson(raw);}catch(error){lastJsonError=String(error.message||"JSON çözümlenemedi");continue;}
   parsed.title=fitYoutubeTitle(parsed.title,100);
   parsed.short_title=fitYoutubeTitle(parsed.short_title,100);
   const issues=validateYoutubeMetadata(parsed,{language,short:false});
   if(issues.length){lastMetadataIssues=issues;continue;}
   return parsed;
  }
  const apiError=String(data.error?.message||"");
  const retryable=[429,404,503].includes(r.status)||/high demand|overloaded|temporarily unavailable|resource exhausted|rate limit/i.test(apiError);
  if(!retryable)throw new Error(apiError||"Gemini isteği başarısız");
 }
 throw new Error(lastMetadataIssues.length?"SEO metadata kalite kontrolü başarısız: "+lastMetadataIssues.join("; "):lastJsonError?"Gemini JSON çıktısı çözümlenemedi: "+lastJsonError:"Gemini modelleri şu anda kullanılamıyor; sonraki denemede tekrar çalıştırın");
}

function buildFallbackCraftoriaBrief(topic) {
 const project=String(topic||"A satisfying workshop restoration").replace(/[\\r\\n]+/g," ").trim().slice(0,120);
 const actions=[
  "A slow establishing view of the single worn workpiece on the same wooden workbench.",
  "Gloved hands rotate the workpiece to inspect its worn surfaces closely.",
  "A close-up reveals dust and surface wear under bright natural window light.",
  "The hands place the same small hand tools neatly beside the workpiece.",
  "Loose external fittings are carefully removed and arranged in order.",
  "A soft brush clears loose dust from the workpiece grooves.",
  "A dry cloth wipes the broad outer surface in slow even strokes.",
  "A small detail brush cleans the narrow corners and joints.",
  "The workpiece is turned to expose its underside on the same bench.",
  "A hand tool loosens one stubborn fitting with controlled pressure.",
  "The removed fittings are placed in a shallow parts tray.",
  "A close-up shows the original material texture after dry cleaning.",
  "Fine abrasive paper smooths one worn edge with short strokes.",
  "The same edge is checked by fingertips for an even finish.",
  "A sanding block levels the broad flat surface carefully.",
  "The hands brush away the fine sanding dust.",
  "A close-up tracks the grain and surface detail in daylight.",
  "A small file refines one narrow corner without changing its shape.",
  "The workpiece is rotated and the opposite edge is inspected.",
  "Fine abrasive paper smooths that matching edge consistently.",
  "A clean cloth removes remaining particles from the surface.",
  "A small amount of suitable finish is spread across one section.",
  "The finish is worked evenly along the visible grain.",
  "A second cloth buffs the treated surface with gentle pressure.",
  "The hands pause to inspect the surface sheen in natural light.",
  "A small metal fitting is cleaned with a soft detail brush.",
  "The fitting is polished carefully on the same workbench.",
  "A close-up shows the cleaned fitting beside the restored surface.",
  "The cleaned parts are arranged in their original order.",
  "The first fitting is returned to its original position.",
  "A hand tool tightens the fitting without forcing the material.",
  "The remaining fittings are reattached one by one.",
  "The hands check that every part sits flush and aligned.",
  "A close-up follows the restored edge from end to end.",
  "The workpiece is rotated for a final surface inspection.",
  "A soft brush removes the last visible dust from the bench.",
  "A clean cloth gives the broad surface a final gentle wipe.",
  "The restored workpiece is placed centrally in the same frame.",
  "The hands demonstrate one careful functional movement.",
  "A close-up shows the moving part operating smoothly.",
  "The hands compare the worn detail with the restored finish.",
  "The workpiece is turned slowly to reveal its finished surfaces.",
  "A final close-up captures the material texture in bright daylight.",
  "The tools are set beside the completed workpiece.",
  "The hands make one last small alignment adjustment.",
  "The finished workpiece is shown from a steady three-quarter angle.",
  "A calm final overhead view holds on the completed restoration.",
  "The camera slowly settles on the finished workpiece and tools."
 ];
 const ai_scene_prompts=actions.map((action,index)=>`Vertical 9:16 realistic workshop documentary shot, scene ${index+1} of one continuous ${project} project. ${action} Keep the exact same workpiece, material, pair of gloved hands, original tools and wooden workbench consistent with every other scene. Bright soft daylight from the same workshop window, natural exposure, clear detailed textures, stable camera, physically plausible movement, no face, no text.`);
 const title=fitYoutubeTitle("Restoring a Vintage Workshop Tool | Eski Bir Atölye Aletini Yenileme",95);
 const description=`English:
Follow a single, continuous workshop restoration process as a worn tool is carefully inspected, cleaned, repaired and finished. Every scene stays with the same workpiece, hands, tools and workbench so the transformation is easy to follow. The video contains no presenter, narration, subtitles or added music; only a separately sourced natural workshop recording is used for sound. The visual scenes are original AI-generated workshop imagery and are not claimed to be live footage recorded by CRAFTORIA. The workshop sound is a separate commercially usable recording, with its source and licence documented in the production credits. Watch the surface details and careful tool movements as the project reaches its finished state.

Türkçe:
Yıpranmış bir atölye aletinin incelenmesini, temizlenmesini, onarılmasını ve son işlemlerini tek bir tutarlı süreç içinde izleyin. Tüm sahnelerde aynı iş parçası, eller, aletler ve çalışma tezgâhı korunur. Videoda sunucu, anlatım, altyazı veya eklenmiş müzik bulunmaz; ses için ayrıca lisansı kontrol edilmiş doğal atölye kaydı kullanılır. Görseller CRAFTORIA tarafından çekilmiş gerçek görüntüler değildir; özgün yapay zekâ üretimi atölye sahneleridir. Doğal atölye sesi ayrı bir kaynaktan alınmış, ticari kullanım koşulları üretim kayıtlarında belgelenmiş bir kayıttır. Son aşamada yüzey ayrıntılarını ve tamamlanan işin görünümünü yakından görün.

#ToolRestoration #WorkshopASMR #SatisfyingRepair #AletYenileme #AtölyeASMR #TamirSüreci`;
 const tags=["tool restoration","workshop restoration","repair process","hand tool repair","satisfying restoration","workshop ASMR","tool cleaning","restoration process","alet yenileme","atölye tamiri"];
 const short_videos=[
  {title:"Careful Tool Cleaning | Alet Temizliği",description:"A close look at the careful cleaning stage of the same workshop restoration project.",tags:tags.slice(0,8)},
  {title:"Smoothing Worn Surfaces | Yüzey Düzeltme",description:"Watch the worn surface become smooth during this satisfying workshop process.",tags:tags.slice(0,8)},
  {title:"Polishing the Details | Detayları Parlatma",description:"A close-up of the small details and careful finishing work on the same project.",tags:tags.slice(0,8)},
  {title:"Final Restoration Check | Son Kontrol",description:"The final inspection reveals the finished surfaces and restored movement.",tags:tags.slice(0,8)}
 ];
 return {format:"craftoria-v1",topic:project,title,description,tags,thumbnail_text:"TOOL RESTORATION",project_summary:"One continuous restoration of a single worn workshop tool: inspection, dry cleaning, careful surface preparation, detail polishing, reassembly and final functional inspection.",visual_consistency:"The same single workpiece, original material, gloved hands, small hand tools, wooden workbench and bright window daylight must remain consistent in all 48 chronological scenes.",ai_scene_prompts,short_videos,short_segments:[{start_seconds:30,hook:"Close-up of careful cleaning and the first visible surface change."},{start_seconds:75,hook:"Satisfying controlled sanding of the worn workpiece edge."},{start_seconds:120,hook:"Polishing the small fittings and revealing clean details."},{start_seconds:165,hook:"Final reassembly and a clear functional inspection."}]};
}

async function generateCraftoriaBrief(topic,language,settings,trends,analytics){
 const prompt=`Return ONLY valid JSON. Create a complete editorial package for CRAFTORIA, a silent no-face workshop craft channel.
Brand promise: NO FACE. NO WORDS. JUST CRAFT. No presenter, no narration, no subtitles, no captions, no background music. The finished video must use 48 coherent original AI-generated workshop scenes plus one separately sourced, commercially usable natural workshop recording. Never use downloaded stock video or claim the AI visuals were filmed by CRAFTORIA.
Project topic: ${topic}. Content pillar: ${settings.active_pillar||settings.content_pillars?.[0]||"workshop craft"}. Channel SEO keywords: ${JSON.stringify(settings.seo_keywords||[]).slice(0,1000)}. Use only the most relevant phrases naturally in metadata; never keyword-stuff. Target audience: international DIY, woodworking, metalworking, restoration and satisfying craft viewers.
Research signals are only topic hints, never copy titles or scripts: ${JSON.stringify(trends).slice(0,2500)}.
Choose one feasible, visually satisfying project/process that can be represented by ONE continuous, consistent workshop recording. Do not combine unrelated crafts, different workbenches, different projects, or random stock scenes. Do not claim that CRAFTORIA personally made the project; describe it as a workshop process shown in the footage.
Return this JSON schema:
{"format":"craftoria-v1","topic":string,"title":string,"description":string,"tags":string[],"thumbnail_text":string,"project_summary":string,"visual_consistency":string,"ai_scene_prompts":[string x48],"short_videos":[{"title":string,"description":string,"tags":string[]} x4],"short_segments":[{"start_seconds":integer,"hook":string} x4]}.
Requirements:
- Title: English-first and formatted exactly as "Specific English project title | Türkçe karşılığı", total under 95 characters, at least 35 characters. Put the primary English search phrase naturally at the beginning; keep the Turkish equivalent concise and accurate. No emojis or clickbait.
- Description: at least 450 characters and at least 6 complete explanatory sentences (at least 3 fluent English and 3 natural Turkish). Put the "English:" section first and "Türkçe:" second. The opening two lines must be compelling, specific and written in English for the international audience. Describe exactly what viewers see and hear in both languages. Do not claim the visuals were filmed by CRAFTORIA. Include a transparent note in both languages that the visuals are original AI-generated workshop scenes and the natural workshop sound is a separately sourced, commercially usable recording credited below. End with exactly 6 relevant hashtags on the final line: 3 English topic-specific hashtags followed by 3 Turkish topic-specific hashtags. Do not say "we made this" or imply footage was recorded by CRAFTORIA. Do not add any other hashtags.
- Tags: 8-12 relevant English search phrases, no generic viral/fyp tags.
- Thumbnail text: 2-4 short English words, high contrast and accurately tied to the project.
- ai_scene_prompts: exactly 48 distinct English text-to-video prompts, each designed for one 5-second 9:16 clip. They must form one coherent 4-minute project in chronological order, with the same materials, hands, tools and workbench throughout. Each prompt must describe one physically plausible action, camera framing and lighting; every prompt must explicitly include "no face, no text". Avoid repeated shots, impossible hand/tool anatomy, sudden material changes and unrelated projects.
- project_summary: explain the visible sequence and materials, not invented facts.
- visual_consistency: state the exact same project, materials, tools and workbench must persist throughout.
- short_videos: exactly 4 distinct clip titles/descriptions/tags, each describing a different moment from this SAME project. No narration, no subtitles, no background music.
- short_segments: exactly 4 AI-selected 60-second highlight windows from the 240-second sequence. Each start_seconds must be an integer from 0 to 180. Choose moments with the strongest visible action or transformation, aligned with the four short_videos. Starts must be at least 30 seconds apart; limited overlap is allowed so the four clips can focus on highlights rather than mechanically partitioning the full video. Each hook must be a concise, specific English description of the visible moment.
No unsupported claims, no copyrighted text, no celebrity names. Return JSON only. Before returning, verify the title has exactly one | separator, the description contains both required section labels and exactly six hashtags, and all metadata is valid.`;
 const configuredModel=String(process.env.GEMINI_MODEL||"").trim();
 const preferredModel=/^gemini-3\./i.test(configuredModel)?configuredModel:"gemini-3.5-flash-lite";
 const modelList=[...new Set([preferredModel,"gemini-3.5-flash-lite","gemini-3.5-flash","gemini-3.8-flash","gemini-3.1-flash-lite"])];
 const generationDeadline=Date.now()+22000;
 let lastError="";
 for(const model of modelList){
  const remainingMs=generationDeadline-Date.now();
  if(remainingMs<1500)break;
  try{
   const url="https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(process.env.GEMINI_API_KEY||"");
   const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{responseMimeType:"application/json",maxOutputTokens:8192}}),signal:AbortSignal.timeout(Math.min(9000,remainingMs))});
   const payload=await response.json().catch(()=>({}));
   if(!response.ok){
    lastError=String(payload.error?.message||"Gemini HTTP "+response.status);
    const modelUnavailable=/model .*?(not found|no longer available|not available|retired|deprecated)|no longer available to new users|update your code to use models\//i.test(lastError);
    const retryable=[404,408,425,429,500,502,503,504].includes(response.status)||modelUnavailable||/high demand|overloaded|temporarily unavailable|resource exhausted|rate limit/i.test(lastError);
    console.warn("Gemini model attempt:",model,"HTTP",response.status,lastError.slice(0,180));
    if(!retryable)break;
    if(Date.now()+1500<generationDeadline)await new Promise(resolve=>setTimeout(resolve,1500));
    continue;
   }
   const parsed=parseGeminiJson(payload.candidates?.[0]?.content?.parts?.map(part=>part.text||"").join("")||"");
   parsed.format="craftoria-v1";
   parsed.title=fitYoutubeTitle(parsed.title,95);
   if(!Array.isArray(parsed.ai_scene_prompts)||parsed.ai_scene_prompts.length!==48)throw new Error("CRAFTORIA must return exactly 48 original AI scene prompts");
   if(parsed.ai_scene_prompts.some(x=>typeof x!=="string"||x.trim().length<40||!/no face/i.test(x)||!/no text/i.test(x)))throw new Error("CRAFTORIA AI scene prompts must each be detailed and explicitly prohibit faces and text");
   const hasBrokenWordSpacing=value=>(String(value||"").match(/\b(?!a\b|i\b)[b-hj-z]\b/gi)||[]).length>=3;
   if(parsed.ai_scene_prompts.some(hasBrokenWordSpacing)||hasBrokenWordSpacing(parsed.topic))throw new Error("CRAFTORIA brief contains fragmented or corrupted words; use the deterministic validated fallback instead of producing malformed AI scenes");
   parsed.topic=topic;
   if(new Set(parsed.ai_scene_prompts.map(x=>x.trim().toLowerCase())).size!==48)throw new Error("CRAFTORIA AI scene prompts must be 48 distinct scenes, not repeated shots");
   if(!Array.isArray(parsed.short_videos)||parsed.short_videos.length!==4)throw new Error("CRAFTORIA must return exactly four Shorts metadata sets");
   if(!Array.isArray(parsed.short_segments)||parsed.short_segments.length!==4)throw new Error("CRAFTORIA must return exactly four AI-selected Shorts highlight windows");
   const highlightStarts=parsed.short_segments.map(x=>Number(x?.start_seconds));
   if(highlightStarts.some((x,i)=>!Number.isInteger(x)||x<0||x>180||String(parsed.short_segments[i]?.hook||"").trim().length<12))throw new Error("CRAFTORIA Shorts highlight windows are invalid");
   const orderedHighlights=[...highlightStarts].sort((a,b)=>a-b);
   if(orderedHighlights.some((x,i)=>i>0&&x-orderedHighlights[i-1]<30))throw new Error("CRAFTORIA Shorts highlight starts must be at least 30 seconds apart");
   if(!parsed.project_summary||!parsed.visual_consistency)throw new Error("CRAFTORIA project consistency notes are missing");
   for(const item of parsed.short_videos){
    if(!item.title||!item.description||!Array.isArray(item.tags))throw new Error("A Shorts metadata set is incomplete");
    item.title=fitYoutubeTitle(item.title,95);
   }
   const issues=validateYoutubeMetadata(parsed,{language:"en",short:false});
   if(issues.length)throw new Error("CRAFTORIA metadata validation failed: "+issues.join("; "));
   return parsed;
  }catch(error){lastError=String(error.message||error).slice(0,300);console.warn("CRAFTORIA brief generation attempt failed:",model,lastError);if(Date.now()>=generationDeadline)break;}
 }
 console.warn("Gemini brief unavailable; using deterministic validated CRAFTORIA fallback:",lastError);
 const fallback=buildFallbackCraftoriaBrief(topic);
 const fallbackIssues=validateYoutubeMetadata(fallback,{language:"en",short:false});
 if(fallbackIssues.length)throw new Error("CRAFTORIA fallback metadata validation failed: "+fallbackIssues.join("; "));
 return fallback;
}

function countSpokenWords(script){return countWords((script.scenes||[]).map(scene=>scene.narration||"").join(" "));}
async function completeLongScript(script,topic,language,settings,maxAttempts=4){
 const minimumWords=Math.ceil(Number(settings.long_video_minutes||7)*140);
 for(let attempt=0;attempt<maxAttempts;attempt++){
  const spokenWords=countSpokenWords(script),sceneCount=(script.scenes||[]).length;
  if(spokenWords>=minimumWords&&sceneCount>=20)break;
  const deficit=Math.max(0,minimumWords-spokenWords)+100;
  const requestedScenes=Math.min(48,Math.max(12,Math.ceil(deficit/52)+2));
  const modelList=[...new Set([process.env.GEMINI_MODEL||"gemini-3.5-flash-lite","gemini-3.1-flash-lite","gemini-3.8-flash"])];
  const existing=(script.scenes||[]).map((x,i)=>String(i+1)+". "+(x.narration||"")).join("\n").slice(-6500);
  const prompt="Return ONLY valid JSON. Continue this existing YouTube documentary in "+(language==="tr"?"Turkish":"English")+". Topic: "+topic+". Existing spoken words: "+spokenWords+". Total required: at least "+minimumWords+". The current deficit is approximately "+deficit+" spoken words. Write exactly "+requestedScenes+" NEW continuation scenes, each with about 45-65 spoken words, aiming to add at least "+deficit+" words. Do not repeat or summarize existing material. Continue naturally, add substantive explanations and examples, and conclude the story. Every scene needs a distinct visual_query written as a short, searchable ENGLISH image-search phrase, even when narration is Turkish. Describe a concise search query for real documentary photographs, archival imagery, maps, diagrams or scientific illustrations that already exist. Prefer named people, missions, places, objects and specific historical periods. Avoid vague cinematic adjectives and fictional reconstructions. Do not invent facts. Return a JSON object with a scenes array; every item must contain narration and visual_query string fields. Existing ending: "+existing;
  let extra=null,lastError="",lastJsonError="";
  for(const model of modelList){
   const url="https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(process.env.GEMINI_API_KEY||"");
   const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{responseMimeType:"application/json",thinkingConfig:{thinkingLevel:"MEDIUM"},maxOutputTokens:8192}}),signal:AbortSignal.timeout(12000)});
   const candidate=await r.json().catch(()=>({}));
   if(r.ok){
    const raw=candidate.candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("")||"";
    try{extra=parseGeminiJson(raw);break;}catch(error){lastJsonError=String(error.message||"JSON çözümlenemedi");continue;}
   }
   lastError=String(candidate.error?.message||"HTTP "+r.status);
   const retryable=[429,404,503].includes(r.status)||/high demand|overloaded|temporarily unavailable|resource exhausted|rate limit/i.test(lastError);
   if(!retryable)throw new Error(lastError);
  }
  if(!extra)throw new Error(lastJsonError?"Senaryo genişletme JSON yanıtı çözümlenemedi: "+lastJsonError:"Gemini yedek modelleri de geçici olarak yanıt vermedi. Son hata: "+lastError);
  if(!Array.isArray(extra.scenes)||!extra.scenes.length)throw new Error("Senaryo genişletme yeni sahne üretmedi");
  script.scenes=[...(script.scenes||[]),...extra.scenes.filter(x=>x&&typeof x.narration==="string"&&x.narration.trim())];
 }
 script.long_script=(script.scenes||[]).map(x=>x.narration||"").join("\n\n");
 const spokenWords=countSpokenWords(script),sceneCount=(script.scenes||[]).length,done=spokenWords>=minimumWords&&sceneCount>=20;
 if(!done&&maxAttempts>=4)throw new Error("Senaryo uzunluğu doğrulanamadı: "+spokenWords+" kelime, "+sceneCount+" sahne; gereken en az "+minimumWords+" kelime ve 20 sahne. Video yüklenmedi.");
 return {script,spokenWords,sceneCount,minimumWords,done};
}
async function generateShorts(topic,language,settings,longScript,longVideoId){
 const seconds=Number(settings.shorts_seconds||45),minimumShortWords=Math.ceil(seconds*2.5),relatedUrl="https://www.youtube.com/watch?v="+longVideoId;
 const modelList=[...new Set([process.env.GEMINI_MODEL||"gemini-3.5-flash-lite","gemini-3.1-flash-lite","gemini-3.8-flash"])];
 const prompt=`Return ONLY valid JSON. Create exactly 4 distinct, original, self-contained YouTube Shorts based on this long-form video topic: ${topic}. Narration language: ${language==="tr"?"Turkish":"English"} only. Each short should target ${seconds} seconds and contain at least ${minimumShortWords} spoken words. Give each a different hook and angle; do not repeat the same facts. When narration language is Turkish, proofread every narration line for standard Turkish spelling, grammar, punctuation, natural phrasing, dotted/dotless I, diacritics and apostrophes after proper nouns. Include 3-5 narration scenes per Short, each with narration and a distinct visual_query written as a short, searchable ENGLISH image-search phrase. Prefer specific searchable subjects, real photographs, maps or diagrams. Do not invent facts. Long video script context: ${String(longScript?.long_script||"").slice(0,9000)}.
JSON schema: {"topic":string,"short_videos":[{"title":string,"description":string,"tags":string[],"scenes":[{"narration":string,"visual_query":string}]}]}. Exactly 4 items. Each title must be bilingual: Turkish title, then " | ", then a natural English equivalent; 100 characters maximum, accurately describe its own short, and avoid generic templates or clickbait. Each description must contain clearly labeled "Türkçe:" and "English:" sections with fluent, carefully proofread language-specific sentences; include this related full video URL; end with exactly 6 relevant hashtags (3 Turkish + 3 English). Turkish spelling, dotted/dotless I, suffix apostrophes, grammar and punctuation must be correct. Keep the full description under 4200 characters. Each short needs 8-12 distinct relevant tags balanced between Turkish and English; never use generic tags such as viral, fyp, youtube, video, like, subscribe. Hooks must be strong in the first 2 seconds. Descriptions should include this related full video URL: ${relatedUrl}. `;
 let parsed=null,lastError="";
 for(const model of modelList){
  const url="https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(process.env.GEMINI_API_KEY||"");
  const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{responseMimeType:"application/json",thinkingConfig:{thinkingLevel:"MEDIUM"},maxOutputTokens:8192}}),signal:AbortSignal.timeout(12000)});
  const data=await r.json().catch(()=>({}));
  if(!r.ok){lastError=String(data.error?.message||"HTTP "+r.status);const retryable=[429,404,503].includes(r.status)||/high demand|overloaded|temporarily unavailable|resource exhausted|rate limit/i.test(lastError);if(retryable)continue;throw new Error(lastError);}
  const raw=data.candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("")||"";
  try{parsed=JSON.parse(raw.replace(/^```json\s*/,"").replace(/```$/,""));}catch{lastError="Gemini Shorts JSON çıktısı geçersiz";continue;}
  if(!Array.isArray(parsed.short_videos)||parsed.short_videos.length!==4){lastError="Gemini tam olarak 4 Shorts üretmedi";parsed=null;continue;}
  const validation=validateShortVideos(parsed.short_videos,seconds);
  if(!validation.valid){lastError=validation.error;parsed=null;continue;}
  for(const item of parsed.short_videos){item.title=fitYoutubeTitle(item.title,91);item.description=String(item.description||"").trim().slice(0,4500);item.tags=Array.isArray(item.tags)?item.tags.map(x=>String(x).trim()).filter(Boolean).slice(0,15):[];if(!item.description.includes(relatedUrl))item.description=(item.description+"\\n\\nİlgili uzun video: "+relatedUrl).trim();const issues=validateYoutubeMetadata(item,{language,short:true});if(issues.length){lastError="Shorts SEO kalite kontrolü başarısız: "+issues.join("; ");parsed=null;break;}}
  break;
 }
 if(!parsed)throw new Error(lastError||"Shorts üretimi yedek modellerle tamamlanamadı");
 return parsed;
}

export default async function handler(req,res){
 const requestUrl=new URL(req.url,"https://local.invalid");const rawPath=requestUrl.searchParams.get("path")||requestUrl.pathname.split("/").slice(2).join("/");const path=rawPath.endsWith("/")?rawPath.slice(0,-1):rawPath;
 try{
  if(path==="health"&&req.method==="GET"){const e=process.env;return json(res,200,{ok:true,service:"youtube-auto-agent",database:Boolean(e.SUPABASE_URL&&(e.SUPABASE_SERVICE_ROLE_KEY||e.SUPABASE_SECRET_KEY)),ai:Boolean(e.GEMINI_API_KEY),youtube:Boolean(e.GOOGLE_CLIENT_ID&&e.GOOGLE_CLIENT_SECRET&&e.TOKEN_ENCRYPTION_SECRET),automation:Boolean(e.AUTOMATION_SECRET),runner:"github-actions-cloud",craftoriaAiVideoPipelineReady:CRAFTORIA_PIPELINE_READY});}
  if(path==="craftoria/production-brief"&&req.method==="POST"){
   if(!requireAutomation(req,res))return;
   const body=await getBody(req),topic=String(body.topic||"Restoring a vintage wooden hand plane with traditional hand tools").trim().slice(0,240);
   if(topic.length<12)return json(res,400,{ok:false,error:"Üretim konusu en az 12 karakter olmalı"});
   if(!process.env.GEMINI_API_KEY)return json(res,503,{ok:false,error:"Gemini API anahtarı eksik"});
   const db=supabase();
   const [{data:seoData,error:seoError},{data:settingsData,error:settingsError}]=await Promise.all([
    db.from("agent_channel_seo").select("keywords,content_pillars").eq("id",true).maybeSingle(),
    db.from("agent_automation_settings").select("language_mode,long_video_minutes,shorts_seconds,shorts_per_cycle").eq("id",true).maybeSingle()
   ]);
   if(seoError)throw seoError;if(settingsError)throw settingsError;
   const settings={active_pillar:"Woodworking projects and handmade builds",content_pillars:seoData?.content_pillars||["Woodworking projects and handmade builds"],seo_keywords:seoData?.keywords||[],long_video_minutes:4,shorts_seconds:60,shorts_per_cycle:4};
   const script=await withTimeout(generateCraftoriaBrief(topic,"en",settings,[],{}),52000,"CRAFTORIA AI brief generation");
   const audio={
    file:"workshop-audio.wav",
    source_url:"https://freesound.org/people/walthamstow_walker/sounds/564163/",
    download_url:"https://cdn.freesound.org/previews/564/564163_12143735-lq.mp3",
    license:"CC0",
    attribution:"Some woodwork tools by walthamstow_walker — Freesound — CC0 / Public Domain",
    duration_seconds:414.568,
    description:"Natural recordings of hand planing, a tape measure, battery drilling, tenon sawing and ripping a walnut board. The workflow uses a 240-second trimmed section; the source recording is CC0 and requires no attribution."
   };
   return json(res,200,{ok:true,format:"craftoria-production-input-v1",script,audio});
  }
  if(path==="auth/login"&&req.method==="POST"){const b=await getBody(req);if(!process.env.APP_ACCESS_PASSWORD||!process.env.SESSION_SECRET)return json(res,503,{ok:false,error:"APP_ACCESS_PASSWORD ve SESSION_SECRET ayarlanmalı"});if(!timingSafe(b.password,process.env.APP_ACCESS_PASSWORD))return json(res,401,{ok:false,error:"Parola hatalı"});setSession(res);return json(res,200,{ok:true});}
  if(path==="auth/logout"&&req.method==="POST"){res.setHeader("Set-Cookie","yaa_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");return json(res,200,{ok:true});}
  if(path==="youtube/connect"&&req.method==="GET"){if(!requireSession(req,res))return;if(!process.env.SESSION_SECRET)return json(res,503,{ok:false,error:"SESSION_SECRET ayarlanmamış"});const payload=Date.now()+"."+crypto.randomBytes(24).toString("hex");const state=payload+"."+hmac("oauth:"+payload);const c=oauth();return redirect(res,c.generateAuthUrl({access_type:"offline",prompt:"consent",scope:["https://www.googleapis.com/auth/youtube.upload","https://www.googleapis.com/auth/youtube.readonly","https://www.googleapis.com/auth/youtube.force-ssl","https://www.googleapis.com/auth/yt-analytics.readonly"],state}));}
  if(path==="youtube/callback"&&req.method==="GET"){const u=new URL(req.url,"https://local.invalid"),state=u.searchParams.get("state"),code=u.searchParams.get("code");const parts=String(state||"").split("."),issuedAt=Number(parts[0]),payload=parts.length===3?parts[0]+"."+parts[1]:"";const validState=parts.length===3&&Number.isFinite(issuedAt)&&issuedAt<=Date.now()+30000&&Date.now()-issuedAt<=10*60*1000&&timingSafe(parts[2],hmac("oauth:"+payload));if(!validState||!code)return json(res,400,{ok:false,error:"OAuth state doğrulanamadı veya süresi doldu. Lütfen bağlantıyı yeniden başlatın."});const c=oauth(),{tokens}=await c.getToken(code);if(!tokens.refresh_token)return json(res,400,{ok:false,error:"Google refresh token vermedi. Google hesabı erişimini kaldırıp yeniden bağlayın."});const grantedScopes=String(tokens.scope||"").split(/\s+/).filter(Boolean);const requiredScopes=["https://www.googleapis.com/auth/youtube.upload","https://www.googleapis.com/auth/youtube.readonly","https://www.googleapis.com/auth/youtube.force-ssl","https://www.googleapis.com/auth/yt-analytics.readonly"];const missingScopes=requiredScopes.filter(scope=>!grantedScopes.includes(scope));if(missingScopes.length)return json(res,403,{ok:false,error:"Google hesabı gerekli YouTube izinlerinin tamamını vermedi. Eski bağlantı korunuyor; izin ekranında tüm istenen erişimleri onaylayıp yeniden deneyin.",missingScopes});c.setCredentials(tokens);const yt=google.youtube({version:"v3",auth:c});const ch=await yt.channels.list({part:["snippet"],mine:true});const channel=ch.data.items?.[0];if(!channel)return json(res,400,{ok:false,error:"YouTube kanalı bulunamadı"});const db=supabase(),encrypted=encryptToken(tokens.refresh_token);const {data:savedConnection,error}=await db.from("agent_youtube_connections").insert({...encrypted,channel_id:channel.id,channel_title:channel.snippet?.title,scopes:(tokens.scope||"").split(" ")}).select("id").single();if(error)throw error;const {error:cleanupError}=await db.from("agent_youtube_connections").delete().neq("id",savedConnection.id);if(cleanupError)console.warn("Eski YouTube bağlantısı temizlenemedi:",cleanupError.message);return redirect(res,"/?youtube=connected");}
  if(path==="youtube/status"&&req.method==="GET"){if(!requireSession(req,res))return;const row=await getConnection(supabase());return json(res,200,{connected:Boolean(row),channelTitle:row?.channel_title||null});}
  if(path==="youtube/channel"&&req.method==="GET"){if(!requireSession(req,res))return;const connection=await getConnection(supabase());if(!connection)return json(res,409,{ok:false,error:"YouTube kanalı bağlı değil"});const channel=await getChannelDetails(connection);const scopes=connection.scopes||[];return json(res,200,{channel,canUpdateMetadata:scopes.some(x=>["https://www.googleapis.com/auth/youtube.force-ssl","https://www.googleapis.com/auth/youtube","https://www.googleapis.com/auth/youtubepartner"].includes(x))});}
  if(path==="youtube/channel-seo"&&req.method==="POST"){
   if(!requireSession(req,res))return;const b=await getBody(req);if(b.confirm!==true)return json(res,400,{ok:false,error:"Kanal SEO değişikliği için açık onay gerekli"});
   const db=supabase(),connection=await getConnection(db);if(!connection)return json(res,409,{ok:false,error:"YouTube kanalı bağlı değil"});
   const scopes=connection.scopes||[];if(!scopes.some(x=>["https://www.googleapis.com/auth/youtube.force-ssl","https://www.googleapis.com/auth/youtube","https://www.googleapis.com/auth/youtubepartner"].includes(x)))return json(res,409,{ok:false,error:"Kanal yönetim izni eksik. YouTube kanalını yeniden bağlayıp istenen ek izni onaylayın."});
   const {data:draft,error:draftError}=await db.from("agent_channel_seo").select("description_draft,keywords").eq("id",true).single();if(draftError)throw draftError;
   const description=String(draft.description_draft||"").trim().slice(0,1000),keywords=normalizeChannelKeywords(draft.keywords),joined=keywords.join(" ");
   if(!description&&!joined)return json(res,400,{ok:false,error:"Uygulanacak kanal açıklaması veya anahtar kelime bulunamadı"});
   const {client}=await freshAccessToken(connection),yt=google.youtube({version:"v3",auth:client});
   const current=await yt.channels.list({part:["brandingSettings"],id:[connection.channel_id]});const channel=current.data.items?.[0];if(!channel||channel.id!==connection.channel_id)return json(res,409,{ok:false,error:"Bağlı kanal doğrulanamadı"});
   const existing=channel.brandingSettings?.channel||{};const brandingChannel={...existing,description,keywords:joined};
   const updated=await yt.channels.update({part:["brandingSettings"],requestBody:{id:connection.channel_id,brandingSettings:{channel:brandingChannel}}});
   return json(res,200,{ok:true,channelId:connection.channel_id,description:updated.data.brandingSettings?.channel?.description||description,keywords:updated.data.brandingSettings?.channel?.keywords||joined,appliedAt:new Date().toISOString()});
  }
  if(path==="youtube/analytics"&&req.method==="GET"){if(!requireSession(req,res))return;const connection=await getConnection(supabase());if(!connection)return json(res,409,{ok:false,error:"YouTube kanalı bağlı değil"});const analytics=await getChannelAnalytics(connection);return json(res,200,analytics);}
  if(path==="youtube/analytics/refresh"&&req.method==="POST"){if(!requireSession(req,res))return;const connection=await getConnection(supabase());if(!connection)return json(res,409,{ok:false,error:"YouTube kanalı bağlı değil"});const analytics=await getChannelAnalytics(connection,{force:true});return json(res,200,analytics);}
  if(path==="youtube/analytics/sync"&&req.method==="POST"){if(!requireAutomation(req,res))return;const connection=await getConnection(supabase());if(!connection)return json(res,409,{ok:false,error:"YouTube kanalı bağlı değil"});const analytics=await getChannelAnalytics(connection,{force:true});return json(res,200,{ok:true,channelId:connection.channel_id,startDate:analytics.startDate,endDate:analytics.endDate,cached:analytics.cached,reachStatus:analytics.summary?.reach?.status,retentionVideos:analytics.topVideos?.retention?.length||0,shortsAvailable:Boolean(analytics.summary?.shorts?.available)});}
  if(path==="seo/settings"&&req.method==="GET"){if(!requireSession(req,res))return;const {data,error}=await supabase().from("agent_channel_seo").select("*").eq("id",true).single();if(error)throw error;return json(res,200,data);}
  if(path==="seo/settings"&&req.method==="POST"){if(!requireSession(req,res))return;const b=await getBody(req),description=String(b.description_draft||"").slice(0,1000),keywords=normalizeChannelKeywords(b.keywords),pillars=Array.isArray(b.content_pillars)?b.content_pillars.map(x=>String(x).trim().slice(0,100)).filter(Boolean).slice(0,12):[];const {data,error}=await supabase().from("agent_channel_seo").upsert({id:true,description_draft:description,keywords,content_pillars:pillars,updated_at:new Date().toISOString()}).select("*").single();if(error)throw error;return json(res,200,data);}
  if(path==="automation/settings"&&req.method==="GET"){if(!requireSession(req,res))return;const {data,error}=await supabase().from("agent_automation_settings").select("*").eq("id",true).single();if(error)throw error;return json(res,200,{...data,visibility:"public",craftoriaPipelineReady:CRAFTORIA_PIPELINE_READY});}
  if(path==="automation/settings"&&req.method==="POST"){if(!requireSession(req,res))return;const b=await getBody(req),db=supabase();if(b.enabled&&!CRAFTORIA_PIPELINE_READY)return json(res,409,{ok:false,error:"CRAFTORIA üretim kapısı kapalı; 48 sahne paketi ve YouTube aktarım hattı doğrulanmadan otomasyon açılamaz."});if(b.enabled&&(!process.env.AUTOMATION_SECRET||!process.env.GEMINI_API_KEY||!process.env.TOKEN_ENCRYPTION_SECRET))return json(res,400,{ok:false,error:"Otomasyon için API anahtarları eksik"});const {data:current,error:currentError}=await db.from("agent_automation_settings").select("enabled").eq("id",true).single();if(currentError)throw currentError;const patch={enabled:Boolean(b.enabled),visibility:"public",long_video_minutes:4,shorts_seconds:60,shorts_per_cycle:4,language_mode:"en",updated_at:new Date().toISOString()};if(b.enabled&&!current.enabled)patch.schedule_start_date=nextScheduledDate();const {data,error}=await db.from("agent_automation_settings").upsert({id:true,...patch}).select("*").single();if(error)throw error;return json(res,200,data);}
  if(path==="automation/test-script"&&req.method==="POST"){
   if(!requireAutomation(req,res))return;
   const b=await getBody(req),db=supabase();
   const {data:settings,error:se}=await db.from("agent_automation_settings").select("*").eq("id",true).single();
   if(se)throw se;
   const language=["tr","en"].includes(b.language)?b.language:(settings.language_mode==="en"?"en":"tr");
   const topic=String(b.topic||"Yapay zekâ, bilim ve gizem dünyasından şaşırtıcı bir hikâye").slice(0,300);
   const script=await generateScript(topic,language,settings,[],[],true);
   const spokenWords=countSpokenWords(script),minimumWords=Math.min(700,Math.max(500,Math.ceil(Number(settings.long_video_minutes||7)*55))),fullTargetWords=Math.ceil(Number(settings.long_video_minutes||7)*140),sceneCount=(script.scenes||[]).length;
   const valid=sceneCount>=10&&spokenWords>=minimumWords;
   return json(res,200,{ok:true,testOnly:true,uploadAttempted:false,jobCreated:false,valid,completeScriptRequired:true,topic:script.topic||topic,language,sceneCount,spokenWords,minimumWords,fullTargetWords,script});
  }
  if(path==="automation/complete-script"&&req.method==="POST"){
   if(!requireAutomation(req,res))return;
   const b=await getBody(req);if(!b.jobId)return json(res,400,{ok:false,error:"jobId gerekli"});
   const db=supabase(),{data:job,error:je}=await db.from("agent_automation_jobs").select("id,language,topic,content_type,status,script_json").eq("id",b.jobId).single();
   if(je)throw je;
   if(job.status!=="rendering"||job.content_type!=="long")return json(res,409,{ok:false,error:"Yalnızca üretimdeki uzun video senaryosu tamamlanabilir"});
   const {data:settings,error:se}=await db.from("agent_automation_settings").select("*").eq("id",true).single();if(se)throw se;
   const completed=await completeLongScript(job.script_json,job.topic,job.language,settings,1);
   const {error:updateError}=await db.from("agent_automation_jobs").update({script_json:completed.script,updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","rendering");
   if(updateError)throw updateError;
   return json(res,200,{ok:true,done:completed.done,spokenWords:completed.spokenWords,minimumWords:completed.minimumWords,sceneCount:completed.sceneCount,script:completed.script});
  }
  if(path==="automation/cancel-scheduled"&&req.method==="POST"){
   if(!requireAutomation(req,res))return;
   const b=await getBody(req);if(!b.jobId)return json(res,400,{ok:false,error:"jobId gerekli"});
   const db=supabase(),{data:job,error:jobError}=await db.from("agent_automation_jobs").select("*").eq("id",b.jobId).single();if(jobError)throw jobError;
   if(job.status!=="scheduled"||!["long","shorts"].includes(job.content_type))return json(res,409,{ok:false,error:"Yalnızca planlı eski uzun video veya Shorts kaydı iptal edilebilir"});
   const isLong=job.content_type==="long";
   const ids=isLong?(job.long_video_ids?.length?job.long_video_ids:(job.long_video_id?[job.long_video_id]:[])):(job.short_video_ids?.length?job.short_video_ids:(job.short_video_id?[job.short_video_id]:[]));
   if(!ids.length)return json(res,409,{ok:false,error:"Kontrol edilecek video kimliği bulunamadı"});
   const sourceVideoId=isLong?String(b.sourceVideoId||"").trim():"";
   const connection=await getConnection(db);if(!connection)throw new Error("YouTube bağlantısı bulunamadı");
   const {client}=await freshAccessToken(connection),yt=google.youtube({version:"v3",auth:client});
   const check=await yt.videos.list({part:["snippet","status"],id:[...new Set([...ids,...(sourceVideoId?[sourceVideoId]:[])])]});
   const found=check.data.items||[],videoMap=new Map(found.map(video=>[video.id,video]));
   if(ids.some(id=>!videoMap.has(id)))throw new Error("Eski video kimliklerinden biri YouTube üzerinde doğrulanamadı; kayıt değiştirilmedi");
   for(const id of ids){const video=videoMap.get(id);if(!video||video.snippet?.channelId!==connection.channel_id)throw new Error("Eski video bağlı kanala ait değil; işlem durduruldu");}
   let sourceVideo=null;
   if(sourceVideoId){
    sourceVideo=videoMap.get(sourceVideoId);
    if(!sourceVideo||sourceVideo.snippet?.channelId!==connection.channel_id||sourceVideo.status?.privacyStatus!=="public")throw new Error("Yeni kaynak video bağlı kanalda herkese açık olarak doğrulanamadı");
   }
   const forcePrivate=b.forcePrivate===true;
   const preservedPublicVideoIds=forcePrivate?[]:ids.filter(id=>id!==sourceVideoId&&videoMap.get(id).status?.privacyStatus==="public");
   const cancelIds=ids.filter(id=>id!==sourceVideoId&&(forcePrivate||videoMap.get(id).status?.privacyStatus!=="public"));
   let verified=[];
   if(cancelIds.length){
    for(let attempt=0;attempt<3;attempt++){
     for(const id of cancelIds)await yt.videos.update({part:["status"],requestBody:{id,status:{privacyStatus:"unlisted"}}});
     await new Promise(resolve=>setTimeout(resolve,1200));
     const verify=await yt.videos.list({part:["snippet","status"],id:cancelIds});
     verified=verify.data.items||[];
     if(verified.length===cancelIds.length&&verified.every(video=>video.status?.privacyStatus==="unlisted"))break;
    }
    if(verified.length!==cancelIds.length||verified.some(video=>video.status?.privacyStatus!=="unlisted")){
     const diagnostics=verified.map(video=>({id:video.id,privacyStatus:video.status?.privacyStatus||null,hasPublishAt:Boolean(video.status?.publishAt)}));
     throw new Error("Eski planlı videoların liste dışı durumu doğrulanamadı; kayıt korunuyor. Kontrol: "+JSON.stringify({expected:cancelIds.length,found:verified.length,videos:diagnostics}));
    }
   }
   if(!isLong){
    const retained=preservedPublicVideoIds;
    const {data:updated,error:updateError}=await db.from("agent_automation_jobs").update({
     status:retained.length?"published":"failed",
     short_video_id:retained[0]||null,
     short_video_ids:retained,
     short_scheduled_publish_at:[],
     published_at:retained.length?new Date().toISOString():null,
     error_message:retained.length?null:"Eski CRAFTORIA öncesi Shorts yayın planı iptal edildi; videolar liste dışına alındı.",
     rejection_reason:"Kanalın CRAFTORIA olarak yeniden konumlandırılması nedeniyle eski konuya ait Shorts yayınları iptal edildi.",
     updated_at:new Date().toISOString()
    }).eq("id",job.id).eq("status","scheduled").select("id,status,short_video_ids").single();
    if(updateError)throw updateError;
    return json(res,200,{ok:true,job:updated,cancelledVideoIds:cancelIds,preservedPublicVideoIds:retained,privacyStatus:"unlisted"});
   }
   if(sourceVideoId){
    const publishedAt=sourceVideo.snippet?.publishedAt||new Date().toISOString();
    const retainedIds=[sourceVideoId,...preservedPublicVideoIds.filter(id=>id!==sourceVideoId)];
    const {data:updated,error:updateError}=await db.from("agent_automation_jobs").update({status:"published",long_video_id:sourceVideoId,long_video_ids:retainedIds,long_scheduled_publish_at:[],scheduled_publish_at:null,published_at:publishedAt,error_message:null,rejection_reason:"Kullanıcının zaten herkese açık olan YouTube videosu Shorts kaynağı olarak kaydedildi; eski özel planlar iptal edildi.",updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","scheduled").select("id,status,long_video_id,long_video_ids,published_at").single();
    if(updateError)throw updateError;
    return json(res,200,{ok:true,job:updated,sourceVideoId,sourceRegistered:true,cancelledVideoIds:cancelIds,preservedPublicVideoIds,privacyStatus:"unlisted"});
   }
   if(preservedPublicVideoIds.length)throw new Error("Eski videolardan biri zaten herkese açık; kaynak video belirtilmeden iptal güvenli değil");
   const reason="Kalite kontrolü nedeniyle otomatik yayın durduruldu. Önceki özel video kimliği: "+ids.join(",");
   const {data:updated,error:updateError}=await db.from("agent_automation_jobs").update({status:"failed",long_video_id:null,long_video_ids:[],long_scheduled_publish_at:[],scheduled_publish_at:null,published_at:null,rejection_reason:reason,error_message:"Eski CRAFTORIA öncesi video planı iptal edildi; videolar liste dışına alındı.",updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","scheduled").select("id,status,error_message,rejection_reason").single();
   if(updateError)throw updateError;
   return json(res,200,{ok:true,job:updated,cancelledVideoIds:cancelIds,privacyStatus:"unlisted"});
  }
  if(path==="automation/test-upload-token"&&req.method==="POST"){
   if(!requireAutomation(req,res))return;
   const b=await getBody(req);
   if(b.testOnly!==true||!/^[0-9]{5,}$/.test(String(b.packageRunId||""))||!Number.isInteger(Number(b.packageRunAttempt))||Number(b.packageRunAttempt)<1)return json(res,400,{ok:false,error:"Yalnızca doğrulanmış CRAFTORIA test paketi için geçerli test kimliği kabul edilir."});
   const connection=await getConnection(supabase());
   if(!connection)return json(res,409,{ok:false,error:"YouTube kanalı bağlı değil"});
   const scopes=connection.scopes||[];
   if(!scopes.includes("https://www.googleapis.com/auth/youtube.upload"))return json(res,409,{ok:false,error:"YouTube yükleme izni bulunmuyor; kanalı yeniden bağlayın."});
   const {client,accessToken}=await freshAccessToken(connection);
   const yt=google.youtube({version:"v3",auth:client});
   const channelResult=await yt.channels.list({part:["snippet"],id:[connection.channel_id]});
   const channel=channelResult.data.items?.[0];
   if(!channel||channel.id!==connection.channel_id)return json(res,409,{ok:false,error:"YouTube kanal sahipliği doğrulanamadı."});
   return json(res,200,{ok:true,testOnly:true,privacyStatus:"private",accessToken,channelId:connection.channel_id,channelTitle:channel.snippet?.title||connection.channel_title||""});
  }
  if(path==="automation/status"&&req.method==="GET"){if(!requireAutomation(req,res))return;const {data,error}=await supabase().from("agent_automation_settings").select("enabled,visibility,language_mode,long_video_minutes,shorts_seconds,shorts_per_cycle,schedule_start_date").eq("id",true).single();if(error)throw error;return json(res,200,{ok:true,...data,visibility:"public",craftoriaPipelineReady:CRAFTORIA_PIPELINE_READY});}
  if(path==="automation/reconcile"&&req.method==="POST"){
   if(!requireAutomation(req,res))return;
   const db=supabase(),now=new Date(),nowIso=now.toISOString();
   const {data:jobs,error:jobsError}=await db.from("agent_automation_jobs").select("*").eq("status","scheduled").order("updated_at",{ascending:true}).limit(30);
   if(jobsError)throw jobsError;
   // Audit every scheduled job, not only jobs whose release time has arrived.
   // Repair missing or drifted YouTube publishAt values before their release deadlines.
   const dueJobs=(jobs||[]).filter(job=>{
    const ids=job.content_type==="long"?(job.long_video_ids?.length?job.long_video_ids:(job.long_video_id?[job.long_video_id]:[])):(job.short_video_ids||[]);
    const times=job.content_type==="long"?(job.long_scheduled_publish_at?.length?job.long_scheduled_publish_at:[job.scheduled_publish_at]):(job.short_scheduled_publish_at||[]);
    return ids.length>0&&ids.every((id,index)=>id&&times[index]&&Number.isFinite(Date.parse(times[index])));
   });
   if(!dueJobs.length)return json(res,200,{ok:true,checked:0,published:0,releasedVideos:0,alreadyPublicVideos:0,pendingVideos:0,repaired:0,warnings:[],message:"Denetlenecek zamanlanmış video yok."});
   const connection=await getConnection(db);if(!connection)return json(res,409,{ok:false,error:"YouTube bağlantısı bulunamadı"});
   const {client}=await freshAccessToken(connection),yt=google.youtube({version:"v3",auth:client});
   let published=0,repaired=0,releasedVideos=0,alreadyPublicVideos=0,pendingVideos=0;const warnings=[];
   for(const job of dueJobs){
    const ids=job.content_type==="long"?(job.long_video_ids?.length?job.long_video_ids:(job.long_video_id?[job.long_video_id]:[])):(job.short_video_ids||[]);
    const times=job.content_type==="long"?(job.long_scheduled_publish_at?.length?job.long_scheduled_publish_at:[job.scheduled_publish_at]):(job.short_scheduled_publish_at||[]);
    try{
     const response=await yt.videos.list({part:["snippet","status","processingDetails"],id:ids});
     const videos=response.data.items||[];
     for(let i=0;i<ids.length;i++){
      const video=videos.find(item=>item.id===ids[i]);if(!video)throw new Error("YouTube video kaydı bulunamadı: "+ids[i]);
      if(video.snippet?.channelId!==connection.channel_id)throw new Error("Video bağlı YouTube kanalına ait değil: "+ids[i]);
      const expectedAt=Date.parse(times[i]),actualAt=Date.parse(video.status?.publishAt||"");
      if(expectedAt>now.getTime()){
       pendingVideos++;
       if(video.status?.privacyStatus==="private"&&(!Number.isFinite(actualAt)||Math.abs(actualAt-expectedAt)>60000)){
        const repairResponse=await yt.videos.update({part:["status"],requestBody:{id:ids[i],status:{privacyStatus:"private",publishAt:new Date(expectedAt).toISOString()}}});
        const repairedAt=Date.parse(repairResponse.data.status?.publishAt||"");
        if(repairResponse.data.status?.privacyStatus!=="private"||!Number.isFinite(repairedAt)||Math.abs(repairedAt-expectedAt)>60000)throw new Error("YouTube yayın saati otomatik onarılamadı: "+ids[i]);
        repaired++;console.log("YouTube publishAt zamanlaması onarıldı:",ids[i],new Date(expectedAt).toISOString());
       }
       continue;
      }
      if(video.status?.privacyStatus!=="public"){
       if(["rejected","failed","deleted"].includes(video.status?.uploadStatus)||["failed","terminated"].includes(video.processingDetails?.processingStatus)||video.status?.rejectionReason)throw new Error("YouTube videoyu yayın için reddetti: "+ids[i]);
       if(video.status?.uploadStatus!=="processed"&&video.processingDetails?.processingStatus!=="succeeded")throw new Error("Video YouTube tarafında hâlâ işleniyor; özel durumda bırakıldı ve sonraki 15 dakikalık kontrolde yeniden denenecek: "+ids[i]);
       const update=await yt.videos.update({part:["status"],requestBody:{id:ids[i],status:{privacyStatus:"public"}}});
       if(update.data.status?.privacyStatus!=="public")throw new Error("Yayın durumu doğrulanamadı: "+ids[i]);
       releasedVideos++;
      }else{
       alreadyPublicVideos++;
      }
     }
     const verify=await yt.videos.list({part:["snippet","status"],id:ids});
     const allPublic=ids.length>0&&ids.every((id,index)=>{const video=(verify.data.items||[]).find(item=>item.id===id);return video?.snippet?.channelId===connection.channel_id&&video.status?.privacyStatus==="public"&&Date.parse(times[index]||"")<=now.getTime();});
     if(allPublic){
      const {error:updateError}=await db.from("agent_automation_jobs").update({status:"published",published_at:nowIso,error_message:null,updated_at:nowIso}).eq("id",job.id).eq("status","scheduled");
      if(updateError)throw updateError;published++;
     }
    }catch(error){
     const message=String(error?.message||error).slice(0,500);warnings.push({jobId:job.id,error:message});
     await db.from("agent_automation_jobs").update({error_message:("Yayın telafi kontrolü: "+message).slice(0,1000),updated_at:nowIso}).eq("id",job.id).eq("status","scheduled");
    }
   }
   return json(res,200,{ok:true,checked:dueJobs.length,published,releasedVideos,alreadyPublicVideos,pendingVideos,repaired,warnings});
  }
  if(path==="automation/prepare"&&req.method==="POST"){
   if(!requireAutomation(req,res))return;
   if(!CRAFTORIA_PIPELINE_READY)return json(res,503,{ok:false,error:"CRAFTORIA üretim kapısı kapalı; doğrulanmış AI medya paketi bulunmadan üretim başlatılamaz."});
   const db=supabase(),{data:settings,error:se}=await db.from("agent_automation_settings").select("*").eq("id",true).single();
   if(se)throw se;if(!settings.enabled)return json(res,409,{ok:false,error:"Otomasyon panelden etkinleştirilmemiş"});if(Number(settings.long_video_minutes)!==4||Number(settings.shorts_seconds)!==60||Number(settings.shorts_per_cycle)!==4||settings.language_mode!=="en"||settings.visibility!=="public")return json(res,409,{ok:false,error:"CRAFTORIA yayın ayarları 4 dakika / 60 saniye × 4 / English-first / otomatik herkese açık yayın formatından sapmış; güvenli üretim durduruldu."});
   const date=today();if(settings.schedule_start_date&&date<String(settings.schedule_start_date))return json(res,200,{ok:true,skipped:true,reason:"CRAFTORIA başlangıç tarihi henüz gelmedi: "+settings.schedule_start_date});
   const connection=await getConnection(db);if(!connection)return json(res,409,{ok:false,error:"Önce YouTube kanalını bağlayın"});
   const start=new Date(String(settings.schedule_start_date||date)+"T00:00:00Z"),todayUtc=new Date(date+"T00:00:00Z");
   const cycleDay=Math.max(0,Math.floor((todayUtc-start)/86400000));let contentType=cycleDay%2===0?"long":"shorts";
   const cycleIndex=Math.floor(cycleDay/2);
   const language=settings.language_mode==="alternating"?(cycleIndex%2===0?"tr":"en"):(settings.language_mode==="en"?"en":"tr");
   const {data:existing}=await db.from("agent_automation_jobs").select("*").eq("job_date",date).eq("language",language).maybeSingle();
   if(existing&&existing.status==="rendering"&&Date.now()-Date.parse(existing.updated_at||existing.created_at||0)>60*60*1000){
    const {data:staleJob,error:staleError}=await db.from("agent_automation_jobs").update({status:"failed",error_message:"Çalışan beklenenden uzun süre yanıt vermedi; aynı kayıt güvenli yeniden denemeye açıldı.",updated_at:new Date().toISOString()}).eq("id",existing.id).eq("status","rendering").select("*").maybeSingle();
    if(staleError)throw staleError;if(staleJob)Object.assign(existing,staleJob);
   }
   if(existing&&["scheduled","published"].includes(existing.status)&&existing.content_type==="long"&&existing.long_video_id){
    const connection=await getConnection(db);if(!connection)throw new Error("YouTube bağlantısı bulunamadı; eski video durumu güvenle doğrulanamadı");
    const {client}=await freshAccessToken(connection),yt=google.youtube({version:"v3",auth:client});
    const check=await yt.videos.list({part:["snippet","status","processingDetails"],id:[existing.long_video_id]});
    const previous=(check.data.items||[])[0];
    if(previous&&previous.snippet?.channelId!==connection.channel_id)throw new Error("Eski video bağlı YouTube kanalına ait değil; otomatik yeniden üretim durduruldu");
    const uploadStatus=previous?.status?.uploadStatus,processingStatus=previous?.processingDetails?.processingStatus,rejectionReason=previous?.status?.rejectionReason;
    const unusable=!previous||["rejected","failed","deleted"].includes(uploadStatus)||["failed","terminated"].includes(processingStatus)||rejectionReason==="tooLong";
    if(unusable){
     const reason=!previous?"YouTube API eski videoyu artık döndürmüyor":rejectionReason||uploadStatus||processingStatus||"video kullanılamıyor";
     const {data:reset,error:resetError}=await db.from("agent_automation_jobs").update({status:"failed",long_video_id:null,short_video_id:null,short_video_ids:[],published_at:null,approved_at:null,error_message:("Önceki video YouTube tarafından kullanılamaz durumda: "+reason+". Aynı senaryo güvenli biçimde yeniden yüklenecek.").slice(0,1000),updated_at:new Date().toISOString()}).eq("id",existing.id).in("status",["scheduled","published"]).select("*").maybeSingle();
     if(resetError)throw resetError;if(reset)Object.assign(existing,reset);
    }
   }
   if(existing&&existing.status==="failed"&&existing.script_json?.format==="craftoria-v1"&&existing.content_type===contentType){
    const resumeLongVideoIds=[...new Set([...(existing.long_video_ids||[]),...(existing.long_video_id?[existing.long_video_id]:[])].filter(Boolean))];
    const resumeShortVideoIds=[...new Set([...(existing.short_video_ids||[]),...(existing.short_video_id?[existing.short_video_id]:[])].filter(Boolean))];
    const retrySchedule=buildTurkeySchedule(date);
    const {data:retryJob,error:retryError}=await db.from("agent_automation_jobs").update({status:"rendering",error_message:null,scheduled_publish_at:contentType==="long"?(existing.scheduled_publish_at||retrySchedule.long):existing.scheduled_publish_at,updated_at:new Date().toISOString()}).eq("id",existing.id).eq("status","failed").select("*").single();
    if(retryError)throw retryError;
    const {accessToken}=await freshAccessToken(connection);
    console.log("Önceki iş güvenli biçimde devam ettiriliyor; mevcut YouTube video kimlikleri korunuyor:",resumeLongVideoIds.length,resumeShortVideoIds.length);
    return json(res,200,{ok:true,job:retryJob,script:retryJob.script_json,accessToken,contentType,sourceLongVideoId:retryJob.source_long_video_id,resumeLongVideoIds,resumeShortVideoIds,visibility:"public",targetDurationSeconds:contentType==="long"?Number(settings.long_video_minutes||7)*60:Number(settings.shorts_seconds||45)});
   }
   if(existing&&existing.status==="failed")return json(res,409,{ok:false,error:"Önceki iş güvenli biçimde devam ettirilemiyor; yinelenen yüklemeyi önlemek için durduruldu.",jobId:existing.id});
   if(existing&&["prepared","rendering"].includes(existing.status))return json(res,409,{ok:false,error:"Bu tarihin üretimi zaten başlatılmış ancak tamamlanmamış. Yinelenen yüklemeyi önlemek için otomatik tekrar durduruldu; önce YouTube ve iş kaydı kontrol edilmeli.",jobId:existing.id,status:existing.status});
   if(existing&&["uploaded","awaiting_approval","publishing","scheduled","published","rejected"].includes(existing.status))return json(res,200,{ok:true,alreadyDone:true,jobId:existing.id,status:existing.status,contentType:existing.content_type});
   const {client,accessToken}=await freshAccessToken(connection);const yt=google.youtube({version:"v3",auth:client});
   const {data:seoData,error:seoError}=await db.from("agent_channel_seo").select("keywords,content_pillars").eq("id",true).maybeSingle();if(seoError)throw seoError;const contentSettings={...settings,seo_keywords:seoData?.keywords||[],content_pillars:seoData?.content_pillars||[]};
   let trends=[];const english=language==="en",pillars=contentSettings.content_pillars||[],pillar=pillars.length?pillars[cycleIndex%pillars.length]:(english?"Woodworking projects and handmade builds":"Ahşap işçiliği ve el yapımı projeler"),isCraftoria=pillars.some(value=>/woodworking|metalworking|restoration|upcycling|workshop|craft/i.test(String(value)));if(!isCraftoria)return json(res,503,{ok:false,error:"CRAFTORIA içerik sütunları bulunamadı; eski belgesel motoruna geri dönüş güvenlik nedeniyle kapatıldı."});const craftTopics={"Woodworking projects and handmade builds":"Power carving a wooden pole with a circular hand saw in a traditional woodworking process","Metalworking, forging and fabrication":"A traditional blacksmith working with iron at a forge, using a hammer, anvil and bellows with natural workshop sounds","Restoration, repair and satisfying transformations":"A detailed restoration of one rusty vintage hand tool","Creative DIY, upcycling and mixed-material crafts":"A practical upcycling project combining reclaimed wood and metal","Silent workshop ASMR with natural tool and material sounds":"A complete silent workshop build with natural tool sounds"};const legacyTopics={"Bilim ve uzay":language==="en"?"How black holes reshape our understanding of time":"Kara delikler zaman anlayışımızı nasıl değiştiriyor?","Science and space":"How black holes reshape our understanding of time","Yapay zekâ ve teknoloji":language==="en"?"How artificial intelligence learns and where it fails":"Yapay zekâ nasıl öğreniyor ve nerede yanılıyor?","Tarih ve gizem":language==="en"?"How lost ancient cities are rediscovered":"Kayıp antik şehirler nasıl yeniden keşfediliyor?","Psikoloji ve şaşırtıcı bilgiler":language==="en"?"Why human memory changes every time we recall it":"İnsan hafızası her hatırlayışta neden değişiyor?"};const query=english?({"Woodworking projects and handmade builds":"wood carving wooden pole circular hand saw workshop process","Metalworking, forging and fabrication":"blacksmith forging steel workshop project","Restoration, repair and satisfying transformations":"rusty hand tool restoration workshop","Creative DIY, upcycling and mixed-material crafts":"reclaimed wood metal upcycling workshop","Silent workshop ASMR with natural tool and material sounds":"silent woodworking workshop natural tool sounds"}[pillar]||pillar):pillar;contentSettings.active_pillar=pillar;try{const sr=await withTimeout(yt.search.list({part:["snippet"],q:query,type:["video"],order:"viewCount",publishedAfter:new Date(Date.now()-30*86400000).toISOString(),maxResults:10,regionCode:english?"US":"TR",relevanceLanguage:english?"en":"tr"}),6000,"YouTube trend araması");trends=(sr.data.items||[]).map(x=>({title:x.snippet?.title,channel:x.snippet?.channelTitle,language:english?"en":"tr",pillar}));}catch(e){trends=[{note:"YouTube trend araması kullanılamadı",reason:e.message.slice(0,120),pillar}];}
   let script,sourceLongVideoId=null,topic;
   if(contentType==="long"){
    const {data:recentTopics}=await db.from("agent_automation_jobs").select("topic").eq("language",language).gte("job_date",new Date(Date.now()-30*86400000).toISOString().slice(0,10)).limit(30);const recentSet=new Set((recentTopics||[]).map(x=>String(x.topic||"").trim().toLocaleLowerCase(language==="tr"?"tr":"en")));const freshTrend=trends.find(x=>x.title&&!recentSet.has(String(x.title).trim().toLocaleLowerCase(language==="tr"?"tr":"en")));const evergreenTopics={"Bilim ve uzay":language==="en"?"How black holes reshape our understanding of time":"Kara delikler zaman anlayışımızı nasıl değiştiriyor?","Science and space":"How black holes reshape our understanding of time","Yapay zekâ ve teknoloji":language==="en"?"How artificial intelligence learns and where it fails":"Yapay zekâ nasıl öğreniyor ve nerede yanılıyor?","Tarih ve gizem":language==="en"?"How lost ancient cities are rediscovered":"Kayıp antik şehirler nasıl yeniden keşfediliyor?","Psikoloji ve şaşırtıcı bilgiler":language==="en"?"Why human memory changes every time we recall it":"İnsan hafızası her hatırlayışta neden değişiyor?"};topic=isCraftoria?(freshTrend?.title||craftTopics[pillar]||"A coherent workshop craft project with natural tool sounds"):(freshTrend?.title||legacyTopics[pillar]||(language==="en"?"A clear explainer about "+pillar:pillar+" hakkında kaynaklara dayalı açıklayıcı bir dosya"));
    let channelAnalytics=[];try{const analytics=google.youtubeAnalytics({version:"v2",auth:client});const end=new Date(Date.now()-3*86400000);const start=new Date(end);start.setUTCDate(start.getUTCDate()-13);const report=await withTimeout(analytics.reports.query({ids:"channel==MINE",startDate:start.toISOString().slice(0,10),endDate:end.toISOString().slice(0,10),metrics:"views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost"}),6000,"YouTube analitik sorgusu");channelAnalytics=[{headers:report.data.columnHeaders||[],rows:report.data.rows||[]}];}catch(e){channelAnalytics=[{note:"Hafif kanal analitiği bu üretimde alınamadı",reason:String(e.message||e).slice(0,120)}];}
    script=isCraftoria?await generateCraftoriaBrief(topic,language,contentSettings,trends,channelAnalytics):await generateScript(topic,language,contentSettings,trends,channelAnalytics,true);
   }else{
    const {data:sourceRows,error:sourceError}=await db.from("agent_automation_jobs").select("*").eq("content_type","long").eq("language",language).not("long_video_id","is",null).in("status",["awaiting_approval","scheduled","published"]).order("job_date",{ascending:false}).limit(12);const source=(sourceRows||[]).find(row=>row.script_json?.format==="craftoria-v1"&&Array.isArray(row.script_json?.short_videos)&&row.script_json.short_videos.length===4)||null;
    if(sourceError)throw sourceError;
    if(!source){
     console.warn("Önceki uzun video bulunamadı; günlük içerik döngüsü kilitlenmesin diye bugün uzun video üretimine geçiliyor.");
     contentType="long";
     const {data:recentTopics}=await db.from("agent_automation_jobs").select("topic").eq("language",language).gte("job_date",new Date(Date.now()-30*86400000).toISOString().slice(0,10)).limit(30);
     const recentSet=new Set((recentTopics||[]).map(x=>String(x.topic||"").trim().toLocaleLowerCase(language==="tr"?"tr":"en")));
     const freshTrend=trends.find(x=>x.title&&!recentSet.has(String(x.title).trim().toLocaleLowerCase(language==="tr"?"tr":"en")));
     const evergreenTopics={"Bilim ve uzay":language==="en"?"How black holes reshape our understanding of time":"Kara delikler zaman anlayışımızı nasıl değiştiriyor?","Science and space":"How black holes reshape our understanding of time","Yapay zekâ ve teknoloji":language==="en"?"How artificial intelligence learns and where it fails":"Yapay zekâ nasıl öğreniyor ve nerede yanılıyor?","Tarih ve gizem":language==="en"?"How lost ancient cities are rediscovered":"Kayıp antik şehirler nasıl yeniden keşfediliyor?","Psikoloji ve şaşırtıcı bilgiler":language==="en"?"Why human memory changes every time we recall it":"İnsan hafızası her hatırlayışta neden değişiyor?"};
     topic=isCraftoria?(freshTrend?.title||craftTopics[pillar]||"A coherent workshop craft project with natural tool sounds"):(freshTrend?.title||legacyTopics[pillar]||(language==="en"?"A clear explainer about "+pillar:pillar+" hakkında kaynaklara dayalı açıklayıcı bir dosya"));
     let channelAnalytics=[];try{const analytics=google.youtubeAnalytics({version:"v2",auth:client});const end=new Date(Date.now()-3*86400000);const start=new Date(end);start.setUTCDate(start.getUTCDate()-13);const report=await analytics.reports.query({ids:"channel==MINE",startDate:start.toISOString().slice(0,10),endDate:end.toISOString().slice(0,10),metrics:"views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost"});channelAnalytics=[{headers:report.data.columnHeaders||[],rows:report.data.rows||[]}];}catch(e){channelAnalytics=[{note:"Hafif kanal analitiği bu üretimde alınamadı",reason:String(e.message||e).slice(0,120)}];}
     script=isCraftoria?await generateCraftoriaBrief(topic,language,contentSettings,trends,channelAnalytics):await generateScript(topic,language,contentSettings,trends,channelAnalytics);
    }else{
     sourceLongVideoId=source.long_video_id;topic=source.topic;
     script=source.script_json;if(script.format!=="craftoria-v1"||!Array.isArray(script.short_videos)||script.short_videos.length!==4)throw new Error("CRAFTORIA ana video kaydında dört Shorts paketi bulunamadı");
    }
   }
   if(contentType==="long"&&isCraftoria){
    const since=new Date(Date.now()-30*86400000).toISOString().slice(0,10);
    const {data:recentSourceRows,error:recentSourceError}=await db.from("agent_automation_jobs").select("script_json").eq("content_type","long").gte("job_date",since).limit(40);
    if(recentSourceError)throw recentSourceError;
    script.recent_footage_urls=[...new Set((recentSourceRows||[]).map(row=>String(row.script_json?.footage_source_url||"").trim()).filter(Boolean))];
   }
   const publishSchedule=buildTurkeySchedule(date);const job={job_date:date,language,topic:script.topic||topic,content_type:contentType,source_long_video_id:sourceLongVideoId,cycle_day:cycleDay,status:"rendering",script_json:script,scheduled_publish_at:contentType==="long"?publishSchedule.long:null,short_scheduled_publish_at:contentType==="shorts"?publishSchedule.shorts:[],updated_at:new Date().toISOString()};
   const {data:saved,error:je}=await db.from("agent_automation_jobs").insert(job).select("id,job_date,language,topic,status,content_type,source_long_video_id,cycle_day").single();
   if(je?.code==="23505")return json(res,409,{ok:false,error:"Bu tarih için başka bir çalışan üretimi başlattı. Yinelenen video engellendi."});if(je)throw je;return json(res,200,{ok:true,job:saved,script,accessToken,contentType,sourceLongVideoId,visibility:"public",targetDurationSeconds:contentType==="long"?Number(settings.long_video_minutes||7)*60:Number(settings.shorts_seconds||45)});
  }
  if(path==="automation/jobs"&&req.method==="GET"){if(!requireSession(req,res))return;const db=supabase(),{data,error}=await db.from("agent_automation_jobs").select("id,job_date,language,topic,status,content_type,long_video_id,long_video_ids,long_scheduled_publish_at,short_video_id,short_video_ids,source_long_video_id,error_message,script_json,created_at,updated_at,approved_at,published_at,rejection_reason,scheduled_publish_at,short_scheduled_publish_at").order("created_at",{ascending:false}).limit(30);if(error)throw error;const jobs=data||[],scheduled=jobs.filter(x=>x.status==="scheduled");if(scheduled.length){try{const connection=await getConnection(db);if(connection){const {client}=await freshAccessToken(connection),yt=google.youtube({version:"v3",auth:client}),allIds=[...new Set(scheduled.flatMap(job=>job.content_type==="long"?(job.long_video_ids?.length?job.long_video_ids:(job.long_video_id?[job.long_video_id]:[])):(job.short_video_ids||[])))],videoMap=new Map();for(let i=0;i<allIds.length;i+=50){const check=await yt.videos.list({part:["snippet","status"],id:allIds.slice(i,i+50)});for(const video of check.data.items||[])videoMap.set(video.id,video);}for(const job of scheduled){const ids=job.content_type==="long"?(job.long_video_ids?.length?job.long_video_ids:(job.long_video_id?[job.long_video_id]:[])):(job.short_video_ids||[]),videos=ids.map(id=>videoMap.get(id));if(ids.length&&videos.every(v=>v?.status?.privacyStatus==="public")){const publishedAt=videos.map(v=>v.snippet?.publishedAt).filter(Boolean).sort().at(-1)||new Date().toISOString();const {data:updated,error:updateError}=await db.from("agent_automation_jobs").update({status:"published",published_at:publishedAt,updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","scheduled").select("status,published_at").single();if(!updateError&&updated)Object.assign(job,updated);}}}}catch(e){console.warn("Scheduled publication reconciliation:",e.message);}}return json(res,200,{jobs});}
  if(path==="automation/publish"&&req.method==="POST"){
   if(!requireSession(req,res))return;const b=await getBody(req);if(b.confirm!==true)return json(res,400,{ok:false,error:"Planlı yayın için açık onay gerekli"});if(!b.jobId)return json(res,400,{ok:false,error:"jobId gerekli"});
   const db=supabase(),{data:job,error:je}=await db.from("agent_automation_jobs").select("*").eq("id",b.jobId).single();if(je)throw je;
   if(job.status!=="awaiting_approval")return json(res,409,{ok:false,error:"Bu kayıt onay beklemiyor veya daha önce işlendi"});
   const ids=job.content_type==="long"?(job.long_video_ids?.length?job.long_video_ids:(job.long_video_id?[job.long_video_id]:[])):(job.short_video_ids||[]);
   if(!ids.length)return json(res,409,{ok:false,error:"Planlanacak video kimliği bulunamadı"});
   let publishTimes=job.content_type==="long"?(job.long_scheduled_publish_at?.length?job.long_scheduled_publish_at:[job.scheduled_publish_at]):job.short_scheduled_publish_at;
   if(!Array.isArray(publishTimes)||publishTimes.length!==ids.length)return json(res,409,{ok:false,error:"Yayın takvimi eksik. Güvenlik nedeniyle yayın planlanmadı."});
   if(publishTimes.some(x=>!x||!Number.isFinite(Date.parse(x))||Date.parse(x)<=Date.now()+60000)){const refreshed=buildTurkeySchedule(job.job_date);const patch=job.content_type==="long"?{scheduled_publish_at:refreshed.long,long_scheduled_publish_at:ids.map((_,i)=>new Date(Date.parse(refreshed.long)+i*86400000).toISOString())}:{short_scheduled_publish_at:refreshed.shorts};const {error:scheduleError}=await db.from("agent_automation_jobs").update({...patch,updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","awaiting_approval");if(scheduleError)throw scheduleError;return json(res,409,{ok:false,error:"Önceki yayın saati geçti. Türkiye saatine göre yeni bir takvim oluşturdum. Paneli yenileyip yeni saatleri inceleyerek tekrar onayla."});}
   if(job.content_type==="shorts"){
    const {data:source,error:sourceError}=await db.from("agent_automation_jobs").select("id,status,scheduled_publish_at").eq("content_type","long").eq("long_video_id",job.source_long_video_id).in("status",["awaiting_approval","published","scheduled"]).maybeSingle();
    if(sourceError)throw sourceError;if(!source)return json(res,409,{ok:false,error:"Önce ilişkili uzun videoyu panelden onaylayıp yayın planına almalısın"});
    if(source.status==="scheduled"&&Date.parse(source.scheduled_publish_at)>=Date.parse(publishTimes[0]))return json(res,409,{ok:false,error:"Shorts yayın saati ana videonun yayın saatinden sonra olmalı"});
   }
   const connection=await getConnection(db);if(!connection)return json(res,409,{ok:false,error:"YouTube bağlantısı bulunamadı"});
   const {data:locked,error:le}=await db.from("agent_automation_jobs").update({status:"publishing",updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","awaiting_approval").select("id").maybeSingle();if(le)throw le;if(!locked)return json(res,409,{ok:false,error:"Planlama işlemi başka bir istek tarafından başlatılmış"});
   const changed=[];try{
    const {client}=await freshAccessToken(connection),yt=google.youtube({version:"v3",auth:client});
    const check=await yt.videos.list({part:["snippet","status"],id:ids});const found=check.data.items||[];
    if(found.length!==ids.length)throw new Error("YouTube üzerinde videoların tamamı doğrulanamadı");
    for(const id of ids){const v=found.find(x=>x.id===id);if(!v||v.snippet?.channelId!==connection.channel_id)throw new Error("Video bağlı kanala ait değil");if(v.status?.privacyStatus!=="unlisted")throw new Error("Video liste dışı değil; güvenlik nedeniyle yayın planlaması durduruldu");}
    for(let i=0;i<ids.length;i++){await yt.videos.update({part:["status"],requestBody:{id:ids[i],status:{privacyStatus:"private",publishAt:publishTimes[i]}}});changed.push(ids[i]);}
    const now=new Date().toISOString(),{data:scheduled,error:se}=await db.from("agent_automation_jobs").update({status:"scheduled",approved_at:now,published_at:null,error_message:null,updated_at:now}).eq("id",job.id).eq("status","publishing").select("id,status,scheduled_publish_at,short_scheduled_publish_at").single();if(se)throw se;
    return json(res,200,{ok:true,job:scheduled,videoIds:ids,scheduledAt:publishTimes,timeZone:"Europe/Istanbul"});
   }catch(e){const rollbackErrors=[];for(const id of changed){try{const {client}=await freshAccessToken(connection);await google.youtube({version:"v3",auth:client}).videos.update({part:["status"],requestBody:{id,status:{privacyStatus:"unlisted"}}});}catch(re){rollbackErrors.push(re.message);}}
    const message=String(e.message||"Planlı yayın işlemi başarısız");await db.from("agent_automation_jobs").update({status:"awaiting_approval",error_message:(message+(rollbackErrors.length?"; geri alma uyarısı: "+rollbackErrors.join("; "):"")).slice(0,1000),updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","publishing");return json(res,502,{ok:false,error:message,rollbackWarnings:rollbackErrors});
   }
  }
  if(path==="automation/reject"&&req.method==="POST"){if(!requireSession(req,res))return;const b=await getBody(req);if(!b.jobId)return json(res,400,{ok:false,error:"jobId gerekli"});const reason=String(b.reason||"Kullanıcı tarafından reddedildi").slice(0,500);const {data,error}=await supabase().from("agent_automation_jobs").update({status:"rejected",rejection_reason:reason,updated_at:new Date().toISOString()}).eq("id",b.jobId).eq("status","awaiting_approval").select("id,status,rejection_reason").maybeSingle();if(error)throw error;if(!data)return json(res,409,{ok:false,error:"Bu kayıt artık onay beklemiyor"});return json(res,200,{ok:true,job:data});}
  if(path==="automation/attach-craftoria-package"&&req.method==="POST"){
   if(!requireAutomation(req,res))return;
   const b=await getBody(req),packageRunId=String(b.packageRunId||""),script=b.scriptJson;
   if(!b.jobId||!/^\d+$/.test(packageRunId)||!script||script.format!=="craftoria-v1"||script.package_run_id!==packageRunId||!Array.isArray(script.ai_scene_prompts)||script.ai_scene_prompts.length!==48||!Array.isArray(script.short_segments)||script.short_segments.length!==4||!Array.isArray(script.short_videos)||script.short_videos.length!==4)return json(res,400,{ok:false,error:"Doğrulanmış CRAFTORIA paket kimliği ve tam metadata paketi gerekli"});
   const db=supabase(),{data:job,error:jobError}=await db.from("agent_automation_jobs").select("id,status,content_type,script_json,long_video_id,long_video_ids").eq("id",b.jobId).single();
   if(jobError)throw jobError;
   if(job.status!=="rendering"||job.content_type!=="long")return json(res,409,{ok:false,error:"CRAFTORIA paket kimliği yalnızca üretimdeki ana video işine bağlanabilir"});
   const existingPackageId=String(job.script_json?.package_run_id||"");
   if(existingPackageId&&existingPackageId!==packageRunId)return json(res,409,{ok:false,error:"İş daha önce başka bir CRAFTORIA paketine bağlanmış; yeniden eşleştirme güvenlik nedeniyle reddedildi"});
   const {data:priorUses,error:priorError}=await db.from("agent_automation_jobs").select("id,status,long_video_id,long_video_ids").filter("script_json->>package_run_id","eq",packageRunId).neq("id",job.id).limit(20);
   if(priorError)throw priorError;
   const consumed=Array.isArray(priorUses)?priorUses.find(item=>["rendering","scheduled","published"].includes(item.status)||Boolean(item.long_video_id)||(Array.isArray(item.long_video_ids)&&item.long_video_ids.length>0)):null;
   if(consumed)return json(res,409,{ok:false,error:"Bu CRAFTORIA üretim paketi başka bir ana video işinde kullanılmış. Yinelenen içerik yüklenmesini önlemek için yeni bir AI üretim paketi oluştur."});
   const {data:saved,error:updateError}=await db.from("agent_automation_jobs").update({topic:String(script.topic||script.title||"CRAFTORIA workshop project").slice(0,240),script_json:script,updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","rendering").select("id,status,script_json").maybeSingle();
   if(updateError)throw updateError;if(!saved)return json(res,409,{ok:false,error:"CRAFTORIA işi paket bağlanırken başka bir işlem tarafından değiştirildi"});
   return json(res,200,{ok:true,jobId:job.id,packageRunId,attached:true});
  }
  if(path==="automation/checkpoint"&&req.method==="POST"){
   if(!requireAutomation(req,res))return;
   const b=await getBody(req);if(!b.jobId||!b.videoId)return json(res,400,{ok:false,error:"jobId ve videoId gerekli"});
   const db=supabase(),{data:job,error:jobError}=await db.from("agent_automation_jobs").select("id,content_type,status,long_video_id,long_video_ids,short_video_id,short_video_ids").eq("id",b.jobId).single();
   if(jobError)throw jobError;
   if(job.status==="scheduled"||job.status==="published")return json(res,200,{ok:true,alreadyScheduled:true});
   if(job.status!=="rendering")return json(res,409,{ok:false,error:"Video kontrol noktası yalnızca üretimdeki işlere eklenebilir"});
   const isLong=job.content_type==="long";
   const existingIds=isLong?[...(job.long_video_ids||[]),...(job.long_video_id?[job.long_video_id]:[])]:[...(job.short_video_ids||[]),...(job.short_video_id?[job.short_video_id]:[])];
   const ids=[...new Set([...existingIds,String(b.videoId).slice(0,80)])];
   if(ids.length>(isLong?1:4))return json(res,409,{ok:false,error:"İş için izin verilen video kimliği sınırı aşıldı"});
   const patch=isLong?{long_video_id:ids[0],long_video_ids:ids}:{short_video_id:ids[0],short_video_ids:ids};
   const {data:saved,error:updateError}=await db.from("agent_automation_jobs").update({...patch,updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","rendering").select("id,status,long_video_id,long_video_ids,short_video_id,short_video_ids").maybeSingle();
   if(updateError)throw updateError;if(!saved)return json(res,409,{ok:false,error:"İş başka bir işlem tarafından değiştirildi"});
   return json(res,200,{ok:true,job:saved,checkpointedVideoId:b.videoId});
  }
  if(path==="automation/complete"&&req.method==="POST"){
   if(!requireAutomation(req,res))return;
   const b=await getBody(req);if(!b.jobId)return json(res,400,{ok:false,error:"jobId gerekli"});
   const db=supabase(),{data:job,error:jobError}=await db.from("agent_automation_jobs").select("*").eq("id",b.jobId).single();if(jobError)throw jobError;
   if(["scheduled","published"].includes(job.status))return json(res,200,{ok:true,alreadyScheduled:true,job:{id:job.id,status:job.status},videoIds:job.content_type==="long"?(job.long_video_ids||[job.long_video_id].filter(Boolean)):(job.short_video_ids||[])});
   if(b.error){const patch={status:"failed",error_message:String(b.error).slice(0,1000),updated_at:new Date().toISOString()};if(job.content_type==="long"&&(b.longVideoId||(Array.isArray(b.longVideoIds)&&b.longVideoIds.length))){const longIds=Array.isArray(b.longVideoIds)?b.longVideoIds:[b.longVideoId];patch.long_video_id=String(longIds[0]||"").slice(0,80);patch.long_video_ids=longIds.map(x=>String(x).slice(0,80));}if(job.content_type==="shorts"&&Array.isArray(b.shortVideoIds)&&b.shortVideoIds.length){patch.short_video_id=String(b.shortVideoIds[0]).slice(0,80);patch.short_video_ids=b.shortVideoIds.map(x=>String(x).slice(0,80));}const {data,error}=await db.from("agent_automation_jobs").update(patch).eq("id",job.id).select("id,status,long_video_id,short_video_ids").single();if(error)throw error;return json(res,200,{ok:true,job:data,orphanUploadReviewRequired:Boolean(b.longVideoId||b.longVideoIds?.length||(b.shortVideoIds||[]).length)});}
   const ids=job.content_type==="long"?(Array.isArray(b.longVideoIds)?b.longVideoIds:(b.longVideoId?[b.longVideoId]:[])):(Array.isArray(b.shortVideoIds)?b.shortVideoIds:[]);
   if(!ids.length)return json(res,400,{ok:false,error:"Yüklenen video kimliği bulunamadı"});
   if(new Set(ids).size!==ids.length)return json(res,400,{ok:false,error:"Yinelenen video kimliği bulundu"});
   if(job.status==="awaiting_approval")return json(res,200,{ok:true,alreadyUploaded:true,job:{id:job.id,status:job.status}});
   if(!["rendering","uploaded"].includes(job.status))return json(res,409,{ok:false,error:"İş onay bekleyen yükleme durumunda değil"});
   const times=job.content_type==="long"?(job.long_scheduled_publish_at?.length?job.long_scheduled_publish_at:[job.scheduled_publish_at]):job.short_scheduled_publish_at;
   let publishTimes=Array.isArray(times)?times.slice():[];
   const minimumLeadMs=20*60*1000;
   if(publishTimes.length!==ids.length||publishTimes.some(x=>!x||!Number.isFinite(Date.parse(x))||Date.parse(x)<=Date.now()+minimumLeadMs)){
    const refreshed=buildTurkeySchedule(today(),new Date(Date.now()+minimumLeadMs));
    publishTimes=job.content_type==="long"?ids.map((_,i)=>new Date(Date.parse(refreshed.long)+i*86400000).toISOString()):refreshed.shorts;
   }
   if(job.content_type==="shorts"){
    const {data:source,error:sourceError}=await db.from("agent_automation_jobs").select("id,status,scheduled_publish_at").eq("content_type","long").eq("long_video_id",job.source_long_video_id).in("status",["published","scheduled"]).maybeSingle();
    if(sourceError)throw sourceError;if(!source)return json(res,409,{ok:false,error:"Shorts için ilişkili uzun video kaydı doğrulanamadı"});
    if(source.status==="scheduled"&&!Number.isFinite(Date.parse(source.scheduled_publish_at)))return json(res,409,{ok:false,error:"İlişkili uzun videonun yayın zamanı doğrulanamadı"});
    if(source.status==="scheduled"&&Date.parse(source.scheduled_publish_at)+minimumLeadMs>=Date.parse(publishTimes[0])){
     const notBefore=new Date(Math.max(Date.now()+minimumLeadMs,Date.parse(source.scheduled_publish_at)+minimumLeadMs));
     publishTimes=buildTurkeySchedule(today(),notBefore).shorts;
    }
    if(publishTimes.some(x=>Date.parse(x)<=Date.now()+minimumLeadMs)||source.status==="scheduled"&&Date.parse(source.scheduled_publish_at)+minimumLeadMs>=Date.parse(publishTimes[0]))return json(res,409,{ok:false,error:"Shorts yayın saatleri YouTube'un minimum planlama aralığına veya ana videonun yayın saatine uymuyor"});
   }
   const connection=await getConnection(db);if(!connection)return json(res,409,{ok:false,error:"YouTube bağlantısı bulunamadı"});
   const {data:locked,error:lockError}=await db.from("agent_automation_jobs").update({status:"publishing",updated_at:new Date().toISOString()}).eq("id",job.id).in("status",["rendering","uploaded"]).select("id").maybeSingle();
   if(lockError)throw lockError;if(!locked)return json(res,409,{ok:false,error:"Yükleme doğrulaması başka bir istek tarafından başlatılmış"});
   const scheduledIds=[];
   try{
    const {client}=await freshAccessToken(connection),yt=google.youtube({version:"v3",auth:client});
    const check=await yt.videos.list({part:["snippet","status","processingDetails"],id:ids}),found=check.data.items||[];
    if(found.length!==ids.length)throw new Error("Yüklenen videolar YouTube üzerinde doğrulanamadı");
    for(const id of ids){
     const video=found.find(x=>x.id===id);
     if(!video||video.snippet?.channelId!==connection.channel_id)throw new Error("Video bağlı kanala ait değil");
     if(video.status?.privacyStatus!=="private")throw new Error("Video güvenli özel durumda değil; otomatik yayın planlaması durduruldu");
     if(["rejected","failed","deleted"].includes(video.status?.uploadStatus)||["failed","terminated"].includes(video.processingDetails?.processingStatus)||video.status?.rejectionReason)throw new Error("YouTube videoyu işleme sırasında reddetti: "+(video.status?.rejectionReason||video.status?.uploadStatus||video.processingDetails?.processingStatus));
     if(video.status?.uploadStatus!=="processed"&&video.processingDetails?.processingStatus!=="succeeded")throw new Error("YouTube video işleme henüz tamamlanmadı; onaya sunulmadı");
    }
    for(let i=0;i<ids.length;i++){
     const result=await yt.videos.update({part:["status"],requestBody:{id:ids[i],status:{privacyStatus:"private",publishAt:publishTimes[i]}}});
     scheduledIds.push(ids[i]);
     if(result.data.status?.privacyStatus!=="private"||!result.data.status?.publishAt)throw new Error("YouTube otomatik yayın zamanı doğrulanamadı: "+ids[i]);
    }
    const now=new Date().toISOString();
    const patch={status:"scheduled",...(job.content_type==="long"&&b.scriptJson?.format==="craftoria-v1"?{script_json:b.scriptJson}:{}),long_video_id:job.content_type==="long"?ids[0]:job.long_video_id,long_video_ids:job.content_type==="long"?ids:(job.long_video_ids||[]),long_scheduled_publish_at:job.content_type==="long"?publishTimes:(job.long_scheduled_publish_at||[]),short_video_id:job.content_type==="shorts"?ids[0]:job.short_video_id,short_video_ids:job.content_type==="shorts"?ids:(job.short_video_ids||[]),scheduled_publish_at:job.content_type==="long"?publishTimes[0]:job.scheduled_publish_at,short_scheduled_publish_at:job.content_type==="shorts"?publishTimes:(job.short_scheduled_publish_at||[]),approved_at:now,published_at:null,error_message:null,updated_at:now};
    const {data:pending,error:saveError}=await db.from("agent_automation_jobs").update(patch).eq("id",job.id).eq("status","publishing").select("id,status,scheduled_publish_at,long_scheduled_publish_at,short_scheduled_publish_at,long_video_id,long_video_ids,short_video_ids").single();
    if(saveError)throw saveError;
    return json(res,200,{ok:true,job:pending,videoIds:ids,visibility:"public",approvalRequired:false,scheduledAt:publishTimes,timeZone:"Europe/Istanbul",message:"Videolar YouTube üzerinde özel olarak doğrulandı ve planlanan saatlerde otomatik herkese açık yayınlanmak üzere zamanlandı."});
   }catch(e){
    const rollbackErrors=[];
    for(const id of scheduledIds){
     try{const {client:rollbackClient}=await freshAccessToken(connection);await google.youtube({version:"v3",auth:rollbackClient}).videos.update({part:["status"],requestBody:{id,status:{privacyStatus:"private"}}});}
     catch(rollbackError){rollbackErrors.push(String(rollbackError.message||rollbackError).slice(0,160));}
    }
    const message=String(e.message||"Yükleme doğrulaması başarısız")+(rollbackErrors.length?"; geri alma uyarısı: "+rollbackErrors.join("; "):"");
    await db.from("agent_automation_jobs").update({status:"failed",error_message:message.slice(0,1000),updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","publishing");
    return json(res,502,{ok:false,error:message,rollbackWarnings:rollbackErrors});
   }
  }
  return json(res,404,{ok:false,error:"Endpoint not found"});
 }catch(e){console.error("API error",e);if(isGoogleReauthRequired(e))return json(res,409,{ok:false,code:"YOUTUBE_REAUTH_REQUIRED",error:GOOGLE_REAUTH_REQUIRED_MESSAGE});const message=String(e?.message||"İşlem başarısız");const transientGenerationError=/high demand|overloaded|temporarily unavailable|resource exhausted|rate limit|quota/i.test(message);const safeGenerationError=/Senaryo|Gemini|kelime|sahne|Video yüklenmedi/i.test(message)||transientGenerationError;const diagnosticPath=path==="automation/cancel-scheduled";return json(res,transientGenerationError?503:(safeGenerationError?422:500),{ok:false,error:(safeGenerationError||diagnosticPath)?message.slice(0,500):(process.env.NODE_ENV==="production"?"Sunucu işlemi başarısız. İşlem kimliği ve sunucu kayıtları üzerinden incelenmelidir.":message)});}
}
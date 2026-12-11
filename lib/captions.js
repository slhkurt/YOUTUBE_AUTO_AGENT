const fixes=[["Ã§","ç"],["Ã‡","Ç"],["Ä±","ı"],["Ä°","İ"],["ÄŸ","ğ"],["Äž","Ğ"],["ÅŸ","ş"],["Åž","Ş"],["Ã¼","ü"],["Ãœ","Ü"],["Ã¶","ö"],["Ã–","Ö"],["â€™","’"],["â€œ","“"],["â€","”"],["â€“","–"],["â€”","—"],["Â "," "],["ï¿½",""]];
export function cleanCaptionText(value){
 let text=String(value??"").normalize("NFC");
 const mojibake=/(?:Ã.|Ä.|Å.|â€..|Â.|ï¿½)/g;
 for(let pass=0;pass<2;pass++){
  text=text.replace(mojibake,fragment=>{
   try{const decoded=Buffer.from(fragment,"latin1").toString("utf8");return decoded.includes("\uFFFD")?fragment:decoded;}
   catch{return fragment;}
  });
 }
 for(const [bad,good] of fixes)text=text.split(bad).join(good);
 return text.replace(/[\u200B-\u200F\uFEFF\uFFFD]/g,"").replace(/[\u0000-\u001F\u007F]/g," ").replace(/[^\p{L}\p{N}\s.,!?;:'"“”‘’()–—-]/gu," ").replace(/\s+/g," ").trim().normalize("NFC");
}
export function captionChunks(value,maxWords=7){
 const words=cleanCaptionText(value).split(/\s+/).filter(Boolean),chunks=[];let current=[];
 for(const word of words){
  current.push(word);
  if(current.length>=maxWords&&/[.!?…;:]$/.test(word)){chunks.push(current.join(" "));current=[];}
  else if(current.length>=maxWords){chunks.push(current.join(" "));current=[];}
 }
 if(current.length)chunks.push(current.join(" "));
 return chunks;
}

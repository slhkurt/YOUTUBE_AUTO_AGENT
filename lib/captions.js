const fixes=[["Ã§","ç"],["Ã‡","Ç"],["Ä±","ı"],["Ä°","İ"],["ÄŸ","ğ"],["Äž","Ğ"],["ÅŸ","ş"],["Åž","Ş"],["Ã¼","ü"],["Ãœ","Ü"],["Ã¶","ö"],["Ã–","Ö"],["â€™","’"],["â€œ","“"],["â€","”"],["â€“","–"],["â€”","—"],["Â "," "],["ï¿½",""]];
export function cleanCaptionText(value){
 let text=String(value??"").normalize("NFC");
 const mojibake=/(?:Ã.|Ä.|Å.|â€..|Â.|ï¿½)/g;
 const cp1252={"€":0x80,"‚":0x82,"ƒ":0x83,"„":0x84,"…":0x85,"†":0x86,"‡":0x87,"ˆ":0x88,"‰":0x89,"Š":0x8a,"‹":0x8b,"Œ":0x8c,"Ž":0x8e,"‘":0x91,"’":0x92,"“":0x93,"”":0x94,"•":0x95,"–":0x96,"—":0x97,"˜":0x98,"™":0x99,"š":0x9a,"›":0x9b,"œ":0x9c,"ž":0x9e,"Ÿ":0x9f};
 for(let pass=0;pass<2;pass++){
  text=text.replace(mojibake,fragment=>{
   try{
    const bytes=Uint8Array.from([...fragment].map(ch=>cp1252[ch]??ch.charCodeAt(0)));
    return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
   }catch{return fragment;}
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

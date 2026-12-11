const clean=(value,max=180)=>String(value??"").replace(/[\r\n\t]+/g," ").replace(/[<>]/g,"").replace(/\s+/g," ").trim().slice(0,max);

export function normalizeKaggleResearch(items,limit=24){
 if(!Array.isArray(items))return [];
 const seen=new Set(),out=[];
 for(const item of items){
  if(!item||typeof item!=="object")continue;
  const ref=clean(item.ref,120),title=clean(item.title,180);
  if(!/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(ref)||!title)continue;
  const key=ref.toLowerCase();if(seen.has(key))continue;seen.add(key);
  const downloads=Number(item.downloads),rating=Number(item.usabilityRating);
  out.push({source:"Kaggle public dataset metadata",ref,title,query:clean(item.query,80),lastUpdated:clean(item.lastUpdated,40),downloads:Number.isFinite(downloads)&&downloads>=0?Math.floor(downloads):null,usabilityRating:Number.isFinite(rating)&&rating>=0&&rating<=1?rating:null});
  if(out.length>=limit)break;
 }
 return out;
}

import test from "node:test";
import assert from "node:assert/strict";
import { normalizeKaggleResearch } from "../lib/kaggle-research.js";

test("Kaggle metadata is normalized, bounded and deduplicated",()=>{
 const rows=normalizeKaggleResearch([
  {ref:"owner/dataset",title:"Science data",downloads:"120",usabilityRating:"0.8",query:"science"},
  {ref:"OWNER/dataset",title:"Duplicate"},
  {ref:"bad ref",title:"Invalid"},
  {ref:"owner/second",title:"History\n data",downloads:"-1",usabilityRating:"2"}
 ]);
 assert.equal(rows.length,2);
 assert.equal(rows[0].downloads,120);
 assert.equal(rows[0].usabilityRating,0.8);
 assert.equal(rows[1].title,"History data");
 assert.equal(rows[1].downloads,null);
 assert.equal(rows[1].usabilityRating,null);
});
test("Kaggle metadata accepts only dataset references and bounded arrays",()=>{
 assert.deepEqual(normalizeKaggleResearch([{ref:"https://example.com",title:"bad"}]),[]);
 assert.equal(normalizeKaggleResearch(Array.from({length:30},(_,i)=>({ref:"owner/d"+i,title:"Dataset "+i}))).length,24);
});

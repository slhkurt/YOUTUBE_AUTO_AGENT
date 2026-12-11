import test from "node:test";
import assert from "node:assert/strict";
import { cleanCaptionText, captionChunks } from "../lib/captions.js";

test("repairs common Turkish UTF-8 mojibake",()=>{
 assert.equal(cleanCaptionText("GÃ¶rev baÅŸarÄ±yla tamamlandÄ±."),"Görev başarıyla tamamlandı.");
});

test("repairs double-encoded Turkish UTF-8",()=>{
 assert.equal(cleanCaptionText("GÃƒÂ¶rev baÅŸarÄ±yla tamamlandÄ±."),"Görev başarıyla tamamlandı.");
});

test("removes invisible and replacement characters without losing Turkish letters",()=>{
 assert.equal(cleanCaptionText("İstanbul\u200b ve Türkiye \uFFFD"),"İstanbul ve Türkiye");
});

test("splits captions into readable groups",()=>{
 const chunks=captionChunks("Birinci bölüm için kısa bir açıklama. İkinci bölüm burada başlıyor.",6);
 assert.ok(chunks.length>=2);
 assert.ok(chunks.every(chunk=>chunk.split(/\s+/).length<=6));
});

import test from "node:test";
import assert from "node:assert/strict";
import { cleanCaptionText, captionChunks } from "../lib/captions.js";

test("caption normalization preserves Turkish letters and repairs common mojibake",()=>{
 assert.equal(cleanCaptionText("Ä°stanbul'da Ã§alÄ±ÅŸÄ±yoruz."),"İstanbul'da çalışıyoruz.");
});
test("caption normalization removes replacement, zero-width and unsupported symbols",()=>{
 assert.equal(cleanCaptionText("Merhaba\u200B � dünya 😀!"),"Merhaba dünya !");
});
test("caption chunks keep subtitle groups short and preserve all words",()=>{
 const input="Bu gece gökyüzünde gördüğümüz işaretler aslında çok eski bir keşfin parçası olabilir.";
 const chunks=captionChunks(input,6);
 assert.ok(chunks.every(chunk=>chunk.split(/\s+/).length<=6));
 assert.equal(chunks.join(" "),input);
});

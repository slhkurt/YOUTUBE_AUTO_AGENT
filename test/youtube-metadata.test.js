import test from "node:test";
import assert from "node:assert/strict";
import { cleanMetadataText, sanitizeYoutubeDescription, validateYoutubeMetadata } from "../lib/youtube-metadata.js";

const longDescription = "Bu belgeselde kara deliklerin çevresinde zamanın nasıl davrandığını açıklıyoruz.\n\nGenel görelilik, olay ufku ve gözlemsel kanıtları sade örneklerle ele alıyoruz. Ayrıca bu konudaki yaygın yanlış anlamaları ayırıyor, bilim insanlarının hangi ölçümleri kullandığını ve yeni gözlemlerin hangi soruları gündeme getirdiğini açıklıyoruz.\n\nSence bu keşiflerin en şaşırtıcı yanı ne?\n#karadelikler #uzaybilimi #genelgorelilik";
const validLong = {
  title: "Kara Deliklerde Zaman Neden Farklı Akıyor?",
  description: longDescription,
  tags: ["kara delikler", "genel görelilik", "olay ufku", "uzay bilimi", "zaman genişlemesi", "astrofizik", "kara delik fiziği", "evren"]
};

test("cleans HTML and normalizes metadata text", () => {
  assert.equal(cleanMetadataText("<b>Uzay</b> &amp; zaman"), "Uzay & zaman");
});

test("truncates descriptions without breaking UTF-8 byte limits", () => {
  const result = sanitizeYoutubeDescription("İ".repeat(100), 40);
  assert.ok(Buffer.byteLength(result, "utf8") <= 40);
});

test("accepts a complete, relevant long-video metadata package", () => {
  assert.deepEqual(validateYoutubeMetadata(validLong, { language: "tr" }), []);
});

test("rejects all-caps titles and missing long-video hashtags", () => {
  const issues = validateYoutubeMetadata({
    ...validLong,
    title: "KARA DELİKLERDE ZAMAN NEDEN FARKLI AKIYOR",
    description: longDescription.replace(/\n#.*$/, "")
  }, { language: "tr" });
  assert.ok(issues.some(x => x.includes("büyük harf")));
  assert.ok(issues.some(x => x.includes("tam 3")));
});

test("accepts a concise Short description without requiring long-form hashtags", () => {
  const issues = validateYoutubeMetadata({
    title: "Kara Deliklerde Zamanın Sırrı",
    description: "Kara deliklerin yakınında zaman neden farklı akar? Bu kısa videoda olay ufkunun etkisini sade bir örnekle anlatıyoruz.",
    tags: ["kara delik", "zaman", "olay ufku", "uzay", "görelilik"]
  }, { language: "tr", short: true });
  assert.deepEqual(issues, []);
});

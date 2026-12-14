import test from "node:test";
import assert from "node:assert/strict";
import { cleanMetadataText, sanitizeYoutubeDescription, validateYoutubeMetadata, fitYoutubeTitle, repairCraftoriaShortMetadata } from "../lib/youtube-metadata.js";

const longDescription = "Türkçe:\nBu videoda kara deliklerin yakınında zamanın neden farklı aktığını açıklıyoruz. Genel görelilik ve olay ufkunu sade örneklerle ele alıyoruz.\n\nBilimsel gözlemlerin ne gösterdiğini ve yaygın yanlış anlamaları inceliyoruz. Sence en şaşırtıcı bulgu hangisi?\n\nEnglish:\nDiscover why time behaves differently near black holes. We explain general relativity and the event horizon in clear terms.\n\nExplore what scientific observations reveal and which common myths are misleading. Which finding surprised you most?\n\n#karadelikler #uzaybilimi #genelgorelilik #blackholes #space #relativity";
const validLong = {
  title: "Kara Deliklerde Zaman | Time Near Black Holes",
  description: longDescription,
  tags: ["kara delikler", "genel görelilik", "olay ufku", "uzay bilimi", "black holes", "general relativity", "event horizon", "space science"]
};

test("cleans HTML and normalizes metadata text", () => {
  assert.equal(cleanMetadataText("<b>Uzay</b> &amp; zaman"), "Uzay & zaman");
});

test("truncates descriptions without breaking UTF-8 byte limits", () => {
  const result = sanitizeYoutubeDescription("İ".repeat(100), 40);
  assert.ok(Buffer.byteLength(result, "utf8") <= 40);
});

test("accepts bilingual long-video metadata with six relevant hashtags", () => {
  assert.deepEqual(validateYoutubeMetadata(validLong, { language: "tr" }), []);
});


test("accepts complete bilingual long descriptions when Gemini omits paragraph newlines", () => {
  const flattened = longDescription.replace(/\n+/g, " ");
  assert.deepEqual(validateYoutubeMetadata({ ...validLong, description: flattened }, { language: "tr" }), []);
});

test("rejects metadata missing the English section and bilingual hashtags", () => {
  const issues = validateYoutubeMetadata({
    ...validLong,
    title: "KARA DELİKLERDE ZAMAN NEDEN FARKLI AKIYOR",
    description: longDescription.replace(/English:[\s\S]*$/, "#karadelikler #uzaybilimi #genelgorelilik")
  }, { language: "tr" });
  assert.ok(issues.some(x => x.includes("|")));
  assert.ok(issues.some(x => x.includes("English")));
  assert.ok(issues.some(x => x.includes("6")));
});

test("accepts bilingual Shorts metadata", () => {
  const issues = validateYoutubeMetadata({
    title: "Zamanın Sırrı | The Secret of Time",
    description: "Türkçe:\nKara deliklerin yakınında zaman farklı akar. Bu kısa videoda olay ufkunun etkisini öğren.\n\nEnglish:\nTime behaves differently near black holes. Learn how the event horizon affects it.\n\nİlgili uzun video: https://youtube.com/watch?v=abc123\n#karadelikler #uzay #zaman #blackholes #space #time",
    tags: ["kara delik", "uzay", "zaman", "olay ufku", "black hole", "space", "time", "event horizon"]
  }, { language: "tr", short: true });
  assert.deepEqual(issues, []);
});


test("fits long bilingual titles without dropping either language", () => {
  const title = fitYoutubeTitle("Kara Deliklerin İçinde Zaman Neden Farklı Akıyor ve Bilim İnsanları Bunu Nasıl Açıklıyor | Why Time Behaves Differently Inside Black Holes and How Scientists Explain It", 100);
  assert.ok(title.length <= 100);
  assert.ok(title.includes(" | "));
  const [turkish, english] = title.split(" | ");
  assert.ok(turkish.length >= 18);
  assert.ok(english.length >= 18);
});

test("keeps already compliant bilingual titles unchanged", () => {
  const title = "Kara Deliklerde Zaman | Time Near Black Holes";
  assert.equal(fitYoutubeTitle(title, 100), title);
});


test("repairs incomplete CRAFTORIA woodworking Shorts metadata deterministically", () => {
  const repaired = repairCraftoriaShortMetadata({
    title: "Ahşap Oyma | Wood Carving",
    description: "Türkçe:\nDaire testere ile ahşap direğin oyulma aşamasını izleyin.\n\nEnglish:\nWatch a wooden pole being shaped with a circular saw.\n\nWatch the full workshop video: https://youtube.com/watch?v=abc123\n\nOpen-license footage attribution: Wikimedia Commons.",
    tags: ["wood carving", "woodworking"]
  }, {
    format: "craftoria-v1",
    topic: "Power carving a wooden pole with a circular hand saw",
    tags: ["wood carving", "woodworking", "power carving", "circular hand saw", "wooden pole", "workshop process", "ahşap oyma", "ahşap işçiliği"]
  });
  const hashtags = repaired.description.match(/#[\p{L}\p{N}_]+/gu) || [];
  assert.equal(hashtags.length, 6);
  assert.ok(repaired.description.endsWith(hashtags.join(" ")));
  assert.ok(repaired.description.indexOf("English:") < repaired.description.indexOf("Türkçe:"));
  assert.ok(repaired.tags.length >= 8 && repaired.tags.length <= 12);
  assert.deepEqual(validateYoutubeMetadata({
    title: repaired.title + " #Shorts",
    description: repaired.description,
    tags: repaired.tags
  }, { language: "en", short: true }), []);
});

test("repairs missing bilingual labels and creates topic-specific metalworking metadata", () => {
  const repaired = repairCraftoriaShortMetadata({
    title: "Çelik Dövme | Forging Steel",
    description: "A close-up of steel being shaped on an anvil.",
    tags: []
  }, { format: "craftoria-v1", topic: "blacksmith forging steel" });
  assert.match(repaired.description, /Türkçe:/);
  assert.ok(repaired.description.indexOf("English:") < repaired.description.indexOf("Türkçe:"));
  assert.match(repaired.description, /English:/);
  assert.match(repaired.description, /#Metalİşçiliği/);
  assert.match(repaired.description, /#Blacksmithing/);
  assert.equal((repaired.description.match(/#[\p{L}\p{N}_]+/gu) || []).length, 6);
  assert.deepEqual(validateYoutubeMetadata({
    title: repaired.title + " #Shorts",
    description: repaired.description,
    tags: repaired.tags
  }, { language: "en", short: true }), []);
});

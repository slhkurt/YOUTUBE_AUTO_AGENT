export function countWords(value) {
  return String(value || "").trim().split(/\s+/).filter(Boolean).length;
}

export function normalizeChannelKeywords(values, maxChars = 500, maxItems = 30) {
  const result = [];
  const seen = new Set();
  let length = 0;
  for (const value of Array.isArray(values) ? values : []) {
    const keyword = String(value || "").replace(/["\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
    const key = keyword.toLocaleLowerCase("tr");
    if (!keyword || seen.has(key)) continue;
    const next = length + (result.length ? 1 : 0) + keyword.length;
    if (next > maxChars || result.length >= maxItems) break;
    result.push(keyword);
    seen.add(key);
    length = next;
  }
  return result;
}

export function validateShortVideos(items, seconds = 45) {
  if (!Array.isArray(items) || items.length !== 4) return { valid: false, error: "Tam olarak 4 Shorts gerekli" };
  const minimumWords = Math.ceil(Number(seconds || 45) * 2.5);
  const titles = new Set();
  for (let index = 0; index < items.length; index++) {
    const item = items[index] || {};
    const title = String(item.title || "").trim();
    const key = title.toLocaleLowerCase("tr");
    if (!title || titles.has(key)) return { valid: false, error: "Shorts başlıkları boş veya tekrarlı" };
    titles.add(key);
    const scenes = Array.isArray(item.scenes) ? item.scenes : [];
    if (scenes.length < 3 || scenes.length > 5 || scenes.some(scene => !String(scene?.narration || "").trim() || !String(scene?.visual_query || "").trim())) {
      return { valid: false, error: "Shorts " + (index + 1) + " sahne yapısı geçersiz" };
    }
    const words = countWords(scenes.map(scene => scene.narration).join(" "));
    if (words < minimumWords) return { valid: false, error: "Shorts " + (index + 1) + " senaryosu kısa: " + words + " kelime / en az " + minimumWords + " kelime gerekli" };
  }
  return { valid: true, minimumWords };
}

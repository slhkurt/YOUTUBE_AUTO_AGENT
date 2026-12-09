export function cleanMetadataText(value) {
  return String(value ?? "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizeYoutubeDescription(value, maxBytes = 4500) {
  const cleaned = String(value ?? "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  let result = "";
  for (const character of cleaned) {
    if (Buffer.byteLength(result + character, "utf8") > maxBytes) break;
    result += character;
  }
  return result.trim();
}


// Reject weak or malformed metadata before a video job can be queued.
export function validateYoutubeMetadata(value, { language = "tr", short = false } = {}) {
  const issues = [];
  const title = cleanMetadataText(value?.title || value?.short_title || "");
  const description = String(value?.description || value?.short_description || "").trim();
  const tags = Array.isArray(value?.tags) ? value.tags : [];
  if (title.length < 18) issues.push("başlık çok kısa veya konu belirtmiyor");
  if (title.length > 95) issues.push("başlık 95 karakteri aşıyor");
  if (/^(yeni bir bakışla|şaşırtıcı bilgiler|bilmeniz gerekenler|inanılmaz gerçekler|video başlığı|başlıksız|untitled|interesting facts|amazing facts)/i.test(title)) issues.push("başlık genel/şablon ifade içeriyor");
  const titleLetters=title.match(/[\p{L}]/gu)||[];
  const titleUpper=title.match(/[\p{Lu}]/gu)||[];
  if(titleLetters.length>=8&&titleUpper.length/titleLetters.length>0.85)issues.push("başlık tamamen büyük harf yazılmış");
  if(/[!?]{3,}/.test(title)||/\.\.\./.test(title)) issues.push("başlıkta aşırı noktalama var");
  if(/[\u{1F300}-\u{1FAFF}]/u.test(title))issues.push("başlıkta emoji kullanılmamalı");
  if (description.length < (short ? 80 : 250)) issues.push("açıklama yeterince açıklayıcı değil");
  if (/lorem ipsum|placeholder|insert title|description here|açıklama burada|video açıklaması/i.test(description)) issues.push("açıklamada yer tutucu metin var");
  const hashtags=description.match(/#[\p{L}\p{N}_]+/gu)||[];
  if (hashtags.length > 3) issues.push("açıklamada gereğinden fazla hashtag var");
  if (!short && hashtags.length !== 3) issues.push("uzun video açıklamasında tam 3 konuya özel hashtag olmalı");
  if (!short && description.split("\n").filter(line=>line.trim()).length<3) issues.push("uzun video açıklaması en az 3 okunabilir satıra ayrılmalı");
  if (!short && !description.includes("\n")) issues.push("uzun video açıklaması paragraflara ayrılmamış");
  if (tags.length < 5 || tags.length > 15) issues.push("etiket sayısı 5-15 aralığında değil");
  const normalized = tags.map(tag => cleanMetadataText(tag).toLocaleLowerCase(language === "tr" ? "tr" : "en"));
  if (normalized.some(tag => tag.length < 2 || tag.length > 45)) issues.push("etiketlerden biri geçersiz uzunlukta");
  if (new Set(normalized).size !== normalized.length) issues.push("yinelenen etiket var");
  if (normalized.some(tag => /^(youtube|video|shorts|viral|fyp|like|subscribe)$/i.test(tag))) issues.push("konuyla ilgisiz genel etiket var");
  return issues;
}

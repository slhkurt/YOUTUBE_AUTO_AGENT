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


function truncateAtWord(value, maxLength) {
  const text = cleanMetadataText(value);
  if (text.length <= maxLength) return text;
  const clipped = text.slice(0, Math.max(1, maxLength));
  const boundary = clipped.lastIndexOf(" ");
  return (boundary >= Math.floor(maxLength * 0.6) ? clipped.slice(0, boundary) : clipped).trim();
}

// Keep both language segments intact when fitting titles to YouTube's 100-character limit.
export function fitYoutubeTitle(value, maxLength = 100) {
  const limit = Math.max(40, Math.min(100, Number(maxLength) || 100));
  const normalized = cleanMetadataText(value).replace(/\\s*\\|\\s*/g, " | ");
  const separator = " | ";
  const splitAt = normalized.indexOf(separator);
  if (splitAt < 0) return truncateAtWord(normalized, limit);

  const left = normalized.slice(0, splitAt).trim();
  const right = normalized.slice(splitAt + separator.length).split("|")[0].trim();
  if (!left || !right) return truncateAtWord(normalized, limit);

  const available = limit - separator.length;
  let leftBudget = Math.min(left.length, Math.max(18, Math.floor(available * 0.54)));
  let rightBudget = available - leftBudget;
  if (right.length < rightBudget) {
    leftBudget = Math.min(left.length, available - right.length);
    rightBudget = right.length;
  }
  if (left.length < leftBudget) {
    rightBudget = Math.min(right.length, available - left.length);
    leftBudget = left.length;
  }

  let fittedLeft = truncateAtWord(left, leftBudget);
  let fittedRight = truncateAtWord(right, rightBudget);
  while ((fittedLeft + separator + fittedRight).length > limit) {
    if (fittedLeft.length >= fittedRight.length) fittedLeft = truncateAtWord(fittedLeft, fittedLeft.length - 1);
    else fittedRight = truncateAtWord(fittedRight, fittedRight.length - 1);
  }
  return fittedLeft + separator + fittedRight;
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


// Enforce bilingual, proofread metadata before any upload.
export function validateYoutubeMetadata(value, { language = "tr", short = false } = {}) {
  const issues = [];
  const title = cleanMetadataText(value?.title || value?.short_title || "");
  const description = String(value?.description || value?.short_description || "").trim();
  const tags = Array.isArray(value?.tags) ? value.tags : [];
  if (title.length < (short ? 30 : 35)) issues.push("iki dilli başlık çok kısa");
  if (title.length > 100) issues.push("iki dilli başlık YouTube'un 100 karakter sınırını aşıyor");
  if (!title.includes("|")) issues.push("başlık Türkçe ve İngilizce bölümleri | ile ayırmalı");
  if (/^(yeni bir bakışla|şaşırtıcı bilgiler|bilmeniz gerekenler|inanılmaz gerçekler|video başlığı|başlıksız|untitled|interesting facts|amazing facts)/i.test(title)) issues.push("başlık genel/şablon ifade içeriyor");
  if (/[!?]{3,}/.test(title) || /\.\.\./.test(title)) issues.push("başlıkta aşırı noktalama var");
  if (/[\u{1F300}-\u{1FAFF}]/u.test(title)) issues.push("başlıkta emoji kullanılmamalı");
  if (!/Türkçe\s*:/i.test(description) || !/English\s*:/i.test(description)) issues.push("açıklamada Türkçe ve English bölümleri ayrı ayrı bulunmalı");
  if (description.length < (short ? 180 : 450)) issues.push("iki dilli açıklama yeterince açıklayıcı değil");
  if (/lorem ipsum|placeholder|insert title|description here|açıklama burada|video açıklaması/i.test(description)) issues.push("açıklamada yer tutucu metin var");
  const hashtags = description.match(/#[\p{L}\p{N}_]+/gu) || [];
  if (hashtags.length !== 6) issues.push("açıklamada tam 6 konuya özel hashtag (3 Türkçe + 3 İngilizce) olmalı");
  if (!short && description.split(/(?<=[.!?])\s+/u).filter(sentence => sentence.trim().length >= 20).length < 6) issues.push("uzun video açıklaması iki dilde en az altı açıklayıcı cümle içermeli");
  if (tags.length < 8 || tags.length > 12) issues.push("iki dilli etiket sayısı 8-12 aralığında olmalı");
  if (tags.reduce((total, tag) => total + cleanMetadataText(tag).length, 0) > 450) issues.push("etiketlerin toplam uzunluğu 450 karakteri aşıyor");
  const normalized = tags.map(tag => cleanMetadataText(tag).toLocaleLowerCase("tr"));
  if (normalized.some(tag => tag.length < 2 || tag.length > 45)) issues.push("etiketlerden biri geçersiz uzunlukta");
  if (new Set(normalized).size !== normalized.length) issues.push("yinelenen etiket var");
  if (normalized.some(tag => /^(youtube|video|shorts|viral|fyp|like|subscribe)$/i.test(tag))) issues.push("konuyla ilgisiz genel etiket var");
  return issues;
}

import fs from "node:fs/promises";
import path from "node:path";
import { createWriteStream } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const USER_AGENT = "CRAFTORIA-Automation/1.0 (open-license workshop footage; contact via Wikimedia Commons)";
const MAX_DOWNLOAD_BYTES = 600 * 1024 * 1024;

export function isReusableLicense(...values) {
  const value = values.filter(Boolean).join(" ").toLowerCase();
  if (!value || /non.?commercial|\b(?:nc|nd)\b|no derivatives|all rights reserved|copyrighted|by[- ]sa/.test(value)) return false;
  return /public domain|publicdomain|cc0|creativecommons\.org\/(?:publicdomain\/zero|licenses\/by\/)|\bcc by(?:\s+[0-9.]+)?\b/.test(value);
}

const plain = value => String(value || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim().slice(0, 1200);
const terms = value => String(value || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{3,}/g) || [];

export function scoreFootageCandidate(candidate, query) {
  const wanted = [...new Set(terms(query))];
  const haystack = new Set(terms([candidate.title, candidate.description, candidate.subjects].join(" ")));
  const matched = wanted.filter(word => haystack.has(word));
  return { score: matched.length, matched };
}

async function fetchWithRetry(url, options = {}, label = "network request") {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const response = await fetch(url, { ...options, signal: options.signal || AbortSignal.timeout(90000) });
      if (response.ok || ![408, 425, 429, 500, 502, 503, 504].includes(response.status) || attempt === 4) return response;
      lastError = new Error(label + " HTTP " + response.status);
    } catch (error) {
      lastError = error;
      if (attempt === 4 || (error?.name !== "AbortError" && error?.name !== "TimeoutError" && !/fetch failed|network|socket|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR/i.test(String(error?.message || error)))) throw error;
    }
    const delay = Math.min(20000, 1500 * 2 ** (attempt - 1));
    console.warn(label + " geçici bağlantı hatası; " + delay + " ms sonra tekrar (" + attempt + "/4).");
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  throw lastError;
}

async function downloadToFile(url, destination, maxBytes = MAX_DOWNLOAD_BYTES) {
  const response = await fetchWithRetry(url, { headers: { "User-Agent": USER_AGENT }, redirect: "follow" }, "Footage download");
  if (!response.ok || !response.body) throw new Error("Footage download HTTP " + response.status);
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("Open-license footage exceeds download limit");
  let received = 0;
  const limiter = new Transform({
    transform(chunk, encoding, callback) {
      received += chunk.length;
      if (received > maxBytes) callback(new Error("Open-license footage exceeds download limit"));
      else callback(null, chunk);
    }
  });
  await pipeline(Readable.fromWeb(response.body), limiter, createWriteStream(destination));
  if (received < 100000) throw new Error("Downloaded footage is unexpectedly small");
  return received;
}

async function commonsCandidates(query) {
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.searchParams.set("action", "query");
  url.searchParams.set("generator", "search");
  url.searchParams.set("gsrsearch", query);
  url.searchParams.set("gsrnamespace", "6");
  url.searchParams.set("gsrlimit", "12");
  url.searchParams.set("prop", "imageinfo");
  url.searchParams.set("iiprop", "url|extmetadata|mediatype");
  url.searchParams.set("iilimit", "1");
  url.searchParams.set("format", "json");
  const response = await fetchWithRetry(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(15000) }, "Wikimedia search");
  if (!response.ok) throw new Error("Wikimedia Commons search HTTP " + response.status);
  const payload = await response.json();
  const candidates = [];
  for (const page of Object.values(payload.query?.pages || {})) {
    const info = page.imageinfo?.[0] || {};
    const meta = info.extmetadata || {};
    const license = plain(meta.LicenseShortName?.value || meta.UsageTerms?.value);
    const licenseUrl = plain(meta.LicenseUrl?.value);
    const mime = String(info.mime || "");
    if (!/^video\//i.test(mime) || !info.url || Number(info.size || 0) > MAX_DOWNLOAD_BYTES || !isReusableLicense(license, licenseUrl)) continue;
    if (/\bNC\b|\bND\b|non.?commercial|no derivatives/i.test(license + " " + licenseUrl)) continue;
    const title = plain(page.title).replace(/^File:/i, "");
    const description = plain(meta.ImageDescription?.value || meta.ObjectName?.value);
    const candidate = {
      provider: "Wikimedia Commons",
      title,
      description,
      subjects: plain(meta.Categories?.value),
      downloadUrl: info.url,
      sourceUrl: info.descriptionurl || ("https://commons.wikimedia.org/wiki/" + encodeURIComponent(page.title.replace(/ /g, "_"))),
      license,
      licenseUrl,
      creator: plain(meta.Artist?.value || meta.Credit?.value || "Creator not listed")
    };
    candidates.push(candidate);
  }
  return candidates;
}

async function commonsCategoryCandidates(query) {
  const q = query.toLowerCase();
  const categories = /blacksmith|forge|forging|metalwork|metalworking|smith/i.test(q)
    ? ["Category:Videos of blacksmiths", "Category:Videos of metalworking"]
    : /wood|carpent|woodwork|furniture/i.test(q)
      ? ["Category:Videos of carpentry", "Category:Videos of wood"]
      : ["Category:Videos of crafts"];
  const candidates = [];
  for (const category of categories) {
    const url = new URL("https://commons.wikimedia.org/w/api.php");
    url.searchParams.set("action", "query");
    url.searchParams.set("generator", "categorymembers");
    url.searchParams.set("gcmtitle", category);
    url.searchParams.set("gcmtype", "file");
    url.searchParams.set("gcmlimit", "50");
    url.searchParams.set("prop", "imageinfo");
    url.searchParams.set("iiprop", "url|extmetadata|mediatype");
    url.searchParams.set("iilimit", "1");
    url.searchParams.set("format", "json");
    const response = await fetchWithRetry(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(15000) }, "Wikimedia category search");
    if (!response.ok) continue;
    const payload = await response.json();
    for (const page of Object.values(payload.query?.pages || {})) {
      const info = page.imageinfo?.[0] || {}, meta = info.extmetadata || {};
      const license = plain(meta.LicenseShortName?.value || meta.UsageTerms?.value);
      const licenseUrl = plain(meta.LicenseUrl?.value);
      if (!/^video\//i.test(String(info.mime || "")) || !info.url || Number(info.size || 0) > MAX_DOWNLOAD_BYTES || !isReusableLicense(license, licenseUrl)) continue;
      const candidate = {
        provider: "Wikimedia Commons",
        title: plain(page.title).replace(/^File:/i, ""),
        description: plain(meta.ImageDescription?.value || ""),
        subjects: plain(meta.Categories?.value),
        downloadUrl: info.url,
        sourceUrl: info.descriptionurl || ("https://commons.wikimedia.org/wiki/" + encodeURIComponent(page.title.replace(/ /g, "_"))),
        license, licenseUrl,
        creator: plain(meta.Artist?.value || meta.Credit?.value || "Creator not listed")
      };
      candidates.push(candidate);
    }
  }
  return candidates;
}

async function archiveCandidates(query) {
  const search = new URL("https://archive.org/advancedsearch.php");
  const safeTerms = [...new Set(terms(query))].slice(0, 5);
  if (!safeTerms.length) return [];
  const clauses = safeTerms.map(term => '(title:"' + term + '" OR subject:"' + term + '" OR description:"' + term + '")');
  search.searchParams.set("q", "mediatype:movies AND (" + clauses.join(" OR ") + ")");
  search.searchParams.set("fl[]", "identifier,title,description,creator,subject,licenseurl,mediatype");
  search.searchParams.set("rows", "12");
  search.searchParams.set("page", "1");
  search.searchParams.set("output", "json");
  const response = await fetchWithRetry(search, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20000) }, "Internet Archive search");
  if (!response.ok) throw new Error("Internet Archive search HTTP " + response.status);
  const payload = await response.json();
  const docs = payload.response?.docs || [];
  const candidates = [];
  for (const doc of docs) {
    const metadataResponse = await fetchWithRetry("https://archive.org/metadata/" + encodeURIComponent(doc.identifier), {
      headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20000)
    }, "Internet Archive metadata");
    if (!metadataResponse.ok) continue;
    const item = await metadataResponse.json();
    const meta = item.metadata || {};
    const license = plain(meta.licenseurl || doc.licenseurl || meta.rights || "");
    if (!isReusableLicense(license) || /non.?commercial|\b(?:nc|nd)\b|no derivatives/i.test(license)) continue;
    const files = (item.files || []).filter(file => {
      const name = String(file.name || "");
      const ext = path.extname(name).toLowerCase();
      const format = String(file.format || "").toLowerCase();
      const size = Number(file.size || 0);
      return /\.(mp4|m4v|mov|webm|ogv|mkv)$/i.test(name) &&
        /(mpeg4|h\.264|matroska|quicktime|webm|mpeg movie)/i.test(format) &&
        size > 100000 && size <= MAX_DOWNLOAD_BYTES &&
        !/thumb|sample|_meta|torrent/i.test(name);
    }).sort((a, b) => Number(b.size || 0) - Number(a.size || 0));
    const file = files[0];
    if (!file) continue;
    candidates.push({
      provider: "Internet Archive",
      title: plain(meta.title || doc.title),
      description: plain(meta.description || doc.description),
      subjects: plain(meta.subject || doc.subject),
      downloadUrl: "https://archive.org/download/" + encodeURIComponent(doc.identifier) + "/" + encodeURIComponent(file.name),
      sourceUrl: "https://archive.org/details/" + encodeURIComponent(doc.identifier),
      license,
      licenseUrl: license,
      creator: plain(meta.creator || doc.creator || "Creator not listed"),
      size: Number(file.size || 0)
    });
  }
  return candidates;
}

function curatedFootage(query) {
  if (/wood|carving|carpentry|woodworking/i.test(query)) return [{
    provider: "Wikimedia Commons",
    title: "2012 - Power Carving A Pole With A Circular Hand Saw Two.webm",
    description: "A woodworking process carving a wooden pole with a circular hand saw; original workshop video and natural tool audio.",
    subjects: "woodworking; wood carving; power carving; pole carving; circular hand saw; hands; tools; workshop",
    downloadUrl: "https://upload.wikimedia.org/wikipedia/commons/9/92/2012_-_Power_Carving_A_Pole_With_A_Circular_Hand_Saw_Two.webm",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:2012_-_Power_Carving_A_Pole_With_A_Circular_Hand_Saw_Two.webm",
    license: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    creator: "Brian Otto",
    focusMode: "center-portrait"
  }];
  if (/blacksmith|forge|forging|smith|metalwork|metalworking/i.test(query)) return [{
    provider: "Wikimedia Commons",
    title: "Blacksmith Working at Möhkön Ruukki.webm",
    description: "Traditional blacksmith working with iron in a forge. Original recording includes the natural sounds of heating iron, hammering on an anvil and operating bellows.",
    subjects: "Möhkö Ironworks; blacksmithing; natural forge sounds",
    downloadUrl: "https://upload.wikimedia.org/wikipedia/commons/b/b3/Blacksmith_Working_at_M%C3%B6hk%C3%B6n_Ruukki.webm",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Blacksmith_Working_at_M%C3%B6hk%C3%B6n_Ruukki.webm",
    license: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    creator: "Sounds of Changes / Antti Makkonen",
    focusMode: "center-portrait"
  }];
  return [];
}

export async function findCraftoriaFootage(queries, destination, validateFile, excludedUrls = []) {
  const uniqueQueries = [...new Set((queries || []).map(value => String(value || "").trim()).filter(Boolean))].slice(0, 5);
  const failures = [];
  const excluded = new Set((excludedUrls || []).map(value => String(value || "").trim()).filter(Boolean));
  const seen = new Set(excluded);
  const validateCandidate = async candidate => {
    if (seen.has(candidate.downloadUrl)) return null;
    seen.add(candidate.downloadUrl);
    try {
      if (!isReusableLicense(candidate.license, candidate.licenseUrl)) throw new Error("License is not reusable for commercial use");
      const bytes = await downloadToFile(candidate.downloadUrl, destination);
      const validation = await validateFile(destination);
      if (!validation || validation.duration < 235 || !validation.hasAudio || !validation.hasVideo) {
        await fs.rm(destination, { force: true });
        throw new Error("Footage must be at least 235 seconds and contain video plus natural audio");
      }
      return {
        ...candidate, bytes, duration: validation.duration,
        attribution: "Footage: " + candidate.title + " — " + candidate.creator + " — " + candidate.license +
          " — " + candidate.sourceUrl + (candidate.licenseUrl ? " — " + candidate.licenseUrl : "") +
          " — Changes: trimmed to the channel format, reframed vertically and audio-normalized by CRAFTORIA."
      };
    } catch (error) {
      await fs.rm(destination, { force: true }).catch(() => {});
      failures.push(candidate.provider + ": " + String(error.message || error).slice(0, 180));
      return null;
    }
  };
  for (const query of uniqueQueries) {
    // Search live archives first so the curated fallback cannot monopolize every upload.
    const results = await Promise.allSettled([commonsCandidates(query), commonsCategoryCandidates(query), archiveCandidates(query)]);
    const candidates = [];
    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (result.status === "fulfilled") candidates.push(...result.value);
      else failures.push(["Wikimedia search", "Wikimedia category search", "Internet Archive search"][i] + ": " + String(result.reason?.message || result.reason).slice(0, 120));
    }
    candidates.sort((a, b) => scoreFootageCandidate(b, query).score - scoreFootageCandidate(a, query).score);
    for (const candidate of candidates) {
      const score = scoreFootageCandidate(candidate, query).score;
      if (score < 2) continue;
      const result = await validateCandidate(candidate);
      if (result) return result;
    }
    // Curated footage is a last-resort fallback and is also subject to reuse exclusions.
    for (const candidate of curatedFootage(query)) {
      const result = await validateCandidate(candidate);
      if (result) return result;
    }
  }
  throw new Error("Son 30 günde kullanılmamış, uygun lisanslı ve doğal ses içeren en az 235 saniyelik atölye videosu bulunamadı. Video üretilmedi/yüklenmedi. " + failures.slice(0, 4).join(" | "));
}

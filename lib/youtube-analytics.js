export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const input = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const char = input[i], next = input[i + 1];
    if (quoted) {
      if (char === '"' && next === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && next === "\n") i++;
      row.push(cell); cell = "";
      if (row.some(value => value !== "")) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  if (row.some(value => value !== "")) rows.push(row);
  if (rows.length < 2) return { headers: rows[0] || [], rows: [] };
  const headers = rows.shift().map(value => value.trim());
  return { headers, rows: rows.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]))) };
}

export function parseIsoDuration(value) {
  const match = String(value || "").match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/);
  if (!match) return 0;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}

export function aggregateReachRows(rows) {
  const videos = new Map();
  let totalImpressions = 0, weightedCtr = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const videoId = String(row.video_id || row.videoId || "").trim();
    if (!videoId) continue;
    const impressions = Math.max(0, Number(row.video_thumbnail_impressions ?? row.impressions ?? 0) || 0);
    let ctr = Number(String(row.video_thumbnail_impressions_ctr ?? row.ctr ?? "").replace("%", ""));
    if (!Number.isFinite(ctr)) continue;
    if (String(row.video_thumbnail_impressions_ctr ?? row.ctr ?? "").includes("%")) ctr /= 100;
    const item = videos.get(videoId) || { videoId, impressions: 0, weightedCtr: 0 };
    item.impressions += impressions;
    item.weightedCtr += ctr * impressions;
    videos.set(videoId, item);
    totalImpressions += impressions;
    weightedCtr += ctr * impressions;
  }
  const items = [...videos.values()].map(item => ({
    videoId: item.videoId,
    impressions: item.impressions,
    ctrPercent: item.impressions ? item.weightedCtr / item.impressions * 100 : null
  })).sort((a, b) => b.impressions - a.impressions);
  return {
    impressions: totalImpressions,
    ctrPercent: totalImpressions ? weightedCtr / totalImpressions * 100 : null,
    videos: items
  };
}

export function selectThirtySecondRetention(report, durationSeconds) {
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration < 60) return null;
  const headers = report?.headers || [];
  const rows = report?.rows || [];
  const ratioIndex = headers.findIndex(header => header.name === "elapsedVideoTimeRatio");
  const watchIndex = headers.findIndex(header => header.name === "audienceWatchRatio");
  const relativeIndex = headers.findIndex(header => header.name === "relativeRetentionPerformance");
  if (ratioIndex < 0 || watchIndex < 0 || !rows.length) return null;
  const target = 30 / duration;
  const nearest = rows.reduce((best, row) => {
    const ratio = Number(row[ratioIndex]);
    if (!Number.isFinite(ratio)) return best;
    return !best || Math.abs(ratio - target) < Math.abs(best.ratio - target)
      ? { ratio, row } : best;
  }, null);
  if (!nearest) return null;
  const watchRatio = Number(nearest.row[watchIndex]);
  const relative = relativeIndex >= 0 ? Number(nearest.row[relativeIndex]) : null;
  return {
    targetElapsedRatio: target,
    sampledElapsedRatio: nearest.ratio,
    secondsFromStart: nearest.ratio * duration,
    audienceWatchRatio: Number.isFinite(watchRatio) ? watchRatio : null,
    relativeRetentionPerformance: Number.isFinite(relative) ? relative : null,
    exactThirtySecondMetric: false
  };
}

export function summarizeShortsRow(headers, rows) {
  const row = (rows || []).find(values => String(values[0] || "").toUpperCase() === "SHORTS");
  if (!row) return { available: false, reason: "SHORTS rapor satırı henüz mevcut değil" };
  const index = name => headers.findIndex(header => header.name === name);
  const views = Number(row[index("views")]) || 0;
  const engagedViews = Number(row[index("engagedViews")]) || 0;
  const minutes = Number(row[index("estimatedMinutesWatched")]) || 0;
  return {
    available: true,
    views,
    engagedViews,
    estimatedMinutesWatched: minutes,
    engagedViewSharePercent: views > 0 ? engagedViews / views * 100 : null,
    swipeAwayMetricAvailable: false
  };
}

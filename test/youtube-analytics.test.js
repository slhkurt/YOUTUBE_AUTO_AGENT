import test from "node:test";
import assert from "node:assert/strict";
import { aggregateReachRows, parseCsv, parseIsoDuration, selectThirtySecondRetention, summarizeShortsRow } from "../lib/youtube-analytics.js";

test("parses quoted CSV cells, commas, escaped quotes and CRLF", () => {
  const result = parseCsv('video_id,title,views\r\nabc,"A title, with comma",12\r\ndef,"A ""quoted"" title",4\r\n');
  assert.equal(result.rows[0].title, "A title, with comma");
  assert.equal(result.rows[1].title, 'A "quoted" title');
});

test("parses ISO 8601 YouTube durations", () => {
  assert.equal(parseIsoDuration("PT10M30S"), 630);
  assert.equal(parseIsoDuration("PT1H2M3S"), 3723);
  assert.equal(parseIsoDuration("P2D"), 0);
});

test("aggregates CTR weighted by thumbnail impressions", () => {
  const result = aggregateReachRows([
    { video_id: "a", video_thumbnail_impressions: "100", video_thumbnail_impressions_ctr: "0.10" },
    { video_id: "a", video_thumbnail_impressions: "300", video_thumbnail_impressions_ctr: "0.05" },
    { video_id: "b", video_thumbnail_impressions: "100", video_thumbnail_impressions_ctr: "5%" }
  ]);
  assert.equal(result.impressions, 500);
  assert.equal(result.ctrPercent, 6);
  assert.equal(result.videos.length, 2);
});

test("selects nearest available retention point to 30 seconds and labels it as sampled", () => {
  const report = {
    headers: [{name:"elapsedVideoTimeRatio"},{name:"audienceWatchRatio"},{name:"relativeRetentionPerformance"}],
    rows: [["0.04","0.92","0.6"],["0.05","0.88","0.55"],["0.10","0.7","0.4"]]
  };
  const result = selectThirtySecondRetention(report, 600);
  assert.equal(result.sampledElapsedRatio, 0.05);
  assert.equal(result.secondsFromStart, 30);
  assert.equal(result.exactThirtySecondMetric, false);
  assert.equal(selectThirtySecondRetention(report, 45), null);
});

test("labels Shorts engaged-view share as a proxy and not a swipe-away metric", () => {
  const result = summarizeShortsRow(
    [{name:"creatorContentType"},{name:"views"},{name:"engagedViews"},{name:"estimatedMinutesWatched"}],
    [["SHORTS", "100", "60", "12"]]
  );
  assert.equal(result.engagedViewSharePercent, 60);
  assert.equal(result.swipeAwayMetricAvailable, false);
});

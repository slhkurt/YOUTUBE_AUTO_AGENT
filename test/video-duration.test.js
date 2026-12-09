import test from "node:test";
import assert from "node:assert/strict";
import { assertVideoDuration, buildAtempoFilter } from "../lib/video-duration.js";
import { cleanMetadataText, sanitizeYoutubeDescription } from "../lib/youtube-metadata.js";

test("long videos accept the inclusive 10-20 minute range", () => {
  assert.doesNotThrow(() => assertVideoDuration(600, 720, "Uzun video"));
  assert.doesNotThrow(() => assertVideoDuration(900, 720, "Uzun video"));
  assert.doesNotThrow(() => assertVideoDuration(1200, 720, "Uzun video"));
});

test("long videos outside 10-20 minutes are rejected", () => {
  assert.throws(() => assertVideoDuration(599.9, 720, "Uzun video"), /10-20 dakika/);
  assert.throws(() => assertVideoDuration(1200.1, 720, "Uzun video"), /10-20 dakika/);
});

test("non-finite video duration is rejected", () => {
  assert.throws(() => assertVideoDuration(Number.NaN, 720, "Uzun video"), /ölçülemedi/);
  assert.throws(() => assertVideoDuration(Number.POSITIVE_INFINITY, 720, "Uzun video"), /ölçülemedi/);
});

test("Shorts keep their target-based duration tolerance", () => {
  assert.doesNotThrow(() => assertVideoDuration(45, 45, "Shorts 1"));
  assert.throws(() => assertVideoDuration(20, 45, "Shorts 1"), /hedef dışı/);
});

test("overlength calibration creates safe chained atempo filters", () => {
  assert.equal(buildAtempoFilter(1), "");
  assert.equal(buildAtempoFilter(1.5), "atempo=1.50000");
  assert.equal(buildAtempoFilter(4.5), "atempo=2.0,atempo=2.0,atempo=1.12500");
});

test("YouTube descriptions strip HTML and invalid control characters", () => {
  assert.equal(cleanMetadataText('<a href="https://example.com">Artist</a> &amp; name\u0000'), "Artist & name");
  assert.equal(sanitizeYoutubeDescription("Merhaba\u0000\u0001 dünya\n\n#Bilim"), "Merhaba dünya\n\n#Bilim");
});

test("YouTube descriptions stay below the UTF-8 byte limit", () => {
  const result = sanitizeYoutubeDescription("İ".repeat(5000), 4500);
  assert.ok(Buffer.byteLength(result, "utf8") <= 4500);
});

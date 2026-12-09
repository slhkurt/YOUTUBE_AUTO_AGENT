import test from "node:test";
import assert from "node:assert/strict";
import { assertVideoDuration, buildAtempoFilter } from "../lib/video-duration.js";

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
  assert.equal(buildAtempoFilter(4.5), "atempo=2.0,atempo=2.00000,atempo=1.12500");
});

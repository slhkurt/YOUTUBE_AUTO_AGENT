import test from "node:test";
import assert from "node:assert/strict";
import { splitScenesIntoParts } from "../lib/long-video-parts.js";

const scene = (words, index) => ({ narration: Array(words).fill("kelime"+index).join(" "), visual_query: "test" });

test("keeps a long video as one part when narration fits the configured threshold", () => {
  const scenes = Array.from({ length: 12 }, (_, i) => scene(100, i));
  const parts = splitScenesIntoParts(scenes);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].length, 12);
});

test("splits overlength narration into two balanced scene groups", () => {
  const scenes = Array.from({ length: 24 }, (_, i) => scene(120, i));
  const parts = splitScenesIntoParts(scenes);
  assert.equal(parts.length, 2);
  assert.ok(parts.every(part => part.length >= 5));
  const sizes = parts.map(part => part.reduce((n, item) => n + item.narration.trim().split(" ").length, 0));
  assert.ok(Math.abs(sizes[0] - sizes[1]) <= 120);
});

test("rejects narration too long for two safe parts", () => {
  const scenes = Array.from({ length: 40 }, (_, i) => scene(100, i));
  assert.throws(() => splitScenesIntoParts(scenes), /iki parçaya bölündüğünde bile/);
});

test("rejects missing narration scenes", () => {
  assert.throws(() => splitScenesIntoParts([{ narration: " " }]), /sahnesi bulunamadı/);
});

test("splits a seven-minute target when narration would force robotic speed-up", () => {
  const scenes = Array.from({ length: 24 }, (_, i) => scene(74, i));
  const parts = splitScenesIntoParts(scenes, {
    splitThresholdWords: 1218,
    maximumWords: 2538,
    minimumScenesPerPart: 5
  });
  assert.equal(parts.length, 2);
  const wordCounts = parts.map(part => part.reduce((n, item) => n + item.narration.trim().split(" ").length, 0));
  assert.ok(wordCounts.every(count => count >= 700 && count <= 1100));
});

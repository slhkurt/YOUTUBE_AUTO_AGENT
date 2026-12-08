import test from "node:test";
import assert from "node:assert/strict";
import { countWords, normalizeChannelKeywords, validateShortVideos } from "../lib/content-validation.js";

test("counts spoken words independent of repeated whitespace", () => {
  assert.equal(countWords("  Merak   Küresi\nTV  "), 3);
});

test("normalizes, de-duplicates and caps channel keywords at 500 characters", () => {
  const values = ["  Bilim   ", "bilim", "teknoloji", "x".repeat(80), "y".repeat(80), "z".repeat(80), "q".repeat(80), "r".repeat(80), "s".repeat(80)];
  const keywords = normalizeChannelKeywords(values);
  assert.equal(keywords[0], "Bilim");
  assert.equal(keywords.length, 8);
  assert.ok(keywords.join(" ").length <= 500);
});

test("rejects incomplete Shorts sets", () => {
  assert.equal(validateShortVideos([], 45).valid, false);
});

test("accepts four unique Shorts with enough narration and visual prompts", () => {
  const words = Array.from({ length: 120 }, (_, i) => "kelime" + i).join(" ");
  const items = Array.from({ length: 4 }, (_, i) => ({
    title: "Farklı başlık " + i,
    scenes: [0, 1, 2].map(n => ({ narration: words.slice(n, n + 1) + " " + words, visual_query: "uzay görseli " + n }))
  }));
  assert.equal(validateShortVideos(items, 45).valid, true);
});

test("rejects repeated Shorts titles", () => {
  const words = Array.from({ length: 120 }, (_, i) => "kelime" + i).join(" ");
  const items = Array.from({ length: 4 }, () => ({ title: "Aynı başlık", scenes: [0,1,2].map(i => ({ narration: words, visual_query: "görsel " + i })) }));
  assert.equal(validateShortVideos(items, 45).valid, false);
});

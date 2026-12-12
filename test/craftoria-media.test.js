import test from "node:test";
import assert from "node:assert/strict";
import { isReusableLicense, scoreFootageCandidate } from "../lib/craftoria-media.js";

test("only public-domain and commercial-friendly Creative Commons licenses pass", () => {
  assert.equal(isReusableLicense("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"), true);
  assert.equal(isReusableLicense("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"), false);
  assert.equal(isReusableLicense("Public domain"), true);
  assert.equal(isReusableLicense("CC0 1.0"), true);
  assert.equal(isReusableLicense("CC BY-NC 4.0"), false);
  assert.equal(isReusableLicense("CC BY-ND 4.0"), false);
  assert.equal(isReusableLicense(""), false);
});

test("footage relevance ranks project-matching workshop clips", () => {
  const relevant = scoreFootageCandidate({ title: "Woodworking hand plane restoration", description: "Workshop restoration with hand tools" }, "woodworking restoration hand plane");
  const unrelated = scoreFootageCandidate({ title: "Space documentary", description: "Voyager mission" }, "woodworking restoration hand plane");
  assert.ok(relevant.score >= 3);
  assert.equal(unrelated.score, 0);
});

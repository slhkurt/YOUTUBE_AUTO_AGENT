import test from "node:test";
import assert from "node:assert/strict";
import { requestAgnesJson } from "../lib/agnes-api.js";

function response(status, body, retryAfter = null) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => name.toLowerCase() === "retry-after" ? retryAfter : null },
    json: async () => body
  };
}

test("Agnes video queue saturation is retried and succeeds without a second caller", async () => {
  const delays = [];
  const events = [];
  let calls = 0;
  const result = await requestAgnesJson("https://agnes.test/v1/videos", { method: "POST" }, {
    fetchImpl: async () => ++calls === 1
      ? response(503, { code: "video_queue_full", message: "retry later" })
      : response(200, { video_id: "video-123" }),
    sleepImpl: async ms => delays.push(ms),
    onRetry: event => events.push(event),
    now: (() => { let time = 0; return () => time; })()
  });
  assert.deepEqual(result, { video_id: "video-123" });
  assert.equal(calls, 2);
  assert.deepEqual(delays, [10_000]);
  assert.equal(events[0].providerCode, "video_queue_full");
});

test("Agnes Retry-After header is respected for retryable responses", async () => {
  const delays = [];
  let calls = 0;
  const result = await requestAgnesJson("https://agnes.test/v1/videos", {}, {
    fetchImpl: async () => ++calls === 1
      ? response(429, { code: "rate_limited" }, "25")
      : response(200, { ok: true }),
    sleepImpl: async ms => delays.push(ms)
  });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(delays, [25_000]);
});

test("non-retryable authentication failures fail immediately", async () => {
  let calls = 0;
  await assert.rejects(
    requestAgnesJson("https://agnes.test/v1/videos", {}, {
      fetchImpl: async () => { calls++; return response(401, { message: "invalid key" }); },
      sleepImpl: async () => assert.fail("must not sleep")
    }),
    /Agnes API HTTP 401/
  );
  assert.equal(calls, 1);
});

test("ambiguous POST network errors are not retried to avoid duplicate video jobs", async () => {
  let calls = 0;
  await assert.rejects(
    requestAgnesJson("https://agnes.test/v1/videos", { method: "POST" }, {
      fetchImpl: async () => { calls++; throw new Error("socket timeout"); },
      retryNetworkErrors: false
    }),
    /socket timeout/
  );
  assert.equal(calls, 1);
});

test("transient GET network errors can be retried", async () => {
  let calls = 0;
  const delays = [];
  const result = await requestAgnesJson("https://agnes.test/v1/videos/status", {}, {
    fetchImpl: async () => {
      calls++;
      if (calls === 1) throw new Error("ECONNRESET");
      return response(200, { status: "completed" });
    },
    retryNetworkErrors: true,
    sleepImpl: async ms => delays.push(ms)
  });
  assert.deepEqual(result, { status: "completed" });
  assert.equal(calls, 2);
  assert.deepEqual(delays, [10_000]);
});

test("retry budget stops repeated provider queue errors", async () => {
  let calls = 0;
  await assert.rejects(
    requestAgnesJson("https://agnes.test/v1/videos", {}, {
      maxAttempts: 3,
      maxElapsedMs: 15_000,
      fetchImpl: async () => { calls++; return response(503, { code: "video_queue_full" }); },
      sleepImpl: async () => {}
    }),
    /retry budget exhausted/
  );
  assert.equal(calls, 2);
});

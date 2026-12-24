const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504, 520, 522, 524]);

function retryAfterMilliseconds(value, now = Date.now()) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : 0;
}

function errorMessage(label, response, body) {
  const detail = JSON.stringify(body ?? {}).slice(0, 1200);
  return label + " HTTP " + response.status + ": " + detail;
}

/**
 * Retries explicit transient HTTP responses. Network retries are opt-in because
 * retrying a POST after a socket timeout can create duplicate provider jobs.
 */
export async function requestAgnesJson(url, options = {}, config = {}) {
  const {
    label = "Agnes API",
    maxAttempts = 7,
    baseDelayMs = 10_000,
    maxDelayMs = 120_000,
    maxElapsedMs = 8 * 60_000,
    timeoutMs = 90_000,
    retryNetworkErrors = false,
    fetchImpl = globalThis.fetch,
    sleepImpl = ms => new Promise(resolve => setTimeout(resolve, ms)),
    now = () => Date.now(),
    onRetry
  } = config;

  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required.");
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new RangeError("maxAttempts must be a positive integer.");

  const startedAt = now();
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response;
    try {
      response = await fetchImpl(url, {
        ...options,
        signal: options.signal || AbortSignal.timeout(timeoutMs)
      });
    } catch (error) {
      lastError = error;
      if (!retryNetworkErrors || attempt === maxAttempts) throw error;
      const delayMs = Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1)));
      if (now() - startedAt + delayMs > maxElapsedMs) {
        throw new Error(label + " network retry budget exhausted after " + attempt + " attempt(s): " + String(error?.message || error));
      }
      onRetry?.({ attempt, nextAttempt: attempt + 1, delayMs, networkError: String(error?.message || error) });
      await sleepImpl(delayMs);
      continue;
    }

    const body = await response.json().catch(() => ({}));
    if (response.ok) return body;

    lastError = new Error(errorMessage(label, response, body));
    const providerCode = String(body?.code || body?.error?.code || body?.data?.code || "").toLowerCase();
    const retryable = RETRYABLE_STATUSES.has(response.status) || providerCode === "video_queue_full";
    if (!retryable || attempt === maxAttempts) throw lastError;

    const serverDelay = retryAfterMilliseconds(response.headers?.get?.("retry-after"), now());
    const exponentialDelay = Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1)));
    const delayMs = Math.max(serverDelay, exponentialDelay);
    if (now() - startedAt + delayMs > maxElapsedMs) {
      throw new Error(lastError.message + " (retry budget exhausted after " + attempt + " attempt(s))");
    }

    onRetry?.({
      attempt,
      nextAttempt: attempt + 1,
      delayMs,
      status: response.status,
      providerCode
    });
    await sleepImpl(delayMs);
  }

  throw lastError || new Error(label + " failed without a response.");
}

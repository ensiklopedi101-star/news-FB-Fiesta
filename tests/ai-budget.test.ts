import assert from "node:assert/strict";
import test from "node:test";
import {
  AI_FALLBACK_RESERVE_MS,
  AI_MIN_PROVIDER_ATTEMPT_TIMEOUT_MS,
  AI_MODEL_DISCOVERY_TIMEOUT_MS,
  getProviderAttemptTimeoutMs,
} from "../src/lib/ai-budget";

const maxProviderTimeoutMs = 12_000;

test("provider timeout reserves fallback time even with Cohere, Gemini, its backup, and OpenRouter configured", () => {
  assert.ok(AI_FALLBACK_RESERVE_MS >= AI_MODEL_DISCOVERY_TIMEOUT_MS + AI_MIN_PROVIDER_ATTEMPT_TIMEOUT_MS);
  assert.equal(getProviderAttemptTimeoutMs(32_000, 4, maxProviderTimeoutMs, AI_FALLBACK_RESERVE_MS), maxProviderTimeoutMs);
  assert.equal(getProviderAttemptTimeoutMs(32_000, 3, maxProviderTimeoutMs, AI_FALLBACK_RESERVE_MS), maxProviderTimeoutMs);
  assert.equal(getProviderAttemptTimeoutMs(15_500, 1, maxProviderTimeoutMs, AI_FALLBACK_RESERVE_MS), 10_500);
  assert.equal(getProviderAttemptTimeoutMs(7_500, 1, maxProviderTimeoutMs, AI_FALLBACK_RESERVE_MS), 2_500);
});

test("a transient 503 followed by a timeout cannot consume the next key's reserved budget", () => {
  let remainingAfterDiscoveryMs = 18_000;

  const timeoutBefore503 = getProviderAttemptTimeoutMs(
    remainingAfterDiscoveryMs,
    1,
    maxProviderTimeoutMs,
    AI_FALLBACK_RESERVE_MS,
  );
  assert.equal(timeoutBefore503, maxProviderTimeoutMs);

  remainingAfterDiscoveryMs -= 5_000; // The model returns HTTP 503 after five seconds.
  const timeoutBeforeNextModel = getProviderAttemptTimeoutMs(
    remainingAfterDiscoveryMs,
    1,
    maxProviderTimeoutMs,
    AI_FALLBACK_RESERVE_MS,
  );
  assert.equal(timeoutBeforeNextModel, 8_000);

  remainingAfterDiscoveryMs -= timeoutBeforeNextModel; // The next model times out.
  assert.equal(remainingAfterDiscoveryMs, AI_FALLBACK_RESERVE_MS);
  assert.equal(
    getProviderAttemptTimeoutMs(remainingAfterDiscoveryMs, 0, maxProviderTimeoutMs, AI_FALLBACK_RESERVE_MS),
    AI_FALLBACK_RESERVE_MS,
  );
});

test("provider timeout never exceeds the remaining budget or configured per-attempt cap", () => {
  assert.equal(getProviderAttemptTimeoutMs(5_000, 0, maxProviderTimeoutMs, AI_FALLBACK_RESERVE_MS), 5_000);
  assert.equal(getProviderAttemptTimeoutMs(20_000, 0, maxProviderTimeoutMs, AI_FALLBACK_RESERVE_MS), maxProviderTimeoutMs);
  assert.equal(getProviderAttemptTimeoutMs(-10, 0, maxProviderTimeoutMs, AI_FALLBACK_RESERVE_MS), 0);
});

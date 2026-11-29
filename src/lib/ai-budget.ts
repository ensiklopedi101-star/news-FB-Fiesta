/** Maximum time spent discovering provider models before falling back to defaults. */
export const AI_MODEL_DISCOVERY_TIMEOUT_MS = 2_000;
/** Discovery plus a useful first generation attempt reserved for every downstream provider. */
export const AI_FALLBACK_RESERVE_MS = 8_000;
/** Do not start a model generation attempt if this little time remains for it. */
export const AI_MIN_PROVIDER_ATTEMPT_TIMEOUT_MS = 1_500;
export const AI_MIN_PROVIDER_BUDGET_MS = AI_MODEL_DISCOVERY_TIMEOUT_MS + AI_MIN_PROVIDER_ATTEMPT_TIMEOUT_MS;

/**
 * Caps the current provider's request timeout while reserving a minimum budget
 * for each later provider, so a slow or overloaded model cannot starve fallbacks.
 */
export function getProviderAttemptTimeoutMs(
  remainingBudgetMs: number,
  downstreamProviderCount: number,
  maxProviderTimeoutMs: number,
  reservePerProviderMs: number,
): number {
  const providersAfterCurrent = Math.max(0, Math.floor(downstreamProviderCount));
  const reserveMs = providersAfterCurrent * Math.max(0, reservePerProviderMs);
  return Math.max(0, Math.min(maxProviderTimeoutMs, Math.floor(remainingBudgetMs - reserveMs)));
}

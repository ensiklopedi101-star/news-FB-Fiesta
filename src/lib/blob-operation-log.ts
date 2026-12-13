import type { AutomationOutcome, AutomationTrigger } from "@/lib/automation-health";

export type BlobUsageFeature =
  | "rss-harvest"
  | "manual-article-image"
  | "artist-bio"
  | "manual-review"
  | "artist-card-preview"
  | "drama-review-publish"
  | "quiz-preview"
  | "quiz-publish"
  | "quiz-editor"
  | "reel-render"
  | "retention-cleanup";

export type BlobOperation = "put" | "list" | "del";

export type BlobOperationCount = {
  operation: BlobOperation;
  requests: number;
  objects: number;
};

export async function recordBlobOperationBatch(input: {
  feature: BlobUsageFeature;
  operations: BlobOperationCount[];
  trigger?: AutomationTrigger;
  outcome?: AutomationOutcome;
}): Promise<void> {
  const operations = input.operations.filter(
    ({ requests, objects }) => Number.isInteger(requests) && requests > 0 && Number.isInteger(objects) && objects >= 0,
  );
  if (operations.length === 0) return;

  const summary = operations
    .map(({ operation, requests, objects }) => `${operation.toUpperCase()} ${requests} req/${objects} objek`)
    .join(", ");

  try {
    const { recordAutomationEvent } = await import("@/lib/automation-log");
    await recordAutomationEvent({
      source: "blob-storage",
      trigger: input.trigger ?? "scheduled",
      outcome: input.outcome ?? "ok",
      summary: `${input.feature}: ${summary}`,
      detail: {
        blobUsage: {
          feature: input.feature,
          operations,
        },
      },
    });
  } catch (error) {
    console.warn("[blob-usage] recording failed:", error instanceof Error ? error.message : error);
  }
}

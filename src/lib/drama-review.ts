import { z } from "zod";
import { MANUAL_REVIEW_FOLLOW_COMMENT } from "@/lib/manual-review";
import { dramaReviewBriefSchema, getDramaReviewSourceUrls, type DramaReviewBrief } from "@/lib/drama-review-carousel";

export const DRAMA_REVIEW_MARKER = "popbeez-drama-review-v1" as const;
export const DRAMA_REVIEW_SOURCE_NAME = "Drama Review PopBeez";

export const dramaReviewRecordSchema = z.object({
  kind: z.literal(DRAMA_REVIEW_MARKER),
  review: dramaReviewBriefSchema,
  provenance: z.record(z.string(), z.unknown()),
  humanReview: z.object({
    reviewer: z.string().trim().min(2).max(100),
    reviewedAt: z.iso.datetime({ offset: true }),
    assetRightsApproved: z.boolean(),
    aiCommercialTermsReviewed: z.boolean().optional(),
  }).strict(),
}).strict();

export type DramaReviewRecord = z.infer<typeof dramaReviewRecordSchema>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseDramaReviewRecord(rawText: string): DramaReviewRecord | null {
  try {
    let value = JSON.parse(rawText) as unknown;
    if (isRecord(value) && isRecord(value.review)) {
      const review = { ...value.review };
      // Older published reviews stored these fields. Do not re-emit them in source comments.
      delete review.factSourceLabel;
      delete review.factSourceUrl;
      value = { ...value, review };
    }
    const parsed = dramaReviewRecordSchema.safeParse(value);
    if (!parsed.success) return null;
    return {
      ...parsed.data,
      provenance: { ...parsed.data.provenance, sourceUrls: getDramaReviewSourceUrls(parsed.data.review) },
    };
  } catch {
    return null;
  }
}

export function getDramaReviewArticleSourceUrl(review: DramaReviewBrief): string {
  if (review.ratingType === "external" && review.ratingSourceUrl) return review.ratingSourceUrl;
  return review.poster?.sourceUrl ?? "";
}

export function buildDramaReviewSourceList(review: DramaReviewBrief): string {
  const rows: string[] = [];
  if (review.ratingType === "external" && review.ratingSourceLabel && review.ratingSourceUrl) {
    rows.push(`Sumber rating (${review.ratingSourceLabel}${review.ratingAsOf ? `, ${review.ratingAsOf}` : ""}): ${review.ratingSourceUrl}`);
  }
  if (review.poster) rows.push(`Sumber poster (${review.poster.credit}): ${review.poster.sourceUrl}`);
  return rows.join("\n");
}

export function buildDramaReviewSourceComment(review: DramaReviewBrief): string {
  return [buildDramaReviewSourceList(review), MANUAL_REVIEW_FOLLOW_COMMENT].filter(Boolean).join("\n\n");
}

/** Caption attributes only an external rating or poster when one is supplied. */
export function buildDramaReviewCaption(review: DramaReviewBrief, options: { includeSources?: boolean } = {}): string {
  const verdict = review.verdict === "recommended" ? "LAYAK DITONTON" : review.verdict === "watchlist" ? "MASUK WATCHLIST" : "LEWATI DULU";
  const rating = review.ratingType === "editorial"
    ? `Rating PopBeez: ${review.ratingValue.toFixed(1)}/10 (penilaian redaksi)`
    : `Rating ${review.ratingSourceLabel}: ${review.ratingValue.toFixed(1)}/10 (${review.ratingAsOf})`;
  const caption = [
    `🎬 DRAMA REVIEW POPBEEZ — ${review.title}`,
    "",
    review.hook,
    "",
    `Genre: ${review.genre}${review.episodeCount ? ` · ${review.episodeCount} episode` : ""}`,
    rating,
    "",
    `VERDICT: ${verdict}`,
    review.verdictCopy,
    `Cocok untuk: ${review.audienceFit}`,
    "",
    `💬 ${review.question}`,
    "Tulis pendapatmu di kolom komentar, Beezers!",
    "",
    "#DramaReview #PopBeez",
  ].join("\n");
  if (!options.includeSources) return caption;
  const sources = buildDramaReviewSourceList(review);
  return sources ? `${caption}\n\n${sources}` : caption;
}

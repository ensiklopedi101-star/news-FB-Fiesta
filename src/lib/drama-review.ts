import { z } from "zod";
import { MANUAL_REVIEW_FOLLOW_COMMENT } from "@/lib/manual-review";
import { dramaReviewBriefSchema, type DramaReviewBrief } from "@/lib/drama-review-carousel";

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

export function parseDramaReviewRecord(rawText: string): DramaReviewRecord | null {
  try {
    const parsed = dramaReviewRecordSchema.safeParse(JSON.parse(rawText) as unknown);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function buildDramaReviewSourceList(review: DramaReviewBrief): string {
  const rows = [`Sumber fakta (${review.factSourceLabel}): ${review.factSourceUrl}`];
  if (review.ratingType === "external" && review.ratingSourceLabel && review.ratingSourceUrl) {
    rows.push(`Sumber rating (${review.ratingSourceLabel}${review.ratingAsOf ? `, ${review.ratingAsOf}` : ""}): ${review.ratingSourceUrl}`);
  }
  if (review.poster) rows.push(`Sumber poster (${review.poster.credit}): ${review.poster.sourceUrl}`);
  return rows.join("\n");
}

export function buildDramaReviewSourceComment(review: DramaReviewBrief): string {
  return `${buildDramaReviewSourceList(review)}\n\n${MANUAL_REVIEW_FOLLOW_COMMENT}`;
}

/** Caption reuses only editor-supplied copy; source and rating are attributed explicitly. */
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
  return options.includeSources ? `${caption}\n\n${buildDramaReviewSourceList(review)}` : caption;
}

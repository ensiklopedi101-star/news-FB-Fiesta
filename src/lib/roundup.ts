import type { Pillar } from "@/lib/pillars";
import { isKnownAggregatorBrandImage, isSafePublicImageUrl } from "@/lib/safe-url";

export const POPBEEZ_ROUNDUP_MIN = 4;
export const POPBEEZ_ROUNDUP_MAX = 4;

export type RoundupCandidate = { id: string; pillar: Pillar };

export type ArticleImageCandidate = {
  id: string;
  imageUrl: string | null;
  imageUrls?: string[] | null;
  manualImageUrls?: string[] | null;
};

export function selectedRoundupImage(article: {
  imageUrl: string | null;
  imageUrls?: string[] | null;
  manualImageUrls?: string[] | null;
}): string | null {
  const candidates = [article.manualImageUrls?.[0], article.imageUrl, article.imageUrls?.[0]];
  return candidates.find((url): url is string => isSafePublicImageUrl(url) && !isKnownAggregatorBrandImage(url)) ?? null;
}

/** Select one oldest-first article that has a single safe candidate image. */
export function selectSingleImageStory<T extends ArticleImageCandidate>(candidates: readonly T[]): T | null {
  return candidates.find((article) => selectedRoundupImage(article) !== null) ?? null;
}

/**
 * Select exactly four queued stories for a full-size PopBeez carousel. Fewer than
 * four eligible stories wait; extra stories stay queued for later. Pillar diversity
 * is only a soft preference. Input order is editorial priority and stays aligned
 * across each image, caption summary, headline, and source.
 */
export function roundupSlideUrls(appUrl: string, leadId: string, articleIds: readonly string[], localizedTitles: readonly string[]): string[] {
  if (articleIds.length !== POPBEEZ_ROUNDUP_MIN || articleIds[0] !== leadId || localizedTitles.length !== POPBEEZ_ROUNDUP_MIN) {
    throw new Error("Roundup image URLs require exactly four ordered article IDs and localized titles with the lead first.");
  }
  const orderedIds = articleIds.join(",");
  return articleIds.map((_, index) => {
    const query = new URLSearchParams({ roundupIds: orderedIds, slide: String(index + 1), roundupTitle: localizedTitles[index]! });
    return `${appUrl.replace(/\/$/, "")}/api/og/${leadId}?${query.toString()}`;
  });
}

/** One fixed image URL, explicitly opting out of any secondary-image composition. */
export function singleStoryImageUrls(appUrl: string, articleId: string): [string] {
  return [`${appUrl.replace(/\/$/, "")}/api/og/${articleId}?singleImage=1`];
}

export function selectRoundup<T extends RoundupCandidate>(candidates: readonly T[]): T[] | null {
  if (candidates.length < POPBEEZ_ROUNDUP_MIN) return null;

  const target = Math.min(POPBEEZ_ROUNDUP_MAX, candidates.length);
  const chosen: T[] = [];
  const remaining = [...candidates];
  while (chosen.length < target) {
    const used = new Set(chosen.map((item) => item.pillar));
    const diverseIndex = remaining.findIndex((item) => !used.has(item.pillar));
    const index = diverseIndex >= 0 ? diverseIndex : 0;
    chosen.push(remaining.splice(index, 1)[0]!);
  }
  return chosen;
}

import { isVercelBlobImageUrl } from "./og-image";

type ImageUrls = readonly (string | null | undefined)[];

function uniqueImageUrls(urls: ImageUrls): string[] {
  return [...new Set(urls
    .filter((url): url is string => typeof url === "string" && Boolean(url.trim()))
    .map((url) => url.trim()))];
}

/**
 * Keep feed selection on the first harvest, then reuse any already-persisted Blob
 * gallery on later passes. This makes harvest idempotent instead of rewriting the
 * same article images to Blob on every RSS refresh. Explicit manual selections win.
 */
export function selectHarvestImageUrls(input: {
  manualImages: ImageUrls;
  freshImages: ImageUrls;
  existingImages: ImageUrls;
}): string[] {
  const manualImages = uniqueImageUrls(input.manualImages);
  const freshImages = uniqueImageUrls(input.freshImages);
  const existingImages = uniqueImageUrls(input.existingImages);

  const usePersistedGallery = existingImages.some(isVercelBlobImageUrl);
  const selected = manualImages.length
    ? manualImages
    : usePersistedGallery
      ? existingImages
      : freshImages.length
        ? freshImages
        : existingImages;

  return selected.slice(0, manualImages.length ? 2 : 3);
}

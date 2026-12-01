import assert from "node:assert/strict";
import { test } from "node:test";
import { selectHarvestImageUrls } from "../src/lib/harvest-image-selection";

const blobOne = "https://store.public.blob.vercel-storage.com/article-images/one.jpg";
const blobTwo = "https://store.public.blob.vercel-storage.com/article-images/two.jpg";
const rssOne = "https://images.example/story-one.jpg";
const rssTwo = "https://images.example/story-two.jpg";
const rssThree = "https://images.example/story-three.jpg";

test("first harvest preserves RSS article-image selection", () => {
  assert.deepEqual(selectHarvestImageUrls({
    manualImages: [],
    freshImages: [rssOne, rssTwo, rssThree],
    existingImages: [],
  }), [rssOne, rssTwo, rssThree]);
});

test("reharvest reuses a persisted Blob gallery instead of rewriting RSS images", () => {
  assert.deepEqual(selectHarvestImageUrls({
    manualImages: [],
    freshImages: [rssOne, rssTwo],
    existingImages: [blobOne, blobOne, blobTwo],
  }), [blobOne, blobTwo]);
});

test("partially persisted galleries retain Blob URLs and can retry only missing uploads", () => {
  assert.deepEqual(selectHarvestImageUrls({
    manualImages: [],
    freshImages: [rssOne, rssTwo, rssThree],
    existingImages: [blobOne, rssTwo, rssThree],
  }), [blobOne, rssTwo, rssThree]);
});

test("manual image selection stays preferred and is capped at two images", () => {
  assert.deepEqual(selectHarvestImageUrls({
    manualImages: [rssOne, rssTwo, rssThree],
    freshImages: [blobTwo],
    existingImages: [blobOne],
  }), [rssOne, rssTwo]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { buildDramaReviewCaption, buildDramaReviewSourceComment, DRAMA_REVIEW_MARKER, parseDramaReviewRecord } from "@/lib/drama-review";
import {
  checkCommercialEditorialAssetRights,
  COMMERCIAL_REVIEW_CAROUSEL_USES,
} from "@/lib/original-visual";
import {
  DRAMA_REVIEW_ENGINE_VERSION,
  DRAMA_REVIEW_HEIGHT,
  DRAMA_REVIEW_SLIDE_COUNT,
  DRAMA_REVIEW_WIDTH,
  dramaReviewBriefSchema,
  parseDramaReviewBrief,
  renderDramaReviewCarousel,
} from "@/lib/drama-review-carousel";

const now = new Date("2026-11-16T12:00:00.000Z");
const sampleReview = {
  title: "The Glass Garden",
  hook: "Sebuah misteri keluarga dibaca lewat detail yang luput.",
  genre: "Misteri, drama",
  episodeCount: 12,
  releaseLabel: "Musim 2026",
  synopsis: "Seorang editor kembali ke kota pesisir untuk menelusuri surat-surat lama. Setiap temuan mengubah cara ia memahami hubungan keluarganya.",
  factSourceLabel: "Netflix Tudum",
  factSourceUrl: "https://www.netflix.com/tudum/articles/",
  ratingValue: 8.4,
  ratingType: "editorial" as const,
  highlights: [
    { heading: "Ritme bertahap", text: "Petunjuk dibuka pelan sehingga penonton punya ruang menyusun dugaan sendiri.", symbol: "plot" as const },
    { heading: "Suasana kuat", text: "Latar pesisir memberi tekstur visual tanpa menenggelamkan cerita utama.", symbol: "rose" as const },
    { heading: "Relasi berlapis", text: "Konflik keluarga memberi bahan diskusi setelah episode berakhir.", symbol: "heart" as const },
  ],
  analysis: "Kekuatan utama ada pada cara serial mengatur informasi, bukan hanya pada kejutan. Motif surat memberi alasan bagi tokoh untuk berbicara jujur dan membuat konflik terasa personal.",
  strength: "Motif surat mengikat misteri dengan relasi keluarga secara konsisten.",
  caveat: "Tempo awal cenderung tenang dan mungkin terasa lambat bagi penonton yang mencari aksi.",
  verdict: "recommended" as const,
  verdictCopy: "Layak dicoba bila kamu menikmati drama yang membangun misteri lewat karakter dan detail kecil.",
  audienceFit: "Penonton yang suka teka-teki pelan dan konflik keluarga.",
  question: "Petunjuk mana yang paling membuatmu penasaran?",
  atmosphere: "mystery_corridor" as const,
  symbols: ["hourglass", "rose", "heart"] as const,
};

const clearedPoster = {
  imageUrl: "https://cdn.netflix.com/images/poster-review.jpg",
  sourceUrl: "https://www.netflix.com/tudum/articles/",
  credit: "Netflix media page",
  rights: {
    assetId: "glass-garden-poster",
    sourceUrl: "https://www.netflix.com/tudum/articles/",
    rightsStatus: "cleared" as const,
    basis: "written_permission" as const,
    commercialUseAllowed: true,
    permittedUses: [...COMMERCIAL_REVIEW_CAROUSEL_USES],
    proofReference: "Internal rights ticket PB-DRAMA-12",
    reviewedBy: "editor-1",
    reviewedAt: now.toISOString(),
  },
};

test("drama review brief is strict, source-backed, single-title copy", () => {
  assert.equal(parseDramaReviewBrief(sampleReview).title, "The Glass Garden");
  assert.equal(dramaReviewBriefSchema.safeParse({ ...sampleReview, secondTitle: "Other drama" }).success, false);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...sampleReview, factSourceUrl: "https://example.com/mock" }).success, false);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...sampleReview, factSourceLabel: "CONTOH sumber" }).success, false);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...sampleReview, ratingType: "external" }).success, false);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...sampleReview, poster: { ...clearedPoster, rights: { ...clearedPoster.rights, sourceUrl: "https://www.imdb.com/" } } }).success, false);
});

test("external ratings require an attributed source and date/period", () => {
  const external = {
    ...sampleReview,
    ratingType: "external" as const,
    ratingSourceLabel: "IMDb",
    ratingSourceUrl: "https://www.imdb.com/title/tt1234567/",
    ratingAsOf: "16 November 2026",
  };
  assert.equal(parseDramaReviewBrief(external).ratingType, "external");
  assert.equal(dramaReviewBriefSchema.safeParse({ ...external, ratingSourceUrl: undefined }).success, false);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...external, ratingAsOf: "BELUM TERVERIFIKASI" }).success, false);
});

test("poster rights fail closed until commercial permission, proof, review, and all carousel scopes are recorded", () => {
  assert.deepEqual(checkCommercialEditorialAssetRights(clearedPoster.rights, { now, requiredUses: COMMERCIAL_REVIEW_CAROUSEL_USES }), { allowed: true, reasons: [] });
  const noInstagram = { ...clearedPoster.rights, permittedUses: ["facebook_publish", "blob_storage", "carousel_derivative"] };
  const partial = checkCommercialEditorialAssetRights(noInstagram, { now, requiredUses: COMMERCIAL_REVIEW_CAROUSEL_USES });
  assert.equal(partial.allowed, false);
  assert.match(partial.reasons.join(" "), /instagram_publish/);
  assert.equal(checkCommercialEditorialAssetRights({ ...clearedPoster.rights, commercialUseAllowed: false }, { now, requiredUses: COMMERCIAL_REVIEW_CAROUSEL_USES }).allowed, false);
  assert.equal(checkCommercialEditorialAssetRights({ ...clearedPoster.rights, basis: "generated" }, { now, requiredUses: COMMERCIAL_REVIEW_CAROUSEL_USES }).allowed, false);
});

test("review renderer creates six portrait slides and uses an optional poster only on the cover", async () => {
  const original = await renderDramaReviewCarousel(sampleReview, { now });
  const posterImage = await sharp({ create: { width: 48, height: 72, channels: 3, background: "#10e0a0" } }).png().toBuffer();
  const withPoster = await renderDramaReviewCarousel({ ...sampleReview, poster: clearedPoster }, { posterJpeg: posterImage, now });
  assert.equal(original.slides.length, DRAMA_REVIEW_SLIDE_COUNT);
  assert.deepEqual(original.slides.map((slide) => slide.label), ["Cover", "Informasi utama", "Alasan menonton", "Analisis PopBeez", "Verdict", "Pertanyaan Beezers"]);
  assert.equal(original.provenance.engineVersion, DRAMA_REVIEW_ENGINE_VERSION);
  assert.equal(original.provenance.posterUsed, false);
  assert.equal(withPoster.provenance.posterUsed, true);
  assert.equal(withPoster.provenance.posterRightsStatus, "cleared");
  assert.deepEqual(withPoster.provenance.sourceUrls, [sampleReview.factSourceUrl, clearedPoster.sourceUrl]);
  assert.notDeepEqual(withPoster.slides[0]?.image, original.slides[0]?.image, "cover changes when the supplied poster is included");
  for (const slide of withPoster.slides) {
    const metadata = await sharp(slide.image).metadata();
    assert.equal(metadata.format, "jpeg");
    assert.equal(metadata.width, DRAMA_REVIEW_WIDTH);
    assert.equal(metadata.height, DRAMA_REVIEW_HEIGHT);
  }
  await assert.rejects(() => renderDramaReviewCarousel({ ...sampleReview, poster: clearedPoster }, { now }), /Poster sumber harus tersedia/);
});

test("caption and first-comment source list distinguish editorial ratings from external ratings", () => {
  const editorial = parseDramaReviewBrief(sampleReview);
  const caption = buildDramaReviewCaption(editorial);
  assert.match(caption, /Rating PopBeez: 8\.4\/10/);
  assert.doesNotMatch(caption, /rating undefined/i);
  assert.match(buildDramaReviewSourceComment(editorial), /Netflix Tudum/);
  const external = parseDramaReviewBrief({
    ...sampleReview,
    ratingType: "external",
    ratingSourceLabel: "IMDb",
    ratingSourceUrl: "https://www.imdb.com/title/tt1234567/",
    ratingAsOf: "16 November 2026",
  });
  assert.match(buildDramaReviewCaption(external, { includeSources: true }), /Rating IMDb: 8\.4\/10 \(16 November 2026\)/);
  assert.match(buildDramaReviewCaption(external, { includeSources: true }), /https:\/\/www\.imdb\.com/);
});

test("drama review record parser validates persisted human-review and provenance metadata", () => {
  const record = {
    kind: DRAMA_REVIEW_MARKER,
    review: sampleReview,
    provenance: { source: "original_vectors", sourceUrls: [sampleReview.factSourceUrl] },
    humanReview: { reviewer: "Editor 1", reviewedAt: now.toISOString(), assetRightsApproved: false },
  };
  assert.equal(parseDramaReviewRecord(JSON.stringify(record))?.review.title, sampleReview.title);
  assert.equal(parseDramaReviewRecord(JSON.stringify({ ...record, kind: "wrong" })), null);
  assert.equal(parseDramaReviewRecord("not json"), null);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { buildDramaReviewCaption, buildDramaReviewSourceComment, DRAMA_REVIEW_MARKER, getDramaReviewArticleSourceUrl, parseDramaReviewRecord } from "@/lib/drama-review";
import { MANUAL_REVIEW_FOLLOW_COMMENT } from "@/lib/manual-review";
import {
  checkCommercialEditorialAssetRights,
  COMMERCIAL_REVIEW_CAROUSEL_USES,
} from "@/lib/original-visual";
import {
  DRAMA_REVIEW_ENGINE_VERSION,
  DRAMA_REVIEW_COVER_HOOK_MAX_CHARS,
  DRAMA_REVIEW_HEIGHT,
  DRAMA_REVIEW_SLIDE_COUNT,
  DRAMA_REVIEW_WIDTH,
  DRAMA_REVIEW_DESIGN_TOKENS,
  buildDramaReviewIllustrationPrompt,
  buildDramaReviewHookRewritePrompt,
  generateDramaReviewIllustration,
  inferDramaReviewGenreStyle,
  layoutDramaText,
  dramaReviewBriefSchema,
  parseDramaReviewBrief,
  renderDramaReviewCarousel,
  rewriteDramaReviewHook,
} from "@/lib/drama-review-carousel";

const now = new Date("2026-11-16T12:00:00.000Z");
const sampleReview = {
  title: "The Glass Garden",
  hook: "Sebuah misteri keluarga dibaca lewat detail yang luput.",
  genre: "Misteri, drama",
  episodeCount: 12,
  releaseLabel: "Musim 2026",
  synopsis: "Seorang editor kembali ke kota pesisir untuk menelusuri surat-surat lama. Setiap temuan mengubah cara ia memahami hubungan keluarganya.",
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

test("drama review brief is strict and no longer collects fact-source fields", () => {
  const parsed = parseDramaReviewBrief(sampleReview);
  assert.equal(parsed.title, "The Glass Garden");
  assert.equal("factSourceLabel" in parsed, false);
  assert.equal("factSourceUrl" in parsed, false);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...sampleReview, secondTitle: "Other drama" }).success, false);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...sampleReview, factSourceUrl: "https://www.netflix.com/tudum/articles/" }).success, false);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...sampleReview, factSourceLabel: "Netflix Tudum" }).success, false);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...sampleReview, ratingType: "external" }).success, false);
  assert.equal(getDramaReviewArticleSourceUrl(parsed), "");
});

test("poster cover needs only its image URL and derives provenance attribution automatically", () => {
  const posterOnly = parseDramaReviewBrief({
    ...sampleReview,
    poster: { imageUrl: "https://cdn.netflix.com/images/poster-review.jpg" },
  });
  assert.equal(posterOnly.poster?.sourceUrl, "https://cdn.netflix.com/images/poster-review.jpg");
  assert.equal(posterOnly.poster?.credit, "cdn.netflix.com");
  assert.equal(posterOnly.poster?.rights, undefined);
  assert.equal(getDramaReviewArticleSourceUrl(posterOnly), "https://cdn.netflix.com/images/poster-review.jpg");
  const attributedFromImageHost = parseDramaReviewBrief({
    ...sampleReview,
    poster: {
      imageUrl: "https://cdn.netflix.com/images/poster-review.jpg",
      sourceUrl: "https://www.netflix.com/tudum/poster-page",
      credit: "Kredit yang diisi manual",
    },
  });
  assert.equal(attributedFromImageHost.poster?.sourceUrl, "https://cdn.netflix.com/images/poster-review.jpg");
  assert.equal(attributedFromImageHost.poster?.credit, "cdn.netflix.com");
  assert.ok(buildDramaReviewSourceComment(posterOnly).includes("Sumber poster (cdn.netflix.com): https://cdn.netflix.com/images/poster-review.jpg"));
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
  assert.equal(getDramaReviewArticleSourceUrl(parseDramaReviewBrief(external)), external.ratingSourceUrl);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...external, ratingSourceUrl: undefined }).success, false);
  assert.equal(dramaReviewBriefSchema.safeParse({ ...external, ratingAsOf: "BELUM TERVERIFIKASI" }).success, false);
});

test("generic commercial asset-rights checks fail closed unless permission, proof, review, and all scopes are recorded", () => {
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
  const posterImage = await sharp({ create: { width: 480, height: 720, channels: 3, background: "#10e0a0" } }).png().toBuffer();
  const withPoster = await renderDramaReviewCarousel({ ...sampleReview, poster: clearedPoster }, { posterJpeg: posterImage, now });
  assert.equal(original.slides.length, DRAMA_REVIEW_SLIDE_COUNT);
  assert.deepEqual(original.slides.map((slide) => slide.label), ["Cover", "Informasi utama", "Alasan menonton", "Analisis PopBeez", "Verdict", "Pertanyaan Beezers"]);
  assert.equal(original.provenance.engineVersion, DRAMA_REVIEW_ENGINE_VERSION);
  assert.equal(original.provenance.posterUsed, false);
  assert.deepEqual(original.provenance.sourceUrls, []);
  assert.equal(withPoster.provenance.posterUsed, true);
  assert.equal(withPoster.provenance.posterRightsStatus, "cleared");
  assert.deepEqual(withPoster.provenance.sourceUrls, [clearedPoster.imageUrl]);
  assert.notDeepEqual(withPoster.slides[0]?.image, original.slides[0]?.image, "cover changes when the supplied poster is included");
  for (const slide of withPoster.slides) {
    const metadata = await sharp(slide.image).metadata();
    assert.equal(metadata.format, "jpeg");
    assert.equal(metadata.width, DRAMA_REVIEW_WIDTH);
    assert.equal(metadata.height, DRAMA_REVIEW_HEIGHT);
  }
  await assert.rejects(() => renderDramaReviewCarousel({ ...sampleReview, poster: clearedPoster }, { now }), /Poster sumber harus tersedia/);
  const landscapePoster = await sharp({ create: { width: 720, height: 480, channels: 3, background: "#1f2940" } }).png().toBuffer();
  await assert.rejects(
    () => renderDramaReviewCarousel({ ...sampleReview, poster: clearedPoster }, { posterJpeg: landscapePoster, now }),
    /harus berupa gambar portrait yang valid/,
  );
});

test("optional episode and release data reflow without reserving empty information slots", async () => {
  const rendered = await renderDramaReviewCarousel({ ...sampleReview, episodeCount: undefined, releaseLabel: "" }, { now });
  assert.equal(rendered.slides.length, DRAMA_REVIEW_SLIDE_COUNT);
  for (const slide of rendered.slides) {
    const metadata = await sharp(slide.image).metadata();
    assert.equal(metadata.width, DRAMA_REVIEW_WIDTH);
    assert.equal(metadata.height, DRAMA_REVIEW_HEIGHT);
  }
});

test("cinematic design tokens keep the POPBEEZ palette and generous portrait safe area", () => {
  assert.equal(DRAMA_REVIEW_DESIGN_TOKENS.colors.black, "#101014");
  assert.equal(DRAMA_REVIEW_DESIGN_TOKENS.colors.pink, "#E74791");
  assert.equal(DRAMA_REVIEW_DESIGN_TOKENS.colors.white, "#FFFFFF");
  assert.equal(DRAMA_REVIEW_DESIGN_TOKENS.colors.yellow, "#FFD84D");
  assert.equal(DRAMA_REVIEW_DESIGN_TOKENS.layout.hero.width * DRAMA_REVIEW_DESIGN_TOKENS.layout.hero.height > 300_000, true);
});

test("text layout wraps every word, fits measured bounds, and fails rather than truncating", () => {
  const copy = "Sebuah misteri keluarga berubah ketika surat lama membuka rahasia yang selama ini tersembunyi.";
  const layout = layoutDramaText(copy, { width: 280, height: 112, fontSize: 22, minFontSize: 15, maxLines: 5, label: "Hook" });
  assert.equal(layout.lines.join(" "), copy);
  assert.ok(layout.lines.length <= 5);
  assert.ok(layout.height <= 112);
  assert.doesNotMatch(layout.lines.join(" "), /…/);
  assert.throws(() => layoutDramaText("teks ".repeat(80), { width: 80, height: 20, fontSize: 16, minFontSize: 16, maxLines: 1, label: "judul" }), /tidak muat di area desain tanpa dipotong/);
});

test("long cover hooks get a provenance-ready rewrite suggestion or fail closed", async () => {
  const hook = "Ketika satu surat lama ditemukan kembali, rahasia keluarga yang disimpan selama puluhan tahun mulai mengubah semua hubungan mereka.";
  assert.ok(hook.length > DRAMA_REVIEW_COVER_HOOK_MAX_CHARS);
  const prompt = buildDramaReviewHookRewritePrompt(hook);
  assert.match(prompt, new RegExp(`at most ${DRAMA_REVIEW_COVER_HOOK_MAX_CHARS} characters`));
  assert.match(prompt, /Preserve the exact meaning and tone/i);
  assert.match(prompt, /NEEDS_EDITOR/);

  let called = false;
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    called = true;
    assert.match(String(init?.body ?? ""), /Ketika satu surat lama/);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Surat lama membuka rahasia keluarga yang mengubah hubungan mereka." }] } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  const suggestion = await rewriteDramaReviewHook({ hook, apiKey: "test-key", model: "test-text-model", fetchImpl });
  assert.equal(called, true);
  assert.equal(suggestion?.model, "test-text-model");
  assert.ok((suggestion?.text.length ?? Infinity) <= DRAMA_REVIEW_COVER_HOOK_MAX_CHARS);
  assert.ok(suggestion?.promptSha256);
  assert.equal(await rewriteDramaReviewHook({ hook: "Hook yang sudah ringkas.", apiKey: "test-key", fetchImpl }), null);

  const unsafeRewriteFetch = (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "NEEDS_EDITOR" }] } }] }), { status: 200 })) as typeof fetch;
  assert.equal(await rewriteDramaReviewHook({ hook, apiKey: "test-key", fetchImpl: unsafeRewriteFetch }), null);
  const overlongFetch = (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "x".repeat(DRAMA_REVIEW_COVER_HOOK_MAX_CHARS + 1) }] } }] }), { status: 200 })) as typeof fetch;
  assert.equal(await rewriteDramaReviewHook({ hook, apiKey: "test-key", fetchImpl: overlongFetch }), null);
});

test("AI illustration prompt creates an asset only and receives genre style rather than review copy", async () => {
  const style = inferDramaReviewGenreStyle("Romance, Period");
  assert.equal(style, "romance");
  assert.equal(inferDramaReviewGenreStyle("Sejarah, Romansa, Misteri, dan Perang"), "period");
  const prompt = buildDramaReviewIllustrationPrompt({ genreStyle: style, atmosphere: "palace" });
  assert.match(prompt, /premium cinematic editorial illustration asset/i);
  assert.match(prompt, /No text, letters, numbers, logos, ratings, labels, frames/i);
  assert.match(prompt, /actor, performer, face, recognizable character/i);
  assert.doesNotMatch(prompt, /The Glass Garden|Sebuah misteri|8\.4/);

  const art = await sharp({ create: { width: 512, height: 768, channels: 3, background: "#56213b" } }).png().toBuffer();
  let sentBody = "";
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    sentBody = String(init?.body ?? "");
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: art.toString("base64") } }] } }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const generated = await generateDramaReviewIllustration({ genre: "Misteri, drama", atmosphere: "mystery_corridor", apiKey: "test-key", now, fetchImpl });
  assert.ok(generated);
  assert.equal(generated?.promptVersion, "popbeez-cinematic-drama-art-v1");
  assert.ok(generated?.imageSha256);
  assert.doesNotMatch(sentBody, /The Glass Garden|Sebuah misteri|factSourceUrl|ratingValue|actor name/i);
  const metadata = await sharp(generated!.bytes).metadata();
  assert.equal(metadata.width, 720);
  assert.equal(metadata.height, 1080);
  assert.equal(metadata.format, "jpeg");
  const rendered = await renderDramaReviewCarousel(sampleReview, { heroIllustration: generated!, now });
  assert.equal(rendered.provenance.heroVisualSource, "ai_generated_illustration");
  assert.equal(rendered.provenance.commercialTermsReviewRequired, true);
  assert.equal(rendered.provenance.heroImageSha256.length, 64);
});

test("captions and comments omit fact-source links but retain external rating attribution", () => {
  const editorial = parseDramaReviewBrief(sampleReview);
  const caption = buildDramaReviewCaption(editorial, { includeSources: true });
  assert.equal(caption, buildDramaReviewCaption(editorial));
  assert.match(caption, /Rating PopBeez: 8\.4\/10/);
  assert.doesNotMatch(caption, /rating undefined|Sumber fakta|netflix\.com/i);
  assert.equal(buildDramaReviewSourceComment(editorial), MANUAL_REVIEW_FOLLOW_COMMENT);
  const external = parseDramaReviewBrief({
    ...sampleReview,
    ratingType: "external",
    ratingSourceLabel: "IMDb",
    ratingSourceUrl: "https://www.imdb.com/title/tt1234567/",
    ratingAsOf: "16 November 2026",
  });
  assert.match(buildDramaReviewCaption(external, { includeSources: true }), /Rating IMDb: 8\.4\/10 \(16 November 2026\)/);
  assert.match(buildDramaReviewCaption(external, { includeSources: true }), /https:\/\/www\.imdb\.com/);
  assert.match(buildDramaReviewSourceComment(external), /Sumber rating \(IMDb, 16 November 2026\): https:\/\/www\.imdb\.com/);
});

test("drama review record parser strips legacy fact-source fields while validating review metadata", () => {
  const record = {
    kind: DRAMA_REVIEW_MARKER,
    review: {
      ...sampleReview,
      factSourceLabel: "Netflix Tudum",
      factSourceUrl: "https://www.netflix.com/tudum/articles/",
    },
    provenance: { source: "original_vectors", sourceUrls: ["https://www.netflix.com/tudum/articles/"] },
    humanReview: { reviewer: "Editor 1", reviewedAt: now.toISOString(), assetRightsApproved: false },
  };
  const parsed = parseDramaReviewRecord(JSON.stringify(record));
  assert.equal(parsed?.review.title, sampleReview.title);
  assert.equal("factSourceLabel" in (parsed?.review ?? {}), false);
  assert.equal("factSourceUrl" in (parsed?.review ?? {}), false);
  assert.deepEqual(parsed?.provenance.sourceUrls, []);
  assert.equal(parsed ? buildDramaReviewSourceComment(parsed.review) : "", MANUAL_REVIEW_FOLLOW_COMMENT);
  assert.equal(parseDramaReviewRecord(JSON.stringify({ ...record, kind: "wrong" })), null);
  assert.equal(parseDramaReviewRecord("not json"), null);
});

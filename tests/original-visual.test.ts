import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {
  buildOriginalIllustrationPrompt,
  buildOriginalVisualSvg,
  checkCommercialActorPhotoRights,
  COMMERCIAL_ACTOR_PHOTO_USES,
  generateAiIllustrationBackground,
  generateOriginalEditorialVisual,
  originalVisualBriefSchema,
  ORIGINAL_VISUAL_ATMOSPHERES,
  parseOriginalVisualBrief,
} from "@/lib/original-visual-engine";

const now = new Date("2026-11-16T12:00:00.000Z");

const baseBrief = {
  headline: "Kenapa kisah ini ramai dibahas?",
  subtitle: "Konteks ringkas yang sudah diperiksa editor.",
  atmosphere: "palace",
  symbols: ["crown", "love_letter"],
} as const;

function dataBrief(data: Record<string, unknown>) {
  return { ...baseBrief, data };
}

function sourceFields() {
  return { sourceLabel: "Sumber data terverifikasi", sourceUrl: "https://www.imdb.com/title/tt0000000/" };
}

test("original visual brief is strict and never accepts a photo, poster, or reference image", () => {
  assert.equal(parseOriginalVisualBrief(baseBrief).atmosphere, "palace");
  assert.deepEqual(parseOriginalVisualBrief({ ...baseBrief, symbols: [] }).symbols, [], "typography-only layouts may omit symbols");
  assert.equal(originalVisualBriefSchema.safeParse({ ...baseBrief, posterUrl: "https://example.com/poster.jpg" }).success, false);
  assert.equal(originalVisualBriefSchema.safeParse({ ...baseBrief, actorPhoto: "https://example.com/actor.jpg" }).success, false);
  assert.equal(originalVisualBriefSchema.safeParse({ ...baseBrief, data: { kind: "stats", sourceLabel: "Sumber", sourceUrl: "http://example.com" } }).success, false);
});

test("typography and vector symbols are original, legible SVG and always label the result Ilustrasi", () => {
  const svg = buildOriginalVisualSvg({ ...baseBrief, headline: "<script>& headline" });
  assert.match(svg, /&lt;script&gt;&amp;/);
  assert.match(svg, />headline</);
  assert.doesNotMatch(svg, /<script>/);
  assert.match(svg, /ILUSTRASI/);
  assert.match(svg, /KOMPOSISI EDITORIAL ORIGINAL/);
  assert.match(svg, /viewBox="0 0 1080 1080"/);
});

test("each selectable atmosphere has an original symbolic vector backdrop", () => {
  for (const atmosphere of ORIGINAL_VISUAL_ATMOSPHERES) {
    const svg = buildOriginalVisualSvg({ ...baseBrief, atmosphere, symbols: [] });
    assert.match(svg, /width="1080" height="1080"/);
    assert.match(svg, /ILUSTRASI/);
  }
});

test("rating, ranking, comparison, timeline, stats, and infographic each require sourced editor data", () => {
  const cases = [
    { kind: "rating", scaleMax: 10, items: [{ label: "Judul A", value: 9.1 }, { label: "Judul B", value: 8.6 }] },
    { kind: "ranking", items: [{ rank: 1, label: "Pilihan A" }, { rank: 2, label: "Pilihan B" }] },
    { kind: "comparison", leftLabel: "A", rightLabel: "B", items: [{ label: "Metrik", leftValue: 8, rightValue: 11 }] },
    { kind: "timeline", events: [{ dateLabel: "2024", label: "Peristiwa A" }, { dateLabel: "2025", label: "Peristiwa B" }] },
    { kind: "stats", items: [{ label: "Angka", value: "120" }] },
    { kind: "infographic", items: [{ label: "Tahap", value: "Terverifikasi", symbol: "key" }] },
  ];

  for (const data of cases) {
    const brief = dataBrief({ ...data, ...sourceFields() });
    const parsed = parseOriginalVisualBrief(brief);
    assert.ok(parsed.data);
    const svg = buildOriginalVisualSvg(brief);
    assert.match(svg, /Sumber data terverifikasi/);
    assert.match(svg, /ILUSTRASI/);
  }

  assert.equal(originalVisualBriefSchema.safeParse(dataBrief({
    kind: "rating", scaleMax: 10, items: [{ label: "Rating", value: 11 }], ...sourceFields(),
  })).success, false);
  assert.equal(originalVisualBriefSchema.safeParse(dataBrief({
    kind: "ranking", items: [{ rank: 1, label: "A" }, { rank: 1, label: "B" }], ...sourceFields(),
  })).success, false);
  assert.equal(originalVisualBriefSchema.safeParse(dataBrief({
    kind: "comparison", leftLabel: "A", rightLabel: "a", items: [{ label: "Metrik", leftValue: 1, rightValue: 2 }], ...sourceFields(),
  })).success, false);
  assert.equal(originalVisualBriefSchema.safeParse(dataBrief({
    kind: "stats", items: [{ label: "Angka", value: "99" }], sourceLabel: "No URL",
  })).success, false);
  assert.equal(originalVisualBriefSchema.safeParse(dataBrief({
    kind: "stats", items: [{ label: "Angka", value: "99" }], sourceLabel: "Sumber contoh", sourceUrl: "https://example.com/stats",
  })).success, false);
  assert.equal(originalVisualBriefSchema.safeParse(dataBrief({
    kind: "stats", items: [{ label: "Angka", value: "99" }], sourceLabel: "CONTOH DATA", sourceUrl: "https://www.imdb.com/title/tt0000000/",
  })).success, false);
});

test("AI illustration prompt is assembled from safe enums only and forbids scenes, people, and existing work", () => {
  const prompt = buildOriginalIllustrationPrompt({ atmosphere: "mystery_corridor", symbols: ["key", "flower"] });
  assert.match(prompt, /not a photograph/i);
  assert.match(prompt, /Do not depict people, faces, performers, actors, celebrities/i);
  assert.match(prompt, /Do not recreate or imitate any existing poster/i);
  assert.match(prompt, /not a claim that it depicts an original scene/i);
  assert.doesNotMatch(prompt, /Kenapa kisah ini|actor name|poster URL/i);
});

test("AI background generation sends no headline/source/image and records reproducible provenance", async () => {
  const tinyPng = await sharp({ create: { width: 24, height: 24, channels: 3, background: "#493257" } }).png().toBuffer();
  let sentBody = "";
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    sentBody = String(init?.body ?? "");
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: tinyPng.toString("base64") } }] } }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  const background = await generateAiIllustrationBackground({
    atmosphere: "rain",
    symbols: ["antique_clock"],
    apiKey: "test-key",
    now,
    fetchImpl,
  });
  assert.ok(background);
  assert.equal(background?.generatedAt, now.toISOString());
  assert.equal(background?.promptVersion, "abstract-background-v1");
  assert.ok(background?.promptSha256);
  assert.ok(background?.backgroundSha256);
  assert.doesNotMatch(sentBody, /Kenapa kisah ini|example\.com|sourceUrl|imageUrl/i);
  const metadata = await sharp(background!.bytes).metadata();
  assert.equal(metadata.width, 1080);
  assert.equal(metadata.height, 1080);
});

test("AI is optional and render falls back to original vectors with clear provenance", async () => {
  const generated = await generateOriginalEditorialVisual(baseBrief, { useAiBackground: true, apiKey: "" , now });
  const metadata = await sharp(generated.image).metadata();
  assert.equal(metadata.width, 1080);
  assert.equal(metadata.height, 1080);
  assert.equal(metadata.format, "jpeg");
  assert.equal(generated.provenance.source, "popbeez_vector");
  assert.equal(generated.provenance.sourcePhotoUsed, false);
  assert.equal(generated.provenance.actorPhotoUsed, false);
  assert.equal(generated.provenance.existingPosterUsed, false);
  assert.equal(generated.provenance.illustrationLabel, "ILUSTRASI");
  assert.equal(generated.provenance.requiresHumanVisualReview, true);
});

test("AI illustration composition carries provider-terms review provenance", async () => {
  const tinyPng = await sharp({ create: { width: 12, height: 12, channels: 3, background: "#223344" } }).png().toBuffer();
  const fetchImpl = (async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ inline_data: { mime_type: "image/png", data: tinyPng.toString("base64") } }] } }],
  }), { status: 200 })) as unknown as typeof fetch;
  const generated = await generateOriginalEditorialVisual(baseBrief, { useAiBackground: true, apiKey: "test", fetchImpl, now });
  assert.equal(generated.provenance.source, "ai_generated_background");
  assert.equal(generated.provenance.commercialTermsReviewRequired, true);
  assert.equal(generated.provenance.aiModel, "gemini-2.5-flash-image");
  assert.equal(generated.provenance.generatedAt, now.toISOString());
  assert.equal(generated.provenance.sourcePhotoUsed, false);
});

test("commercial actor photos fail closed unless rights, commercial scope, proof, review, and uses are present", () => {
  const cleared = {
    assetId: "sha256:actor-photo",
    sourceUrl: "https://images.example.com/actor.jpg",
    rightsStatus: "cleared",
    basis: "written_permission",
    commercialUseAllowed: true,
    permittedUses: [...COMMERCIAL_ACTOR_PHOTO_USES],
    proofReference: "internal-rights-record:42",
    reviewedBy: "editor-1",
    reviewedAt: "2026-11-16T10:00:00.000Z",
    expiresAt: "2027-11-16T10:00:00.000Z",
  };
  assert.deepEqual(checkCommercialActorPhotoRights(cleared, { now }), { allowed: true, reasons: [] });

  const missingCommercialConsent = { ...cleared, commercialUseAllowed: undefined };
  const denied = checkCommercialActorPhotoRights(missingCommercialConsent, { now });
  assert.equal(denied.allowed, false);
  assert.ok(denied.reasons.some((reason) => /komersial/i.test(reason)));

  const missingChannelScope = { ...cleared, permittedUses: ["facebook_publish", "blob_storage", "carousel_derivative"] };
  const partial = checkCommercialActorPhotoRights(missingChannelScope, { now });
  assert.equal(partial.allowed, false);
  assert.ok(partial.reasons.some((reason) => /instagram_publish/.test(reason)));

  const generatedPhoto = { ...cleared, basis: "generated" };
  assert.equal(checkCommercialActorPhotoRights(generatedPhoto, { now }).allowed, false);
  const expired = { ...cleared, expiresAt: "2026-11-16T11:59:59.000Z" };
  assert.ok(checkCommercialActorPhotoRights(expired, { now }).reasons.some((reason) => /kedaluwarsa/i.test(reason)));
  assert.equal(checkCommercialActorPhotoRights({ ...cleared, rightsStatus: "unknown" }, { now }).allowed, false);
});

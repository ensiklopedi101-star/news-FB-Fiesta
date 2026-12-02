import { createHash, randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { put } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAuthorized } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { articles } from "@/lib/schema";
import { saveEditorialDraft, claimEditorialDraft, finishEditorialDraft } from "@/lib/editorial-drafts";
import { fetchOgImageJpeg } from "@/lib/og-image";
import { manualImageReferer } from "@/lib/manual-review";
import { checkCommercialEditorialAssetRights, COMMERCIAL_REVIEW_CAROUSEL_USES } from "@/lib/original-visual";
import { BufferEnqueueOutcomeUnknownError } from "@/lib/buffer-api";
import { addPageComment, FacebookPublishOutcomeUnknownError } from "@/lib/facebook";
import { isInstagramPublishingEnabled, publishInstagramPost } from "@/lib/instagram";
import { publishPost, usesDirectFacebookPublishing } from "@/lib/publisher";
import { DRAMA_REVIEW_COVER_HOOK_MAX_CHARS, DRAMA_REVIEW_PROMPT_VERSION, generateDramaReviewIllustration, rewriteDramaReviewHook, dramaReviewBriefSchema, parseDramaReviewBrief, renderDramaReviewCarousel } from "@/lib/drama-review-carousel";
import { buildDramaReviewCaption, buildDramaReviewSourceComment, DRAMA_REVIEW_MARKER, DRAMA_REVIEW_SOURCE_NAME } from "@/lib/drama-review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const commandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview"), review: z.unknown(), useAiIllustration: z.boolean().default(false) }).strict(),
  z.object({
    action: z.literal("publish"),
    draftId: z.string().regex(/^[0-9a-f-]{36}$/i),
    confirmHumanReviewed: z.literal(true),
    confirmAssetRights: z.literal(true).optional(),
    confirmAiTerms: z.literal(true).optional(),
    reviewer: z.string().trim().min(2).max(100),
  }).strict(),
]);
const draftPayloadSchema = z.object({
  review: dramaReviewBriefSchema,
  posterSha256: z.string().regex(/^[0-9a-f]{64}$/i).nullable(),
  hookRewrite: z.object({
    original: z.string().min(8).max(150),
    text: z.string().min(8).max(DRAMA_REVIEW_COVER_HOOK_MAX_CHARS),
    model: z.string().trim().min(1).max(120),
    promptSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  }).strict().optional(),
  heroIllustration: z.object({
    data: z.string().min(32).max(6_000_000),
    model: z.string().trim().min(1).max(120),
    promptVersion: z.literal(DRAMA_REVIEW_PROMPT_VERSION),
    promptSha256: z.string().regex(/^[0-9a-f]{64}$/i),
    generatedAt: z.string().datetime(),
    imageSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  }).strict().optional(),
}).strict();

async function fetchPosterBytes(review: ReturnType<typeof parseDramaReviewBrief>): Promise<Buffer | null> {
  if (!review.poster) return null;
  const bytes = await fetchOgImageJpeg(review.poster.imageUrl, manualImageReferer(review.poster.sourceUrl));
  if (!bytes) throw new Error("Poster tidak dapat diunduh atau formatnya tidak didukung. Periksa URL gambar dan sumbernya.");
  return bytes;
}

function previewDataUrls(images: Array<{ number: number; label: string; image: Buffer }>) {
  return images.map((slide) => `data:image/jpeg;base64,${slide.image.toString("base64")}`);
}

async function preview(reviewValue: unknown, useAiIllustration: boolean) {
  let review: ReturnType<typeof parseDramaReviewBrief>;
  try {
    review = parseDramaReviewBrief(reviewValue);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Data review drama tidak valid." }, { status: 400 });
  }
  const originalHook = review.hook;
  if (review.poster && useAiIllustration) {
    return NextResponse.json({ error: "Pilih poster atau ilustrasi AI sebagai visual cover, bukan keduanya." }, { status: 400 });
  }

  try {
    const [hookRewrite, posterBytes, heroIllustration] = await Promise.all([
      originalHook.length > DRAMA_REVIEW_COVER_HOOK_MAX_CHARS
        ? rewriteDramaReviewHook({ hook: originalHook })
        : Promise.resolve(null),
      fetchPosterBytes(review),
      useAiIllustration
        ? generateDramaReviewIllustration({ genre: review.genre, atmosphere: review.atmosphere })
        : Promise.resolve(null),
    ]);
    if (originalHook.length > DRAMA_REVIEW_COVER_HOOK_MAX_CHARS && !hookRewrite) {
      return NextResponse.json({ error: `Hook melebihi ${DRAMA_REVIEW_COVER_HOOK_MAX_CHARS} karakter dan tidak dapat diringkas aman. Ringkas manual lalu buat preview lagi.` }, { status: 422 });
    }
    if (hookRewrite) review = parseDramaReviewBrief({ ...review, hook: hookRewrite.text });
    const posterSha256 = posterBytes ? createHash("sha256").update(posterBytes).digest("hex") : null;
    const rendered = await renderDramaReviewCarousel(review, { posterJpeg: posterBytes, heroIllustration });
    const draft = await saveEditorialDraft({
      kind: "drama_review",
      payload: {
        review,
        posterSha256,
        ...(hookRewrite ? { hookRewrite: { original: originalHook, ...hookRewrite } } : {}),
        ...(heroIllustration ? {
          heroIllustration: {
            data: heroIllustration.bytes.toString("base64"),
            model: heroIllustration.model,
            promptVersion: heroIllustration.promptVersion,
            promptSha256: heroIllustration.promptSha256,
            generatedAt: heroIllustration.generatedAt,
            imageSha256: heroIllustration.imageSha256,
          },
        } : {}),
      },
    });
    const rights = review.poster
      ? checkCommercialEditorialAssetRights(review.poster.rights, { requiredUses: COMMERCIAL_REVIEW_CAROUSEL_USES })
      : null;
    const aiFallback = useAiIllustration && !heroIllustration;
    return NextResponse.json({
      ok: true,
      draftId: draft.id,
      expiresAt: draft.expiresAt.toISOString(),
      title: review.title,
      ...(hookRewrite ? { hookRewrite: { original: originalHook, text: hookRewrite.text, model: hookRewrite.model } } : {}),
      previewImages: previewDataUrls(rendered.slides),
      provenance: {
        ...rendered.provenance,
        ...(posterSha256 ? { posterSha256 } : {}),
        ...(hookRewrite ? { hookRewrite: { original: originalHook, text: hookRewrite.text, model: hookRewrite.model, promptSha256: hookRewrite.promptSha256 } } : {}),
      },
      rights,
      aiFallback,
      publishable: !review.poster || Boolean(rights?.allowed),
      warning: review.poster && !rights?.allowed
        ? "Poster tampil hanya pada preview; publikasi tetap terkunci sampai izin, bukti, dan seluruh cakupan penggunaan diperiksa."
        : aiFallback
          ? "Provider ilustrasi AI tidak tersedia; cover memakai ilustrasi vektor sinematik orisinal. Tinjau seluruh fakta dan slide sebelum publikasi."
          : "Pratinjau tersimpan sebagai draf. Fakta, sumber, rating, dan visual tetap memerlukan review manusia sebelum publikasi.",
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Gagal merender pratinjau review drama." }, { status: 422 });
  }
}

async function failDraft(draftId: string, message: string, status = 409) {
  await finishEditorialDraft({ id: draftId, status: "failed", errorMessage: message }).catch(() => undefined);
  return NextResponse.json({ error: message }, { status });
}

async function publishPreview(command: Extract<z.infer<typeof commandSchema>, { action: "publish" }>) {
  let draft;
  try {
    draft = await claimEditorialDraft(command.draftId, "drama_review");
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Draf review tidak dapat dibuka." }, { status: 503 });
  }
  if (!draft) return NextResponse.json({ error: "Draf review sudah digunakan atau kedaluwarsa. Buat pratinjau baru." }, { status: 409 });

  const persistedPayload = draftPayloadSchema.safeParse(draft.payload);
  if (!persistedPayload.success) return failDraft(command.draftId, "Payload draf review tidak valid.");
  const { review, posterSha256, hookRewrite, heroIllustration: storedHero } = persistedPayload.data;
  if ((hookRewrite && (hookRewrite.text !== review.hook || hookRewrite.original.length <= DRAMA_REVIEW_COVER_HOOK_MAX_CHARS))
    || (!hookRewrite && review.hook.length > DRAMA_REVIEW_COVER_HOOK_MAX_CHARS)) {
    return failDraft(command.draftId, "Provenance ringkasan hook tidak konsisten dengan review yang disimpan.");
  }
  if (Boolean(review.poster) !== Boolean(posterSha256)) {
    return failDraft(command.draftId, "Checksum poster draf tidak cocok. Buat pratinjau baru.");
  }

  let heroIllustration: Awaited<ReturnType<typeof generateDramaReviewIllustration>> = null;
  if (storedHero) {
    if (review.poster) return failDraft(command.draftId, "Draf tidak boleh mencampur poster dan ilustrasi AI.");
    const bytes = Buffer.from(storedHero.data, "base64");
    if (bytes.byteLength === 0 || bytes.byteLength > 4_000_000 || bytes.toString("base64") !== storedHero.data) {
      return failDraft(command.draftId, "Aset ilustrasi AI draf tidak valid.");
    }
    const actualHash = createHash("sha256").update(bytes).digest("hex");
    if (actualHash !== storedHero.imageSha256) return failDraft(command.draftId, "Checksum ilustrasi berubah sejak preview dibuat.");
    if (command.confirmAiTerms !== true) return failDraft(command.draftId, "Konfirmasi ketentuan komersial ilustrasi AI belum dicatat.");
    heroIllustration = {
      bytes,
      model: storedHero.model,
      promptVersion: storedHero.promptVersion,
      promptSha256: storedHero.promptSha256,
      generatedAt: storedHero.generatedAt,
      imageSha256: storedHero.imageSha256,
    };
  }

  let rightsDecision = null;
  if (review.poster) {
    if (command.confirmAssetRights !== true) return failDraft(command.draftId, "Persetujuan editor untuk hak poster belum dicatat.");
    rightsDecision = checkCommercialEditorialAssetRights(review.poster.rights, { requiredUses: COMMERCIAL_REVIEW_CAROUSEL_USES });
    if (!rightsDecision.allowed) {
      await finishEditorialDraft({ id: command.draftId, status: "failed", errorMessage: rightsDecision.reasons.join(" ").slice(0, 1_000) }).catch(() => undefined);
      return NextResponse.json({ error: "Hak poster belum memenuhi syarat publikasi.", reasons: rightsDecision.reasons }, { status: 409 });
    }
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (!token) return failDraft(command.draftId, "BLOB_READ_WRITE_TOKEN belum diatur; slide review tidak dapat disimpan.", 503);

  let posterBytes: Buffer | null;
  let rendered: Awaited<ReturnType<typeof renderDramaReviewCarousel>>;
  try {
    posterBytes = await fetchPosterBytes(review);
    const currentPosterSha256 = posterBytes ? createHash("sha256").update(posterBytes).digest("hex") : null;
    if (currentPosterSha256 !== posterSha256) {
      return failDraft(command.draftId, "Poster berubah sejak pratinjau dibuat. Buat pratinjau baru agar editor menilai aset yang sama.");
    }
    rendered = await renderDramaReviewCarousel(review, { posterJpeg: posterBytes, heroIllustration });
  } catch (error) {
    return failDraft(command.draftId, error instanceof Error ? error.message : "Gagal merender ulang review.", 422);
  }

  const id = randomUUID();
  const createdAt = new Date();
  let imageUrls: string[];
  try {
    const uploaded = await Promise.all(rendered.slides.map(async (slide) => {
      const blob = await put(`editorial/drama-review/${id}/slide-${slide.number}.jpg`, slide.image, {
        access: "public",
        addRandomSuffix: false,
        contentType: "image/jpeg",
        token,
      });
      return { number: slide.number, url: blob.url };
    }));
    imageUrls = uploaded.sort((a, b) => a.number - b.number).map((slide) => slide.url);
  } catch (error) {
    return failDraft(command.draftId, error instanceof Error ? `Gagal menyimpan aset carousel: ${error.message}` : "Gagal menyimpan aset carousel.", 502);
  }

  const directFacebook = usesDirectFacebookPublishing("entertainment");
  const caption = buildDramaReviewCaption(review, { includeSources: !directFacebook });
  const instagramCaption = buildDramaReviewCaption(review, { includeSources: true });
  const sourceComment = buildDramaReviewSourceComment(review);
  const reviewer = command.reviewer.trim();
  const humanReview = {
    reviewer,
    reviewedAt: createdAt.toISOString(),
    assetRightsApproved: review.poster ? Boolean(rightsDecision?.allowed) : false,
    aiCommercialTermsReviewed: Boolean(heroIllustration && command.confirmAiTerms),
  };
  const provenance = {
    ...rendered.provenance,
    ...(posterSha256 ? { posterSha256 } : {}),
    ...(hookRewrite ? { hookRewrite: { original: hookRewrite.original, text: hookRewrite.text, model: hookRewrite.model, promptSha256: hookRewrite.promptSha256 } } : {}),
    humanReview,
  };
  const serializedReview = JSON.stringify({ kind: DRAMA_REVIEW_MARKER, review, provenance, humanReview });
  let articleInserted = false;
  let acceptedPublish: Awaited<ReturnType<typeof publishPost>> | null = null;

  try {
    const db = getDb();
    await db.insert(articles).values({
      id,
      sourceName: DRAMA_REVIEW_SOURCE_NAME,
      category: "DRAMA",
      pageKey: "entertainment",
      sourceUrl: review.factSourceUrl,
      urlHash: createHash("sha256").update(`drama-review:${id}`).digest("hex"),
      title: review.title,
      originalTitle: review.title,
      rawText: serializedReview,
      imageUrl: imageUrls[0]!,
      imageUrls,
      caption,
      pillar: "analysis",
      segment: "drama_review",
      contentFormat: "carousel",
      status: "processing",
      postFormat: "carousel",
      facebookPostId: `${directFacebook ? "facebook" : "buffer"}:pending:${id}`,
      createdAt,
      updatedAt: createdAt,
    });
    articleInserted = true;

    const result = await publishPost({ pageKey: "entertainment", imageUrl: imageUrls[0]!, imageUrls, caption });
    acceptedPublish = result;
    if (result.provider === "facebook") {
      await db.update(articles).set({
        status: "published",
        postFormat: result.mediaFormat,
        contentFormat: result.mediaFormat === "carousel" ? "carousel" : "single_image",
        facebookPostId: result.postId,
        publishedAt: new Date(),
        updatedAt: new Date(),
        errorMessage: null,
      }).where(eq(articles.id, id));

      let commentNote = "";
      try {
        await addPageComment("entertainment", result.postId, sourceComment);
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Komentar sumber gagal dikirim.";
        commentNote = `Komentar sumber Facebook gagal: ${detail.slice(0, 160)}`;
        await db.update(articles).set({ errorMessage: `Posting berhasil; komentar sumber gagal: ${detail}`.slice(0, 1_000), updatedAt: new Date() }).where(eq(articles.id, id));
      }

      let instagramNote = "";
      if (isInstagramPublishingEnabled()) {
        try {
          await publishInstagramPost({ imageUrls, caption: instagramCaption });
        } catch (error) {
          const detail = error instanceof Error ? error.message : "Instagram gagal.";
          instagramNote = `Instagram belum terkirim: ${detail.slice(0, 160)}`;
          await db.update(articles).set({ errorMessage: `Posting Facebook berhasil; Instagram gagal: ${detail}`.slice(0, 1_000), updatedAt: new Date() }).where(eq(articles.id, id));
        }
      }
      await finishEditorialDraft({ id: command.draftId, status: "published", resultId: id });
      const detail = [commentNote, instagramNote].filter(Boolean).join(" ");
      return NextResponse.json({ ok: true, id, title: review.title, mediaFormat: result.mediaFormat, provider: result.provider, detail: detail || undefined }, { status: 201 });
    }

    await db.update(articles).set({
      status: "ready",
      postFormat: result.mediaFormat,
      contentFormat: result.mediaFormat === "carousel" ? "carousel" : "single_image",
      facebookPostId: `buffer:${result.postId}`,
      updatedAt: new Date(),
      errorMessage: result.mediaFormat === "single"
        ? "Buffer menerima cover saja; keenam slide tetap tersimpan pada aset carousel editorial."
        : null,
    }).where(eq(articles.id, id));
    await finishEditorialDraft({ id: command.draftId, status: "submitted", resultId: id });
    return NextResponse.json({ ok: true, id, title: review.title, mediaFormat: result.mediaFormat, provider: result.provider }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal mengirim review ke jalur publikasi.";
    if (acceptedPublish) {
      const accepted = acceptedPublish;
      const published = accepted.provider === "facebook";
      const updatedAt = new Date();
      const trackingRow = {
        status: published ? "published" as const : "ready" as const,
        postFormat: accepted.mediaFormat,
        facebookPostId: published ? accepted.postId : `buffer:${accepted.postId}`,
        ...(published ? { publishedAt: updatedAt } : {}),
        errorMessage: `Penerbitan sudah dikonfirmasi, tetapi pencatatan lanjutan gagal: ${message}`.slice(0, 1_000),
        updatedAt,
      };
      await getDb().update(articles).set({
        ...trackingRow,
        contentFormat: accepted.mediaFormat === "carousel" ? "carousel" : "single_image",
      }).where(eq(articles.id, id)).catch(async () => {
        await getDb().update(articles).set(trackingRow).where(eq(articles.id, id)).catch(() => undefined);
      });
      await finishEditorialDraft({ id: command.draftId, status: published ? "published" : "submitted", resultId: id, errorMessage: message }).catch(() => undefined);
      return NextResponse.json({
        ok: true,
        id,
        title: review.title,
        mediaFormat: accepted.mediaFormat,
        provider: accepted.provider,
        detail: `${published ? "Facebook mengonfirmasi post terbit" : "Buffer mengonfirmasi post masuk antrean"}, tetapi pencatatan lanjutan bermasalah. Jangan kirim ulang; periksa antrean terlebih dahulu.`,
      }, { status: 201 });
    }

    const unknown = error instanceof BufferEnqueueOutcomeUnknownError || error instanceof FacebookPublishOutcomeUnknownError;
    const provider = directFacebook ? "facebook" : "buffer";
    if (articleInserted) {
      await getDb().update(articles).set({
        status: unknown ? "ready" : "failed",
        facebookPostId: unknown ? `${provider}:pending:${id}` : null,
        errorMessage: message.slice(0, 1_000),
        updatedAt: new Date(),
      }).where(eq(articles.id, id)).catch(() => undefined);
    }
    await finishEditorialDraft({ id: command.draftId, status: unknown ? "outcome_unknown" : "failed", resultId: articleInserted ? id : null, errorMessage: message }).catch(() => undefined);
    return NextResponse.json({ error: message, provider, ...(unknown ? { outcomeUnknown: true } : {}) }, { status: unknown ? 202 : 502 });
  }
}

export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > 100_000) return NextResponse.json({ error: "Permintaan review terlalu besar." }, { status: 413 });

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 100_000) return NextResponse.json({ error: "Permintaan review terlalu besar." }, { status: 413 });
    body = JSON.parse(raw) as unknown;
  } catch {
    return NextResponse.json({ error: "Body harus berupa JSON yang valid." }, { status: 400 });
  }
  const parsed = commandSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Perintah review tidak valid.", details: parsed.error.issues }, { status: 400 });
  }
  if (parsed.data.action === "preview") return preview(parsed.data.review, parsed.data.useAiIllustration);
  return publishPreview(parsed.data);
}

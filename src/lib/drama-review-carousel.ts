import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { circularLogoBuffer } from "@/lib/logo-circle";
import { ensureBundledFonts } from "@/lib/og-card";
import { editorialAssetRightSchema } from "@/lib/editorial-evidence";
import { isSafePublicHttpsUrl } from "@/lib/safe-url";
import { ORIGINAL_VISUAL_ATMOSPHERES, type OriginalVisualAtmosphere } from "@/lib/original-visual";
import { DRAMA_REVIEW_COVER_HOOK_MAX_CHARS } from "@/lib/drama-review-constants";
export { DRAMA_REVIEW_COVER_HOOK_MAX_CHARS } from "@/lib/drama-review-constants";

export const DRAMA_REVIEW_WIDTH = 1080;
export const DRAMA_REVIEW_HEIGHT = 1350;
export const DRAMA_REVIEW_SLIDE_COUNT = 6;
export const DRAMA_REVIEW_ENGINE_VERSION = "popbeez-drama-review-v2" as const;
export const DRAMA_REVIEW_PROMPT_VERSION = "popbeez-cinematic-drama-art-v1" as const;
export const DRAMA_REVIEW_ART_WIDTH = 720;
export const DRAMA_REVIEW_ART_HEIGHT = 1080;
export const DRAMA_REVIEW_DESIGN_TOKENS = {
  colors: {
    black: "#101014",
    pink: "#E74791",
    white: "#FFFFFF",
    yellow: "#FFD84D",
    surface: "#19171D",
    muted: "#C8C4CB",
    divider: "#49434C",
  },
  layout: {
    safeMargin: 54,
    headerBottom: 170,
    footerTop: 1250,
    hero: { x: 542, y: 232, width: 484, height: 690 },
  },
  type: {
    display: 66,
    title: 48,
    body: 26,
    label: 16,
  },
  radius: { hero: 28, panel: 20, badge: 18 },
} as const;
export const DRAMA_REVIEW_SYMBOLS = ["heart", "plot", "star", "book", "mask", "feather", "lightbulb", "chess", "rose", "hourglass"] as const;
export const DRAMA_REVIEW_GENRE_STYLES = ["romance", "mystery", "period", "fantasy", "crime", "horror", "comedy", "action", "slice_of_life", "drama"] as const;
export type DramaReviewGenreStyle = (typeof DRAMA_REVIEW_GENRE_STYLES)[number];

const COLORS = {
  pink: DRAMA_REVIEW_DESIGN_TOKENS.colors.pink,
  pinkLight: "#F36BA7",
  yellow: DRAMA_REVIEW_DESIGN_TOKENS.colors.yellow,
  white: DRAMA_REVIEW_DESIGN_TOKENS.colors.white,
  muted: DRAMA_REVIEW_DESIGN_TOKENS.colors.muted,
  dark: DRAMA_REVIEW_DESIGN_TOKENS.colors.black,
  panel: DRAMA_REVIEW_DESIGN_TOKENS.colors.surface,
  line: DRAMA_REVIEW_DESIGN_TOKENS.colors.divider,
};

const publicSourceUrl = z.string().trim().url().max(2_000)
  .refine(isSafePublicHttpsUrl, "Sumber harus berupa URL HTTPS publik yang aman.")
  .refine((raw) => {
    try {
      const host = new URL(raw).hostname.toLowerCase();
      return !["example.com", "example.org", "example.net"].some((domain) => host === domain || host.endsWith(`.${domain}`))
        && !["example", "invalid", "test"].some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
    } catch {
      return false;
    }
  }, "Ganti URL contoh dengan sumber nyata yang sudah diperiksa.");

const nonPlaceholderLabel = z.string().trim().min(2).max(100)
  .refine((value) => !/\b(?:contoh|ganti|placeholder|dummy)\b|belum\s+terverifikasi/i.test(value), "Ganti label contoh dengan sumber yang benar.");
const safeCopy = (min: number, max: number, label: string) => z.string().trim().min(min, `${label} masih kosong.`).max(max);

export const dramaReviewHighlightSchema = z.object({
  heading: safeCopy(3, 48, "Judul poin"),
  text: safeCopy(8, 150, "Uraian poin"),
  symbol: z.enum(DRAMA_REVIEW_SYMBOLS),
}).strict();

const posterAssetSchema = z.object({
  imageUrl: publicSourceUrl,
  sourceUrl: publicSourceUrl,
  credit: safeCopy(2, 100, "Kredit poster"),
  rights: editorialAssetRightSchema,
}).strict().superRefine((poster, context) => {
  if (poster.rights.sourceUrl !== poster.sourceUrl) {
    context.addIssue({ code: "custom", path: ["rights", "sourceUrl"], message: "URL sumber dalam catatan hak harus sama dengan halaman sumber poster." });
  }
});

const reviewCopySchema = z.object({
  title: safeCopy(2, 100, "Judul drama"),
  hook: safeCopy(8, 150, "Hook cover"),
  genre: safeCopy(2, 80, "Genre"),
  episodeCount: z.number().int().min(1).max(500).optional(),
  releaseLabel: z.string().trim().max(48).default(""),
  synopsis: safeCopy(30, 360, "Sinopsis"),
  factSourceLabel: nonPlaceholderLabel,
  factSourceUrl: publicSourceUrl,
  ratingValue: z.number().finite().min(0).max(10),
  ratingType: z.enum(["editorial", "external"]),
  ratingSourceLabel: z.string().trim().max(100).optional(),
  ratingSourceUrl: publicSourceUrl.optional(),
  ratingAsOf: z.string().trim().min(2).max(40).optional(),
  highlights: z.array(dramaReviewHighlightSchema).length(3),
  analysis: safeCopy(25, 480, "Analisis redaksi"),
  strength: safeCopy(8, 190, "Kekuatan utama"),
  caveat: z.string().trim().max(190).default(""),
  verdict: z.enum(["recommended", "watchlist", "skip"]),
  verdictCopy: safeCopy(15, 220, "Alasan verdict"),
  audienceFit: safeCopy(5, 150, "Rekomendasi penonton"),
  question: safeCopy(8, 180, "Pertanyaan untuk pembaca"),
  atmosphere: z.enum(ORIGINAL_VISUAL_ATMOSPHERES).default("mystery_corridor"),
  symbols: z.array(z.enum(DRAMA_REVIEW_SYMBOLS)).max(3).default(["hourglass", "rose", "heart"]),
  poster: posterAssetSchema.optional(),
}).strict().superRefine((review, context) => {
  if (review.ratingType === "external") {
    if (!review.ratingSourceLabel) context.addIssue({ code: "custom", path: ["ratingSourceLabel"], message: "Label sumber rating eksternal wajib diisi." });
    if (!review.ratingSourceUrl) context.addIssue({ code: "custom", path: ["ratingSourceUrl"], message: "Tautan rating eksternal wajib diisi." });
    if (!review.ratingAsOf) context.addIssue({ code: "custom", path: ["ratingAsOf"], message: "Tanggal/periode rating eksternal wajib dicantumkan." });
    if (review.ratingSourceLabel && /\b(?:contoh|ganti|placeholder|dummy)\b|belum\s+terverifikasi/i.test(review.ratingSourceLabel)) {
      context.addIssue({ code: "custom", path: ["ratingSourceLabel"], message: "Ganti label sumber rating contoh dengan nama sumber yang benar." });
    }
    if (review.ratingAsOf && /\b(?:contoh|ganti|placeholder|dummy)\b|belum\s+terverifikasi/i.test(review.ratingAsOf)) {
      context.addIssue({ code: "custom", path: ["ratingAsOf"], message: "Periode rating belum diisi dengan data yang diperiksa." });
    }
  }
  if (review.ratingType === "editorial" && (review.ratingSourceLabel || review.ratingSourceUrl || review.ratingAsOf)) {
    context.addIssue({ code: "custom", path: ["ratingType"], message: "Rating PopBeez adalah opini redaksi; hapus sumber eksternal atau pilih jenis eksternal." });
  }
});

export const dramaReviewBriefSchema = reviewCopySchema;
export type DramaReviewBrief = z.infer<typeof dramaReviewBriefSchema>;
export type DramaReviewHighlight = z.infer<typeof dramaReviewHighlightSchema>;
export type DramaReviewSymbol = (typeof DRAMA_REVIEW_SYMBOLS)[number];
export type DramaReviewSlide = { number: number; label: string; image: Buffer };
export type DramaReviewAiIllustration = {
  bytes: Buffer;
  model: string;
  promptVersion: typeof DRAMA_REVIEW_PROMPT_VERSION;
  promptSha256: string;
  generatedAt: string;
  imageSha256: string;
};

export type DramaReviewProvenance = {
  engineVersion: typeof DRAMA_REVIEW_ENGINE_VERSION;
  generatedAt: string;
  source: "original_vectors";
  heroVisualSource: "poster" | "ai_generated_illustration" | "cinematic_vector_illustration";
  heroImageSha256: string;
  heroModel?: string;
  heroPromptVersion?: typeof DRAMA_REVIEW_PROMPT_VERSION;
  heroPromptSha256?: string;
  posterUsed: boolean;
  posterCredit?: string;
  posterRightsStatus?: NonNullable<DramaReviewBrief["poster"]>["rights"]["rightsStatus"];
  illustrationLabel: "ILUSTRASI";
  requiresHumanReview: true;
  commercialTermsReviewRequired: boolean;
  sourceUrls: string[];
};

export function parseDramaReviewBrief(value: unknown): DramaReviewBrief {
  return dramaReviewBriefSchema.parse(value);
}

export function inferDramaReviewGenreStyle(value: string): DramaReviewGenreStyle {
  const genre = value.normalize("NFKD").toLocaleLowerCase("id-ID");
  if (/horor|horror|supranatural|supernatural|hantu/.test(genre)) return "horror";
  if (/misteri|mystery|detektif|thriller|suspens|suspense/.test(genre)) return "mystery";
  if (/romance|romantis|romansa|romantic|cinta|love/.test(genre)) return "romance";
  if (/period|sejarah|historical|sageuk|kerajaan|kolosal/.test(genre)) return "period";
  if (/fantasi|fantasy|sihir|mitologi|myth/.test(genre)) return "fantasy";
  if (/kriminal|crime|polisi|gangster|heist/.test(genre)) return "crime";
  if (/komedi|comedy|sitcom/.test(genre)) return "comedy";
  if (/aksi|action|petualangan|adventure/.test(genre)) return "action";
  if (/slice of life|keluarga|family|sekolah|school|coming of age/.test(genre)) return "slice_of_life";
  return "drama";
}

const GENRE_ART_DIRECTION: Record<DramaReviewGenreStyle, string> = {
  romance: "a moonlit conservatory, layered silk-like petals, a warm distant glow and delicate reflections; intimate and emotionally charged, with no people",
  mystery: "a deep receding passage, one distant doorway of warm light, atmospheric haze and long cinematic shadows; suspenseful, no person or readable clue",
  period: "an original period-inspired palace interior with monumental arches, dark velvet-like planes and warm gilded light; no real historical figure or recognizable location",
  fantasy: "an invented mountain horizon, an eclipsed moon and a luminous atmospheric portal with layered mist; fantastical but not tied to an existing story",
  crime: "a rain-polished fictional city at night, distant architecture and reflected rose-gold light; tense and grounded, no weapon, person or identifiable place",
  horror: "a moonlit forest of layered branches, rolling fog and a narrow shaft of cold light; unsettling but non-graphic, with no creature or person",
  comedy: "an elegant empty theatre with warm spotlights, rich curtain-like forms and playful cinematic color; sophisticated rather than cartoonish",
  action: "a fictional urban skyline cut by dramatic diagonal beams and energetic light trails; bold and cinematic, no people, weapons or explosions",
  slice_of_life: "a quiet city at first light, layered rooftops and a warmly lit window; intimate, human in feeling but containing no people",
  drama: "an empty cinematic room with tall curtains, a distant window and one expressive shaft of light; emotionally rich and restrained, no person",
};

const ATMOSPHERE_ART_DIRECTION: Record<OriginalVisualAtmosphere, string> = {
  abstract: "sculptural, layered abstract forms",
  palace: "elegant monumental architecture and warm gold light",
  night_city: "deep midnight tones and restrained neon reflections",
  rain: "soft rainfall, reflective surfaces and cool haze",
  mystery_corridor: "strong perspective and a distant pool of light",
  dramatic_room: "a quiet stage-like room with chiaroscuro lighting",
  symbolic_landscape: "layered landscape silhouettes and atmospheric depth",
};

/** Prompt for a standalone art asset only; all editorial typography is added by the SVG renderer. */
export function buildDramaReviewIllustrationPrompt(input: {
  genreStyle: DramaReviewGenreStyle;
  atmosphere: OriginalVisualAtmosphere;
}): string {
  return [
    "Create one original, premium cinematic editorial illustration asset in a vertical 2:3 composition.",
    `Genre art direction: ${GENRE_ART_DIRECTION[input.genreStyle]}.`,
    `Mood and lighting: ${ATMOSPHERE_ART_DIRECTION[input.atmosphere]}.`,
    "Art direction: sophisticated entertainment magazine key art, dramatic chiaroscuro, atmospheric depth, refined film-grain texture, layered foreground and background, controlled highlights in POPBEEZ pink #E74791 and yellow #FFD84D against near-black #101014.",
    "The artwork must be original symbolic scenery only, suitable as an image asset that will be cropped into a cover; do not design a poster or a page layout.",
    "No text, letters, numbers, logos, ratings, labels, frames, borders, title treatment, watermark, actor, performer, face, recognizable character, costume, real drama scene, existing poster, or imitation of a named work.",
  ].join(" ");
}

export type DramaReviewHookRewrite = {
  text: string;
  model: string;
  promptSha256: string;
};

export function buildDramaReviewHookRewritePrompt(hook: string): string {
  return [
    `Rewrite this editorial hook to at most ${DRAMA_REVIEW_COVER_HOOK_MAX_CHARS} characters so it fits a three-line magazine cover description.`,
    "Preserve the exact meaning and tone. Do not add facts, names, plot details, judgments, or promises that are not already stated.",
    "Keep the original language. Return only the revised hook, without quotes, labels, or explanation. If it cannot be shortened without changing meaning, return NEEDS_EDITOR.",
    `Hook to shorten: ${hook}`,
  ].join("\n");
}

export async function rewriteDramaReviewHook(options: {
  hook: string;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<DramaReviewHookRewrite | null> {
  if (options.hook.length <= DRAMA_REVIEW_COVER_HOOK_MAX_CHARS) return null;
  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  const model = options.model?.trim() || process.env.GEMINI_TEXT_MODEL?.trim() || "gemini-2.5-flash";
  const prompt = buildDramaReviewHookRewritePrompt(options.hook);
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1_000, Math.min(options.timeoutMs ?? 20_000, 60_000)));
  try {
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 128 },
      }),
    });
    if (!response.ok) return null;
    const payload = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const text = (payload.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join(" ")
      .replace(/^\s*["'“”‘’]+|["'“”‘’]+\s*$/g, "")
      .replace(/^\s*(?:hook|rewrite)\s*:\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (text.length < 8 || /^NEEDS_EDITOR\b/i.test(text) || text.length > DRAMA_REVIEW_COVER_HOOK_MAX_CHARS) return null;
    return { text, model, promptSha256: createHash("sha256").update(prompt).digest("hex") };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateDramaReviewIllustration(options: {
  genre: string;
  atmosphere: OriginalVisualAtmosphere;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  now?: Date;
  fetchImpl?: typeof fetch;
}): Promise<DramaReviewAiIllustration | null> {
  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const genreStyle = inferDramaReviewGenreStyle(options.genre);
  const prompt = buildDramaReviewIllustrationPrompt({ genreStyle, atmosphere: options.atmosphere });
  const model = options.model?.trim() || process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-2.5-flash-image";
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1_000, Math.min(options.timeoutMs ?? 45_000, 60_000)));

  try {
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["IMAGE"] },
      }),
    });
    if (!response.ok) return null;

    const payload = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } }> } }>;
    };
    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const inline = (part.inlineData ?? part.inline_data) as { mimeType?: string; mime_type?: string; data?: string } | undefined;
      const data = inline?.data;
      const mimeType = inline?.mimeType ?? inline?.mime_type;
      if (!data || !["image/png", "image/jpeg", "image/webp"].includes(mimeType ?? "") || data.length > 16_000_000) continue;
      const decoded = Buffer.from(data, "base64");
      if (decoded.byteLength === 0 || decoded.byteLength > 12_000_000) continue;
      const metadata = await sharp(decoded, { limitInputPixels: 40_000_000 }).metadata();
      const ratio = metadata.width && metadata.height ? metadata.width / metadata.height : 0;
      if (!metadata.width || !metadata.height || metadata.width < 256 || metadata.height < 384 || ratio < 0.4 || ratio > 1) continue;
      const bytes = await sharp(decoded, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize(DRAMA_REVIEW_ART_WIDTH, DRAMA_REVIEW_ART_HEIGHT, { fit: "cover", position: "attention" })
        .jpeg({ quality: 88, mozjpeg: true })
        .toBuffer();
      const generatedAt = options.now && Number.isFinite(options.now.getTime()) ? options.now : new Date();
      return {
        bytes,
        model,
        promptVersion: DRAMA_REVIEW_PROMPT_VERSION,
        promptSha256: createHash("sha256").update(prompt).digest("hex"),
        generatedAt: generatedAt.toISOString(),
        imageSha256: createHash("sha256").update(bytes).digest("hex"),
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function xml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function glyphWidthFactor(character: string): number {
  if (/\s/.test(character)) return 0.3;
  if (/[ilI.,:;!'`|]/.test(character)) return 0.28;
  if (/[MW@#%&]/.test(character)) return 0.86;
  if (/[A-Z0-9]/.test(character)) return 0.65;
  if (/[mw]/.test(character)) return 0.78;
  if (/[fjrt()\[\]{}]/.test(character)) return 0.4;
  return 0.54;
}

function measureTextWidth(value: string, fontSize: number, weight = 600): number {
  const weightFactor = weight >= 800 ? 1.04 : weight >= 700 ? 1.02 : 1;
  // Conservative width estimate leaves an optical safety margin for DejaVu Sans rasterization.
  return Array.from(value).reduce((sum, character) => sum + glyphWidthFactor(character), 0) * fontSize * weightFactor * 1.16;
}

function splitLongWord(word: string, width: number, fontSize: number, weight: number): string[] {
  const parts: string[] = [];
  let current = "";
  for (const character of Array.from(word)) {
    if (current && measureTextWidth(`${current}${character}`, fontSize, weight) > width) {
      parts.push(current);
      current = character;
    } else {
      current += character;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function wrapByMeasuredWidth(value: string, width: number, fontSize: number, weight: number): string[] {
  const words = value.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const rawWord of words) {
    const pieces = measureTextWidth(rawWord, fontSize, weight) <= width
      ? [rawWord]
      : splitLongWord(rawWord, width, fontSize, weight);
    for (const word of pieces) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && measureTextWidth(candidate, fontSize, weight) > width) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

export type DramaTextLayout = {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  height: number;
  width: number;
};

/** Fits every word or fails closed; editorial text is never silently clipped. */
export function layoutDramaText(value: string, options: {
  width: number;
  height: number;
  fontSize: number;
  minFontSize?: number;
  maxLines: number;
  weight?: number;
  lineHeightRatio?: number;
  label?: string;
}): DramaTextLayout {
  const normalized = value.replace(/\s+/g, " ").trim();
  const weight = options.weight ?? 600;
  const minFontSize = options.minFontSize ?? Math.max(12, Math.floor(options.fontSize * 0.72));
  for (let fontSize = options.fontSize; fontSize >= minFontSize; fontSize -= 1) {
    const lines = wrapByMeasuredWidth(normalized, options.width, fontSize, weight);
    const lineHeight = fontSize * (options.lineHeightRatio ?? 1.2);
    const withinWidth = lines.every((line) => measureTextWidth(line, fontSize, weight) <= options.width + 0.5);
    const height = lines.length * lineHeight;
    if (withinWidth && lines.length <= options.maxLines && height <= options.height + 0.5) {
      return { lines: lines.length ? lines : [""], fontSize, lineHeight, height, width: options.width };
    }
  }
  throw new Error(`${options.label ?? "Teks"} tidak muat di area desain tanpa dipotong. Ringkas atau edit teks sebelum membuat preview.`);
}

function textFromLayout(layout: DramaTextLayout, x: number, y: number, options: {
  fill?: string;
  weight?: number;
  anchor?: "start" | "middle" | "end";
  italic?: boolean;
  letterSpacing?: number;
} = {}): string {
  const tspans = layout.lines.map((line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : layout.lineHeight}">${xml(line)}</tspan>`).join("");
  const letterSpacing = options.letterSpacing ? ` letter-spacing="${options.letterSpacing}"` : "";
  return `<text x="${x}" y="${y}" fill="${options.fill ?? COLORS.white}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${layout.fontSize}" font-weight="${options.weight ?? 600}" text-anchor="${options.anchor ?? "start"}"${options.italic ? " font-style=\"italic\"" : ""}${letterSpacing}>${tspans}</text>`;
}

function textLines(value: string, x: number, y: number, options: {
  maxChars?: number;
  maxWidth?: number;
  maxHeight?: number;
  maxLines: number;
  size: number;
  minSize?: number;
  fill?: string;
  weight?: number;
  lineHeight?: number;
  anchor?: "start" | "middle" | "end";
  italic?: boolean;
  label?: string;
}): string {
  const weight = options.weight ?? 600;
  const width = options.maxWidth ?? Math.max(48, (options.maxChars ?? 42) * options.size * 0.55);
  const lineHeightRatio = options.lineHeight ? options.lineHeight / options.size : 1.2;
  const height = options.maxHeight ?? options.maxLines * (options.lineHeight ?? options.size * 1.2);
  const layout = layoutDramaText(value, {
    width,
    height,
    fontSize: options.size,
    minFontSize: options.minSize,
    maxLines: options.maxLines,
    weight,
    lineHeightRatio,
    label: options.label,
  });
  return textFromLayout(layout, x, y, options);
}

function solidText(value: string, x: number, y: number, size: number, fill: string = COLORS.white, weight = 700, anchor: "start" | "middle" | "end" = "start", extra = ""): string {
  return `<text x="${x}" y="${y}" fill="${fill}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" ${extra}>${xml(value)}</text>`;
}

function backdropSvg(atmosphere: OriginalVisualAtmosphere, slide: number): string {
  const moodTint: Record<OriginalVisualAtmosphere, string> = {
    abstract: "#A43C70",
    palace: "#A57A32",
    night_city: "#493E84",
    rain: "#326A78",
    mystery_corridor: "#8B6430",
    dramatic_room: "#6E304E",
    symbolic_landscape: "#3E7162",
  };
  const tint = moodTint[atmosphere];
  const glowOpacity = slide % 2 ? ".12" : ".09";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    <defs>
      <linearGradient id="reviewBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#17151B"/><stop offset="52%" stop-color="#101014"/><stop offset="100%" stop-color="#171016"/></linearGradient>
      <radialGradient id="reviewMoodGlow"><stop offset="0%" stop-color="${tint}" stop-opacity="${glowOpacity}"/><stop offset="100%" stop-color="${tint}" stop-opacity="0"/></radialGradient>
      <linearGradient id="reviewEdgeLight" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${COLORS.pink}" stop-opacity=".06"/><stop offset="48%" stop-color="${COLORS.pink}" stop-opacity="0"/><stop offset="100%" stop-color="${COLORS.yellow}" stop-opacity=".05"/></linearGradient>
    </defs>
    <rect width="1080" height="1350" fill="url(#reviewBg)"/>
    <ellipse cx="930" cy="440" rx="430" ry="490" fill="url(#reviewMoodGlow)"/>
    <path d="M690 0H1080V760Q920 650 780 530T690 0Z" fill="url(#reviewEdgeLight)" opacity=".55"/>
    <path d="M0 1170Q360 1100 690 1188T1080 1158V1350H0Z" fill="#09090D" opacity=".42"/>
    <path d="M30 0H42V1350H30Z" fill="${COLORS.pink}" opacity=".95"/>
    <path d="M54 179H1026" stroke="#FFFFFF" stroke-opacity=".045" stroke-width="2"/>
  </svg>`;
}

function cinematicHeroSvg(review: DramaReviewBrief): string {
  const style = inferDramaReviewGenreStyle(review.genre);
  const palettes: Record<DramaReviewGenreStyle, { deep: string; mid: string; accent: string; light: string }> = {
    romance: { deep: "#140B14", mid: "#54213B", accent: "#E74791", light: "#FFD84D" },
    mystery: { deep: "#0B1017", mid: "#20313A", accent: "#E74791", light: "#FFD84D" },
    period: { deep: "#160F13", mid: "#45301F", accent: "#E74791", light: "#FFD84D" },
    fantasy: { deep: "#0E0D1D", mid: "#332753", accent: "#E74791", light: "#FFD84D" },
    crime: { deep: "#090E15", mid: "#1B2837", accent: "#E74791", light: "#FFD84D" },
    horror: { deep: "#090D0D", mid: "#1B2B28", accent: "#E74791", light: "#FFD84D" },
    comedy: { deep: "#171015", mid: "#493023", accent: "#E74791", light: "#FFD84D" },
    action: { deep: "#0C0B12", mid: "#292038", accent: "#E74791", light: "#FFD84D" },
    slice_of_life: { deep: "#101015", mid: "#4A3227", accent: "#E74791", light: "#FFD84D" },
    drama: { deep: "#100E16", mid: "#342033", accent: "#E74791", light: "#FFD84D" },
  };
  const palette = palettes[style];
  const chessSquares = Array.from({ length: 4 }, (_, row) => {
    const topY = 704 + row * 43;
    const bottomY = topY + 43;
    const topLeft = 175 - row * 14;
    const topRight = 545 + row * 14;
    const bottomLeft = topLeft - 14;
    const bottomRight = topRight + 14;
    return Array.from({ length: 4 }, (_, column) => {
      const topX1 = topLeft + (topRight - topLeft) * column / 4;
      const topX2 = topLeft + (topRight - topLeft) * (column + 1) / 4;
      const bottomX1 = bottomLeft + (bottomRight - bottomLeft) * column / 4;
      const bottomX2 = bottomLeft + (bottomRight - bottomLeft) * (column + 1) / 4;
      const fill = (row + column) % 2 === 0 ? "#C59A58" : "#241820";
      return `<polygon points="${topX1},${topY} ${topX2},${topY} ${bottomX2},${bottomY} ${bottomX1},${bottomY}" fill="${fill}"/>`;
    }).join("");
  }).join("");
  const chessStillLife = review.symbols.includes("chess") ? `<g>
    <ellipse cx="360" cy="850" rx="57" ry="18" fill="#07080D" opacity=".75"/>
    <path d="M316 824H404L393 849H327Z" fill="url(#periodMetal)" stroke="#E6BD70" stroke-opacity=".8" stroke-width="4"/>
    <path d="M329 821Q347 793 341 756L330 730Q359 710 390 730L379 756Q373 793 391 821Z" fill="url(#periodMetal)" stroke="#F5D18A" stroke-opacity=".78" stroke-width="4"/>
    <path d="M338 732L327 704L347 717L360 681L373 717L393 704L382 732Z" fill="url(#periodMetal)" stroke="#F7D990" stroke-width="4" stroke-linejoin="round"/>
    <circle cx="360" cy="669" r="17" fill="#F1C66F" stroke="#FFF1C1" stroke-width="4"/>
    <path d="M348 771Q360 781 372 771M336 817H384" fill="none" stroke="#FFF0C1" stroke-opacity=".76" stroke-width="4"/>
    <g opacity=".76">
      <ellipse cx="245" cy="823" rx="27" ry="9" fill="#09090D"/>
      <path d="M224 815H266L259 829H231Z" fill="#A96F3D"/>
      <path d="M232 814Q239 793 238 775L252 775Q251 793 258 814Z" fill="#C89A57"/>
      <circle cx="245" cy="769" r="10" fill="#E7BD70"/>
      <ellipse cx="478" cy="823" rx="27" ry="9" fill="#09090D"/>
      <path d="M457 815H499L492 829H464Z" fill="#A96F3D"/>
      <path d="M465 814V783H491V814Z" fill="#C89A57"/>
      <path d="M462 783H494V775H462Z" fill="#E7BD70"/>
    </g>
  </g>` : "";
  let scene = "";
  switch (style) {
    case "romance":
      scene = `<circle cx="488" cy="242" r="158" fill="#FFD9C4" opacity=".78"/><circle cx="488" cy="242" r="226" fill="#E74791" opacity=".12" filter="url(#artBlur)"/><path d="M0 686Q170 520 324 648T720 606V1080H0Z" fill="#170C18"/><path d="M0 820Q190 650 358 802T720 748V1080H0Z" fill="#451B35" opacity=".72"/><path d="M-42 800Q112 650 234 812T470 820M-20 912Q118 780 250 902T484 930" fill="none" stroke="#E74791" stroke-opacity=".48" stroke-width="18"/><path d="M360 1080Q388 810 508 570Q595 770 720 884V1080Z" fill="#09090E" opacity=".5"/><g fill="#FFD84D" opacity=".72"><ellipse cx="156" cy="588" rx="18" ry="44" transform="rotate(-38 156 588)"/><ellipse cx="617" cy="584" rx="15" ry="34" transform="rotate(32 617 584)"/><ellipse cx="406" cy="742" rx="12" ry="28" transform="rotate(-18 406 742)"/></g>`;
      break;
    case "mystery":
      scene = `<path d="M88 1080V488Q88 132 360 132Q632 132 632 488V1080Z" fill="#111A20" stroke="#93A1A8" stroke-opacity=".42" stroke-width="10"/><path d="M170 1080V520Q170 236 360 236Q550 236 550 520V1080Z" fill="#182832" stroke="#E74791" stroke-opacity=".52" stroke-width="8"/><path d="M246 1080V592Q246 382 360 382Q474 382 474 592V1080Z" fill="#30231F"/><path d="M254 690Q360 450 466 690V1080H254Z" fill="#FFD84D" opacity=".33" filter="url(#artBlur)"/><path d="M306 675Q360 548 414 675V1010H306Z" fill="#F2C56D" opacity=".3"/><path d="M0 830Q205 760 360 832T720 782V1080H0Z" fill="#080C10" opacity=".7"/><path d="M52 1080L260 794M668 1080L460 794" stroke="#D9D0C5" stroke-opacity=".22" stroke-width="12"/><ellipse cx="365" cy="990" rx="270" ry="54" fill="#E74791" opacity=".23" filter="url(#artBlur)"/>`;
      break;
    case "period":
      scene = `<defs>
        <linearGradient id="periodWindow" x1="0" y1="0" x2="0.8" y2="1"><stop offset="0%" stop-color="#FFF0B8"/><stop offset="48%" stop-color="#F2C86F"/><stop offset="100%" stop-color="#A65C42"/></linearGradient>
        <linearGradient id="periodMetal" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#704328"/><stop offset="28%" stop-color="#E7BB68"/><stop offset="54%" stop-color="#FFF0B8"/><stop offset="76%" stop-color="#B0783C"/><stop offset="100%" stop-color="#58351F"/></linearGradient>
        <linearGradient id="periodDrape" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#21111D"/><stop offset="42%" stop-color="#702644"/><stop offset="100%" stop-color="#321727"/></linearGradient>
      </defs>
      <rect width="720" height="1080" fill="#271923"/>
      <path d="M0 0H720V614Q545 542 360 610T0 630Z" fill="#40252D"/>
      <ellipse cx="364" cy="340" rx="272" ry="350" fill="#FFD84D" opacity=".35" filter="url(#artBlur)"/>
      <path d="M292 108L428 108L680 760H58Z" fill="#FFD98A" opacity=".13"/>
      <rect x="245" y="102" width="230" height="514" rx="18" fill="url(#periodWindow)" opacity=".86"/>
      <path d="M260 116H460V600H260Z" fill="#FFF1C8" opacity=".18"/>
      <path d="M360 110V610M250 333H470M250 468H470" stroke="#6D4739" stroke-opacity=".55" stroke-width="12"/>
      <path d="M0 0H165Q228 155 175 378Q146 518 118 702H0Z" fill="url(#periodDrape)"/>
      <path d="M0 0H65Q132 188 94 403L48 676H0Z" fill="#21111D" opacity=".72"/>
      <path d="M720 0H555Q492 155 545 378Q574 518 602 702H720Z" fill="url(#periodDrape)"/>
      <path d="M720 0H655Q588 188 626 403L672 676H720Z" fill="#21111D" opacity=".72"/>
      <path d="M0 655Q164 592 360 650T720 634V1080H0Z" fill="#181019"/>
      <path d="M0 742Q188 668 360 720T720 700V1080H0Z" fill="#24151E" opacity=".92"/>
      ${review.symbols.includes("chess") ? `<defs><clipPath id="periodBoardClip"><path d="M175 704L545 704L601 876L119 876Z"/></clipPath></defs>
        <path d="M74 682H646L720 952H0Z" fill="#4A3026" stroke="#D1A763" stroke-opacity=".64" stroke-width="8"/>
        <path d="M119 876H601L574 1048H146Z" fill="#20141C"/>
        <g clip-path="url(#periodBoardClip)">${chessSquares}
          <path d="M138 704L93 890M230 704L205 890M323 704L316 890M415 704L428 890M507 704L540 890M599 704L652 890M161 747H565M148 790H579M134 833H592M120 876H606" stroke="#F2D28B" stroke-opacity=".56" stroke-width="3"/>
        </g>
        <path d="M350 825H405L396 850H359Z" fill="#19111A" opacity=".9"/>
        ${chessStillLife}` : `<path d="M76 712L644 712L720 952H0Z" fill="#3D2926" stroke="#B88950" stroke-opacity=".54" stroke-width="8"/>
          <path d="M152 724L568 724L614 892H106Z" fill="#6B4631" opacity=".8"/>
          <path d="M150 772H570M136 822H584M122 872H598" stroke="#D9B16A" stroke-opacity=".42" stroke-width="4"/>`}
      <path d="M0 984Q190 902 360 958T720 936V1080H0Z" fill="#0D0B11" opacity=".62"/>
      <path d="M80 1080L150 934H214L236 1080ZM484 1080L506 934H570L640 1080Z" fill="#21141D"/>
      <ellipse cx="365" cy="936" rx="285" ry="72" fill="#E74791" opacity=".12" filter="url(#artBlur)"/>`;
      break;
    case "fantasy":
      scene = `<circle cx="510" cy="275" r="156" fill="#FFD84D" opacity=".72"/><circle cx="510" cy="275" r="235" fill="#E74791" opacity=".18" filter="url(#artBlur)"/><path d="M0 758L132 520L224 640L352 392L486 658L586 492L720 710V1080H0Z" fill="#1C2032"/><path d="M0 866L178 670L302 800L438 588L574 790L720 668V1080H0Z" fill="#11131F"/><path d="M316 1080L390 735L472 1080Z" fill="#E74791" opacity=".2" filter="url(#artBlur)"/><path d="M0 936Q160 820 320 930T720 884V1080H0Z" fill="#090A12"/><g fill="#FFFFFF" opacity=".62"><circle cx="112" cy="252" r="4"/><circle cx="248" cy="158" r="3"/><circle cx="632" cy="380" r="5"/><circle cx="612" cy="198" r="3"/><circle cx="82" cy="408" r="3"/></g>`;
      break;
    case "crime":
      scene = `<path d="M0 644H108V418H228V644H286V338H412V644H480V470H594V644H720V1080H0Z" fill="#101822"/><g fill="#FFD84D" opacity=".56"><rect x="50" y="500" width="12" height="26"/><rect x="168" y="472" width="12" height="28"/><rect x="320" y="414" width="12" height="30"/><rect x="370" y="466" width="12" height="28"/><rect x="520" y="516" width="12" height="25"/><rect x="641" y="712" width="12" height="28"/></g><path d="M0 760Q160 700 320 778T720 724V1080H0Z" fill="#080B10"/><path d="M320 744L120 1080H580Z" fill="#E74791" opacity=".14"/><path d="M456 732L286 1080H720Z" fill="#FFD84D" opacity=".12"/><g stroke="#B8C7D1" stroke-opacity=".24" stroke-width="5"><path d="M72 126l-74 260M192 78l-78 290M330 142l-84 294M496 62l-76 302M664 118l-76 300"/></g><path d="M240 1080Q345 918 720 884V1080Z" fill="#18131A" opacity=".82"/>`;
      break;
    case "horror":
      scene = `<circle cx="492" cy="238" r="122" fill="#D8D5C8" opacity=".42"/><circle cx="492" cy="238" r="204" fill="#C5D0C0" opacity=".12" filter="url(#artBlur)"/><path d="M0 712Q160 560 318 718T720 666V1080H0Z" fill="#14211E"/><path d="M0 854Q202 688 392 858T720 804V1080H0Z" fill="#0B1110"/><g fill="none" stroke="#080D0C" stroke-width="28" stroke-linecap="round"><path d="M102 1080Q176 792 126 540M126 650L34 526M132 720L246 584M604 1080Q536 774 600 472M584 638L690 498M590 720L486 580"/><path d="M322 1080Q358 864 336 666M338 770L278 686M344 810L408 704" stroke-width="18"/></g><path d="M0 932Q190 824 362 940T720 888V1080H0Z" fill="#070A09" opacity=".85"/>`;
      break;
    case "comedy":
      scene = `<path d="M0 0H150Q240 350 160 1080H0ZM720 0H570Q480 350 560 1080H720Z" fill="#6A263F" opacity=".58"/><path d="M235 0L486 0L622 840H98Z" fill="#FFD84D" opacity=".12"/><ellipse cx="360" cy="840" rx="240" ry="96" fill="#FFD84D" opacity=".16" filter="url(#artBlur)"/><path d="M0 880Q182 832 360 878T720 846V1080H0Z" fill="#0E0C11"/><path d="M178 1080L280 844H440L542 1080Z" fill="#261822"/><g fill="#FFD84D" opacity=".72"><circle cx="110" cy="340" r="8"/><circle cx="590" cy="285" r="7"/><circle cx="188" cy="520" r="5"/><circle cx="550" cy="580" r="8"/></g>`;
      break;
    case "action":
      scene = `<path d="M0 1080L0 696L118 590L202 658L324 414L425 578L540 360L720 614V1080Z" fill="#191A27"/><path d="M0 816L120 728L236 786L366 574L464 724L590 500L720 674V1080H0Z" fill="#0C0D14"/><path d="M-40 340L720 28M-30 480L720 168M30 600L720 310" stroke="#E74791" stroke-opacity=".42" stroke-width="18"/><path d="M88 1080L384 520L284 1080ZM422 1080L618 612L558 1080Z" fill="#FFD84D" opacity=".18" filter="url(#artBlur)"/><g fill="#FFD84D" opacity=".55"><circle cx="574" cy="270" r="10"/><circle cx="230" cy="340" r="7"/><circle cx="430" cy="222" r="6"/></g>`;
      break;
    case "slice_of_life":
      scene = `<circle cx="500" cy="316" r="150" fill="#FFD7A1" opacity=".7"/><circle cx="500" cy="316" r="236" fill="#E74791" opacity=".12" filter="url(#artBlur)"/><path d="M0 650L120 582L210 654L310 526L414 642L526 570L638 644L720 592V1080H0Z" fill="#28202A"/><path d="M0 808L126 752L224 818L340 700L454 820L560 746L720 828V1080H0Z" fill="#131219"/><g fill="#FFD84D" opacity=".55"><rect x="132" y="708" width="18" height="30"/><rect x="362" y="672" width="18" height="30"/><rect x="586" y="736" width="18" height="30"/><rect x="504" y="866" width="18" height="30"/></g><path d="M0 970Q200 890 360 972T720 924V1080H0Z" fill="#09090E"/>`;
      break;
    default:
      scene = `<path d="M68 1080V340Q68 120 360 120Q652 120 652 340V1080Z" fill="#1C1720" stroke="#FFD84D" stroke-opacity=".14" stroke-width="8"/><path d="M160 1080V400Q160 230 360 230Q560 230 560 400V1080Z" fill="#32202F"/><path d="M234 1080V478Q234 342 360 342Q486 342 486 478V1080Z" fill="#141218"/><path d="M274 598L458 1080H262Z" fill="#FFD84D" opacity=".13" filter="url(#artBlur)"/><path d="M0 864Q172 744 352 854T720 804V1080H0Z" fill="#08090E"/><path d="M68 820Q192 740 312 816M408 820Q528 742 652 816" fill="none" stroke="#E74791" stroke-opacity=".32" stroke-width="14"/>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${DRAMA_REVIEW_ART_WIDTH}" height="${DRAMA_REVIEW_ART_HEIGHT}" viewBox="0 0 ${DRAMA_REVIEW_ART_WIDTH} ${DRAMA_REVIEW_ART_HEIGHT}">
    <defs>
      <linearGradient id="artBase" x1="0" y1="0" x2=".9" y2="1"><stop offset="0%" stop-color="${palette.mid}"/><stop offset="54%" stop-color="${palette.deep}"/><stop offset="100%" stop-color="#08090E"/></linearGradient>
      <radialGradient id="artLight"><stop offset="0%" stop-color="${palette.light}" stop-opacity=".56"/><stop offset="100%" stop-color="${palette.light}" stop-opacity="0"/></radialGradient>
      <linearGradient id="artVignette" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#050509" stop-opacity=".08"/><stop offset="62%" stop-color="#050509" stop-opacity="0"/><stop offset="100%" stop-color="#050509" stop-opacity=".34"/></linearGradient>
      <filter id="artBlur"><feGaussianBlur stdDeviation="24"/></filter>
    </defs>
    <rect width="${DRAMA_REVIEW_ART_WIDTH}" height="${DRAMA_REVIEW_ART_HEIGHT}" fill="url(#artBase)"/>
    <ellipse cx="530" cy="420" rx="330" ry="460" fill="url(#artLight)" opacity=".58"/>
    ${scene}
    <rect width="${DRAMA_REVIEW_ART_WIDTH}" height="${DRAMA_REVIEW_ART_HEIGHT}" fill="url(#artVignette)"/>
  </svg>`;
}

function brandHeader(slide: number): string {
  return `<text x="158" y="84" fill="${COLORS.white}" font-family="DejaVu Sans, Arial, sans-serif" font-size="33" font-weight="900" letter-spacing="2">POPBEEZ</text>
    <text x="160" y="123" fill="#FFFFFF" fill-opacity=".7" font-family="DejaVu Sans, Arial, sans-serif" font-size="16" font-weight="700" letter-spacing="2.4">FILM · DRAMA · MUSIK</text>
    <path d="M52 154H592" stroke="${COLORS.pink}" stroke-width="4"/>
    <rect x="922" y="49" width="105" height="56" rx="28" fill="#101014" fill-opacity=".92" stroke="#FFFFFF" stroke-opacity=".76" stroke-width="2"/>
    ${solidText(`${slide}/${DRAMA_REVIEW_SLIDE_COUNT}`, 974, 85, 21, COLORS.white, 900, "middle")}`;
}

function footerMarkup(label: "ILUSTRASI" | "POSTER"): string {
  return `<path d="M54 1250H1026" stroke="${COLORS.pink}" stroke-width="3" opacity=".9"/>
    <rect x="55" y="1272" width="160" height="40" rx="20" fill="${COLORS.pink}"/>
    ${solidText(label, 135, 1298, 17, "#FFFFFF", 900, "middle", "letter-spacing=\"1.2\"")}
    ${solidText("POPBEEZ · EDITORIAL", 1020, 1300, 17, "#FFFFFF", 800, "end", "letter-spacing=\"1.2\"")}`;
}

function badge(label: string, x: number, y: number, width: number, fill = COLORS.pink, textColor = "#FFFFFF"): string {
  return `<path d="M${x + 10} ${y}H${x + width - 18}L${x + width} ${y + 28}L${x + width - 10} ${y + 58}H${x}Z" fill="${fill}"/>
    ${textLines(label.toLocaleUpperCase("id-ID"), x + width / 2, y + 38, { maxWidth: width - 38, maxHeight: 24, maxLines: 1, size: 17, minSize: 13, fill: textColor, weight: 900, anchor: "middle", label: "Label kategori" })}`;
}

function divider(y: number, x = 62, width = 956, color: string = COLORS.line): string {
  return `<path d="M${x} ${y}H${x + width}" stroke="${color}" stroke-opacity=".78" stroke-width="2"/>`;
}

function textBackground(): string {
  return `<defs><linearGradient id="coverShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#101014" stop-opacity="0"/><stop offset="100%" stop-color="#101014" stop-opacity=".56"/></linearGradient></defs>`;
}

function buildDramaReviewCoverSvg(review: DramaReviewBrief): string {
  const hero = DRAMA_REVIEW_DESIGN_TOKENS.layout.hero;
  let titleLayout: DramaTextLayout;
  try {
    titleLayout = layoutDramaText(review.title.toLocaleUpperCase("id-ID"), {
      width: 430, height: 232, fontSize: 62, minFontSize: 42, maxLines: 3, weight: 900, lineHeightRatio: 1.08, label: "Judul cover",
    });
  } catch {
    titleLayout = layoutDramaText(review.title.toLocaleUpperCase("id-ID"), {
      width: 430, height: 232, fontSize: 43, minFontSize: 34, maxLines: 4, weight: 900, lineHeightRatio: 1.1, label: "Judul cover",
    });
  }
  const titleY = 315;
  const titleBottom = titleY + Math.max(0, titleLayout.lines.length - 1) * titleLayout.lineHeight + titleLayout.fontSize;
  const hookY = titleBottom + 30;
  const hookLayout = layoutDramaText(review.hook, {
    width: 430,
    height: Math.max(78, 710 - hookY),
    fontSize: 24,
    minFontSize: 17,
    maxLines: 3,
    weight: 600,
    lineHeightRatio: 1.22,
    label: "Hook cover",
  });
  const ratingY = Math.max(738, hookY + hookLayout.height + 22);
  if (ratingY + 100 > 924) throw new Error("Komposisi cover tidak muat: pendekkan judul atau hook agar tidak saling bertumpuk.");

  const titleMarkup = titleLayout.lines.map((line, index) => textFromLayout({ ...titleLayout, lines: [line], height: titleLayout.lineHeight }, 62, titleY + index * titleLayout.lineHeight, {
    fill: index === titleLayout.lines.length - 1 ? COLORS.yellow : COLORS.white,
    weight: 900,
    letterSpacing: -1.2,
  })).join("");
  const ratingLabel = review.ratingType === "editorial"
    ? "SKOR REDAKSI · OPINI POPBEEZ"
    : "RATING EKSTERNAL · SUMBER DI SLIDE INFO";
  const ratingLabelMarkup = textLines(ratingLabel, 173, ratingY + 76, {
    maxWidth: 300, maxHeight: 34, maxLines: 2, size: 14, minSize: 11, fill: COLORS.dark, weight: 800, label: "Label sumber rating",
  });
  const episodeText = review.episodeCount ? `${review.episodeCount} EPISODE` : "";
  const releaseText = review.releaseLabel.trim();
  const hasEpisode = Boolean(episodeText);
  const hasRelease = Boolean(releaseText);
  const genreWidth = hasEpisode || hasRelease ? 410 : 956;
  const episodeX = 550;
  const episodeWidth = hasRelease ? 190 : 430;
  const releaseX = hasEpisode ? 790 : 550;
  const releaseWidth = hasEpisode ? 232 : 468;
  const genreLayout = layoutDramaText(review.genre.toLocaleUpperCase("id-ID"), {
    width: genreWidth, height: 58, fontSize: 20, minFontSize: 15, maxLines: 2, weight: 800, lineHeightRatio: 1.12, label: "Genre cover",
  });
  const metaMarkup = `${divider(972)}
    ${solidText("GENRE", 62, 1012, 13, COLORS.yellow, 900, "start", "letter-spacing=\"1.5\"")}
    ${textFromLayout(genreLayout, 62, 1048, { fill: COLORS.white, weight: 800 })}
    ${episodeText ? `${solidText("EPISODE", episodeX, 1012, 13, COLORS.yellow, 900, "start", "letter-spacing=\"1.5\"")}${textLines(episodeText, episodeX, 1048, { maxWidth: episodeWidth, maxHeight: 56, maxLines: 2, size: 20, minSize: 16, fill: COLORS.white, weight: 800, label: "Jumlah episode" })}` : ""}
    ${releaseText ? `${solidText("STATUS / RILIS", releaseX, 1012, 13, COLORS.yellow, 900, "start", "letter-spacing=\"1.3\"")}${textLines(releaseText, releaseX, 1048, { maxWidth: releaseWidth, maxHeight: 56, maxLines: 2, size: 18, minSize: 14, fill: COLORS.white, weight: 700, label: "Status atau label rilis" })}` : ""}`;

  const heroOverlay = `<rect x="${hero.x}" y="${hero.y}" width="${hero.width}" height="${hero.height}" rx="${DRAMA_REVIEW_DESIGN_TOKENS.radius.hero}" fill="url(#coverShade)" opacity=".2"/>
    <path d="M${hero.x + 30} ${hero.y + hero.height - 3}H${hero.x + hero.width - 30}" stroke="${COLORS.yellow}" stroke-opacity=".72" stroke-width="3"/>`;
  const posterCredit = review.poster
    ? textLines(`POSTER · ${review.poster.credit}`, hero.x + 26, hero.y + hero.height - 28, { maxWidth: hero.width - 52, maxHeight: 22, maxLines: 1, size: 13, minSize: 11, fill: COLORS.white, weight: 700, label: "Kredit poster" })
    : "";
  const arrow = `<path d="M430 1186H563M563 1186l-23-20m23 20l-23 20" fill="none" stroke="${COLORS.pink}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${textBackground()}${brandHeader(1)}
    ${badge("Drama Review", 62, 207, 286)}
    ${titleMarkup}
    ${textFromLayout(hookLayout, 65, hookY, { fill: COLORS.white, weight: 600 })}
    <rect x="62" y="${ratingY}" width="432" height="100" rx="22" fill="${COLORS.yellow}"/>
    <circle cx="112" cy="${ratingY + 50}" r="29" fill="${COLORS.dark}"/>
    ${solidText("★", 112, ratingY + 61, 31, COLORS.yellow, 900, "middle")}
    ${solidText(`${review.ratingValue.toFixed(1)} / 10`, 172, ratingY + 47, 35, COLORS.dark, 900)}
    ${ratingLabelMarkup}
    ${heroOverlay}${posterCredit}
    ${metaMarkup}
    ${solidText("GESER UNTUK ULASAN LENGKAP", 62, 1194, 17, COLORS.white, 800, "start", "letter-spacing=\".7\"")}${arrow}
    ${footerMarkup(review.poster ? "POSTER" : "ILUSTRASI")}
  </svg>`;
}

function buildInformationSlide(review: DramaReviewBrief): string {
  const titleLayout = layoutDramaText(review.title, {
    width: 950, height: 124, fontSize: 50, minFontSize: 34, maxLines: 2, weight: 900, lineHeightRatio: 1.08, label: "Judul informasi",
  });
  const hasEpisode = Boolean(review.episodeCount);
  const genreWidth = hasEpisode ? 300 : 430;
  const ratingX = hasEpisode ? 654 : 560;
  const ratingWidth = hasEpisode ? 340 : 458;
  const genreLayout = layoutDramaText(review.genre, {
    width: genreWidth, height: 72, fontSize: 24, minFontSize: 17, maxLines: 2, weight: 700, lineHeightRatio: 1.15, label: "Genre informasi",
  });
  const synopsisLayout = layoutDramaText(review.synopsis, {
    width: 870, height: 286, fontSize: 29, minFontSize: 20, maxLines: 8, weight: 500, lineHeightRatio: 1.24, label: "Sinopsis",
  });
  const sourceLines = [
    `SUMBER FAKTA · ${review.factSourceLabel}`,
    ...(review.ratingType === "external" ? [`RATING EKSTERNAL · ${review.ratingSourceLabel} · ${review.ratingAsOf}`] : []),
    ...(review.poster ? [`KREDIT POSTER · ${review.poster.credit}`] : []),
  ];
  const synopsisTextY = 824;
  const sourceY = Math.min(1154, synopsisTextY + synopsisLayout.height + 54);
  const synopsisRuleBottom = Math.min(1138, synopsisTextY + synopsisLayout.height + 18);
  const sourceMarkup = sourceLines.map((line, index) => textLines(line, 96, sourceY + index * 25, {
    maxWidth: 858, maxHeight: 22, maxLines: 1, size: 16, minSize: 13, fill: index === 0 ? COLORS.muted : COLORS.yellow, weight: 700, label: "Informasi sumber",
  })).join("");
  const ratingLabel = review.ratingType === "editorial"
    ? "SKOR REDAKSI · OPINI"
    : `RATING EKSTERNAL · ${review.ratingSourceLabel!.toLocaleUpperCase("id-ID")}`;
  const ratingNote = review.ratingType === "editorial" ? "Penilaian PopBeez" : `Per ${review.ratingAsOf}`;
  const episodeMarkup = review.episodeCount
    ? `${solidText("EPISODE", 414, 492, 14, COLORS.yellow, 900, "start", "letter-spacing=\"1.4\"")}${solidText(`${review.episodeCount}`, 414, 540, 31, COLORS.white, 800)}`
    : "";
  const infoDividers = hasEpisode
    ? `<path d="M384 458V584M618 458V584" stroke="${COLORS.line}" stroke-width="2"/>`
    : `<path d="M524 458V584" stroke="${COLORS.line}" stroke-width="2"/>`;
  const releaseMarkup = review.releaseLabel.trim()
    ? `${solidText("STATUS / RILIS", 62, 646, 14, COLORS.yellow, 900, "start", "letter-spacing=\"1.4\"")}${textLines(review.releaseLabel, 240, 646, { maxWidth: 760, maxHeight: 36, maxLines: 1, size: 18, minSize: 14, fill: COLORS.white, weight: 700, label: "Status atau label rilis" })}`
    : "";
  const synopsisY = 710;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${brandHeader(2)}${badge("Informasi Utama", 62, 207, 360)}
    ${textFromLayout(titleLayout, 62, 322, { fill: COLORS.white, weight: 900, letterSpacing: -.8 })}
    ${divider(432, 62, 956, COLORS.pink)}
    ${solidText("GENRE", 62, 492, 14, COLORS.yellow, 900, "start", "letter-spacing=\"1.4\"")}
    ${textFromLayout(genreLayout, 62, 540, { fill: COLORS.white, weight: 700 })}
    ${infoDividers}
    ${episodeMarkup}
    ${textLines(ratingLabel, ratingX, 492, { maxWidth: ratingWidth, maxHeight: 38, maxLines: 2, size: 15, minSize: 12, fill: COLORS.yellow, weight: 900, label: "Sumber rating" })}
    ${solidText(`${review.ratingValue.toFixed(1)} / 10`, ratingX, 540, 31, COLORS.white, 900)}
    ${textLines(ratingNote, ratingX, 575, { maxWidth: ratingWidth, maxHeight: 28, maxLines: 1, size: 14, minSize: 12, fill: COLORS.muted, weight: 600, label: "Keterangan rating" })}
    ${releaseMarkup}
    <path d="M62 ${synopsisY}V${synopsisRuleBottom}" stroke="${COLORS.pink}" stroke-width="8"/>
    ${solidText("SINOPSIS", 96, 755, 16, COLORS.yellow, 900, "start", "letter-spacing=\"2\"")}
    ${textFromLayout(synopsisLayout, 96, synopsisTextY, { fill: COLORS.white, weight: 500 })}
    ${sourceMarkup}
    ${footerMarkup("ILUSTRASI")}
  </svg>`;
}

function buildHighlightsSlide(review: DramaReviewBrief): string {
  const rows = review.highlights.map((item, index) => {
    const y = 370 + index * 260;
    const headingLayout = layoutDramaText(item.heading, {
      width: 796, height: 45, fontSize: 29, minFontSize: 21, maxLines: 1, weight: 900, lineHeightRatio: 1.1, label: `Judul highlight ${index + 1}`,
    });
    const bodyLayout = layoutDramaText(item.text, {
      width: 796, height: 118, fontSize: 23, minFontSize: 18, maxLines: 3, weight: 500, lineHeightRatio: 1.22, label: `Uraian highlight ${index + 1}`,
    });
    return `${solidText(String(index + 1).padStart(2, "0"), 66, y + 72, 54, index === 1 ? COLORS.yellow : COLORS.pink, 900)}
      ${textFromLayout(headingLayout, 178, y + 49, { fill: COLORS.yellow, weight: 900 })}
      ${textFromLayout(bodyLayout, 178, y + 102, { fill: COLORS.white, weight: 500 })}
      ${index < 2 ? divider(y + 206, 178, 824, COLORS.line) : ""}`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${brandHeader(3)}${badge("Alasan Menonton", 62, 207, 386)}
    ${solidText("TIGA HAL YANG MENARIK", 62, 326, 37, COLORS.white, 800, "start", "letter-spacing=\".8\"")}
    ${rows}${footerMarkup("ILUSTRASI")}
  </svg>`;
}

function buildAnalysisSlide(review: DramaReviewBrief): string {
  const analysisLayout = layoutDramaText(review.analysis, {
    width: 928, height: 330, fontSize: 31, minFontSize: 22, maxLines: 8, weight: 600, lineHeightRatio: 1.25, label: "Analisis redaksi",
  });
  const hasCaveat = Boolean(review.caveat.trim());
  const strengthLayout = layoutDramaText(review.strength, {
    width: hasCaveat ? 405 : 890, height: 228, fontSize: 24, minFontSize: 18, maxLines: 6, weight: 600, lineHeightRatio: 1.24, label: "Kekuatan utama",
  });
  const caveatLayout = hasCaveat ? layoutDramaText(review.caveat, {
    width: 405, height: 228, fontSize: 24, minFontSize: 18, maxLines: 6, weight: 600, lineHeightRatio: 1.24, label: "Catatan redaksi",
  }) : null;
  const analysisTextY = 424;
  const sectionDividerY = Math.min(780, Math.max(660, analysisTextY + analysisLayout.height + 52));
  const sectionHeadingY = sectionDividerY + 55;
  const lowerTextY = sectionDividerY + 108;
  const analysisAccentBottom = Math.min(sectionDividerY - 24, analysisTextY + analysisLayout.height + 28);
  const columnDividerBottom = Math.min(1154, lowerTextY + Math.max(strengthLayout.height, caveatLayout?.height ?? 0) + 32);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${brandHeader(4)}${badge("Analisis Redaksi", 62, 207, 380)}
    ${solidText("APA YANG MENONJOL?", 62, 326, 38, COLORS.white, 800)}
    <path d="M62 380H72V${analysisAccentBottom}H62Z" fill="${COLORS.pink}"/>
    ${textFromLayout(analysisLayout, 105, analysisTextY, { fill: COLORS.white, weight: 600 })}
    ${divider(sectionDividerY, 62, 956, COLORS.pink)}
    ${solidText("KEKUATAN", 62, sectionHeadingY, 17, COLORS.yellow, 900, "start", "letter-spacing=\"1.7\"")}
    ${textFromLayout(strengthLayout, 62, lowerTextY, { fill: COLORS.white, weight: 600 })}
    ${hasCaveat ? `<path d="M540 ${sectionDividerY + 42}V${columnDividerBottom}" stroke="${COLORS.line}" stroke-width="2"/>${solidText("CATATAN", 584, sectionHeadingY, 17, COLORS.pinkLight, 900, "start", "letter-spacing=\"1.7\"")}${textFromLayout(caveatLayout!, 584, lowerTextY, { fill: COLORS.white, weight: 600 })}` : ""}
    ${footerMarkup("ILUSTRASI")}
  </svg>`;
}

function buildVerdictSlide(review: DramaReviewBrief): string {
  const verdictLabel = review.verdict === "recommended" ? "LAYAK DITONTON" : review.verdict === "watchlist" ? "MASUK WATCHLIST" : "LEWATI DULU";
  const verdictLayout = layoutDramaText(verdictLabel, {
    width: 940, height: 178, fontSize: 76, minFontSize: 54, maxLines: 2, weight: 900, lineHeightRatio: 1.02, label: "Verdict",
  });
  const reasonLayout = layoutDramaText(review.verdictCopy, {
    width: 890, height: 190, fontSize: 29, minFontSize: 21, maxLines: 5, weight: 600, lineHeightRatio: 1.25, label: "Alasan verdict",
  });
  const audienceLayout = layoutDramaText(review.audienceFit, {
    width: 870, height: 120, fontSize: 25, minFontSize: 18, maxLines: 3, weight: 700, lineHeightRatio: 1.2, label: "Rekomendasi penonton",
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${brandHeader(5)}${badge("Verdict PopBeez", 62, 207, 365)}
    ${textFromLayout(verdictLayout, 62, 380, { fill: COLORS.yellow, weight: 900, letterSpacing: -1 })}
    ${divider(574, 62, 956, COLORS.pink)}
    ${solidText("ALASAN REDAKSI", 62, 635, 17, COLORS.pinkLight, 900, "start", "letter-spacing=\"1.7\"")}
    ${textFromLayout(reasonLayout, 62, 696, { fill: COLORS.white, weight: 600 })}
    <path d="M62 928H72V1120H62Z" fill="${COLORS.yellow}"/>
    ${solidText("REKOMENDASI UNTUK", 100, 968, 16, COLORS.yellow, 900, "start", "letter-spacing=\"1.5\"")}
    ${textFromLayout(audienceLayout, 100, 1024, { fill: COLORS.white, weight: 700 })}
    ${footerMarkup("ILUSTRASI")}
  </svg>`;
}

function buildCommentSlide(review: DramaReviewBrief): string {
  const questionLayout = layoutDramaText(review.question, {
    width: 890, height: 300, fontSize: 48, minFontSize: 32, maxLines: 4, weight: 800, lineHeightRatio: 1.17, label: "Pertanyaan komentar",
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${brandHeader(6)}${badge("Giliran Beezers", 62, 207, 382)}
    ${solidText("APA PENDAPATMU?", 62, 374, 67, COLORS.yellow, 900, "start", "letter-spacing=\"-1\"")}
    <text x="63" y="525" fill="${COLORS.pink}" font-family="DejaVu Sans, Arial, sans-serif" font-size="118" font-weight="900">“</text>
    ${textFromLayout(questionLayout, 94, 632, { fill: COLORS.white, weight: 800 })}
    <path d="M62 930H1018" stroke="${COLORS.pink}" stroke-width="4"/>
    ${solidText("TULIS PENDAPATMU DI KOLOM KOMENTAR", 62, 1000, 22, COLORS.white, 900, "start", "letter-spacing=\".8\"")}
    ${solidText("Sampai jumpa di review berikutnya, Beezers!", 62, 1066, 20, COLORS.yellow, 700)}
    ${footerMarkup("ILUSTRASI")}
  </svg>`;
}

function buildSlideSvg(review: DramaReviewBrief, slide: number): string {
  if (slide === 1) return buildDramaReviewCoverSvg(review);
  if (slide === 2) return buildInformationSlide(review);
  if (slide === 3) return buildHighlightsSlide(review);
  if (slide === 4) return buildAnalysisSlide(review);
  if (slide === 5) return buildVerdictSlide(review);
  return buildCommentSlide(review);
}

async function bundledLogo(size = 84): Promise<Buffer> {
  const source = await readFile(resolve(process.cwd(), "public/brand/popbeez_icon.png"));
  return circularLogoBuffer(source, size);
}

async function normalizeCoverAsset(source: Uint8Array, label: string, maxBytes: number): Promise<Buffer> {
  if (source.byteLength === 0 || source.byteLength > maxBytes) throw new Error(`${label} terlalu besar atau kosong.`);
  const input = Buffer.from(source);
  const metadata = await sharp(input, { limitInputPixels: 40_000_000 }).metadata();
  const ratio = metadata.width && metadata.height ? metadata.width / metadata.height : 0;
  if (!metadata.width || !metadata.height || metadata.width < 200 || metadata.height < 300 || ratio < 0.4 || ratio > 1) {
    throw new Error(`${label} harus berupa gambar portrait yang valid; periksa dimensi dan rasio aspeknya.`);
  }
  const hero = DRAMA_REVIEW_DESIGN_TOKENS.layout.hero;
  const pixels = await sharp(input, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize(hero.width, hero.height, { fit: "cover", position: "attention" })
    .png()
    .toBuffer();
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${hero.width}" height="${hero.height}"><rect width="${hero.width}" height="${hero.height}" rx="${DRAMA_REVIEW_DESIGN_TOKENS.radius.hero}" fill="#fff"/></svg>`);
  return sharp(pixels).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}

export async function renderDramaReviewCarousel(
  value: unknown,
  options: { posterJpeg?: Uint8Array | null; heroIllustration?: DramaReviewAiIllustration | null; now?: Date } = {},
): Promise<{ slides: DramaReviewSlide[]; provenance: DramaReviewProvenance }> {
  const review = parseDramaReviewBrief(value);
  const generatedAt = options.now && Number.isFinite(options.now.getTime()) ? options.now : new Date();
  if (Boolean(review.poster) !== Boolean(options.posterJpeg)) {
    throw new Error("Poster sumber harus tersedia tepat ketika brief menyertakan poster.");
  }
  if (review.poster && options.heroIllustration) throw new Error("Pilih poster atau ilustrasi AI sebagai visual utama, bukan keduanya.");

  const vectorAsset = review.poster || options.heroIllustration
    ? null
    : await sharp(Buffer.from(cinematicHeroSvg(review))).png().toBuffer();
  const sourceAsset = review.poster ? options.posterJpeg! : options.heroIllustration?.bytes ?? vectorAsset!;
  const heroImage = await normalizeCoverAsset(sourceAsset, review.poster ? "Poster" : "Ilustrasi cover", review.poster ? 5_000_000 : 4_000_000);
  const heroImageSha256 = createHash("sha256").update(heroImage).digest("hex");
  const [logo] = await Promise.all([bundledLogo(), ensureBundledFonts()]);
  const logoMetadata = await sharp(logo).metadata();
  if (!logoMetadata.width || !logoMetadata.height || logoMetadata.width !== logoMetadata.height) {
    throw new Error("Logo PopBeez harus berbentuk persegi agar tidak terdistorsi.");
  }
  const slideLabels = ["Cover", "Informasi utama", "Alasan menonton", "Analisis PopBeez", "Verdict", "Pertanyaan Beezers"];
  const slides = await Promise.all(Array.from({ length: DRAMA_REVIEW_SLIDE_COUNT }, async (_, index) => {
    const number = index + 1;
    const base = await sharp(Buffer.from(backdropSvg(review.atmosphere, number))).png().toBuffer();
    const layers: Array<{ input: Buffer; left: number; top: number }> = [];
    if (number === 1) {
      const hero = DRAMA_REVIEW_DESIGN_TOKENS.layout.hero;
      layers.push({ input: heroImage, left: hero.x, top: hero.y });
    }
    layers.push({ input: Buffer.from(buildSlideSvg(review, number)), left: 0, top: 0 });
    layers.push({ input: logo, left: 54, top: 39 });
    const image = await sharp(base).composite(layers).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    const metadata = await sharp(image).metadata();
    if (metadata.width !== DRAMA_REVIEW_WIDTH || metadata.height !== DRAMA_REVIEW_HEIGHT) {
      throw new Error(`Slide ${number} tidak sesuai ukuran kanvas 1080 × 1350.`);
    }
    return { number, label: slideLabels[number - 1]!, image };
  }));

  const sourceUrls = [review.factSourceUrl];
  if (review.ratingType === "external" && review.ratingSourceUrl) sourceUrls.push(review.ratingSourceUrl);
  if (review.poster) sourceUrls.push(review.poster.sourceUrl);
  const heroVisualSource = review.poster
    ? "poster"
    : options.heroIllustration
      ? "ai_generated_illustration"
      : "cinematic_vector_illustration";
  return {
    slides,
    provenance: {
      engineVersion: DRAMA_REVIEW_ENGINE_VERSION,
      generatedAt: options.heroIllustration?.generatedAt ?? generatedAt.toISOString(),
      source: "original_vectors",
      heroVisualSource,
      heroImageSha256,
      ...(options.heroIllustration ? {
        heroModel: options.heroIllustration.model,
        heroPromptVersion: options.heroIllustration.promptVersion,
        heroPromptSha256: options.heroIllustration.promptSha256,
      } : {}),
      posterUsed: Boolean(review.poster),
      ...(review.poster ? { posterCredit: review.poster.credit, posterRightsStatus: review.poster.rights.rightsStatus } : {}),
      illustrationLabel: "ILUSTRASI",
      requiresHumanReview: true,
      commercialTermsReviewRequired: Boolean(options.heroIllustration),
      sourceUrls,
    },
  };
}

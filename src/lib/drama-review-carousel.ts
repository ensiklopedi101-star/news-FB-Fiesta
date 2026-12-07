import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { circularLogoBuffer } from "@/lib/logo-circle";
import { ensureBundledFonts } from "@/lib/og-card";
import { editorialAssetRightSchema, type EditorialRightsStatus } from "@/lib/editorial-evidence";
import { isSafePublicHttpsUrl } from "@/lib/safe-url";
import { ORIGINAL_VISUAL_ATMOSPHERES, type OriginalVisualAtmosphere } from "@/lib/original-visual";
import { DRAMA_REVIEW_COVER_HOOK_MAX_CHARS } from "@/lib/drama-review-constants";
export { DRAMA_REVIEW_COVER_HOOK_MAX_CHARS } from "@/lib/drama-review-constants";

export const DRAMA_REVIEW_WIDTH = 1080;
export const DRAMA_REVIEW_HEIGHT = 1350;
export const DRAMA_REVIEW_SLIDE_COUNT = 6;
export const DRAMA_REVIEW_ENGINE_VERSION = "popbeez-drama-review-v4" as const;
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
  sourceUrl: publicSourceUrl.optional(),
  credit: safeCopy(2, 100, "Kredit poster").optional(),
  rights: editorialAssetRightSchema.optional(),
}).strict().transform((poster) => {
  const sourceUrl = poster.imageUrl;
  const credit = new URL(poster.imageUrl).hostname.replace(/^www\./i, "");
  return { ...poster, sourceUrl, credit };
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
  posterRightsStatus?: EditorialRightsStatus;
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
  const patterns: Array<{ style: DramaReviewGenreStyle; pattern: RegExp }> = [
    { style: "horror", pattern: /horor|horror|supranatural|supernatural|hantu/ },
    { style: "mystery", pattern: /misteri|mystery|detektif|thriller|suspens|suspense/ },
    { style: "romance", pattern: /romance|romantis|romansa|romantic|cinta|love/ },
    { style: "period", pattern: /period|sejarah|historical|sageuk|kerajaan|kolosal/ },
    { style: "fantasy", pattern: /fantasi|fantasy|sihir|mitologi|myth/ },
    { style: "crime", pattern: /kriminal|crime|polisi|gangster|heist/ },
    { style: "comedy", pattern: /komedi|comedy|sitcom/ },
    { style: "action", pattern: /aksi|action|petualangan|adventure|perang|war/ },
    { style: "slice_of_life", pattern: /slice of life|keluarga|family|sekolah|school|coming of age/ },
  ];
  const firstMatch = patterns
    .map(({ style, pattern }) => ({ style, index: genre.search(pattern) }))
    .filter((match) => match.index >= 0)
    .sort((left, right) => left.index - right.index)[0];
  return firstMatch?.style ?? "drama";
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

function cinematicSlideMotif(slide: number): string {
  switch (slide) {
    case 2:
      return `<g transform="translate(798 258)" opacity=".14">
        <circle cx="112" cy="112" r="100" fill="none" stroke="${COLORS.yellow}" stroke-opacity=".74" stroke-width="11"/>
        <circle cx="112" cy="112" r="70" fill="none" stroke="${COLORS.pink}" stroke-opacity=".72" stroke-width="5"/>
        <circle cx="112" cy="112" r="26" fill="${COLORS.yellow}" fill-opacity=".22" stroke="${COLORS.yellow}" stroke-width="9"/>
        <g fill="${COLORS.pink}"><circle cx="112" cy="47" r="15"/><circle cx="168" cy="79" r="15"/><circle cx="168" cy="145" r="15"/><circle cx="112" cy="177" r="15"/><circle cx="56" cy="145" r="15"/><circle cx="56" cy="79" r="15"/></g>
        <path d="M190 34Q278 112 190 190M34 190Q-38 112 34 34" fill="none" stroke="${COLORS.white}" stroke-opacity=".54" stroke-width="7"/>
      </g>`;
    case 3:
      return `<g transform="translate(842 214) scale(1.65)" opacity=".13">${symbolGlyph("rose", COLORS.pink)}</g>`;
    case 4:
      return `<g transform="translate(832 226) rotate(17 50 50) scale(2.35)" opacity=".12">${symbolGlyph("feather", COLORS.yellow)}</g>
        <path d="M927 210Q1007 304 902 388" fill="none" stroke="${COLORS.pink}" stroke-opacity=".32" stroke-width="4"/>`;
    case 5:
      return `<g transform="translate(746 229)" opacity=".13">
        <path d="M18 158 66 62 136 112 202 32 269 112 340 62 388 158 360 265H46Z" fill="${COLORS.pink}" fill-opacity=".12" stroke="${COLORS.yellow}" stroke-width="10" stroke-linejoin="round"/>
        <path d="M44 198H362M80 238H326" stroke="${COLORS.yellow}" stroke-width="8" stroke-linecap="round"/>
        <circle cx="202" cy="32" r="12" fill="${COLORS.yellow}"/>
      </g>`;
    case 6:
      return `<g fill="none" stroke-width="9" opacity=".13">
        <path d="M823 238Q823 218 846 218H995Q1018 218 1018 241V326Q1018 349 995 349H931L888 385V349H846Q823 349 823 326Z" stroke="${COLORS.pink}"/>
        <path d="M745 328Q745 313 762 313H854Q871 313 871 330V378Q871 395 854 395H824L793 421V395H762Q745 395 745 378Z" stroke="${COLORS.yellow}"/>
        <path d="M864 282H977M864 305H950M775 348H839M775 367H827" stroke="${COLORS.white}" stroke-width="5" stroke-linecap="round"/>
      </g>`;
    default:
      return "";
  }
}

function backdropSvg(atmosphere: OriginalVisualAtmosphere, slide: number, ambientArtwork?: string): string {
  const moodTint: Record<OriginalVisualAtmosphere, string> = {
    abstract: "#D43B84",
    palace: "#D18A42",
    night_city: "#6554BA",
    rain: "#318A9C",
    mystery_corridor: "#B77B35",
    dramatic_room: "#A83B6A",
    symbolic_landscape: "#3E9B78",
  };
  const tint = moodTint[atmosphere];
  const glowX = slide % 2 ? 910 : 170;
  const glowY = slide % 2 ? 390 : 905;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    <defs>
      <linearGradient id="reviewBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#21151F"/><stop offset="42%" stop-color="#121017"/><stop offset="100%" stop-color="#090A10"/></linearGradient>
      <radialGradient id="reviewMoodGlow"><stop offset="0%" stop-color="${tint}" stop-opacity=".34"/><stop offset="62%" stop-color="${tint}" stop-opacity=".12"/><stop offset="100%" stop-color="${tint}" stop-opacity="0"/></radialGradient>
      <linearGradient id="reviewEdgeLight" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${COLORS.pink}" stop-opacity=".14"/><stop offset="52%" stop-color="${COLORS.pink}" stop-opacity="0"/><stop offset="100%" stop-color="${COLORS.yellow}" stop-opacity=".12"/></linearGradient>
      <pattern id="reviewGrain" width="44" height="44" patternUnits="userSpaceOnUse"><circle cx="3" cy="7" r="1.3" fill="#FFFFFF" opacity=".16"/><circle cx="29" cy="19" r="1" fill="#FFFFFF" opacity=".1"/><circle cx="15" cy="36" r=".8" fill="#FFFFFF" opacity=".12"/></pattern>
      <linearGradient id="reviewFloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${tint}" stop-opacity="0"/><stop offset="100%" stop-color="${tint}" stop-opacity=".18"/></linearGradient>
    </defs>
    <rect width="1080" height="1350" fill="url(#reviewBg)"/>
    ${ambientArtwork ? `<image href="${ambientArtwork}" x="0" y="0" width="1080" height="1350" preserveAspectRatio="xMidYMid slice" opacity=".30"/><rect width="1080" height="1350" fill="#0B0A11" opacity=".46"/>` : ""}
    ${cinematicSlideMotif(slide)}
    <ellipse cx="${glowX}" cy="${glowY}" rx="610" ry="620" fill="url(#reviewMoodGlow)"/>
    <path d="M650 0H1080V790Q919 708 809 572T650 0Z" fill="url(#reviewEdgeLight)" opacity=".84"/>
    <path d="M0 795L1080 412V938L0 1325Z" fill="${tint}" opacity=".035"/>
    <path d="M0 1085Q282 990 540 1074T1080 1028V1350H0Z" fill="url(#reviewFloor)"/>
    <path d="M30 0H42V1350H30Z" fill="${COLORS.pink}" opacity=".98"/>
    <path d="M54 179H1026" stroke="#FFFFFF" stroke-opacity=".11" stroke-width="2"/>
    <path d="M62 1219H1018" stroke="${COLORS.yellow}" stroke-opacity=".11" stroke-width="2"/>
    <rect width="1080" height="1350" fill="url(#reviewGrain)" opacity=".22"/>
    <g fill="none" stroke="#FFFFFF" stroke-opacity=".055">
      <path d="M826 211C1036 386 1020 663 788 842" stroke-width="3"/>
      <path d="M870 184C1076 384 1066 674 834 868" stroke-width="1.5"/>
      <path d="M81 1110C256 1037 411 1058 564 1128" stroke-width="2"/>
    </g>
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
  const periodHourglass = review.symbols.includes("hourglass") && !review.symbols.includes("chess") ? `<g>
    <ellipse cx="360" cy="882" rx="76" ry="23" fill="#07080D" opacity=".78"/>
    <path d="M318 704H402M318 878H402" stroke="url(#periodMetal)" stroke-width="16" stroke-linecap="round"/>
    <path d="M330 712C330 744 342 765 360 790 342 812 330 839 330 870H390C390 839 378 812 360 790 378 765 390 744 390 712Z" fill="#F4E8D1" fill-opacity=".14" stroke="#FFF0C1" stroke-opacity=".9" stroke-width="7"/>
    <path d="M338 730H382L360 774Z" fill="#FFD84D" fill-opacity=".9"/>
    <path d="M360 776V818" stroke="#FFD84D" stroke-width="6" stroke-linecap="round"/>
    <path d="M360 815 338 861H382Z" fill="#FFD84D"/>
    <path d="M343 722Q344 752 356 777M377 722Q376 752 364 777" fill="none" stroke="#FFFFFF" stroke-opacity=".72" stroke-width="4" stroke-linecap="round"/>
    <circle cx="360" cy="798" r="4" fill="#FFFFFF"/>
    <circle cx="360" cy="808" r="3" fill="#FFF0C1"/>
  </g>` : "";
  const periodRose = review.symbols.includes("rose") ? `<ellipse cx="535" cy="862" rx="47" ry="16" fill="#08090D" opacity=".7"/>
    <g transform="translate(490 758) scale(1.08)"><circle cx="50" cy="50" r="42" fill="#E74791" fill-opacity=".22"/><path d="M50 49C29 48 28 25 44 25 49 10 69 16 62 31 82 25 83 46 62 53M50 49Q67 54 61 67 54 82 38 73 25 66 34 54M50 55V86M50 73Q39 66 30 76M51 77Q63 65 73 70" fill="none" stroke="#FFD84D" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M48 77Q38 67 29 70M52 80Q63 68 72 70" fill="none" stroke="#54A773" stroke-width="5" stroke-linecap="round"/></g>` : "";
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
      ${periodHourglass}${periodRose}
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
    <text x="160" y="123" fill="#FFFFFF" fill-opacity=".76" font-family="DejaVu Sans, Arial, sans-serif" font-size="16" font-weight="700" letter-spacing="2.4">FILM · DRAMA · MUSIK</text>
    <path d="M52 154H592" stroke="${COLORS.pink}" stroke-width="5"/><path d="M592 154H1026" stroke="#FFFFFF" stroke-opacity=".16" stroke-width="2"/>
    <rect x="922" y="48" width="105" height="58" rx="29" fill="${COLORS.pink}" stroke="#FFFFFF" stroke-opacity=".72" stroke-width="2"/>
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

function symbolGlyph(symbol: DramaReviewSymbol, color: string = COLORS.white): string {
  const stroke = `fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"`;
  switch (symbol) {
    case "heart": return `<path d="M50 82 17 52C-4 31 11 12 29 15 40 16 47 24 50 31 54 23 63 15 74 15 92 15 104 33 84 53Z" ${stroke}/>`;
    case "plot": return `<path d="M17 80H84M24 72V54H39V72M45 72V39H60V72M66 72V23H81V72" ${stroke}/>`;
    case "star": return `<path d="m50 12 11 25 27 3-20 18 6 28-24-14-24 14 6-28-20-18 27-3Z" ${stroke}/>`;
    case "book": return `<path d="M50 25Q34 14 15 20V76Q35 70 50 82M50 25Q66 14 85 20V76Q65 70 50 82ZM50 25V82" ${stroke}/>`;
    case "mask": return `<path d="M17 31Q50 11 83 31L78 63Q67 81 50 87 32 81 22 63Z" ${stroke}/><path d="M29 48Q38 41 45 48M56 48Q64 41 72 48M38 67Q50 73 62 67" ${stroke}/>`;
    case "feather": return `<path d="M24 78Q17 31 75 18 87 15 88 15 87 60 43 72M22 82 72 32M41 62 34 48M54 49 49 36M67 37 63 27" ${stroke}/>`;
    case "lightbulb": return `<path d="M50 15Q25 15 23 39 22 52 37 63V73H63V63Q78 51 77 39 75 15 50 15ZM39 82H61M43 91H57" ${stroke}/>`;
    case "chess": return `<circle cx="50" cy="21" r="9" ${stroke}/><path d="M36 36 31 62Q27 69 25 75H75Q73 68 69 62L64 36ZM20 84H80" ${stroke}/>`;
    case "rose": return `<path d="M50 42C28 42 29 19 45 20 48 5 69 13 62 27 81 22 83 45 62 48M50 43Q68 49 62 62 55 78 37 68 24 61 34 49M50 49V84M50 68Q40 62 31 71M50 75Q61 63 70 68" ${stroke}/>`;
    case "hourglass": return `<path d="M27 16H73M27 84H73M31 18Q31 40 49 50 31 60 31 82M69 18Q69 40 51 50 69 60 69 82M39 69H61" ${stroke}/>`;
  }
}

function symbolBadge(symbol: DramaReviewSymbol, x: number, y: number, size: number, fill: string = COLORS.pink, ring: string = COLORS.yellow): string {
  const scale = size / 100;
  return `<g transform="translate(${x} ${y}) scale(${scale})"><circle cx="50" cy="50" r="47" fill="${fill}"/><circle cx="50" cy="50" r="46" fill="none" stroke="${ring}" stroke-opacity=".62" stroke-width="2"/>${symbolGlyph(symbol)}</g>`;
}

function panelCard(x: number, y: number, width: number, height: number, accent: string = COLORS.pink): string {
  return `<rect x="${x + 4}" y="${y + 8}" width="${width}" height="${height}" rx="25" fill="#050509" opacity=".42"/>
    <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="25" fill="#19171F" stroke="#FFFFFF" stroke-opacity=".14" stroke-width="2"/>
    <path d="M${x + 2} ${y + 30}V${y + height - 30}" stroke="${accent}" stroke-width="5" stroke-linecap="round" opacity=".94"/>
    <path d="M${x + width - 105} ${y + 2}H${x + width - 28}Q${x + width - 2} ${y + 2} ${x + width - 2} ${y + 28}V${y + 55}Q${x + width - 55} ${y + 24} ${x + width - 105} ${y + 2}Z" fill="${accent}" opacity=".075"/>`;
}

function starBurst(cx: number, cy: number, outer: number, inner: number, points: number, fill: string): string {
  const vertices = Array.from({ length: points * 2 }, (_, index) => {
    const angle = -Math.PI / 2 + index * Math.PI / points;
    const radius = index % 2 === 0 ? outer : inner;
    return `${(cx + Math.cos(angle) * radius).toFixed(1)},${(cy + Math.sin(angle) * radius).toFixed(1)}`;
  }).join(" ");
  return `<polygon points="${vertices}" fill="${fill}"/>`;
}

function chatBadge(x: number, y: number, size: number): string {
  const scale = size / 100;
  return `<g transform="translate(${x} ${y}) scale(${scale})"><circle cx="50" cy="50" r="47" fill="${COLORS.pink}"/><circle cx="50" cy="50" r="46" fill="none" stroke="${COLORS.yellow}" stroke-opacity=".66" stroke-width="2"/><path d="M21 27Q21 20 29 20H71Q79 20 79 28V57Q79 64 71 64H52L37 78V64H29Q21 64 21 56Z" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="37" cy="42" r="3" fill="${COLORS.yellow}"/><circle cx="50" cy="42" r="3" fill="${COLORS.yellow}"/><circle cx="63" cy="42" r="3" fill="${COLORS.yellow}"/></g>`;
}

function textBackground(): string {
  return `<defs><linearGradient id="coverShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#101014" stop-opacity="0"/><stop offset="100%" stop-color="#101014" stop-opacity=".56"/></linearGradient></defs>`;
}

function buildDramaReviewCoverSvg(review: DramaReviewBrief): string {
  const hero = DRAMA_REVIEW_DESIGN_TOKENS.layout.hero;
  let titleLayout: DramaTextLayout;
  try {
    titleLayout = layoutDramaText(review.title.toLocaleUpperCase("id-ID"), {
      width: 430, height: 232, fontSize: 68, minFontSize: 43, maxLines: 3, weight: 900, lineHeightRatio: 1.06, label: "Judul cover",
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
    italic: true,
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
  const ratingValue = `${review.ratingValue.toFixed(1)} / 10`;
  const ratingNote = review.ratingType === "editorial" ? "Penilaian PopBeez" : `Per ${review.ratingAsOf}`;
  const fields: Array<{ label: string; value: string; note: string; symbol: DramaReviewSymbol; accent: string; width: number; fontSize: number }> = [
    { label: "GENRE", value: review.genre, note: "", symbol: "book", accent: COLORS.pink, width: review.episodeCount ? 310 : 470, fontSize: 21 },
    ...(review.episodeCount ? [{ label: "EPISODE", value: `${review.episodeCount}`, note: "episode", symbol: "hourglass" as const, accent: COLORS.yellow, width: 220, fontSize: 34 }] : []),
    { label: review.ratingType === "editorial" ? "SKOR REDAKSI" : `RATING · ${review.ratingSourceLabel!.toLocaleUpperCase("id-ID")}`, value: ratingValue, note: ratingNote, symbol: "star", accent: COLORS.yellow, width: review.episodeCount ? 394 : 470, fontSize: 30 },
  ];
  const cardsMarkup = fields.map((field, index) => {
    const x = 62 + fields.slice(0, index).reduce((sum, item) => sum + item.width + 16, 0);
    const valueLayout = layoutDramaText(field.value, {
      width: field.width - 112, height: 68, fontSize: field.fontSize, minFontSize: field.fontSize === 34 ? 27 : 17,
      maxLines: field.label === "GENRE" ? 2 : 1, weight: 800, lineHeightRatio: 1.12, label: field.label,
    });
    const noteMarkup = field.note
      ? textLines(field.note, x + 103, 603, { maxWidth: field.width - 122, maxHeight: 22, maxLines: 1, size: 13, minSize: 11, fill: COLORS.muted, weight: 700, label: `${field.label} note` })
      : "";
    return `${panelCard(x, 448, field.width, 178, field.accent)}
      ${symbolBadge(field.symbol, x + 22, 496, 70, field.accent, field.accent === COLORS.yellow ? COLORS.pink : COLORS.yellow)}
      ${textLines(field.label, x + 105, 490, { maxWidth: field.width - 125, maxHeight: 26, maxLines: 1, size: 13, minSize: 11, fill: field.accent, weight: 900, label: "Label informasi" })}
      ${textFromLayout(valueLayout, x + 105, 548, { fill: COLORS.white, weight: 850 })}${noteMarkup}`;
  }).join("");
  const releaseMarkup = review.releaseLabel.trim()
    ? `${panelCard(62, 646, 956, 78, COLORS.yellow)}${symbolBadge("plot", 78, 660, 50, COLORS.yellow, COLORS.pink)}
      ${solidText("STATUS / RILIS", 148, 682, 13, COLORS.yellow, 900, "start", "letter-spacing=\"1.2\"")}
      ${textLines(review.releaseLabel, 324, 687, { maxWidth: 660, maxHeight: 48, maxLines: 2, size: 18, minSize: 14, fill: COLORS.white, weight: 700, label: "Status atau label rilis" })}`
    : "";
  const synopsisCardY = review.releaseLabel.trim() ? 750 : 650;
  const synopsisTextY = synopsisCardY + 116;
  const synopsisLayout = layoutDramaText(review.synopsis, {
    width: 850, height: 270, fontSize: 28, minFontSize: 20, maxLines: 8, weight: 500, lineHeightRatio: 1.22, label: "Sinopsis",
  });
  const sourceLines = [
    `SUMBER FAKTA · ${review.factSourceLabel}`,
    ...(review.ratingType === "external" ? [`RATING EKSTERNAL · ${review.ratingSourceLabel} · ${review.ratingAsOf}`] : []),
    ...(review.poster ? [`KREDIT POSTER · ${review.poster.credit}`] : []),
  ];
  const sourceY = synopsisTextY + synopsisLayout.height + 38;
  const sourceMarkup = sourceLines.map((line, index) => textLines(line, 130, sourceY + index * 25, {
    maxWidth: 850, maxHeight: 22, maxLines: 1, size: 14, minSize: 11, fill: index === 0 ? COLORS.muted : COLORS.yellow, weight: 700, label: "Informasi sumber",
  })).join("");
  const synopsisCardHeight = Math.min(488, Math.max(360, sourceY - synopsisCardY + sourceLines.length * 25 + 22));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${brandHeader(2)}${badge("Informasi Utama", 62, 207, 360)}
    ${textFromLayout(titleLayout, 62, 322, { fill: COLORS.white, weight: 900, letterSpacing: -.8 })}
    ${divider(418, 62, 956, COLORS.pink)}
    ${cardsMarkup}${releaseMarkup}
    ${panelCard(62, synopsisCardY, 956, synopsisCardHeight, COLORS.pink)}
    ${symbolBadge("feather", 91, synopsisCardY + 28, 56, COLORS.pink, COLORS.yellow)}
    ${solidText("SINOPSIS", 166, synopsisCardY + 65, 16, COLORS.yellow, 900, "start", "letter-spacing=\"2\"")}
    ${textFromLayout(synopsisLayout, 166, synopsisTextY, { fill: COLORS.white, weight: 500 })}
    ${sourceMarkup}
    ${footerMarkup("ILUSTRASI")}
  </svg>`;
}

function buildHighlightsSlide(review: DramaReviewBrief): string {
  const rows = review.highlights.map((item, index) => {
    const y = 350 + index * 240;
    const accent = index === 1 ? COLORS.yellow : index === 2 ? COLORS.pinkLight : COLORS.pink;
    const headingLayout = layoutDramaText(item.heading, {
      width: 720, height: 44, fontSize: 30, minFontSize: 21, maxLines: 1, weight: 900, lineHeightRatio: 1.08, label: `Judul highlight ${index + 1}`,
    });
    const bodyLayout = layoutDramaText(item.text, {
      width: 720, height: 88, fontSize: 23, minFontSize: 18, maxLines: 3, weight: 500, lineHeightRatio: 1.22, label: `Uraian highlight ${index + 1}`,
    });
    return `${panelCard(62, y, 956, 226, accent)}
      ${symbolBadge(item.symbol, 92, y + 65, 96, accent, index === 1 ? COLORS.pink : COLORS.yellow)}
      ${solidText(`0${index + 1} · SOROTAN REDAKSI`, 226, y + 54, 13, accent, 900, "start", "letter-spacing=\"1.2\"")}
      ${textFromLayout(headingLayout, 226, y + 96, { fill: COLORS.yellow, weight: 900 })}
      ${textFromLayout(bodyLayout, 226, y + 143, { fill: COLORS.white, weight: 500 })}`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${brandHeader(3)}${badge("Alasan Menonton", 62, 207, 386)}
    ${solidText("TIGA HAL YANG MENARIK", 62, 326, 37, COLORS.white, 800, "start", "letter-spacing=\".8\"")}
    ${rows}
    <path d="M62 1092H1018" stroke="${COLORS.yellow}" stroke-opacity=".32" stroke-width="2"/>
    ${solidText("SOROTAN EDITORIAL · 3 POIN", 62, 1130, 14, COLORS.muted, 800, "start", "letter-spacing=\"1.6\"")}
    ${symbolBadge(review.highlights[0]!.symbol, 786, 1070, 66, COLORS.pink, COLORS.yellow)}
    ${symbolBadge(review.highlights[1]!.symbol, 868, 1070, 66, COLORS.yellow, COLORS.pink)}
    ${symbolBadge(review.highlights[2]!.symbol, 950, 1070, 66, COLORS.pinkLight, COLORS.yellow)}
    ${footerMarkup("ILUSTRASI")}
  </svg>`;
}

function buildAnalysisSlide(review: DramaReviewBrief): string {
  const analysisLayout = layoutDramaText(review.analysis, {
    width: 810, height: 270, fontSize: 29, minFontSize: 22, maxLines: 8, weight: 600, lineHeightRatio: 1.22, label: "Analisis redaksi",
  });
  const hasCaveat = Boolean(review.caveat.trim());
  const cardWidth = hasCaveat ? 464 : 956;
  const textWidth = cardWidth - 70;
  const strengthLayout = layoutDramaText(review.strength, {
    width: textWidth, height: 178, fontSize: 23, minFontSize: 17, maxLines: 6, weight: 600, lineHeightRatio: 1.2, label: "Kekuatan utama",
  });
  const caveatLayout = hasCaveat ? layoutDramaText(review.caveat, {
    width: textWidth, height: 178, fontSize: 23, minFontSize: 17, maxLines: 6, weight: 600, lineHeightRatio: 1.2, label: "Catatan redaksi",
  }) : null;
  const strengthX = 62;
  const caveatX = hasCaveat ? 554 : 62;
  const lowerY = 796;
  const lowerHeight = 340;
  const strengthMarkup = `${panelCard(strengthX, lowerY, cardWidth, lowerHeight, COLORS.yellow)}
    ${symbolBadge("star", strengthX + 24, lowerY + 28, 64, COLORS.yellow, COLORS.pink)}
    ${solidText("KEKUATAN", strengthX + 108, lowerY + 69, 15, COLORS.yellow, 900, "start", "letter-spacing=\"1.6\"")}
    ${textFromLayout(strengthLayout, strengthX + 32, lowerY + 145, { fill: COLORS.white, weight: 600 })}`;
  const caveatMarkup = hasCaveat
    ? `${panelCard(caveatX, lowerY, cardWidth, lowerHeight, COLORS.pink)}
      ${symbolBadge("hourglass", caveatX + 24, lowerY + 28, 64, COLORS.pink, COLORS.yellow)}
      ${solidText("CATATAN", caveatX + 108, lowerY + 69, 15, COLORS.pinkLight, 900, "start", "letter-spacing=\"1.6\"")}
      ${textFromLayout(caveatLayout!, caveatX + 32, lowerY + 145, { fill: COLORS.white, weight: 600 })}`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${brandHeader(4)}${badge("Analisis Redaksi", 62, 207, 380)}
    ${solidText("ANALISIS POPBEEZ", 62, 326, 38, COLORS.white, 900, "start", "letter-spacing=\".8\"")}
    ${panelCard(62, 366, 956, 410, COLORS.pink)}
    ${symbolBadge("feather", 87, 407, 66, COLORS.pink, COLORS.yellow)}
    ${solidText("PANDANGAN REDAKSI", 176, 450, 14, COLORS.yellow, 900, "start", "letter-spacing=\"1.7\"")}
    <text x="88" y="568" fill="${COLORS.pink}" font-family="DejaVu Sans, Arial, sans-serif" font-size="108" font-weight="900">“</text>
    ${textFromLayout(analysisLayout, 176, 502, { fill: COLORS.white, weight: 600 })}
    ${strengthMarkup}${caveatMarkup}
    ${footerMarkup("ILUSTRASI")}
  </svg>`;
}

function buildVerdictSlide(review: DramaReviewBrief): string {
  const verdictLabel = review.verdict === "recommended" ? "LAYAK DITONTON" : review.verdict === "watchlist" ? "MASUK WATCHLIST" : "LEWATI DULU";
  const verdictLayout = layoutDramaText(verdictLabel, {
    width: 710, height: 150, fontSize: 72, minFontSize: 52, maxLines: 2, weight: 900, lineHeightRatio: 1.02, label: "Verdict",
  });
  const reasonLayout = layoutDramaText(review.verdictCopy, {
    width: 742, height: 146, fontSize: 27, minFontSize: 20, maxLines: 5, weight: 600, lineHeightRatio: 1.2, label: "Alasan verdict",
  });
  const audienceLayout = layoutDramaText(review.audienceFit, {
    width: 742, height: 110, fontSize: 25, minFontSize: 18, maxLines: 4, weight: 700, lineHeightRatio: 1.18, label: "Rekomendasi penonton",
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${brandHeader(5)}${badge("Verdict PopBeez", 62, 207, 365)}
    ${textFromLayout(verdictLayout, 62, 394, { fill: COLORS.yellow, weight: 900, letterSpacing: -1.2 })}
    <circle cx="882" cy="410" r="94" fill="#221A21" stroke="${COLORS.pink}" stroke-width="4"/>
    <circle cx="882" cy="410" r="77" fill="none" stroke="${COLORS.yellow}" stroke-opacity=".55" stroke-width="2"/>
    ${starBurst(882, 410, 62, 45, 12, COLORS.yellow)}
    <g transform="translate(832 360)">${symbolGlyph("star", COLORS.pink)}</g>
    ${panelCard(62, 554, 956, 286, COLORS.pink)}
    ${symbolBadge("feather", 94, 636, 94, COLORS.pink, COLORS.yellow)}
    ${solidText("ALASAN REDAKSI", 222, 626, 15, COLORS.yellow, 900, "start", "letter-spacing=\"1.7\"")}
    ${textFromLayout(reasonLayout, 222, 684, { fill: COLORS.white, weight: 600 })}
    ${panelCard(62, 872, 956, 258, COLORS.yellow)}
    ${symbolBadge("heart", 94, 950, 88, COLORS.yellow, COLORS.pink)}
    ${solidText("COCOK UNTUK", 222, 946, 15, COLORS.yellow, 900, "start", "letter-spacing=\"1.7\"")}
    ${textFromLayout(audienceLayout, 222, 1002, { fill: COLORS.white, weight: 700 })}
    ${footerMarkup("ILUSTRASI")}
  </svg>`;
}

function buildCommentSlide(review: DramaReviewBrief): string {
  const questionLayout = layoutDramaText(review.question, {
    width: 760, height: 280, fontSize: 46, minFontSize: 31, maxLines: 4, weight: 800, lineHeightRatio: 1.17, label: "Pertanyaan komentar",
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    ${brandHeader(6)}${badge("Giliran Beezers", 62, 207, 382)}
    ${solidText("APA PENDAPATMU?", 62, 374, 67, COLORS.yellow, 900, "start", "letter-spacing=\"-1\"")}
    ${panelCard(62, 422, 956, 474, COLORS.pink)}
    ${chatBadge(96, 470, 106)}
    ${solidText("PERTANYAAN UNTUK BEEZERS", 232, 514, 15, COLORS.yellow, 900, "start", "letter-spacing=\"1.8\"")}
    <path d="M232 543H946" stroke="${COLORS.pink}" stroke-opacity=".52" stroke-width="2"/>
    ${textFromLayout(questionLayout, 232, 616, { fill: COLORS.white, weight: 800 })}
    <path d="M232 820H370L395 844V820H946" fill="none" stroke="${COLORS.pink}" stroke-opacity=".56" stroke-width="3" stroke-linejoin="round"/>
    ${panelCard(62, 936, 956, 184, COLORS.yellow)}
    ${chatBadge(91, 976, 105)}
    ${solidText("TULIS PENDAPATMU", 224, 1002, 16, COLORS.yellow, 900, "start", "letter-spacing=\"1.7\"")}
    ${textLines("Di kolom komentar, Beezers!", 224, 1052, { maxWidth: 730, maxHeight: 45, maxLines: 1, size: 30, minSize: 22, fill: COLORS.white, weight: 800, label: "Ajakan komentar" })}
    ${solidText("Sampai jumpa di review berikutnya.", 224, 1090, 17, COLORS.muted, 700)}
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

  const vectorAsset = options.heroIllustration
    ? null
    : await sharp(Buffer.from(cinematicHeroSvg(review))).png().toBuffer();
  const sourceAsset = review.poster ? options.posterJpeg! : options.heroIllustration?.bytes ?? vectorAsset!;
  const ambientAsset = options.heroIllustration?.bytes ?? vectorAsset!;
  const ambientJpeg = await sharp(ambientAsset)
    .resize(DRAMA_REVIEW_WIDTH, DRAMA_REVIEW_HEIGHT, { fit: "cover", position: "attention" })
    .blur(28)
    .modulate({ brightness: 0.84, saturation: 0.72 })
    .jpeg({ quality: 76, mozjpeg: true })
    .toBuffer();
  const ambientArtwork = `data:image/jpeg;base64,${ambientJpeg.toString("base64")}`;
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
    const base = await sharp(Buffer.from(backdropSvg(review.atmosphere, number, number === 1 ? undefined : ambientArtwork))).png().toBuffer();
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
      ...(review.poster ? {
        posterCredit: review.poster.credit,
        ...(review.poster.rights ? { posterRightsStatus: review.poster.rights.rightsStatus } : {}),
      } : {}),
      illustrationLabel: "ILUSTRASI",
      requiresHumanReview: true,
      commercialTermsReviewRequired: Boolean(options.heroIllustration),
      sourceUrls,
    },
  };
}

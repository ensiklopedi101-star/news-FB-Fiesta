import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { isSafePublicHttpsUrl } from "@/lib/safe-url";
import {
  editorialAssetRightSchema,
  type EditorialAssetRight,
  type EditorialAssetUse,
} from "@/lib/editorial-evidence";

export const ORIGINAL_VISUAL_ENGINE_VERSION = "original-editorial-v1" as const;
export const ORIGINAL_VISUAL_PROMPT_VERSION = "abstract-background-v1" as const;
export const ORIGINAL_VISUAL_SIZE = 1080;

export const ORIGINAL_VISUAL_SYMBOLS = [
  "crown",
  "love_letter",
  "antique_clock",
  "sword",
  "flower",
  "key",
  "microphone",
  "stage",
  "royal_ornament",
  "mirror",
] as const;

export const ORIGINAL_VISUAL_ATMOSPHERES = [
  "abstract",
  "palace",
  "night_city",
  "rain",
  "mystery_corridor",
  "dramatic_room",
  "symbolic_landscape",
] as const;

const symbolSchema = z.enum(ORIGINAL_VISUAL_SYMBOLS);
const atmosphereSchema = z.enum(ORIGINAL_VISUAL_ATMOSPHERES);
const safeSourceUrlSchema = z.string().trim().url().max(2_000)
  .refine(isSafePublicHttpsUrl, "URL sumber harus HTTPS publik dan tidak boleh mengarah ke alamat privat.")
  .refine((raw) => {
    try {
      const hostname = new URL(raw).hostname.toLowerCase();
      return !["example.com", "example.org", "example.net"].some((host) => hostname === host || hostname.endsWith(`.${host}`))
        && !["example", "invalid", "test"].some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`));
    } catch {
      return false;
    }
  }, "Ganti URL contoh dengan tautan sumber nyata sebelum membuat visual data.");
const sourceLabelSchema = z.string().trim().min(2).max(100).refine(
  (label) => !/\b(?:contoh|ganti|placeholder|dummy)\b|belum\s+terverifikasi/i.test(label),
  "Label sumber masih berupa placeholder.",
);
const sourceFields = {
  sourceLabel: sourceLabelSchema,
  sourceUrl: safeSourceUrlSchema,
};

const ratingDataSchema = z.object({
  kind: z.literal("rating"),
  heading: z.string().trim().min(2).max(40).default("RATING"),
  scaleMax: z.number().min(1).max(100),
  items: z.array(z.object({ label: z.string().trim().min(1).max(40), value: z.number().min(0).max(100) }).strict()).min(1).max(5),
  ...sourceFields,
}).strict();

const rankingDataSchema = z.object({
  kind: z.literal("ranking"),
  heading: z.string().trim().min(2).max(40).default("PERINGKAT"),
  items: z.array(z.object({ rank: z.number().int().min(1).max(10), label: z.string().trim().min(1).max(40), value: z.string().trim().max(18).optional() }).strict()).min(1).max(5),
  ...sourceFields,
}).strict();

const comparisonDataSchema = z.object({
  kind: z.literal("comparison"),
  heading: z.string().trim().min(2).max(40).default("PERBANDINGAN"),
  leftLabel: z.string().trim().min(1).max(28),
  rightLabel: z.string().trim().min(1).max(28),
  items: z.array(z.object({
    label: z.string().trim().min(1).max(30),
    leftValue: z.number().min(0).max(1_000_000),
    rightValue: z.number().min(0).max(1_000_000),
    unit: z.string().trim().max(10).default(""),
  }).strict()).min(1).max(4),
  ...sourceFields,
}).strict();

const timelineDataSchema = z.object({
  kind: z.literal("timeline"),
  heading: z.string().trim().min(2).max(40).default("LINIMASA"),
  events: z.array(z.object({ dateLabel: z.string().trim().min(1).max(20), label: z.string().trim().min(1).max(48) }).strict()).min(2).max(5),
  ...sourceFields,
}).strict();

const statsDataSchema = z.object({
  kind: z.literal("stats"),
  heading: z.string().trim().min(2).max(40).default("ANGKA UTAMA"),
  items: z.array(z.object({ label: z.string().trim().min(1).max(28), value: z.string().trim().min(1).max(18), unit: z.string().trim().max(10).default("") }).strict()).min(1).max(4),
  ...sourceFields,
}).strict();

const infographicDataSchema = z.object({
  kind: z.literal("infographic"),
  heading: z.string().trim().min(2).max(40).default("INFOGRAFIK"),
  items: z.array(z.object({ label: z.string().trim().min(1).max(32), value: z.string().trim().min(1).max(28), symbol: symbolSchema.optional() }).strict()).min(1).max(4),
  ...sourceFields,
}).strict();

const visualDataSchema = z.union([
  ratingDataSchema,
  rankingDataSchema,
  comparisonDataSchema,
  timelineDataSchema,
  statsDataSchema,
  infographicDataSchema,
]).superRefine((data, context) => {
  if (data.kind === "rating" && data.items.some((item) => item.value > data.scaleMax)) {
    context.addIssue({ code: "custom", path: ["items"], message: "Nilai rating tidak boleh melampaui scaleMax." });
  }
  if (data.kind === "ranking") {
    const ranks = data.items.map((item) => item.rank);
    if (new Set(ranks).size !== ranks.length) {
      context.addIssue({ code: "custom", path: ["items"], message: "Nomor peringkat tidak boleh berulang." });
    }
  }
  if (data.kind === "comparison" && data.leftLabel.toLocaleLowerCase("id-ID") === data.rightLabel.toLocaleLowerCase("id-ID")) {
    context.addIssue({ code: "custom", path: ["rightLabel"], message: "Label pembanding harus berbeda." });
  }
}).optional();

/**
 * This brief intentionally has no photo, poster, character, actor, or free-form
 * illustration-prompt field. Facts/data must be supplied with a source reference.
 */
export const originalVisualBriefSchema = z.object({
  headline: z.string().trim().min(3).max(120),
  subtitle: z.string().trim().max(140).optional(),
  eyebrow: z.string().trim().max(32).default("POPBEEZ EDITORIAL"),
  atmosphere: atmosphereSchema.default("night_city"),
  symbols: z.array(symbolSchema).max(3).default([]),
  data: visualDataSchema,
}).strict();

export type OriginalVisualSymbol = (typeof ORIGINAL_VISUAL_SYMBOLS)[number];
export type OriginalVisualAtmosphere = (typeof ORIGINAL_VISUAL_ATMOSPHERES)[number];
export type OriginalVisualData = z.infer<typeof visualDataSchema>;
export type OriginalVisualBrief = z.infer<typeof originalVisualBriefSchema>;

export type AiIllustrationBackground = {
  bytes: Buffer;
  model: string;
  promptVersion: typeof ORIGINAL_VISUAL_PROMPT_VERSION;
  promptSha256: string;
  generatedAt: string;
  backgroundSha256: string;
};

export type OriginalVisualProvenance = {
  engineVersion: typeof ORIGINAL_VISUAL_ENGINE_VERSION;
  source: "popbeez_vector" | "ai_generated_background";
  generatedAt: string;
  imageSha256: string;
  backgroundSha256: string | null;
  sourceDataUrls: string[];
  illustrationLabel: "ILUSTRASI";
  sourcePhotoUsed: false;
  actorPhotoUsed: false;
  existingPosterUsed: false;
  requiresHumanVisualReview: true;
  commercialTermsReviewRequired: boolean;
  aiModel?: string;
  promptVersion?: typeof ORIGINAL_VISUAL_PROMPT_VERSION;
  promptSha256?: string;
};

/** All supported downstream uses must be explicitly in the permission record. */
export const COMMERCIAL_ACTOR_PHOTO_USES: readonly EditorialAssetUse[] = [
  "facebook_publish",
  "instagram_publish",
  "blob_storage",
  "carousel_derivative",
];
export const COMMERCIAL_REVIEW_CAROUSEL_USES: readonly EditorialAssetUse[] = [
  "facebook_publish",
  "instagram_publish",
  "blob_storage",
  "carousel_derivative",
];

export type EditorialAssetRightsDecision = { allowed: boolean; reasons: string[] };
export type ActorPhotoRightsDecision = EditorialAssetRightsDecision;

/**
 * Fail-closed gate for commercial use of a supplied image asset. It validates the
 * reviewed record and scope; it cannot inspect the underlying license or prove that
 * its owner actually granted permission.
 */
export function checkCommercialEditorialAssetRights(
  input: unknown,
  options: { now?: Date; requiredUses?: readonly EditorialAssetUse[] } = {},
): EditorialAssetRightsDecision {
  const parsed = editorialAssetRightSchema.safeParse(input);
  if (!parsed.success) {
    return { allowed: false, reasons: ["Catatan hak aset visual tidak valid atau belum lengkap."] };
  }
  const asset: EditorialAssetRight = parsed.data;
  const now = options.now && Number.isFinite(options.now.getTime()) ? options.now : new Date();
  const requiredUses = options.requiredUses ?? COMMERCIAL_ACTOR_PHOTO_USES;
  const reasons: string[] = [];

  if (asset.rightsStatus !== "cleared") reasons.push("Status hak aset belum cleared.");
  if (!asset.commercialUseAllowed) reasons.push("Izin penggunaan komersial belum dikonfirmasi secara eksplisit.");
  if (!asset.basis || asset.basis === "generated") reasons.push("Dasar hak aset tidak memadai; aset generatif tidak membuktikan hak atas aset pihak lain.");
  if (!asset.sourceUrl) reasons.push("URL sumber aset visual tidak tersedia.");
  if (!asset.proofReference?.trim()) reasons.push("Referensi bukti izin tidak tersedia.");
  if (!asset.reviewedBy?.trim() || !asset.reviewedAt || Date.parse(asset.reviewedAt) > now.getTime()) {
    reasons.push("Review hak aset oleh editor belum tercatat atau waktunya belum valid.");
  }
  if (asset.expiresAt && Date.parse(asset.expiresAt) <= now.getTime()) {
    reasons.push("Izin aset visual sudah kedaluwarsa.");
  }
  const missingUses = requiredUses.filter((use) => !asset.permittedUses.includes(use));
  if (missingUses.length) reasons.push(`Izin tidak mencakup: ${missingUses.join(", ")}.`);

  return { allowed: reasons.length === 0, reasons };
}

/** Additional helper with the stricter default scope needed for an actor photo. */
export function checkCommercialActorPhotoRights(
  input: unknown,
  options: { now?: Date; requiredUses?: readonly EditorialAssetUse[] } = {},
): ActorPhotoRightsDecision {
  const decision = checkCommercialEditorialAssetRights(input, options);
  const actorSpecificReasons = decision.reasons.map((reason) => reason
    .replace(/aset visual tidak valid/gi, "foto aktor tidak valid")
    .replace(/hak aset visual/gi, "hak foto aktor")
    .replace(/hak aset/gi, "hak foto aktor")
    .replace(/hak aset visual/gi, "hak foto aktor")
    .replace(/aset visual/gi, "foto aktor")
    .replace(/aset generatif/gi, "visual generatif"));
  return { ...decision, reasons: actorSpecificReasons };
}

const PALETTES: Record<OriginalVisualAtmosphere, { background: string; deep: string; accent: string; secondary: string; text: string; muted: string }> = {
  abstract: { background: "#171823", deep: "#090b14", accent: "#7be0d2", secondary: "#eea85c", text: "#fbf8ff", muted: "#c6c4d0" },
  palace: { background: "#171327", deep: "#090813", accent: "#f5c65a", secondary: "#d85c87", text: "#fff8ec", muted: "#d3c8d5" },
  night_city: { background: "#10182e", deep: "#080b18", accent: "#ff4d8d", secondary: "#4fd1dc", text: "#f7f7ff", muted: "#c0c6d8" },
  rain: { background: "#15253a", deep: "#09111d", accent: "#67d4ef", secondary: "#f28da8", text: "#f5f8fb", muted: "#b7c8d6" },
  mystery_corridor: { background: "#251a35", deep: "#0b0711", accent: "#f6c95a", secondary: "#9c75db", text: "#fff9ed", muted: "#c8bdd6" },
  dramatic_room: { background: "#311928", deep: "#0d080e", accent: "#ff5d79", secondary: "#ffd166", text: "#fff7f1", muted: "#d7c3c5" },
  symbolic_landscape: { background: "#17323a", deep: "#071318", accent: "#ffd166", secondary: "#76d6be", text: "#f7fff9", muted: "#c0d6d1" },
};

const SYMBOL_PROMPT_DESCRIPTIONS: Record<OriginalVisualSymbol, string> = {
  crown: "a generic geometric crown emblem",
  love_letter: "a simple folded letter with a small heart seal",
  antique_clock: "a generic antique clock silhouette",
  sword: "a plain ornamental sword icon, not held by anyone",
  flower: "a stylized five-petal flower",
  key: "a simple old-fashioned key emblem",
  microphone: "a generic stage microphone icon",
  stage: "an empty abstract stage with light beams",
  royal_ornament: "symmetrical ornamental arches and flourishes",
  mirror: "a simple oval mirror frame without a reflection of a person",
};

const ATMOSPHERE_PROMPT_DESCRIPTIONS: Record<OriginalVisualAtmosphere, string> = {
  abstract: "an original abstract composition built from geometric shapes, layered paper forms, and restrained color blocks",
  palace: "abstract palace architecture formed from arches and geometric silhouettes",
  night_city: "a fictional night skyline made of simple colored geometric blocks",
  rain: "an abstract rainy-night atmosphere with diagonal lines and reflected color",
  mystery_corridor: "a fictional empty corridor with perspective lines and a glowing doorway",
  dramatic_room: "an empty theatrical room with a single abstract spotlight",
  symbolic_landscape: "an invented symbolic landscape with layered hills and a moon-like circle",
};

function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function parseOriginalVisualBrief(value: unknown): OriginalVisualBrief {
  return originalVisualBriefSchema.parse(value);
}

/**
 * The image-model prompt is assembled only from controlled enums. It never receives
 * the article headline, actor names, source copy, image bytes, title, or character names.
 */
export function buildOriginalIllustrationPrompt(input: {
  atmosphere: OriginalVisualAtmosphere;
  symbols: readonly OriginalVisualSymbol[];
}): string {
  const objects = input.symbols.length
    ? input.symbols.map((symbol) => SYMBOL_PROMPT_DESCRIPTIONS[symbol]).join(", ")
    : "no focal object; rely on original geometric editorial forms";
  return [
    "Create a wholly original square editorial illustration background, not a photograph.",
    `Atmosphere: ${ATMOSPHERE_PROMPT_DESCRIPTIONS[input.atmosphere]}.`,
    `Generic symbolic objects: ${objects}.`,
    "Use abstract geometric shapes, high-contrast editorial color, and generous negative space for typography that will be added later.",
    "Do not depict people, faces, performers, actors, celebrities, fictional characters, recognizable costumes, or a real person.",
    "Do not recreate or imitate any existing poster, artwork, film or television scene, character, brand, logo, composition, or named work.",
    "Do not include text, letters, numbers, title cards, watermarks, or source imagery.",
    "The result must be clearly symbolic artwork, not documentary evidence and not a claim that it depicts an original scene.",
  ].join(" ");
}

export async function generateAiIllustrationBackground(options: {
  atmosphere: OriginalVisualAtmosphere;
  symbols: readonly OriginalVisualSymbol[];
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  now?: Date;
  fetchImpl?: typeof fetch;
}): Promise<AiIllustrationBackground | null> {
  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const model = options.model?.trim() || process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-2.5-flash-image";
  const prompt = buildOriginalIllustrationPrompt({ atmosphere: options.atmosphere, symbols: options.symbols });
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1_000, Math.min(options.timeoutMs ?? 30_000, 60_000)));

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
      candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; mime_type?: string; data?: string }; inline_data?: { mimeType?: string; mime_type?: string; data?: string } }> } }>;
    };
    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const inline = part.inlineData ?? part.inline_data;
      const data = inline?.data;
      const mimeType = inline?.mimeType ?? inline?.mime_type;
      if (!data || !["image/png", "image/jpeg", "image/webp"].includes(mimeType ?? "") || data.length > 16_000_000) continue;
      const decoded = Buffer.from(data, "base64");
      if (decoded.byteLength === 0 || decoded.byteLength > 12_000_000) continue;
      const normalized = await sharp(decoded, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize(ORIGINAL_VISUAL_SIZE, ORIGINAL_VISUAL_SIZE, { fit: "cover", position: "attention" })
        .png()
        .toBuffer();
      const createdAt = options.now && Number.isFinite(options.now.getTime()) ? options.now : new Date();
      return {
        bytes: normalized,
        model,
        promptVersion: ORIGINAL_VISUAL_PROMPT_VERSION,
        promptSha256: sha256(prompt),
        generatedAt: createdAt.toISOString(),
        backgroundSha256: sha256(normalized),
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
  })[character] ?? character);
}

function wrapText(value: string, maxCharacters: number, maxLines: number): string[] {
  const words = value.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  let consumed = 0;
  let truncated = false;

  for (const rawWord of words) {
    consumed += 1;
    const word = rawWord.length > maxCharacters ? `${rawWord.slice(0, maxCharacters - 1)}…` : rawWord;
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxCharacters && current) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines) {
        truncated = true;
        break;
      }
    } else {
      current = next;
    }
  }

  if (lines.length < maxLines && current) lines.push(current);
  if ((truncated || consumed < words.length) && lines.length) {
    const last = lines[lines.length - 1] ?? "";
    lines[lines.length - 1] = `${last.slice(0, Math.max(0, maxCharacters - 1)).trimEnd().replace(/[\\s,;:]+$/u, "")}…`;
  }
  return lines;
}

function textElement(text: string, x: number, y: number, size: number, fill: string, weight = 700, extra = ""): string {
  return `<text x="${x}" y="${y}" fill="${fill}" font-family="DejaVu Sans, sans-serif" font-size="${size}" font-weight="${weight}" ${extra}>${escapeXml(text)}</text>`;
}

function atmosphereArt(atmosphere: OriginalVisualAtmosphere, palette: (typeof PALETTES)[OriginalVisualAtmosphere]): string {
  if (atmosphere === "abstract") {
    return `<g fill="none" stroke="${palette.accent}" stroke-opacity=".2" stroke-width="5"><circle cx="850" cy="180" r="150"/><circle cx="850" cy="180" r="105"/><path d="M585 320L800 105L1015 320M690 0V430M960 0V430"/></g><path d="M720 0H835L710 480H595Z" fill="${palette.secondary}" fill-opacity=".11"/><path d="M0 390L250 310L470 420L660 340L860 430L1080 330V560H0Z" fill="${palette.deep}" fill-opacity=".36"/>`;
  }
  if (atmosphere === "palace") {
    return `<g fill="none" stroke="${palette.accent}" stroke-opacity=".18" stroke-width="5">
      <path d="M585 450V250Q585 95 735 95Q885 95 885 250V450M655 450V270Q655 175 735 175Q815 175 815 270V450"/>
      <path d="M40 390H1040M85 390V280Q85 220 145 220Q205 220 205 280V390M875 390V280Q875 220 935 220Q995 220 995 280V390"/>
      <path d="M0 420H1080" stroke-opacity=".35"/>
    </g><path d="M0 390L90 330L180 390L280 315L380 390L490 330L590 390L700 315L810 390L920 330L1020 390L1080 355V520H0Z" fill="${palette.deep}" fill-opacity=".34"/>`;
  }
  if (atmosphere === "night_city") {
    const buildings = [
      [28, 300, 115, 230], [145, 250, 120, 280], [276, 335, 110, 195], [760, 280, 120, 250], [888, 220, 155, 310], [1000, 330, 90, 200],
    ];
    const silhouettes = buildings.map(([x, y, w, h], index) => `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${palette.deep}" fill-opacity=".72"/>${Array.from({ length: 4 }, (_, row) => `<circle cx="${Number(x) + 25 + (row % 2) * 36}" cy="${Number(y) + 35 + row * 38}" r="4" fill="${index % 2 ? palette.secondary : palette.accent}" fill-opacity=".55"/>`).join("")}</g>`).join("");
    return `<circle cx="825" cy="140" r="64" fill="${palette.accent}" fill-opacity=".18"/><path d="M0 488L110 420L230 475L360 390L480 460L620 402L735 470L875 390L1010 460L1080 420V560H0Z" fill="${palette.deep}" fill-opacity=".52"/>${silhouettes}`;
  }
  if (atmosphere === "rain") {
    const drops = Array.from({ length: 19 }, (_, index) => {
      const x = 34 + ((index * 83) % 1010);
      const y = 70 + ((index * 137) % 360);
      return `<path d="M${x} ${y}l-18 54" stroke="${index % 3 ? palette.secondary : palette.accent}" stroke-opacity=".24" stroke-width="4" stroke-linecap="round"/>`;
    }).join("");
    return `${drops}<path d="M0 472Q230 420 440 470T880 460T1080 470V560H0Z" fill="${palette.secondary}" fill-opacity=".1"/><path d="M0 510H1080" stroke="${palette.accent}" stroke-opacity=".22" stroke-width="3"/>`;
  }
  if (atmosphere === "mystery_corridor") {
    return `<path d="M90 510V245Q90 100 250 100H830Q990 100 990 245V510M190 510V265Q190 180 285 180H795Q890 180 890 265V510M285 510V290Q285 235 345 235H735Q795 235 795 290V510" fill="none" stroke="${palette.accent}" stroke-opacity=".18" stroke-width="5"/><path d="M540 238L690 510H390Z" fill="${palette.secondary}" fill-opacity=".08"/><circle cx="540" cy="275" r="26" fill="${palette.accent}" fill-opacity=".32"/>`;
  }
  if (atmosphere === "dramatic_room") {
    return `<path d="M190 70L890 70L680 500H400Z" fill="${palette.accent}" fill-opacity=".08"/><path d="M0 500H1080M95 70V495M985 70V495" stroke="${palette.secondary}" stroke-opacity=".2" stroke-width="7"/><path d="M95 90Q180 250 95 470M985 90Q900 250 985 470" fill="none" stroke="${palette.accent}" stroke-opacity=".18" stroke-width="5"/><ellipse cx="540" cy="490" rx="250" ry="34" fill="${palette.accent}" fill-opacity=".13"/>`;
  }
  return `<circle cx="825" cy="150" r="82" fill="${palette.accent}" fill-opacity=".16"/><path d="M0 420Q150 320 310 410T630 400T940 410T1080 370V560H0Z" fill="${palette.secondary}" fill-opacity=".15"/><path d="M0 480Q190 385 365 480T720 465T1080 450V560H0Z" fill="${palette.accent}" fill-opacity=".12"/><path d="M0 520H1080" stroke="${palette.accent}" stroke-opacity=".28" stroke-width="3"/>`;
}

function symbolArt(symbol: OriginalVisualSymbol, x: number, y: number, size: number, accent: string, secondary: string): string {
  const scale = size / 160;
  const content: Record<OriginalVisualSymbol, string> = {
    crown: `<path d="M18 48L48 76L79 22L111 76L142 48L130 128H30Z" fill="${accent}" fill-opacity=".3" stroke="${accent}" stroke-width="7" stroke-linejoin="round"/><path d="M35 108H125" stroke="${secondary}" stroke-width="7" stroke-linecap="round"/><circle cx="18" cy="42" r="8" fill="${secondary}"/><circle cx="79" cy="16" r="8" fill="${secondary}"/><circle cx="142" cy="42" r="8" fill="${secondary}"/>`,
    love_letter: `<rect x="25" y="40" width="110" height="82" rx="10" fill="${accent}" fill-opacity=".22" stroke="${accent}" stroke-width="7"/><path d="M28 48L80 91L132 48M80 91V119" fill="none" stroke="${secondary}" stroke-width="6"/><path d="M80 66C68 48 46 65 80 91C114 65 92 48 80 66Z" fill="${secondary}"/>`,
    antique_clock: `<circle cx="80" cy="80" r="58" fill="${accent}" fill-opacity=".16" stroke="${accent}" stroke-width="7"/><circle cx="80" cy="80" r="6" fill="${secondary}"/><path d="M80 38V80L111 99M60 10H100M80 10V22" fill="none" stroke="${secondary}" stroke-width="7" stroke-linecap="round"/><path d="M42 130L32 146M118 130L128 146" stroke="${accent}" stroke-width="7" stroke-linecap="round"/>`,
    sword: `<path d="M37 126L119 44L135 20L110 35L28 117Z" fill="${accent}" fill-opacity=".35" stroke="${accent}" stroke-width="6" stroke-linejoin="round"/><path d="M46 119L27 138M32 105L55 128M104 50L124 70" fill="none" stroke="${secondary}" stroke-width="8" stroke-linecap="round"/>`,
    flower: `<g fill="${secondary}" fill-opacity=".72" stroke="${accent}" stroke-width="4"><ellipse cx="80" cy="43" rx="19" ry="34"/><ellipse cx="80" cy="117" rx="19" ry="34"/><ellipse cx="43" cy="80" rx="34" ry="19"/><ellipse cx="117" cy="80" rx="34" ry="19"/><ellipse cx="54" cy="54" rx="17" ry="29" transform="rotate(-45 54 54)"/><ellipse cx="106" cy="106" rx="17" ry="29" transform="rotate(-45 106 106)"/></g><circle cx="80" cy="80" r="16" fill="${accent}"/>`,
    key: `<circle cx="55" cy="58" r="30" fill="none" stroke="${accent}" stroke-width="10"/><path d="M76 80L132 136M106 108L91 123M121 123L108 136" fill="none" stroke="${secondary}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`,
    microphone: `<rect x="59" y="17" width="42" height="88" rx="21" fill="${accent}" fill-opacity=".25" stroke="${accent}" stroke-width="7"/><path d="M39 77V86C39 137 121 137 121 86V77M80 127V151M55 151H105" fill="none" stroke="${secondary}" stroke-width="8" stroke-linecap="round"/><path d="M61 47H99M61 63H99" stroke="${secondary}" stroke-width="4"/>`,
    stage: `<path d="M25 30H135V128H25Z" fill="${accent}" fill-opacity=".12" stroke="${accent}" stroke-width="6"/><path d="M25 30L58 50V128H25M135 30L102 50V128H135" fill="${secondary}" fill-opacity=".25" stroke="${secondary}" stroke-width="5"/><path d="M80 36L105 109H55Z" fill="${accent}" fill-opacity=".24"/><circle cx="80" cy="92" r="9" fill="${accent}"/>`,
    royal_ornament: `<path d="M25 132V80Q25 25 80 25Q135 25 135 80V132M44 132V82Q44 44 80 44Q116 44 116 82V132M18 132H142M80 25V10M25 80L10 65M135 80L150 65" fill="none" stroke="${accent}" stroke-width="7" stroke-linecap="round"/><circle cx="80" cy="80" r="9" fill="${secondary}"/>`,
    mirror: `<path d="M80 17C115 17 132 49 132 84C132 119 108 144 80 144C52 144 28 119 28 84C28 49 45 17 80 17Z" fill="${accent}" fill-opacity=".12" stroke="${accent}" stroke-width="7"/><path d="M50 54Q80 32 109 55M57 112Q80 127 103 112M61 144L48 157M99 144L112 157" fill="none" stroke="${secondary}" stroke-width="5" stroke-linecap="round"/>`,
  };
  return `<g transform="translate(${x} ${y}) scale(${scale})">${content[symbol]}</g>`;
}

function panelHeader(label: string, palette: (typeof PALETTES)[OriginalVisualAtmosphere]): string {
  return `<text x="100" y="493" fill="${palette.accent}" font-family="DejaVu Sans, sans-serif" font-size="24" font-weight="900" letter-spacing="3">${escapeXml(label.toLocaleUpperCase("id-ID"))}</text><line x1="100" y1="518" x2="980" y2="518" stroke="${palette.text}" stroke-opacity=".16" stroke-width="2"/>`;
}

function renderRatingData(data: z.infer<typeof ratingDataSchema>, palette: (typeof PALETTES)[OriginalVisualAtmosphere]): string {
  const rows = data.items.map((item, index) => {
    const y = 574 + index * 68;
    const width = Math.round(410 * item.value / data.scaleMax);
    return `${textElement(wrapText(item.label, 20, 1)[0] ?? "", 105, y, 25, palette.text, 700)}<rect x="385" y="${y - 25}" width="420" height="18" rx="9" fill="#ffffff" fill-opacity=".12"/><rect x="385" y="${y - 25}" width="${width}" height="18" rx="9" fill="${index % 2 ? palette.secondary : palette.accent}"/>${textElement(`${item.value}/${data.scaleMax}`, 835, y, 24, palette.text, 900)}`;
  }).join("");
  return `${panelHeader(data.heading, palette)}${rows}`;
}

function renderRankingData(data: z.infer<typeof rankingDataSchema>, palette: (typeof PALETTES)[OriginalVisualAtmosphere]): string {
  return `${panelHeader(data.heading, palette)}${data.items.map((item, index) => {
    const y = 568 + index * 68;
    const rank = String(item.rank).padStart(2, "0");
    return `<circle cx="125" cy="${y - 8}" r="25" fill="${index === 0 ? palette.accent : palette.secondary}" fill-opacity=".22" stroke="${index === 0 ? palette.accent : palette.secondary}" stroke-width="2"/>${textElement(rank, 125, y, 19, palette.text, 900, `text-anchor="middle"`)}${textElement(wrapText(item.label, 24, 1)[0] ?? "", 174, y, 26, palette.text, 700)}${item.value ? textElement(wrapText(item.value, 13, 1)[0] ?? "", 865, y, 23, palette.accent, 900, `text-anchor="end"`) : ""}<line x1="174" y1="${y + 17}" x2="930" y2="${y + 17}" stroke="#ffffff" stroke-opacity=".12"/>`;
  }).join("")}`;
}

function renderComparisonData(data: z.infer<typeof comparisonDataSchema>, palette: (typeof PALETTES)[OriginalVisualAtmosphere]): string {
  const maximum = Math.max(1, ...data.items.flatMap((item) => [item.leftValue, item.rightValue]));
  const rows = data.items.map((item, index) => {
    const y = 573 + index * 92;
    const leftWidth = Math.round(300 * item.leftValue / maximum);
    const rightWidth = Math.round(300 * item.rightValue / maximum);
    return `${textElement(wrapText(item.label, 19, 1)[0] ?? "", 105, y, 22, palette.text, 800)}<rect x="370" y="${y - 28}" width="300" height="16" rx="8" fill="#ffffff" fill-opacity=".1"/><rect x="370" y="${y - 28}" width="${leftWidth}" height="16" rx="8" fill="${palette.accent}"/>${textElement(`${item.leftValue}${item.unit}`, 690, y - 13, 18, palette.text, 700)}<rect x="370" y="${y + 1}" width="300" height="16" rx="8" fill="#ffffff" fill-opacity=".1"/><rect x="370" y="${y + 1}" width="${rightWidth}" height="16" rx="8" fill="${palette.secondary}"/>${textElement(`${item.rightValue}${item.unit}`, 690, y + 16, 18, palette.text, 700)}`;
  }).join("");
  const legend = `${textElement(data.leftLabel, 105, 548, 16, palette.accent, 800)}${textElement(data.rightLabel, 370, 548, 16, palette.secondary, 800)}`;
  return `${panelHeader(data.heading, palette)}${legend}${rows}`;
}

function renderTimelineData(data: z.infer<typeof timelineDataSchema>, palette: (typeof PALETTES)[OriginalVisualAtmosphere]): string {
  const top = 565;
  const height = 300;
  const step = height / Math.max(1, data.events.length - 1);
  const spine = `<line x1="152" y1="${top - 10}" x2="152" y2="${top + height + 10}" stroke="${palette.accent}" stroke-opacity=".75" stroke-width="5"/>`;
  const events = data.events.map((event, index) => {
    const y = top + index * step;
    return `<circle cx="152" cy="${y}" r="12" fill="${palette.secondary}" stroke="${palette.text}" stroke-width="3"/>${textElement(wrapText(event.dateLabel, 15, 1)[0] ?? "", 190, y + 7, 17, palette.accent, 900)}${textElement(wrapText(event.label, 38, 1)[0] ?? "", 370, y + 7, 21, palette.text, 700)}`;
  }).join("");
  return `${panelHeader(data.heading, palette)}${spine}${events}`;
}

function renderCards(items: Array<{ label: string; value: string; symbol?: OriginalVisualSymbol }>, heading: string, palette: (typeof PALETTES)[OriginalVisualAtmosphere]): string {
  const positions = [[95, 565], [555, 565], [95, 735], [555, 735]] as const;
  const cards = items.map((item, index) => {
    const [x, y] = positions[index]!;
    const icon = item.symbol ? symbolArt(item.symbol, x + 26, y + 20, 56, palette.accent, palette.secondary) : "";
    const valueLines = wrapText(item.value, 18, 1);
    return `<rect x="${x}" y="${y - 38}" width="420" height="142" rx="24" fill="#ffffff" fill-opacity=".075" stroke="#ffffff" stroke-opacity=".12" stroke-width="2"/>${icon}${textElement(item.label, x + (item.symbol ? 104 : 24), y + 5, 21, palette.muted, 700)}${textElement(valueLines[0] ?? "", x + (item.symbol ? 104 : 24), y + 60, 30, palette.text, 900)}`;
  }).join("");
  return `${panelHeader(heading, palette)}${cards}`;
}

function dataArtwork(data: OriginalVisualData, palette: (typeof PALETTES)[OriginalVisualAtmosphere]): string {
  if (!data) return "";
  if (data.kind === "rating") return renderRatingData(data, palette);
  if (data.kind === "ranking") return renderRankingData(data, palette);
  if (data.kind === "comparison") return renderComparisonData(data, palette);
  if (data.kind === "timeline") return renderTimelineData(data, palette);
  if (data.kind === "stats") return renderCards(data.items, data.heading, palette);
  return renderCards(data.items, data.heading, palette);
}

/** Builds the final SVG; useful for previews/tests and always escapes user-provided text. */
export function buildOriginalVisualSvg(value: unknown, options: { transparentBackground?: boolean } = {}): string {
  const brief = parseOriginalVisualBrief(value);
  const palette = PALETTES[brief.atmosphere];
  const titleLines = wrapText(brief.headline, 17, 3);
  const titleSize = titleLines.length >= 3 ? 65 : titleLines.length === 2 ? 70 : 76;
  const titleMarkup = titleLines.map((line, index) => textElement(line, 72, 190 + index * (titleSize + 12), titleSize, palette.text, 900, `letter-spacing="-2"`)).join("");
  const titleBottom = 190 + Math.max(0, titleLines.length - 1) * (titleSize + 12);
  const subtitleMarkup = brief.subtitle ? textElement(wrapText(brief.subtitle, 60, 1)[0] ?? "", 76, titleBottom + 50, 22, palette.muted, 500) : "";
  const symbolLayouts = brief.symbols.length === 1
    ? [{ x: 820, y: 128, size: 145 }]
    : brief.symbols.length === 2
      ? [{ x: 775, y: 112, size: 112 }, { x: 900, y: 234, size: 94 }]
      : [{ x: 775, y: 102, size: 92 }, { x: 900, y: 102, size: 92 }, { x: 838, y: 226, size: 92 }];
  const heroSymbols = brief.symbols.map((symbol, index) => {
    const layout = symbolLayouts[index]!;
    return symbolArt(symbol, layout.x, layout.y, layout.size, palette.accent, palette.secondary);
  }).join("");
  const sourceLabel = brief.data ? `Sumber: ${brief.data.sourceLabel}` : "Visual simbolis · bukan adegan asli";
  const footer = `${textElement(wrapText(sourceLabel, 68, 1)[0] ?? "", 76, 1010, 18, palette.muted, 600)}${textElement("ILUSTRASI", 1000, 1010, 18, palette.accent, 900, `text-anchor="end" letter-spacing="2"`)}`;
  const eyebrow = textElement(brief.eyebrow.toLocaleUpperCase("id-ID"), 76, 82, 18, palette.accent, 900, `letter-spacing="4"`);
  const label = `<g><rect x="830" y="45" width="184" height="46" rx="23" fill="${palette.accent}" fill-opacity=".16" stroke="${palette.accent}" stroke-opacity=".55"/><text x="922" y="75" text-anchor="middle" fill="${palette.text}" font-family="DejaVu Sans, sans-serif" font-size="17" font-weight="900" letter-spacing="2">ILUSTRASI</text></g>`;
  const chart = brief.data ? `<g><rect x="54" y="430" width="972" height="510" rx="34" fill="${palette.deep}" fill-opacity=".82" stroke="#ffffff" stroke-opacity=".14" stroke-width="2"/>${dataArtwork(brief.data, palette)}</g>` : `<g><rect x="54" y="430" width="972" height="510" rx="34" fill="${palette.deep}" fill-opacity=".48" stroke="#ffffff" stroke-opacity=".12" stroke-width="2"/><text x="540" y="850" text-anchor="middle" fill="${palette.muted}" font-family="DejaVu Sans, sans-serif" font-size="22" font-weight="700" letter-spacing="2">KOMPOSISI EDITORIAL ORIGINAL</text></g>`;
  const background = options.transparentBackground
    ? ""
    : `<defs><linearGradient id="original-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${palette.background}"/><stop offset="100%" stop-color="${palette.deep}"/></linearGradient></defs><rect width="1080" height="1080" fill="url(#original-bg)"/>${atmosphereArt(brief.atmosphere, palette)}`;
  const veil = options.transparentBackground ? `<rect width="1080" height="1080" fill="${palette.deep}" fill-opacity=".55"/>` : `<rect width="1080" height="1080" fill="${palette.deep}" fill-opacity=".20"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">${background}${veil}<path d="M52 352H1028" stroke="${palette.accent}" stroke-opacity=".42" stroke-width="3"/><circle cx="78" cy="356" r="6" fill="${palette.secondary}"/>${eyebrow}${label}${titleMarkup}${subtitleMarkup}${heroSymbols}${chart}${footer}</svg>`;
}

export async function renderOriginalEditorialVisual(
  value: unknown,
  options: { aiBackground?: AiIllustrationBackground | null; now?: Date } = {},
): Promise<{ image: Buffer; provenance: OriginalVisualProvenance }> {
  const brief = parseOriginalVisualBrief(value);
  const createdAt = options.now && Number.isFinite(options.now.getTime()) ? options.now : new Date();
  const aiBackground = options.aiBackground ?? null;
  if (aiBackground && aiBackground.bytes.byteLength > 8_000_000) throw new Error("Latar ilustrasi terlalu besar.");
  const overlaySvg = Buffer.from(buildOriginalVisualSvg(brief, { transparentBackground: Boolean(aiBackground) }));
  const base = aiBackground
    ? await sharp(aiBackground.bytes, { limitInputPixels: 20_000_000 }).rotate().resize(ORIGINAL_VISUAL_SIZE, ORIGINAL_VISUAL_SIZE, { fit: "cover", position: "attention" }).png().toBuffer()
    : await sharp(Buffer.from(buildAtmosphereBaseSvg(brief))).png().toBuffer();
  const image = await sharp(base)
    .composite([{ input: overlaySvg, top: 0, left: 0 }])
    .jpeg({ quality: 91, mozjpeg: true })
    .toBuffer();
  const dataSourceUrls = brief.data ? [brief.data.sourceUrl] : [];
  return {
    image,
    provenance: {
      engineVersion: ORIGINAL_VISUAL_ENGINE_VERSION,
      source: aiBackground ? "ai_generated_background" : "popbeez_vector",
      generatedAt: aiBackground?.generatedAt ?? createdAt.toISOString(),
      imageSha256: sha256(image),
      backgroundSha256: aiBackground?.backgroundSha256 ?? null,
      sourceDataUrls: dataSourceUrls,
      illustrationLabel: "ILUSTRASI",
      sourcePhotoUsed: false,
      actorPhotoUsed: false,
      existingPosterUsed: false,
      requiresHumanVisualReview: true,
      commercialTermsReviewRequired: Boolean(aiBackground),
      ...(aiBackground ? {
        aiModel: aiBackground.model,
        promptVersion: aiBackground.promptVersion,
        promptSha256: aiBackground.promptSha256,
      } : {}),
    },
  };
}

function buildAtmosphereBaseSvg(value: unknown): string {
  const brief = parseOriginalVisualBrief(value);
  const palette = PALETTES[brief.atmosphere];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><defs><linearGradient id="base" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${palette.background}"/><stop offset="100%" stop-color="${palette.deep}"/></linearGradient></defs><rect width="1080" height="1080" fill="url(#base)"/>${atmosphereArt(brief.atmosphere, palette)}<circle cx="850" cy="190" r="260" fill="${palette.secondary}" fill-opacity=".06"/><path d="M0 620Q270 520 540 625T1080 610V1080H0Z" fill="${palette.deep}" fill-opacity=".4"/></svg>`;
}

export type OriginalVisualGenerationOptions = {
  useAiBackground?: boolean;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  now?: Date;
  fetchImpl?: typeof fetch;
};

/** Generate the optional text-free AI backdrop, then compose only original overlays. */
export async function generateOriginalEditorialVisual(
  value: unknown,
  options: OriginalVisualGenerationOptions = {},
): Promise<{ image: Buffer; provenance: OriginalVisualProvenance }> {
  const brief = parseOriginalVisualBrief(value);
  const now = options.now && Number.isFinite(options.now.getTime()) ? options.now : new Date();
  const aiBackground = options.useAiBackground
    ? await generateAiIllustrationBackground({
      atmosphere: brief.atmosphere,
      symbols: brief.symbols,
      apiKey: options.apiKey,
      model: options.model,
      timeoutMs: options.timeoutMs,
      now,
      fetchImpl: options.fetchImpl,
    })
    : null;
  return renderOriginalEditorialVisual(brief, { aiBackground, now });
}

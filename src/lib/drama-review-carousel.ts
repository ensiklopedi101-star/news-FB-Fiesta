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

export const DRAMA_REVIEW_WIDTH = 1080;
export const DRAMA_REVIEW_HEIGHT = 1350;
export const DRAMA_REVIEW_SLIDE_COUNT = 6;
export const DRAMA_REVIEW_ENGINE_VERSION = "popbeez-drama-review-v1" as const;
export const DRAMA_REVIEW_SYMBOLS = ["heart", "plot", "star", "book", "mask", "feather", "lightbulb", "chess", "rose", "hourglass"] as const;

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
export type DramaReviewProvenance = {
  engineVersion: typeof DRAMA_REVIEW_ENGINE_VERSION;
  generatedAt: string;
  source: "original_vectors";
  posterUsed: boolean;
  posterCredit?: string;
  posterRightsStatus?: NonNullable<DramaReviewBrief["poster"]>["rights"]["rightsStatus"];
  illustrationLabel: "ILUSTRASI";
  requiresHumanReview: true;
  sourceUrls: string[];
};

export function parseDramaReviewBrief(value: unknown): DramaReviewBrief {
  return dramaReviewBriefSchema.parse(value);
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

function wrap(value: string, maxChars: number, maxLines: number): string[] {
  const words = value.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  let consumed = 0;
  let truncated = false;
  for (const rawWord of words) {
    consumed += 1;
    const word = rawWord.length > maxChars ? `${rawWord.slice(0, maxChars - 1)}…` : rawWord;
    const candidate = current ? `${current} ${word}` : word;
    if (current && candidate.length > maxChars) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines) {
        truncated = true;
        break;
      }
    } else {
      current = candidate;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  if ((truncated || consumed < words.length) && lines.length) {
    const last = lines.length - 1;
    lines[last] = `${lines[last]!.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
  }
  return lines;
}

function textLines(value: string, x: number, y: number, options: {
  maxChars: number;
  maxLines: number;
  size: number;
  fill?: string;
  weight?: number;
  lineHeight?: number;
  anchor?: "start" | "middle" | "end";
  italic?: boolean;
}): string {
  const lines = wrap(value, options.maxChars, options.maxLines);
  const tspans = lines.map((line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : options.lineHeight ?? options.size * 1.2}">${xml(line)}</tspan>`).join("");
  return `<text x="${x}" y="${y}" fill="${options.fill ?? "#fff"}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${options.size}" font-weight="${options.weight ?? 600}" text-anchor="${options.anchor ?? "start"}"${options.italic ? " font-style=\"italic\"" : ""}>${tspans}</text>`;
}

function solidText(value: string, x: number, y: number, size: number, fill = "#fff", weight = 700, anchor: "start" | "middle" | "end" = "start", extra = ""): string {
  return `<text x="${x}" y="${y}" fill="${fill}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" ${extra}>${xml(value)}</text>`;
}

const COLORS = {
  pink: "#f01969",
  pinkLight: "#ff4f91",
  yellow: "#ffd229",
  white: "#fff9fb",
  muted: "#d2cbd1",
  dark: "#09080d",
  panel: "#151219",
  line: "#685d68",
};

function backdropSvg(atmosphere: OriginalVisualAtmosphere, slide: number): string {
  const { pink, pinkLight, yellow } = COLORS;
  const common = `<defs>
    <linearGradient id="reviewBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#17111b"/><stop offset="56%" stop-color="#09080d"/><stop offset="100%" stop-color="#1e101a"/></linearGradient>
    <radialGradient id="reviewGlow"><stop offset="0%" stop-color="${pink}" stop-opacity=".26"/><stop offset="100%" stop-color="${pink}" stop-opacity="0"/></radialGradient>
    <linearGradient id="goldBeam" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${yellow}" stop-opacity=".16"/><stop offset="100%" stop-color="${yellow}" stop-opacity="0"/></linearGradient>
  </defs><rect width="1080" height="1350" fill="url(#reviewBg)"/>
    <circle cx="850" cy="420" r="390" fill="url(#reviewGlow)"/>
    <path d="M0 1010Q300 870 610 1000T1080 930V1350H0Z" fill="#050509" opacity=".7"/>
    <path d="M630 0H870L650 840H480Z" fill="url(#goldBeam)" opacity=".75"/>
    <path d="M0 180L1080 180" stroke="#fff" stroke-opacity=".05" stroke-width="2"/>
    <path d="M0 1015L1080 1015" stroke="${pink}" stroke-opacity=".23" stroke-width="3"/>
    <circle cx="956" cy="120" r="310" fill="none" stroke="${pinkLight}" stroke-opacity=".12" stroke-width="3"/>
    <circle cx="956" cy="120" r="260" fill="none" stroke="${yellow}" stroke-opacity=".09" stroke-width="2"/>`;
  let scene = "";
  if (atmosphere === "palace") {
    scene = `<g fill="none" stroke="${yellow}" stroke-width="5" opacity=".19"><path d="M650 835V340a175 175 0 0 1 350 0v495M715 835V370a110 110 0 0 1 220 0v465M770 835V400a55 55 0 0 1 110 0v435"/><path d="M610 840h430M690 870h270"/></g><path d="M650 835L540 1080h530L990 835z" fill="${pink}" opacity=".055"/>`;
  } else if (atmosphere === "night_city") {
    scene = `<g fill="#05070c" opacity=".68"><path d="M0 760h150V520h130v240h70V405h160v355h100V570h100v190h75V445h140v315h75V610h80v150z"/></g><g fill="${yellow}" opacity=".52">${Array.from({ length: 28 }, (_, i) => `<rect x="${28 + (i % 7) * 49}" y="${548 + Math.floor(i / 7) * 42}" width="11" height="17" rx="2"/>`).join("")}</g>`;
  } else if (atmosphere === "rain") {
    scene = `<g stroke="${pinkLight}" stroke-width="4" opacity=".15">${Array.from({ length: 17 }, (_, i) => `<path d="M${50 + i * 62} 190l-160 460M${430 + i * 48} 450l-130 390"/>`).join("")}</g><path d="M0 850q170-80 340 10t340 0t400-30v240H0z" fill="${pink}" opacity=".08"/>`;
  } else if (atmosphere === "mystery_corridor") {
    scene = `<g fill="none" stroke="${yellow}" stroke-width="5" opacity=".17"><path d="M620 835V350a180 180 0 0 1 360 0v485M690 835V390a110 110 0 0 1 220 0v445M760 835V430a40 40 0 0 1 80 0v405"/><path d="M580 850h430M615 875L455 1120M1000 875l170 260"/></g><circle cx="800" cy="510" r="65" fill="${yellow}" opacity=".07"/>`;
  } else if (atmosphere === "dramatic_room") {
    scene = `<path d="M700 200h260l-180 650H510z" fill="${yellow}" opacity=".075"/><path d="M620 845h410M640 875h370" stroke="${pinkLight}" stroke-width="5" opacity=".22"/><path d="M610 230q95 210 0 570M1020 230q-95 210 0 570" fill="none" stroke="${pink}" stroke-width="10" opacity=".16"/>`;
  } else if (atmosphere === "symbolic_landscape") {
    scene = `<circle cx="850" cy="370" r="100" fill="${yellow}" opacity=".12"/><path d="M430 860l180-230 180 180 150-230 220 280v220H430z" fill="${pink}" opacity=".13"/><path d="M480 900l130-170 170 160 150-220 180 240" fill="none" stroke="${yellow}" stroke-width="5" opacity=".23"/>`;
  } else {
    scene = `<g fill="none" stroke="${slide % 2 ? pink : yellow}" stroke-width="5" opacity=".15"><circle cx="830" cy="550" r="250"/><circle cx="830" cy="550" r="180"/><path d="M610 760l220-220 220 220M660 0v850M1010 0v850"/></g><path d="M700 0h95L560 870h-95z" fill="${pink}" opacity=".06"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">${common}${scene}<path d="M30 0h12v1350H30z" fill="${pink}" opacity=".92"/></svg>`;
}

function iconSvg(symbol: string, x: number, y: number, size: number, color = COLORS.pink, secondary = COLORS.yellow): string {
  const k = size / 100;
  let art = "";
  switch (symbol) {
    case "hourglass":
      art = `<path d="M28 12h44M28 88h44M32 15q0 20 18 35Q32 65 32 85M68 15Q68 35 50 50q18 15 18 35" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round"/><path d="M40 30l10 12 10-12M40 70l10-12 10 12" fill="none" stroke="${secondary}" stroke-width="5" stroke-linecap="round"/>`;
      break;
    case "rose":
      art = `<g fill="${color}" fill-opacity=".38" stroke="${color}" stroke-width="4"><ellipse cx="50" cy="24" rx="14" ry="22"/><ellipse cx="76" cy="42" rx="14" ry="22" transform="rotate(55 76 42)"/><ellipse cx="68" cy="72" rx="14" ry="22" transform="rotate(115 68 72)"/><ellipse cx="32" cy="72" rx="14" ry="22" transform="rotate(-115 32 72)"/><ellipse cx="24" cy="42" rx="14" ry="22" transform="rotate(-55 24 42)"/></g><circle cx="50" cy="50" r="12" fill="${secondary}"/><path d="M50 82v18m0-10q-18-18-30-2m30 2q18-18 30-2" fill="none" stroke="${color}" stroke-width="4"/>`;
      break;
    case "book":
      art = `<path d="M12 20q24-8 38 5v58q-17-14-38-5zM88 20q-24-8-38 5v58q17-14 38-5z" fill="none" stroke="${color}" stroke-width="6"/><path d="M22 34q12-3 20 3m-20 10q12-3 20 3m36-16q-12-3-20 3m20 10q-12-3-20 3" stroke="${secondary}" stroke-width="4"/>`;
      break;
    case "chess":
      art = `<path d="M50 12c-12 0-18 15-10 24l-12 12h44L60 36c8-9 2-24-10-24zm-20 42h40l-5 14H35zm-7 20h54v10H23z" fill="${color}" fill-opacity=".28" stroke="${color}" stroke-width="5" stroke-linejoin="round"/>`;
      break;
    case "mask":
      art = `<path d="M14 25q18-14 36 0 18-14 36 0v24Q78 75 50 84 22 75 14 49z" fill="${color}" fill-opacity=".22" stroke="${color}" stroke-width="5"/><path d="M27 43q10-12 20 0m6 0q10-12 20 0M43 60l7 7 7-7" fill="none" stroke="${secondary}" stroke-width="4" stroke-linecap="round"/>`;
      break;
    case "heart":
      art = `<path d="M50 82S15 59 15 37c0-19 23-26 35-8 12-18 35-11 35 8 0 22-35 45-35 45z" fill="${color}" fill-opacity=".2" stroke="${color}" stroke-width="6"/>`;
      break;
    case "plot":
      art = `<circle cx="43" cy="42" r="23" fill="none" stroke="${color}" stroke-width="7"/><path d="M60 60l23 24M29 42h28M43 28v28" stroke="${secondary}" stroke-width="5" stroke-linecap="round"/>`;
      break;
    case "star":
      art = `<path d="M50 11l11 26 28 2-21 18 7 28-25-15-25 15 7-28-21-18 28-2z" fill="${color}" fill-opacity=".35" stroke="${color}" stroke-width="5" stroke-linejoin="round"/>`;
      break;
    case "feather":
      art = `<path d="M22 80Q24 23 80 15 81 59 36 72M25 82l49-54M41 64l-2-14m17 1l-2-14" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round"/>`;
      break;
    case "lightbulb":
      art = `<path d="M50 12a29 29 0 0 0-18 52v10h36V64A29 29 0 0 0 50 12zM38 83h24m-20 9h16" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round"/><path d="M50 24v19m-12-7l12 7 12-7" stroke="${secondary}" stroke-width="4"/>`;
      break;
    default:
      art = `<circle cx="50" cy="50" r="32" fill="none" stroke="${color}" stroke-width="6"/><path d="M34 50h32M50 34v32" stroke="${secondary}" stroke-width="5"/>`;
  }
  return `<g transform="translate(${x} ${y}) scale(${k})">${art}</g>`;
}

function chooseSymbol(review: DramaReviewBrief, index: number): DramaReviewSymbol {
  return review.symbols[index % review.symbols.length] ?? "hourglass";
}

function brandHeader(slide: number): string {
  return `<text x="158" y="84" fill="${COLORS.white}" font-family="DejaVu Sans, Arial, sans-serif" font-size="33" font-weight="900" letter-spacing="2">POPBEEZ</text>
    <text x="160" y="123" fill="#ffffff" fill-opacity=".7" font-family="DejaVu Sans, Arial, sans-serif" font-size="14" font-weight="700" letter-spacing="3">FILM · DRAMA · MUSIK</text>
    <path d="M52 154H530" stroke="${COLORS.pink}" stroke-width="4"/>
    <rect x="922" y="49" width="105" height="56" rx="28" fill="#09080d" fill-opacity=".78" stroke="#fff" stroke-opacity=".75" stroke-width="2"/>
    ${solidText(`${slide}/${DRAMA_REVIEW_SLIDE_COUNT}`, 974, 85, 21, COLORS.white, 900, "middle")}`;
}

function footerMarkup(label: "ILUSTRASI" | "POSTER", sourceLabel?: string): string {
  const source = sourceLabel ? textLines(sourceLabel, 238, 1304, { maxChars: 52, maxLines: 1, size: 12, fill: COLORS.muted, weight: 600 }) : "";
  return `<path d="M54 1260H1026" stroke="${COLORS.pink}" stroke-width="3" opacity=".92"/>
    ${source}
    <rect x="55" y="1280" width="160" height="36" rx="18" fill="${COLORS.pink}"/>
    ${solidText(label, 135, 1304, 14, "#fff", 900, "middle", "letter-spacing=\"1.4\"")}
    ${solidText("POPBEEZ · EDITORIAL", 1020, 1307, 14, "#fff", 700, "end", "letter-spacing=\"1.8\"")}`;
}

function badge(label: string, x: number, y: number, width: number, fill = COLORS.pink, textColor = "#fff"): string {
  return `<path d="M${x + 12} ${y}H${x + width - 16}L${x + width} ${y + 30}L${x + width - 10} ${y + 64}H${x}Z" fill="${fill}"/>
    ${solidText(label.toLocaleUpperCase("id-ID"), x + width / 2, y + 41, 20, textColor, 900, "middle", "letter-spacing=\"2\"")}`;
}

function panel(x: number, y: number, width: number, height: number, border = "#ffffff", fill = "#08080d", opacity = 0.76): string {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="24" fill="${fill}" fill-opacity="${opacity}" stroke="${border}" stroke-opacity=".55" stroke-width="2"/>`;
}

function backgroundSymbols(review: DramaReviewBrief, slide: number): string {
  if (slide === 1 && review.poster) return "";
  const symbol = chooseSymbol(review, slide - 1);
  if (slide === 1) {
    return `<g opacity=".95" filter="url(#glow)"><circle cx="825" cy="590" r="266" fill="none" stroke="${COLORS.yellow}" stroke-opacity=".13" stroke-width="3"/><circle cx="825" cy="590" r="216" fill="none" stroke="${COLORS.pinkLight}" stroke-opacity=".15" stroke-width="3"/>${iconSvg(symbol, 735, 375, 180, COLORS.yellow, COLORS.pink)}${iconSvg(chooseSymbol(review, 1), 817, 680, 140, COLORS.pink, COLORS.yellow)}${iconSvg(chooseSymbol(review, 2), 635, 810, 115, COLORS.pinkLight, COLORS.yellow)}<path d="M640 945q145 24 315 0" stroke="${COLORS.yellow}" stroke-opacity=".2" stroke-width="5"/></g>`;
  }
  return `<g opacity=".38">${iconSvg(symbol, 860, 420 + (slide % 2) * 280, 160, slide % 2 ? COLORS.pink : COLORS.yellow, COLORS.yellow)}<circle cx="940" cy="720" r="218" fill="none" stroke="${COLORS.pink}" stroke-opacity=".2" stroke-width="3"/></g>`;
}

function buildSlideSvg(review: DramaReviewBrief, slide: number): string {
  const title = review.title.toLocaleUpperCase("id-ID");
  const posterFrame = `<rect x="650" y="281" width="372" height="615" rx="22" fill="none" stroke="${COLORS.yellow}" stroke-width="5" stroke-opacity=".94"/>`;
  const sources = review.ratingType === "external"
    ? `Sumber fakta: ${review.factSourceLabel} · Rating: ${review.ratingSourceLabel} · ${review.ratingAsOf}`
    : `Sumber fakta: ${review.factSourceLabel} · Rating PopBeez: penilaian redaksi`;
  const brand = brandHeader(slide);
  const iconArt = backgroundSymbols(review, slide);
  let body = "";

  if (slide === 1) {
    const titleLines = wrap(title, 13, 4);
    const titleMarkup = titleLines.map((line, index) => textLines(line, 62, 322 + index * 78, { maxChars: 13, maxLines: 1, size: 58, fill: index === titleLines.length - 1 ? COLORS.yellow : COLORS.white, weight: 900 })).join("");
    const hookY = 322 + titleLines.length * 78 + 14;
    body = `${badge("Drama Review", 62, 211, 285)}${titleMarkup}
      ${textLines(review.hook, 72, hookY, { maxChars: 24, maxLines: 3, size: 25, fill: COLORS.white, weight: 600, lineHeight: 33 })}
      <path d="M60 ${hookY + 84}v88" stroke="${COLORS.pink}" stroke-width="7"/>
      <rect x="59" y="${hookY + 190}" width="345" height="82" rx="41" fill="${COLORS.yellow}"/>
      ${solidText(`★ ${review.ratingValue.toFixed(1)} / 10`, 231, hookY + 245, 43, COLORS.dark, 900, "middle")}
      ${solidText(review.ratingType === "editorial" ? "RATING POPBEEZ" : `RATING · ${review.ratingSourceLabel!.toLocaleUpperCase("id-ID")}`, 72, hookY + 301, 15, COLORS.yellow, 800, "start", "letter-spacing=\"1.2\"")}
      ${review.poster ? posterFrame : `<rect x="650" y="278" width="376" height="621" rx="28" fill="#0b090e" fill-opacity=".12" stroke="${COLORS.yellow}" stroke-opacity=".25" stroke-width="3"/>`}
      ${solidText("Geser untuk ulasan lengkap", 62, 1083, 20, COLORS.white, 800)}
      <path d="M385 1076h110l-20-18m20 18l-20 18" fill="none" stroke="${COLORS.pink}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      ${solidText(review.genre.toLocaleUpperCase("id-ID"), 62, 1175, 20, COLORS.white, 800)}
      ${solidText(review.episodeCount ? `${review.episodeCount} EPISODE` : "REVIEW REDAKSI", 62, 1210, 16, COLORS.muted, 600)}
      ${footerMarkup(review.poster ? "POSTER" : "ILUSTRASI", review.poster?.credit ?? sources)}`;
  } else if (slide === 2) {
    body = `${badge("Informasi Utama", 62, 214, 360)}
      ${textLines(title, 66, 344, { maxChars: 22, maxLines: 2, size: 42, fill: COLORS.white, weight: 900 })}
      ${panel(54, 438, 470, 152, COLORS.line, COLORS.panel, .87)}${iconSvg("mask", 80, 464, 90, COLORS.pink, COLORS.yellow)}${solidText("GENRE", 190, 493, 16, COLORS.yellow, 900)}${textLines(review.genre, 190, 535, { maxChars: 24, maxLines: 2, size: 24, fill: COLORS.white, weight: 600 })}
      ${panel(556, 438, 470, 152, COLORS.line, COLORS.panel, .87)}${iconSvg("plot", 582, 464, 90, COLORS.pink, COLORS.yellow)}${solidText("JUMLAH EPISODE", 692, 493, 16, COLORS.yellow, 900)}${solidText(review.episodeCount ? `${review.episodeCount} episode` : "Tidak dicantumkan", 692, 540, 24, COLORS.white, 700)}
      ${panel(54, 612, 470, 152, COLORS.line, COLORS.panel, .87)}${iconSvg("star", 80, 640, 90, COLORS.pink, COLORS.yellow)}${solidText(review.ratingType === "editorial" ? "RATING POPBEEZ" : "RATING PLATFORM", 190, 666, 16, COLORS.yellow, 900)}${solidText(`${review.ratingValue.toFixed(1)} / 10`, 190, 711, 27, COLORS.white, 900)}${solidText(review.ratingType === "editorial" ? "Penilaian redaksi" : review.ratingSourceLabel!, 190, 743, 14, COLORS.muted, 600)}
      ${panel(556, 612, 470, 152, COLORS.line, COLORS.panel, .87)}${iconSvg("lightbulb", 582, 640, 90, COLORS.pink, COLORS.yellow)}${solidText(review.ratingType === "external" ? "PERIODE RATING" : "LABEL RILIS", 692, 666, 16, COLORS.yellow, 900)}${textLines(review.ratingType === "external" ? review.ratingAsOf! : review.releaseLabel || "Review PopBeez", 692, 711, { maxChars: 23, maxLines: 2, size: 21, fill: COLORS.white, weight: 700 })}
      ${panel(54, 790, 972, 408, COLORS.pink, "#0c0a10", .9)}${badge("Sinopsis", 78, 818, 240)}${textLines(review.synopsis, 86, 930, { maxChars: 56, maxLines: 7, size: 25, fill: COLORS.white, weight: 500, lineHeight: 38 })}
      ${footerMarkup("ILUSTRASI", sources)}`;
  } else if (slide === 3) {
    const cards = review.highlights.map((item, index) => {
      const y = 360 + index * 245;
      return `${panel(55, y, 970, 210, COLORS.line, COLORS.panel, .87)}<circle cx="140" cy="${y + 104}" r="57" fill="${COLORS.pink}"/>${iconSvg(item.symbol, 91, y + 55, 98, "#fff", COLORS.yellow)}${solidText(item.heading, 230, y + 84, 24, COLORS.yellow, 900)}${textLines(item.text, 230, y + 129, { maxChars: 56, maxLines: 2, size: 19, fill: COLORS.white, weight: 500, lineHeight: 29 })}`;
    }).join("");
    body = `${badge("Kenapa Wajib Ditonton?", 62, 218, 500)}${cards}
      ${textLines("Satu sudut pandang PopBeez, bukan cuplikan adegan.", 78, 1160, { maxChars: 55, maxLines: 1, size: 18, fill: COLORS.yellow, weight: 700, italic: true })}
      ${footerMarkup("ILUSTRASI", sources)}`;
  } else if (slide === 4) {
    body = `${badge("Analisis PopBeez", 62, 218, 390)}
      ${panel(55, 355, 970, 390, COLORS.pink, "#0c0a10", .88)}
      ${solidText("SUDUT PANDANG REDAKSI", 90, 409, 17, COLORS.yellow, 900, "start", "letter-spacing=\"2\"")}
      ${textLines(review.analysis, 90, 468, { maxChars: 56, maxLines: 7, size: 26, fill: COLORS.white, weight: 600, lineHeight: 42 })}
      <path d="M85 778H995" stroke="${COLORS.pink}" stroke-width="3"/>
      ${panel(55, 810, 468, 350, COLORS.line, COLORS.panel, .9)}${iconSvg("star", 89, 846, 68, COLORS.yellow, COLORS.pink)}${solidText("KEKUATAN", 178, 885, 20, COLORS.yellow, 900)}${textLines(review.strength, 90, 957, { maxChars: 35, maxLines: 5, size: 22, fill: COLORS.white, weight: 600, lineHeight: 34 })}
      ${panel(557, 810, 468, 350, COLORS.line, COLORS.panel, .9)}${iconSvg(review.caveat ? "lightbulb" : "heart", 591, 846, 68, COLORS.pink, COLORS.yellow)}${solidText(review.caveat ? "CATATAN" : "DAYA TARIK", 680, 885, 20, COLORS.yellow, 900)}${textLines(review.caveat || "Redaksi belum mencatat catatan khusus untuk ulasan ini.", 592, 957, { maxChars: 35, maxLines: 5, size: 22, fill: COLORS.white, weight: 600, lineHeight: 34 })}
      ${footerMarkup("ILUSTRASI", sources)}`;
  } else if (slide === 5) {
    const verdictLabel = review.verdict === "recommended" ? "LAYAK DITONTON!" : review.verdict === "watchlist" ? "MASUK WATCHLIST!" : "LEWATI DULU";
    body = `${badge("PopBeez Verdict", 62, 218, 350)}
      ${textLines(verdictLabel, 70, 382, { maxChars: 20, maxLines: 2, size: 60, fill: COLORS.yellow, weight: 900, lineHeight: 70 })}
      <rect x="63" y="504" width="930" height="12" rx="6" fill="${COLORS.pink}"/>
      ${panel(55, 566, 970, 300, COLORS.line, COLORS.panel, .89)}${solidText("ALASAN REDAKSI", 91, 622, 18, COLORS.pinkLight, 900, "start", "letter-spacing=\"2\"")}${textLines(review.verdictCopy, 91, 683, { maxChars: 60, maxLines: 4, size: 25, fill: COLORS.white, weight: 600, lineHeight: 39 })}
      ${panel(55, 895, 970, 240, COLORS.pink, "#171018", .94)}${iconSvg("heart", 85, 946, 95, COLORS.pink, COLORS.yellow)}${solidText("COCOK UNTUK KAMU YANG", 205, 983, 16, COLORS.yellow, 900, "start", "letter-spacing=\"1.2\"")}${textLines(review.audienceFit, 205, 1030, { maxChars: 55, maxLines: 2, size: 23, fill: COLORS.white, weight: 700, lineHeight: 34 })}
      ${solidText(`${review.ratingType === "editorial" ? "RATING POPBEEZ" : `RATING ${review.ratingSourceLabel!.toLocaleUpperCase("id-ID")}`} · ${review.ratingValue.toFixed(1)} / 10`, 540, 1190, 22, COLORS.yellow, 900, "middle")}
      ${footerMarkup("ILUSTRASI", sources)}`;
  } else {
    body = `${badge("Giliran Beezers!", 62, 218, 385)}
      ${textLines("APA PENDAPATMU?", 62, 394, { maxChars: 22, maxLines: 2, size: 66, fill: COLORS.yellow, weight: 900 })}
      ${panel(58, 525, 964, 390, COLORS.pink, "#0c0a10", .88)}${iconSvg("heart", 462, 576, 150, COLORS.pink, COLORS.yellow)}
      ${textLines(review.question, 540, 800, { maxChars: 44, maxLines: 3, size: 31, fill: COLORS.white, weight: 700, lineHeight: 44, anchor: "middle" })}
      <path d="M88 995q210 60 421 0M591 995q210 60 400 0" fill="none" stroke="${COLORS.pink}" stroke-width="5"/>
      ${textLines("Tulis pendapatmu di kolom komentar.", 540, 1095, { maxChars: 48, maxLines: 1, size: 23, fill: COLORS.white, weight: 800, anchor: "middle" })}
      ${textLines("Sampai jumpa di review berikutnya, Beezers!", 540, 1160, { maxChars: 52, maxLines: 1, size: 19, fill: COLORS.yellow, weight: 700, italic: true, anchor: "middle" })}
      ${footerMarkup("ILUSTRASI", sources)}`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350"><defs><filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>${iconArt}${brand}${body}</svg>`;
}

async function bundledLogo(size = 84): Promise<Buffer> {
  const source = await readFile(resolve(process.cwd(), "public/brand/popbeez_icon.png"));
  return circularLogoBuffer(source, size);
}

async function normalizedPoster(poster: Uint8Array): Promise<Buffer> {
  if (poster.byteLength > 5_000_000) throw new Error("Poster melebihi batas 5 MB.");
  const width = 372;
  const height = 615;
  const pixels = await sharp(Buffer.from(poster), { limitInputPixels: 20_000_000 })
    .rotate()
    .resize(width, height, { fit: "cover", position: "attention" })
    .png()
    .toBuffer();
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="22" fill="#fff"/></svg>`);
  return sharp(pixels).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}

export async function renderDramaReviewCarousel(
  value: unknown,
  options: { posterJpeg?: Uint8Array | null; now?: Date } = {},
): Promise<{ slides: DramaReviewSlide[]; provenance: DramaReviewProvenance }> {
  const review = parseDramaReviewBrief(value);
  const generatedAt = options.now && Number.isFinite(options.now.getTime()) ? options.now : new Date();
  if (Boolean(review.poster) !== Boolean(options.posterJpeg)) {
    throw new Error("Poster sumber harus tersedia tepat ketika brief menyertakan poster.");
  }
  const poster = options.posterJpeg ? await normalizedPoster(options.posterJpeg) : null;
  const [logo] = await Promise.all([bundledLogo(), ensureBundledFonts()]);
  const slideLabels = ["Cover", "Informasi utama", "Alasan menonton", "Analisis PopBeez", "Verdict", "Pertanyaan Beezers"];
  const slides = await Promise.all(Array.from({ length: DRAMA_REVIEW_SLIDE_COUNT }, async (_, index) => {
    const number = index + 1;
    const base = await sharp(Buffer.from(backdropSvg(review.atmosphere, number))).png().toBuffer();
    const layers: Array<{ input: Buffer; left: number; top: number }> = [];
    if (number === 1 && poster) layers.push({ input: poster, left: 650, top: 281 });
    layers.push({ input: Buffer.from(buildSlideSvg(review, number)), left: 0, top: 0 });
    layers.push({ input: logo, left: 54, top: 39 });
    const image = await sharp(base).composite(layers).jpeg({ quality: 91, mozjpeg: true }).toBuffer();
    return { number, label: slideLabels[number - 1]!, image };
  }));

  const sourceUrls = [review.factSourceUrl];
  if (review.ratingType === "external" && review.ratingSourceUrl) sourceUrls.push(review.ratingSourceUrl);
  if (review.poster) sourceUrls.push(review.poster.sourceUrl);
  return {
    slides,
    provenance: {
      engineVersion: DRAMA_REVIEW_ENGINE_VERSION,
      generatedAt: generatedAt.toISOString(),
      source: "original_vectors",
      posterUsed: Boolean(poster),
      ...(review.poster ? { posterCredit: review.poster.credit, posterRightsStatus: review.poster.rights.rightsStatus } : {}),
      illustrationLabel: "ILUSTRASI",
      requiresHumanReview: true,
      sourceUrls,
    },
  };
}

import {
  editorialEvidenceBundleSchema,
  type EditorialAssetRight,
  type EditorialAssetUse,
  type EditorialClaim,
  type EditorialEvidenceBundle,
  type EditorialSource,
} from "@/lib/editorial-evidence";
import type { OriginalityReport } from "@/lib/originality";

export const EDITORIAL_FORMAT_SLIDE_COUNTS = {
  roundup: 4,
  drama_ranking: 6,
  actor_trivia: 6,
} as const;
export type EditorialFormat = keyof typeof EDITORIAL_FORMAT_SLIDE_COUNTS;

/** Version 4 editorial triage weights; not a platform/monetization score. */
export const EDITORIAL_QUALITY_WEIGHTS = {
  originality: 25,
  factualAccuracy: 25,
  assetCompliance: 20,
  visualQuality: 15,
  audienceValue: 10,
  languageQuality: 5,
} as const;

export const EDITORIAL_HUMAN_REVIEW_THRESHOLD = 85;
export const EDITORIAL_REVISION_THRESHOLD = 70;
export const DEFAULT_EDITORIAL_ORIGINALITY_MINIMUM = 45;
export const DEFAULT_REQUIRED_ASSET_USES: readonly EditorialAssetUse[] = [
  "facebook_publish",
  "blob_storage",
  "carousel_derivative",
];

const SOURCE_RELIABILITY: Record<EditorialSource["sourceType"], number> = {
  official_primary: 1,
  primary_document: 0.95,
  independent_reporting: 0.85,
  secondary_reporting: 0.65,
  unassessed: 0.2,
};

export type EditorialQualityFailureCode =
  | "evidence_bundle_invalid"
  | "no_factual_claims"
  | "fact_without_source"
  | "fact_disputed"
  | "fact_not_verified"
  | "fact_verification_incomplete"
  | "source_not_reviewed"
  | "source_not_classified"
  | "corroboration_missing"
  | "originality_not_assessed"
  | "originality_below_minimum"
  | "visual_quality_not_assessed"
  | "audience_value_not_assessed"
  | "language_quality_not_assessed"
  | "asset_rights_missing"
  | "asset_rights_denied"
  | "asset_rights_expired"
  | "asset_rights_incomplete"
  | "asset_scope_missing"
  | "slide_count_mismatch"
  | "brand_noncompliant"
  | "visual_not_readable";

export type EditorialQualityFailure = {
  code: EditorialQualityFailureCode;
  message: string;
  itemId?: string;
};

export type EditorialQualityComponents = {
  originality: number;
  factualAccuracy: number;
  assetCompliance: number;
  visualQuality: number;
  audienceValue: number;
  languageQuality: number;
};

/** Human-assessed dimensions require a recorded reviewer and review time. */
/** An editor's anchored 0–100 rating, with who/when metadata for auditability. */
export type EditorialHumanRating = {
  score: number;
  reviewedBy: string;
  reviewedAt: string;
};

export type EditorialQualityRatings = {
  /** Composition, legibility, and visual fit; deterministic layout checks still block separately. */
  visualQuality: EditorialHumanRating | null;
  /** Relevance/usefulness to the intended audience, not a prediction of engagement. */
  audienceValue: EditorialHumanRating | null;
  /** Clarity, correctness, and naturalness of language. */
  languageQuality: EditorialHumanRating | null;
};

export type EditorialQualityRecommendation = "blocked" | "human_review" | "revise" | "hold";

export type EditorialQualityAssessment = {
  score: number;
  maximumScore: 100;
  weights: typeof EDITORIAL_QUALITY_WEIGHTS;
  components: EditorialQualityComponents;
  criticalFailures: EditorialQualityFailure[];
  recommendation: EditorialQualityRecommendation;
  eligibleForHumanReview: boolean;
  /** True means only that no critical gate failed; a human approval is still required. */
  gatesPassed: boolean;
};

export type EditorialQualityInput = {
  evidence: unknown;
  format: EditorialFormat;
  slideCount: number;
  originality: OriginalityReport | null;
  /** Deterministic publish blockers for brand fit and basic preview readability. */
  brandCompliant: boolean;
  readable: boolean;
  /** Human ratings are separate from deterministic checks and must include reviewer metadata. */
  editorialRatings: EditorialQualityRatings;
  requiredAssetUses?: readonly EditorialAssetUse[];
  minimumOriginalityScore?: number;
  now?: Date;
};

function isoTimeIsPresentAndCurrent(value: string | undefined, now: Date): boolean {
  if (!value) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= now.getTime();
}

function normalizedGroup(source: EditorialSource): string {
  return (source.independenceGroup?.trim() || source.publisher.trim()).toLocaleLowerCase("id-ID");
}

function isSourceReviewed(source: EditorialSource, now: Date): boolean {
  return Boolean(source.reviewedBy) && isoTimeIsPresentAndCurrent(source.reviewedAt, now);
}

function isClaimHumanVerified(claim: EditorialClaim, now: Date): boolean {
  return claim.verification === "verified"
    && Boolean(claim.verifiedBy)
    && isoTimeIsPresentAndCurrent(claim.verifiedAt, now);
}

function addFailure(
  failures: EditorialQualityFailure[],
  code: EditorialQualityFailureCode,
  message: string,
  itemId?: string,
): void {
  if (failures.some((item) => item.code === code && item.itemId === itemId)) return;
  failures.push({ code, message, ...(itemId ? { itemId } : {}) });
}

function blockedAssessment(failures: EditorialQualityFailure[]): EditorialQualityAssessment {
  return {
    score: 0,
    maximumScore: 100,
    weights: EDITORIAL_QUALITY_WEIGHTS,
    components: {
      originality: 0,
      factualAccuracy: 0,
      assetCompliance: 0,
      visualQuality: 0,
      audienceValue: 0,
      languageQuality: 0,
    },
    criticalFailures: failures,
    recommendation: "blocked",
    eligibleForHumanReview: false,
    gatesPassed: false,
  };
}

function verifiedFactClaims(
  factClaims: readonly EditorialClaim[],
  sourceById: ReadonlyMap<string, EditorialSource>,
  now: Date,
): EditorialClaim[] {
  return factClaims.filter((claim) => {
    if (!isClaimHumanVerified(claim, now) || claim.sourceIds.length === 0) return false;
    const sources = claim.sourceIds.map((id) => sourceById.get(id));
    if (sources.some((source) => !source || !isSourceReviewed(source, now) || source.sourceType === "unassessed")) return false;
    if (claim.corroborationRequired) {
      const independentGroups = new Set(sources.map((source) => normalizedGroup(source!)));
      if (independentGroups.size < 2) return false;
    }
    return true;
  });
}

function assessClaimFailures(
  claims: readonly EditorialClaim[],
  sourceById: ReadonlyMap<string, EditorialSource>,
  now: Date,
  failures: EditorialQualityFailure[],
): void {
  const facts = claims.filter((claim) => claim.type === "fact");
  if (facts.length === 0) {
    addFailure(failures, "no_factual_claims", "Tambahkan klaim faktual terpisah yang dapat diperiksa dan diberi sumber.");
  }

  for (const claim of facts) {
    if (claim.sourceIds.length === 0) {
      addFailure(failures, "fact_without_source", "Klaim fakta belum memiliki sumber.", claim.id);
    }
    if (claim.verification === "disputed") {
      addFailure(failures, "fact_disputed", "Sumber yang tersedia mempertentangkan klaim ini; selesaikan sebelum lanjut.", claim.id);
    } else if (claim.verification !== "verified") {
      addFailure(failures, "fact_not_verified", "Klaim fakta belum diverifikasi manusia.", claim.id);
    }
    if (claim.verification === "verified" && !isClaimHumanVerified(claim, now)) {
      addFailure(failures, "fact_verification_incomplete", "Verifikasi klaim membutuhkan editor dan waktu pemeriksaan yang tercatat.", claim.id);
    }

    const citedSources = claim.sourceIds.map((id) => sourceById.get(id)).filter((source): source is EditorialSource => Boolean(source));
    for (const source of citedSources) {
      if (!isSourceReviewed(source, now)) {
        addFailure(failures, "source_not_reviewed", "Sumber pendukung belum ditinjau editor.", source.id);
      } else if (source.sourceType === "unassessed") {
        addFailure(failures, "source_not_classified", "Kualitas/jenis sumber belum diklasifikasikan editor.", source.id);
      }
    }

    if (claim.corroborationRequired) {
      const independentGroups = new Set(citedSources.map(normalizedGroup));
      if (independentGroups.size < 2) {
        addFailure(failures, "corroboration_missing", "Klaim ini membutuhkan setidaknya dua sumber independen.", claim.id);
      }
    }
  }
}

function assessAssetFailures(
  assets: readonly EditorialAssetRight[],
  requiredUses: readonly EditorialAssetUse[],
  now: Date,
  failures: EditorialQualityFailure[],
): number {
  if (assets.length === 0) {
    addFailure(failures, "asset_rights_missing", "Belum ada catatan hak untuk aset visual yang akan diterbitkan.");
    return 0;
  }

  let clearedCount = 0;
  for (const asset of assets) {
    if (asset.rightsStatus === "denied") {
      addFailure(failures, "asset_rights_denied", "Hak penggunaan aset ditolak; jangan terbitkan aset ini.", asset.assetId);
      continue;
    }
    if (asset.rightsStatus === "expired" || (asset.expiresAt && Date.parse(asset.expiresAt) <= now.getTime())) {
      addFailure(failures, "asset_rights_expired", "Izin aset sudah kedaluwarsa.", asset.assetId);
      continue;
    }
    if (asset.rightsStatus !== "cleared") {
      addFailure(failures, "asset_rights_missing", "Status izin aset belum disetujui.", asset.assetId);
      continue;
    }
    if (!asset.basis || !asset.proofReference?.trim() || !asset.reviewedBy || !isoTimeIsPresentAndCurrent(asset.reviewedAt, now)) {
      addFailure(failures, "asset_rights_incomplete", "Catatan aset belum memiliki dasar hak, referensi bukti, atau pemeriksa manusia.", asset.assetId);
      continue;
    }
    const missingUses = requiredUses.filter((use) => !asset.permittedUses.includes(use));
    if (missingUses.length > 0) {
      addFailure(failures, "asset_scope_missing", `Izin aset tidak mencakup: ${missingUses.join(", ")}.`, asset.assetId);
      continue;
    }
    clearedCount += 1;
  }
  return Math.round((clearedCount / assets.length) * EDITORIAL_QUALITY_WEIGHTS.assetCompliance * 100) / 100;
}

/** Converts a 0–100 dimension rating to its weighted points, keeping two decimals. */
function weightedPoints(percent: number, maximumPoints: number): number {
  return Math.round(Math.max(0, Math.min(100, percent)) * maximumPoints) / 100;
}

/**
 * Factual accuracy is averaged per claim: an unverified claim earns zero; a verified
 * claim is weighted by the reliability of its reviewed, cited sources.
 */
function factualAccuracyPoints(
  factClaims: readonly EditorialClaim[],
  verifiedFacts: readonly EditorialClaim[],
  sourceById: ReadonlyMap<string, EditorialSource>,
): number {
  if (factClaims.length === 0) return 0;
  const verifiedIds = new Set(verifiedFacts.map((claim) => claim.id));
  const reliabilityTotal = factClaims.reduce((total, claim) => {
    if (!verifiedIds.has(claim.id)) return total;
    const citedSources = claim.sourceIds
      .map((id) => sourceById.get(id))
      .filter((source): source is EditorialSource => Boolean(source));
    if (citedSources.length === 0) return total;
    const reliability = citedSources.reduce((sum, source) => sum + SOURCE_RELIABILITY[source.sourceType], 0) / citedSources.length;
    return total + reliability;
  }, 0);
  const averageAccuracyPercent = reliabilityTotal / factClaims.length * 100;
  return weightedPoints(averageAccuracyPercent, EDITORIAL_QUALITY_WEIGHTS.factualAccuracy);
}

function humanRatingPoints(
  rating: EditorialHumanRating | null | undefined,
  maximumPoints: number,
  failureCode: "visual_quality_not_assessed" | "audience_value_not_assessed" | "language_quality_not_assessed",
  label: string,
  now: Date,
  failures: EditorialQualityFailure[],
): number {
  if (
    !rating
    || typeof rating.score !== "number"
    || !Number.isFinite(rating.score)
    || rating.score < 0
    || rating.score > 100
    || typeof rating.reviewedBy !== "string"
    || !rating.reviewedBy.trim()
    || typeof rating.reviewedAt !== "string"
    || !isoTimeIsPresentAndCurrent(rating.reviewedAt, now)
  ) {
    addFailure(failures, failureCode, `Penilaian ${label} harus berisi skor 0–100, editor, dan waktu pemeriksaan yang valid.`);
    return 0;
  }
  return weightedPoints(rating.score, maximumPoints);
}

/**
 * Deterministic editorial triage. A passing score only makes a draft eligible for a
 * human review; this function never approves or publishes content.
 */
export function assessEditorialQuality(input: EditorialQualityInput): EditorialQualityAssessment {
  const parsedEvidence = editorialEvidenceBundleSchema.safeParse(input.evidence);
  if (!parsedEvidence.success) {
    const detail = parsedEvidence.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join(".") || "evidence"}: ${issue.message}`)
      .join("; ");
    return blockedAssessment([{
      code: "evidence_bundle_invalid",
      message: `Bukti editorial tidak valid: ${detail}`.slice(0, 1_000),
    }]);
  }

  const evidence: EditorialEvidenceBundle = parsedEvidence.data;
  const now = input.now && Number.isFinite(input.now.getTime()) ? input.now : new Date();
  const failures: EditorialQualityFailure[] = [];
  const sourceById = new Map(evidence.sources.map((source) => [source.id, source]));
  const factClaims = evidence.claims.filter((claim) => claim.type === "fact");
  assessClaimFailures(evidence.claims, sourceById, now, failures);

  const verifiedFacts = verifiedFactClaims(factClaims, sourceById, now);
  const factualAccuracy = factualAccuracyPoints(factClaims, verifiedFacts, sourceById);

  const report = input.originality;
  const minimumOriginalityScore = Number.isFinite(input.minimumOriginalityScore)
    ? Math.max(0, Math.min(100, Math.round(input.minimumOriginalityScore!)))
    : DEFAULT_EDITORIAL_ORIGINALITY_MINIMUM;
  let originalityScore = 0;
  if (!report || !Number.isFinite(report.score)) {
    addFailure(failures, "originality_not_assessed", "Belum ada penilaian orisinalitas untuk draf ini.");
  } else {
    const score = Math.max(0, Math.min(100, report.score));
    originalityScore = weightedPoints(score, EDITORIAL_QUALITY_WEIGHTS.originality);
    if (score < minimumOriginalityScore || report.longestRun >= 8 || !report.signals.noVerbatim) {
      addFailure(failures, "originality_below_minimum", "Draf belum lolos ambang orisinalitas atau masih memuat frasa sumber yang terlalu panjang.");
    }
  }

  const requiredUses = input.requiredAssetUses ?? DEFAULT_REQUIRED_ASSET_USES;
  const assetCompliance = assessAssetFailures(evidence.assets, requiredUses, now, failures);

  const expectedSlides = EDITORIAL_FORMAT_SLIDE_COUNTS[input.format];
  const slideCountMatches = Number.isInteger(input.slideCount) && input.slideCount === expectedSlides;
  if (!slideCountMatches) {
    addFailure(failures, "slide_count_mismatch", `${input.format} harus memiliki tepat ${expectedSlides} slide; ditemukan ${input.slideCount}.`);
  }
  if (!input.brandCompliant) {
    addFailure(failures, "brand_noncompliant", "Pratinjau belum memenuhi pemeriksaan identitas PopBeez.");
  }
  if (!input.readable) {
    addFailure(failures, "visual_not_readable", "Pratinjau belum lolos pemeriksaan keterbacaan.");
  }

  const visualRating = humanRatingPoints(
    input.editorialRatings?.visualQuality,
    EDITORIAL_QUALITY_WEIGHTS.visualQuality,
    "visual_quality_not_assessed",
    "kualitas visual",
    now,
    failures,
  );
  const visualQuality = slideCountMatches && input.brandCompliant && input.readable ? visualRating : 0;
  const audienceValue = humanRatingPoints(
    input.editorialRatings?.audienceValue,
    EDITORIAL_QUALITY_WEIGHTS.audienceValue,
    "audience_value_not_assessed",
    "nilai audiens",
    now,
    failures,
  );
  const languageQuality = humanRatingPoints(
    input.editorialRatings?.languageQuality,
    EDITORIAL_QUALITY_WEIGHTS.languageQuality,
    "language_quality_not_assessed",
    "kualitas bahasa",
    now,
    failures,
  );

  const components: EditorialQualityComponents = {
    originality: originalityScore,
    factualAccuracy,
    assetCompliance,
    visualQuality,
    audienceValue,
    languageQuality,
  };
  const score = Math.round(Object.values(components).reduce((sum, component) => sum + component, 0));
  const gatesPassed = failures.length === 0;
  const eligibleForHumanReview = gatesPassed && score >= EDITORIAL_HUMAN_REVIEW_THRESHOLD;
  const recommendation: EditorialQualityRecommendation = !gatesPassed
    ? "blocked"
    : eligibleForHumanReview
      ? "human_review"
      : score >= EDITORIAL_REVISION_THRESHOLD
        ? "revise"
        : "hold";

  return {
    score,
    maximumScore: 100,
    weights: EDITORIAL_QUALITY_WEIGHTS,
    components,
    criticalFailures: failures,
    recommendation,
    eligibleForHumanReview,
    gatesPassed,
  };
}

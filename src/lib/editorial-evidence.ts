import { z } from "zod";
import { isSafePublicHttpsUrl } from "@/lib/safe-url";

export const EDITORIAL_EVIDENCE_VERSION = 1 as const;

export const EDITORIAL_CLAIM_TYPES = ["fact", "opinion", "interpretation"] as const;
export const EDITORIAL_CLAIM_VERIFICATION = ["unverified", "verified", "disputed", "not_applicable"] as const;
export const EDITORIAL_SOURCE_TYPES = [
  "official_primary",
  "primary_document",
  "independent_reporting",
  "secondary_reporting",
  "unassessed",
] as const;
export const EDITORIAL_ASSET_USES = [
  "facebook_publish",
  "instagram_publish",
  "blob_storage",
  "carousel_derivative",
] as const;
export const EDITORIAL_RIGHTS_BASES = ["owned", "written_permission", "license", "public_domain", "generated"] as const;
export const EDITORIAL_RIGHTS_STATUSES = ["cleared", "unknown", "pending", "denied", "expired"] as const;

const timestampSchema = z.iso.datetime({ offset: true });
const publicHttpsUrlSchema = z.string().trim().max(2_000).url().refine(
  isSafePublicHttpsUrl,
  "Gunakan URL HTTPS publik tanpa kredensial atau alamat lokal.",
);
const reviewerIdSchema = z.string().trim().min(1).max(120);

export const editorialSourceSchema = z.object({
  id: z.string().trim().min(1).max(100),
  url: publicHttpsUrlSchema,
  publisher: z.string().trim().min(2).max(160),
  sourceType: z.enum(EDITORIAL_SOURCE_TYPES).default("unassessed"),
  /** Same publisher/parent group means the sources are not independent corroboration. */
  independenceGroup: z.string().trim().min(1).max(160).optional(),
  publishedAt: timestampSchema.nullable().optional(),
  accessedAt: timestampSchema,
  reviewedBy: reviewerIdSchema.optional(),
  reviewedAt: timestampSchema.optional(),
}).strict().superRefine((source, context) => {
  if (Boolean(source.reviewedBy) !== Boolean(source.reviewedAt)) {
    context.addIssue({
      code: "custom",
      path: ["reviewedAt"],
      message: "Catat identitas editor dan waktu pemeriksaan sumber secara berpasangan.",
    });
  }
});

export const editorialClaimSchema = z.object({
  id: z.string().trim().min(1).max(100),
  text: z.string().trim().min(3).max(1_000),
  type: z.enum(EDITORIAL_CLAIM_TYPES),
  sourceIds: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  verification: z.enum(EDITORIAL_CLAIM_VERIFICATION).default("unverified"),
  /** Editors flag claims where one source is not sufficient (e.g. a disputed allegation). */
  corroborationRequired: z.boolean().default(false),
  verifiedBy: reviewerIdSchema.optional(),
  verifiedAt: timestampSchema.optional(),
}).strict().superRefine((claim, context) => {
  if (new Set(claim.sourceIds).size !== claim.sourceIds.length) {
    context.addIssue({ code: "custom", path: ["sourceIds"], message: "Sumber klaim tidak boleh berulang." });
  }
  if (Boolean(claim.verifiedBy) !== Boolean(claim.verifiedAt)) {
    context.addIssue({
      code: "custom",
      path: ["verifiedAt"],
      message: "Catat identitas editor dan waktu verifikasi klaim secara berpasangan.",
    });
  }
});

export const editorialAssetRightSchema = z.object({
  assetId: z.string().trim().min(1).max(240),
  sourceUrl: publicHttpsUrlSchema.optional(),
  rightsStatus: z.enum(EDITORIAL_RIGHTS_STATUSES).default("unknown"),
  basis: z.enum(EDITORIAL_RIGHTS_BASES).optional(),
  /** Explicit commercial permission; legacy/missing values fail closed to false. */
  commercialUseAllowed: z.boolean().default(false),
  permittedUses: z.array(z.enum(EDITORIAL_ASSET_USES)).max(EDITORIAL_ASSET_USES.length).default([]),
  /** Internal proof/document handle; do not store a secret or publish the contract itself. */
  proofReference: z.string().trim().min(1).max(500).optional(),
  reviewedBy: reviewerIdSchema.optional(),
  reviewedAt: timestampSchema.optional(),
  expiresAt: timestampSchema.optional(),
}).strict().superRefine((asset, context) => {
  if (new Set(asset.permittedUses).size !== asset.permittedUses.length) {
    context.addIssue({ code: "custom", path: ["permittedUses"], message: "Izin penggunaan tidak boleh berulang." });
  }
  if (Boolean(asset.reviewedBy) !== Boolean(asset.reviewedAt)) {
    context.addIssue({
      code: "custom",
      path: ["reviewedAt"],
      message: "Catat identitas editor dan waktu pemeriksaan hak aset secara berpasangan.",
    });
  }
});

/** Versioned JSON payload can live in editorial_drafts.payload without a schema migration. */
export const editorialEvidenceBundleSchema = z.object({
  version: z.literal(EDITORIAL_EVIDENCE_VERSION),
  sources: z.array(editorialSourceSchema).max(30).default([]),
  claims: z.array(editorialClaimSchema).max(100).default([]),
  assets: z.array(editorialAssetRightSchema).max(30).default([]),
}).strict().superRefine((bundle, context) => {
  const sourceIds = new Set<string>();
  for (const [index, source] of bundle.sources.entries()) {
    if (sourceIds.has(source.id)) {
      context.addIssue({ code: "custom", path: ["sources", index, "id"], message: "ID sumber harus unik." });
    }
    sourceIds.add(source.id);
  }

  const claimIds = new Set<string>();
  for (const [index, claim] of bundle.claims.entries()) {
    if (claimIds.has(claim.id)) {
      context.addIssue({ code: "custom", path: ["claims", index, "id"], message: "ID klaim harus unik." });
    }
    claimIds.add(claim.id);
    for (const [sourceIndex, sourceId] of claim.sourceIds.entries()) {
      if (!sourceIds.has(sourceId)) {
        context.addIssue({
          code: "custom",
          path: ["claims", index, "sourceIds", sourceIndex],
          message: `Sumber klaim “${sourceId}” tidak ada dalam bundle.`,
        });
      }
    }
  }

  const assetIds = new Set<string>();
  for (const [index, asset] of bundle.assets.entries()) {
    if (assetIds.has(asset.assetId)) {
      context.addIssue({ code: "custom", path: ["assets", index, "assetId"], message: "ID aset harus unik." });
    }
    assetIds.add(asset.assetId);
  }
});

export type EditorialClaimType = (typeof EDITORIAL_CLAIM_TYPES)[number];
export type EditorialClaimVerification = (typeof EDITORIAL_CLAIM_VERIFICATION)[number];
export type EditorialSourceType = (typeof EDITORIAL_SOURCE_TYPES)[number];
export type EditorialAssetUse = (typeof EDITORIAL_ASSET_USES)[number];
export type EditorialRightsBasis = (typeof EDITORIAL_RIGHTS_BASES)[number];
export type EditorialRightsStatus = (typeof EDITORIAL_RIGHTS_STATUSES)[number];
export type EditorialSource = z.infer<typeof editorialSourceSchema>;
export type EditorialClaim = z.infer<typeof editorialClaimSchema>;
export type EditorialAssetRight = z.infer<typeof editorialAssetRightSchema>;
export type EditorialEvidenceBundle = z.infer<typeof editorialEvidenceBundleSchema>;

export function parseEditorialEvidenceBundle(value: unknown): EditorialEvidenceBundle {
  return editorialEvidenceBundleSchema.parse(value);
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  assessEditorialQuality,
  EDITORIAL_QUALITY_WEIGHTS,
  type EditorialQualityInput,
} from "@/lib/editorial-quality";
import type { OriginalityReport } from "@/lib/originality";

const now = new Date("2026-11-16T02:00:00.000Z");
const checkedAt = "2026-11-16T01:00:00.000Z";

function cleanOriginality(score = 100): OriginalityReport {
  return {
    score,
    band: score >= 65 ? "safe" : score >= 45 ? "watch" : "risky",
    overlap: 0,
    longestRun: 0,
    matchedPhrase: "",
    signals: { opinion: true, analysis: true, question: true, context: true, noVerbatim: true },
    reasons: [],
  };
}

function validEvidence() {
  return {
    version: 1,
    sources: [{
      id: "official-1",
      url: "https://agency.example.com/announcement",
      publisher: "Official Agency",
      sourceType: "official_primary",
      accessedAt: checkedAt,
      reviewedBy: "editor-1",
      reviewedAt: checkedAt,
    }],
    claims: [{
      id: "fact-1",
      text: "The announced release date is 16 November.",
      type: "fact",
      sourceIds: ["official-1"],
      verification: "verified",
      corroborationRequired: false,
      verifiedBy: "editor-1",
      verifiedAt: checkedAt,
    }],
    assets: [{
      assetId: "sha256:visual-1",
      sourceUrl: "https://images.example.com/visual.jpg",
      rightsStatus: "cleared",
      basis: "written_permission",
      permittedUses: ["facebook_publish", "blob_storage", "carousel_derivative"],
      proofReference: "rights-record:42",
      reviewedBy: "editor-1",
      reviewedAt: checkedAt,
      expiresAt: "2027-01-01T00:00:00.000Z",
    }],
  };
}

function validInput(): EditorialQualityInput {
  return {
    evidence: validEvidence(),
    format: "actor_trivia",
    slideCount: 6,
    originality: cleanOriginality(),
    brandCompliant: true,
    readable: true,
    now,
  };
}

test("weighted score reaches 100 only with verified claims, reviewed sources, cleared assets, and valid six-slide format", () => {
  const result = assessEditorialQuality(validInput());
  assert.deepEqual(EDITORIAL_QUALITY_WEIGHTS, {
    claimSupport: 30,
    sourceQuality: 20,
    originality: 25,
    assetRights: 15,
    formatAndBrand: 10,
  });
  assert.deepEqual(result.components, {
    claimSupport: 30,
    sourceQuality: 20,
    originality: 25,
    assetRights: 15,
    formatAndBrand: 10,
  });
  assert.equal(result.score, 100);
  assert.equal(result.recommendation, "human_review");
  assert.equal(result.eligibleForHumanReview, true);
  assert.equal(result.gatesPassed, true);
});

test("unknown image rights are a critical blocker even when the numeric score reaches the review threshold", () => {
  const input = validInput();
  input.evidence = validEvidence();
  (input.evidence as ReturnType<typeof validEvidence>).assets[0]!.rightsStatus = "unknown";
  const result = assessEditorialQuality(input);
  assert.equal(result.score, 85);
  assert.equal(result.recommendation, "blocked");
  assert.equal(result.eligibleForHumanReview, false);
  assert.equal(result.gatesPassed, false);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "asset_rights_missing"));
});

test("unverified facts and missing evidence block regardless of other strong quality signals", () => {
  const input = validInput();
  const evidence = validEvidence();
  evidence.claims[0]!.verification = "unverified";
  input.evidence = evidence;
  const result = assessEditorialQuality(input);
  assert.equal(result.components.claimSupport, 0);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "fact_not_verified"));
  assert.equal(result.recommendation, "blocked");
});

test("required corroboration counts distinct publisher groups rather than URLs", () => {
  const input = validInput();
  const evidence = validEvidence();
  evidence.sources.push({
    ...evidence.sources[0]!,
    id: "same-publisher-copy",
    url: "https://agency.example.com/reprint",
  });
  evidence.claims[0]!.sourceIds = ["official-1", "same-publisher-copy"];
  evidence.claims[0]!.corroborationRequired = true;
  input.evidence = evidence;
  let result = assessEditorialQuality(input);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "corroboration_missing"));

  evidence.sources[1]!.publisher = "Independent Newsroom";
  evidence.sources[1]!.sourceType = "independent_reporting";
  input.evidence = evidence;
  result = assessEditorialQuality(input);
  assert.equal(result.gatesPassed, true);
});

test("format mismatch, expired rights, and long verbatim overlap are independent hard blockers", () => {
  const input = validInput();
  input.slideCount = 5;
  let result = assessEditorialQuality(input);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "slide_count_mismatch"));

  const expired = validInput();
  const evidence = validEvidence();
  evidence.assets[0]!.expiresAt = "2026-11-15T00:00:00.000Z";
  expired.evidence = evidence;
  result = assessEditorialQuality(expired);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "asset_rights_expired"));

  const copied = validInput();
  copied.originality = { ...cleanOriginality(), longestRun: 8, signals: { ...cleanOriginality().signals, noVerbatim: false } };
  result = assessEditorialQuality(copied);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "originality_below_minimum"));
});

test("same-channel rights scope, editor review, and source classification are required", () => {
  const input = validInput();
  const evidence = validEvidence();
  evidence.assets[0]!.permittedUses = ["facebook_publish"];
  evidence.sources[0]!.sourceType = "unassessed";
  input.evidence = evidence;
  const result = assessEditorialQuality(input);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "asset_scope_missing"));
  assert.ok(result.criticalFailures.some((failure) => failure.code === "source_not_classified"));
});

test("invalid evidence payloads fail closed with an explainable blocker", () => {
  const input = validInput();
  input.evidence = { version: 99, claims: "not-an-array" };
  const result = assessEditorialQuality(input);
  assert.equal(result.score, 0);
  assert.equal(result.recommendation, "blocked");
  assert.equal(result.criticalFailures[0]?.code, "evidence_bundle_invalid");
});

test("the score is a review aid only: passing it never creates an approval or a publish action", () => {
  const result = assessEditorialQuality(validInput());
  assert.equal(result.eligibleForHumanReview, true);
  assert.equal(result.gatesPassed, true);
  assert.equal("approved" in result, false);
  assert.equal("published" in result, false);
});

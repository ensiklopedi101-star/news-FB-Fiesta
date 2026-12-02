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
    editorialRatings: {
      visualQuality: { score: 100, reviewedBy: "editor-2", reviewedAt: checkedAt },
      audienceValue: { score: 100, reviewedBy: "editor-2", reviewedAt: checkedAt },
      languageQuality: { score: 100, reviewedBy: "editor-2", reviewedAt: checkedAt },
    },
    now,
  };
}

test("v4 weighted score reaches 100 across its six dimensions only with fully reviewed inputs", () => {
  const result = assessEditorialQuality(validInput());
  assert.deepEqual(EDITORIAL_QUALITY_WEIGHTS, {
    originality: 25,
    factualAccuracy: 25,
    assetCompliance: 20,
    visualQuality: 15,
    audienceValue: 10,
    languageQuality: 5,
  });
  assert.deepEqual(result.components, {
    originality: 25,
    factualAccuracy: 25,
    assetCompliance: 20,
    visualQuality: 15,
    audienceValue: 10,
    languageQuality: 5,
  });
  assert.equal(Object.values(EDITORIAL_QUALITY_WEIGHTS).reduce((sum, weight) => sum + weight, 0), 100);
  assert.equal(result.score, 100);
  assert.equal(result.recommendation, "human_review");
  assert.equal(result.eligibleForHumanReview, true);
  assert.equal(result.gatesPassed, true);
});

test("factual accuracy combines human verification with cited-source reliability", () => {
  const input = validInput();
  const evidence = validEvidence();
  evidence.sources[0]!.sourceType = "independent_reporting";
  input.evidence = evidence;

  const result = assessEditorialQuality(input);
  assert.equal(result.components.factualAccuracy, 21.25);
  assert.equal(result.gatesPassed, true);
});

test("unknown image rights are a critical blocker regardless of the numeric score", () => {
  const input = validInput();
  const evidence = validEvidence();
  evidence.assets[0]!.rightsStatus = "unknown";
  input.evidence = evidence;

  const result = assessEditorialQuality(input);
  assert.equal(result.score, 80);
  assert.equal(result.recommendation, "blocked");
  assert.equal(result.eligibleForHumanReview, false);
  assert.equal(result.gatesPassed, false);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "asset_rights_missing"));
});

test("unverified facts and missing evidence block regardless of the other strong dimensions", () => {
  const input = validInput();
  const evidence = validEvidence();
  evidence.claims[0]!.verification = "unverified";
  input.evidence = evidence;

  const result = assessEditorialQuality(input);
  assert.equal(result.components.factualAccuracy, 0);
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
  assert.equal(result.components.factualAccuracy, 0);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "corroboration_missing"));

  evidence.sources[1]!.publisher = "Independent Newsroom";
  evidence.sources[1]!.sourceType = "independent_reporting";
  input.evidence = evidence;
  result = assessEditorialQuality(input);
  assert.equal(result.gatesPassed, true);
  assert.equal(result.components.factualAccuracy, 23.13);
});

test("format mismatch, expired rights, and long verbatim overlap are independent hard blockers", () => {
  const mismatched = validInput();
  mismatched.slideCount = 5;
  let result = assessEditorialQuality(mismatched);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "slide_count_mismatch"));
  assert.equal(result.components.visualQuality, 0);

  const unreadable = validInput();
  unreadable.readable = false;
  result = assessEditorialQuality(unreadable);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "visual_not_readable"));
  assert.equal(result.components.visualQuality, 0);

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

test("asset scope, editor review, and source classification remain non-compensatory gates", () => {
  const input = validInput();
  const evidence = validEvidence();
  evidence.assets[0]!.permittedUses = ["facebook_publish"];
  evidence.sources[0]!.sourceType = "unassessed";
  input.evidence = evidence;

  const result = assessEditorialQuality(input);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "asset_scope_missing"));
  assert.ok(result.criticalFailures.some((failure) => failure.code === "source_not_classified"));
  assert.equal(result.recommendation, "blocked");
});

test("visual, audience-value, and language ratings require an in-range human review", () => {
  const missing = validInput();
  missing.editorialRatings.audienceValue = null;
  let result = assessEditorialQuality(missing);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "audience_value_not_assessed"));
  assert.equal(result.gatesPassed, false);

  const outOfRange = validInput();
  outOfRange.editorialRatings.visualQuality!.score = 101;
  result = assessEditorialQuality(outOfRange);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "visual_quality_not_assessed"));

  const futureReview = validInput();
  futureReview.editorialRatings.languageQuality!.reviewedAt = "2026-11-16T03:00:00.000Z";
  result = assessEditorialQuality(futureReview);
  assert.ok(result.criticalFailures.some((failure) => failure.code === "language_quality_not_assessed"));
});

test("human ratings contribute their weighted points without becoming automatic approval", () => {
  const input = validInput();
  input.editorialRatings.visualQuality!.score = 80;
  input.editorialRatings.audienceValue!.score = 50;
  input.editorialRatings.languageQuality!.score = 60;

  const result = assessEditorialQuality(input);
  assert.deepEqual(
    {
      visualQuality: result.components.visualQuality,
      audienceValue: result.components.audienceValue,
      languageQuality: result.components.languageQuality,
    },
    { visualQuality: 12, audienceValue: 5, languageQuality: 3 },
  );
  assert.equal(result.score, 90);
  assert.equal(result.recommendation, "human_review");
  assert.equal(result.gatesPassed, true);
});

test("invalid evidence payloads fail closed with an explainable blocker", () => {
  const input = validInput();
  input.evidence = { version: 99, claims: "not-an-array" };

  const result = assessEditorialQuality(input);
  assert.equal(result.score, 0);
  assert.equal(result.recommendation, "blocked");
  assert.equal(result.criticalFailures[0]?.code, "evidence_bundle_invalid");
  assert.deepEqual(result.components, {
    originality: 0,
    factualAccuracy: 0,
    assetCompliance: 0,
    visualQuality: 0,
    audienceValue: 0,
    languageQuality: 0,
  });
});

test("critical failures cannot be outweighed and passing the score never approves or publishes", () => {
  const input = validInput();
  const evidence = validEvidence();
  evidence.claims[0]!.verification = "disputed";
  input.evidence = evidence;

  const result = assessEditorialQuality(input);
  assert.equal(result.score, 75);
  assert.equal(result.eligibleForHumanReview, false);
  assert.equal(result.recommendation, "blocked");
  assert.equal(result.gatesPassed, false);
  assert.equal("approved" in result, false);
  assert.equal("published" in result, false);
});

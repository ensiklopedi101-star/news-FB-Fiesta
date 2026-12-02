import assert from "node:assert/strict";
import test from "node:test";
import { parseEditorialEvidenceBundle } from "@/lib/editorial-evidence";

const evidenceTime = "2026-11-16T01:00:00.000Z";

function validBundle() {
  return {
    version: 1,
    sources: [{
      id: "official-1",
      url: "https://agency.example.com/announcement",
      publisher: "Official Agency",
      sourceType: "official_primary",
      accessedAt: evidenceTime,
      reviewedBy: "editor-1",
      reviewedAt: evidenceTime,
    }],
    claims: [{
      id: "claim-1",
      text: "The announced release date is 16 November.",
      type: "fact",
      sourceIds: ["official-1"],
      verification: "verified",
      corroborationRequired: false,
      verifiedBy: "editor-1",
      verifiedAt: evidenceTime,
    }],
    assets: [{
      assetId: "sha256:poster-art-1",
      sourceUrl: "https://images.example.com/poster.jpg",
      rightsStatus: "cleared",
      basis: "written_permission",
      permittedUses: ["facebook_publish", "blob_storage", "carousel_derivative"],
      proofReference: "rights-record:popbeez-42",
      reviewedBy: "editor-1",
      reviewedAt: evidenceTime,
    }],
  };
}

test("evidence bundle round-trips typed claims, reviewed sources, and scoped asset rights", () => {
  const parsed = parseEditorialEvidenceBundle(validBundle());
  assert.equal(parsed.version, 1);
  assert.equal(parsed.claims[0]?.type, "fact");
  assert.equal(parsed.claims[0]?.verification, "verified");
  assert.equal(parsed.sources[0]?.sourceType, "official_primary");
  assert.equal(parsed.assets[0]?.rightsStatus, "cleared");
  assert.equal(parsed.assets[0]?.commercialUseAllowed, false, "rights clearance must not imply commercial permission");
  assert.deepEqual(parsed.assets[0]?.permittedUses, ["facebook_publish", "blob_storage", "carousel_derivative"]);
});

test("legacy or incomplete drafts remain representable but default to unverified facts and unknown rights", () => {
  const parsed = parseEditorialEvidenceBundle({
    version: 1,
    sources: [{ id: "source-1", url: "https://news.example.com/story", publisher: "Example News", accessedAt: evidenceTime }],
    claims: [{ id: "claim-1", text: "A source-backed statement.", type: "fact" }],
    assets: [{ assetId: "image-1" }],
  });
  assert.equal(parsed.sources[0]?.sourceType, "unassessed");
  assert.equal(parsed.claims[0]?.verification, "unverified");
  assert.deepEqual(parsed.claims[0]?.sourceIds, []);
  assert.equal(parsed.assets[0]?.rightsStatus, "unknown");
  assert.deepEqual(parsed.assets[0]?.permittedUses, []);
});

test("source references must resolve inside the same evidence bundle", () => {
  const value = validBundle();
  value.claims[0]!.sourceIds = ["missing-source"];
  assert.throws(() => parseEditorialEvidenceBundle(value), /tidak ada dalam bundle/);
});

test("duplicate IDs and duplicate source/use references are rejected", () => {
  const value = validBundle();
  value.sources.push({ ...value.sources[0]!, url: "https://agency.example.com/second" });
  assert.throws(() => parseEditorialEvidenceBundle(value), /ID sumber harus unik/);

  const duplicateUses = validBundle();
  duplicateUses.assets[0]!.permittedUses.push("facebook_publish");
  assert.throws(() => parseEditorialEvidenceBundle(duplicateUses), /Izin penggunaan tidak boleh berulang/);
});

test("evidence and asset URLs must be public HTTPS without private IPs or credentials", () => {
  const insecureSource = validBundle();
  insecureSource.sources[0]!.url = "http://agency.example.com/announcement";
  assert.throws(() => parseEditorialEvidenceBundle(insecureSource));

  const privateAsset = validBundle();
  privateAsset.assets[0]!.sourceUrl = "https://192.168.1.12/poster.jpg";
  assert.throws(() => parseEditorialEvidenceBundle(privateAsset));

  const credentialSource = validBundle();
  credentialSource.sources[0]!.url = "https://editor:secret@agency.example.com/announcement";
  assert.throws(() => parseEditorialEvidenceBundle(credentialSource));
});

test("verification, source review, and rights review timestamps must be paired with a reviewer", () => {
  const claimWithoutReviewer = validBundle();
  Object.assign(claimWithoutReviewer.claims[0]!, { verifiedBy: undefined });
  assert.throws(() => parseEditorialEvidenceBundle(claimWithoutReviewer), /verifikasi klaim secara berpasangan/);

  const sourceWithoutReviewer = validBundle();
  Object.assign(sourceWithoutReviewer.sources[0]!, { reviewedAt: undefined });
  assert.throws(() => parseEditorialEvidenceBundle(sourceWithoutReviewer), /pemeriksaan sumber secara berpasangan/);

  const assetWithoutReviewer = validBundle();
  Object.assign(assetWithoutReviewer.assets[0]!, { reviewedBy: undefined });
  assert.throws(() => parseEditorialEvidenceBundle(assetWithoutReviewer), /pemeriksaan hak aset secara berpasangan/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/admin/original-visual/route";

const SECRET = "original-visual-test-secret";

function restoreSecret(previous: string | undefined) {
  if (previous === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = previous;
}

function request(body: unknown, authorization?: string): NextRequest {
  return new NextRequest("https://popbeez.example.test/api/admin/original-visual", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authorization ? { authorization } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("original visual route is CRON_SECRET protected and does not reach generation when unauthorized", async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = SECRET;
  try {
    const response = await POST(request({ brief: { headline: "Visual editorial" } }));
    assert.equal(response.status, 401);
  } finally {
    restoreSecret(previous);
  }
});

test("original visual route rejects placeholder data sources before rendering", async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = SECRET;
  try {
    const response = await POST(request({
      brief: {
        headline: "Angka yang perlu diperiksa",
        atmosphere: "night_city",
        symbols: ["key"],
        data: {
          kind: "stats",
          items: [{ label: "Contoh", value: "0" }],
          sourceLabel: "CONTOH DATA — BELUM TERVERIFIKASI",
          sourceUrl: "https://example.com/stats",
        },
      },
    }, `Bearer ${SECRET}`));
    assert.equal(response.status, 400);
    const result = await response.json() as { error: string };
    assert.match(result.error, /placeholder|URL contoh/i);
  } finally {
    restoreSecret(previous);
  }
});

test("authorized preview returns an in-memory Ilustrasi image without publishing or persistence", async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = SECRET;
  try {
    const response = await POST(request({
      brief: {
        headline: "Ilustrasi editorial original",
        atmosphere: "symbolic_landscape",
        symbols: ["flower"],
      },
    }, `Bearer ${SECRET}`));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
    const result = await response.json() as {
      ok: boolean;
      imageDataUrl: string;
      aiFallback: boolean;
      provenance: { source: string; illustrationLabel: string; sourcePhotoUsed: boolean; actorPhotoUsed: boolean; existingPosterUsed: boolean };
    };
    assert.equal(result.ok, true);
    assert.match(result.imageDataUrl, /^data:image\/jpeg;base64,/);
    assert.equal(result.provenance.source, "popbeez_vector");
    assert.equal(result.provenance.illustrationLabel, "ILUSTRASI");
    assert.equal(result.provenance.sourcePhotoUsed, false);
    assert.equal(result.provenance.actorPhotoUsed, false);
    assert.equal(result.provenance.existingPosterUsed, false);
    assert.equal(result.aiFallback, false);
  } finally {
    restoreSecret(previous);
  }
});

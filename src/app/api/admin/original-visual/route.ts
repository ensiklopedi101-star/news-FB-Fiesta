import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAuthorized } from "@/lib/auth";
import { generateOriginalEditorialVisual, originalVisualBriefSchema } from "@/lib/original-visual-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const previewRequestSchema = z.object({
  brief: originalVisualBriefSchema,
  useAiBackground: z.boolean().default(false),
}).strict();

export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > 32_000) return NextResponse.json({ error: "Permintaan visual terlalu besar." }, { status: 413 });

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 32_000) return NextResponse.json({ error: "Permintaan visual terlalu besar." }, { status: 413 });
    body = JSON.parse(raw) as unknown;
  } catch {
    return NextResponse.json({ error: "Body harus berupa JSON yang valid." }, { status: 400 });
  }

  const parsed = previewRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({
      error: issue ? `${issue.path.join(".") || "visual"}: ${issue.message}` : "Brief visual tidak valid.",
    }, { status: 400 });
  }

  try {
    const { image, provenance } = await generateOriginalEditorialVisual(parsed.data.brief, {
      useAiBackground: parsed.data.useAiBackground,
    });
    return NextResponse.json({
      ok: true,
      imageDataUrl: `data:image/jpeg;base64,${image.toString("base64")}`,
      provenance,
      aiFallback: parsed.data.useAiBackground && provenance.source !== "ai_generated_background",
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Gagal merender ilustrasi editorial.",
    }, { status: 422 });
  }
}

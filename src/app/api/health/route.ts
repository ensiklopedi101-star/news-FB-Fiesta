import { getDb } from "@/lib/db";
import { isFacebookPublishingEnabled } from "@/lib/facebook";
import { createHealthHandler } from "@/lib/health-api";
import { readHealthSnapshot } from "@/lib/read-only-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handle = createHealthHandler({
  loadSnapshot: (signal) => readHealthSnapshot(getDb({ signal })),
  getIntegrations: () => ({
    gemini: Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GEMINI_API_KEY_FALLBACK?.trim()),
    groq: Boolean(process.env.GROQ_API_KEY?.trim()),
    cohere: Boolean(process.env.COHERE_API_KEY?.trim()),
    openRouter: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    bufferApi: Boolean(process.env.BUFFER_API_KEY?.trim()),
    bufferNews: Boolean(process.env.BUFFER_NEWS_CHANNEL_ID?.trim()),
    bufferEntertainment: Boolean(process.env.BUFFER_ENTERTAINMENT_CHANNEL_ID?.trim()),
    facebookEntertainment: isFacebookPublishingEnabled("entertainment"),
    hivecompApi: Boolean(process.env.HIVECOMP_API_TOKEN?.trim()),
  }),
});

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;

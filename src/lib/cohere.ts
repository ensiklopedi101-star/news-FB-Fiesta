type CohereMessage = {
  content?: string | Array<{ type?: string; text?: string }>;
};

type CohereChatResponse = {
  message?: CohereMessage | string;
  error?: { message?: string };
};

type CohereRequestResult = {
  ok: boolean;
  status: number;
  statusText: string;
  payload: CohereChatResponse | null;
};

function extractResponseText(payload: CohereChatResponse | null): string {
  const message = payload?.message;
  if (!message || typeof message === "string") return "";
  const content = message.content;
  if (typeof content === "string") return content.trim();
  return (content ?? [])
    .filter((part) => part.type === undefined || part.type === "text")
    .map((part) => part.text ?? "")
    .join("")
    .trim();
}

async function callCohereOnce(
  apiKey: string,
  model: string,
  systemPrompt: string,
  prompt: string,
  maxTokens: number,
  timeoutMs: number,
  useJsonFormat: boolean,
  temperature: number,
  fetcher: typeof fetch,
): Promise<CohereRequestResult> {
  const response = await fetcher("https://api.cohere.com/v2/chat", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: prompt },
      ],
      ...(useJsonFormat ? { response_format: { type: "json_object" } } : {}),
      temperature,
      max_tokens: maxTokens,
    }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const payload = (await response.json().catch(() => null)) as CohereChatResponse | null;
  return { ok: response.ok, status: response.status, statusText: response.statusText, payload };
}

/**
 * Requests JSON from Cohere's v2 Chat API. Some Command endpoints may reject
 * JSON mode, so retry once in prompt-only JSON mode while respecting the same
 * per-provider deadline.
 */
export async function callCohereRawJson(options: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  prompt: string;
  maxTokens: number;
  timeoutMs: number;
  temperature?: number;
}, fetcher: typeof fetch = fetch): Promise<string> {
  const startedAt = Date.now();
  const temperature = options.temperature ?? 0.35;
  let call = await callCohereOnce(
    options.apiKey,
    options.model,
    options.systemPrompt,
    options.prompt,
    options.maxTokens,
    options.timeoutMs,
    true,
    temperature,
    fetcher,
  );

  if (!call.ok && (call.status === 400 || call.status === 422)) {
    const remaining = options.timeoutMs - (Date.now() - startedAt);
    if (remaining > 1_500) {
      call = await callCohereOnce(
        options.apiKey,
        options.model,
        options.systemPrompt,
        options.prompt,
        options.maxTokens,
        remaining,
        false,
        temperature,
        fetcher,
      );
    }
  }

  if (!call.ok) {
    const detail = call.payload?.error?.message
      || (typeof call.payload?.message === "string" ? call.payload.message : "")
      || call.statusText
      || "Respons error kosong.";
    throw new Error(`Cohere HTTP ${call.status} model=${options.model}: ${detail}`);
  }

  const text = extractResponseText(call.payload);
  if (!text) {
    throw new Error(`Cohere model=${options.model} tidak mengembalikan teks JSON.`);
  }
  return text;
}

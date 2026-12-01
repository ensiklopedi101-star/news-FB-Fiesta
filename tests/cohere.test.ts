import assert from "node:assert/strict";
import test from "node:test";
import { callCohereRawJson } from "../src/lib/cohere";

test("Cohere v2 Chat sends system/user messages with JSON mode and extracts text content", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  const expectedJson = JSON.stringify({ ok: true });
  const fetcher: typeof fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(JSON.stringify({
      message: {
        content: [
          { type: "text", text: expectedJson },
          { type: "tool_call", text: "ignore this" },
        ],
      },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const result = await callCohereRawJson({
    apiKey: "cohere-test-key",
    model: "command-r7b-12-2024",
    systemPrompt: "Return JSON only.",
    prompt: "Write a headline.",
    maxTokens: 700,
    timeoutMs: 6_000,
  }, fetcher);

  assert.equal(requestUrl, "https://api.cohere.com/v2/chat");
  assert.equal(new Headers(requestInit?.headers).get("Authorization"), "Bearer cohere-test-key");
  assert.equal(new Headers(requestInit?.headers).get("Content-Type"), "application/json");
  const body = JSON.parse(String(requestInit?.body)) as {
    model: string;
    messages: Array<{ role: string; content: string }>;
    response_format: { type: string };
    max_tokens: number;
  };
  assert.equal(body.model, "command-r7b-12-2024");
  assert.deepEqual(body.messages, [
    { role: "system", content: "Return JSON only." },
    { role: "user", content: "Write a headline." },
  ]);
  assert.deepEqual(body.response_format, { type: "json_object" });
  assert.equal(body.max_tokens, 700);
  assert.equal(result, expectedJson);
});

test("Cohere falls back to prompt-only JSON if a chat endpoint rejects response_format", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const expectedJson = JSON.stringify({ fallback: true });
  const responses = [
    new Response(JSON.stringify({ message: "response_format is not supported" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    }),
    new Response(JSON.stringify({ message: { content: [{ type: "text", text: expectedJson }] } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  ];
  const fetcher: typeof fetch = async (_input, init) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return responses.shift()!;
  };

  const result = await callCohereRawJson({
    apiKey: "cohere-test-key",
    model: "command-a-03-2025",
    systemPrompt: "Return JSON only.",
    prompt: "Write a headline.",
    maxTokens: 900,
    timeoutMs: 6_000,
  }, fetcher);

  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[0]?.response_format, { type: "json_object" });
  assert.equal("response_format" in bodies[1]!, false);
  assert.equal(result, expectedJson);
});

test("Cohere 503 remains a provider error so the AI router can continue to Gemini", async () => {
  const fetcher: typeof fetch = async () => new Response(JSON.stringify({ message: "Service is busy" }), {
    status: 503,
    statusText: "Service Unavailable",
    headers: { "Content-Type": "application/json" },
  });

  await assert.rejects(
    callCohereRawJson({
      apiKey: "cohere-test-key",
      model: "command-r7b-12-2024",
      systemPrompt: "Return JSON only.",
      prompt: "Write a headline.",
      maxTokens: 700,
      timeoutMs: 6_000,
    }, fetcher),
    /Cohere HTTP 503 model=command-r7b-12-2024: Service is busy/,
  );
});

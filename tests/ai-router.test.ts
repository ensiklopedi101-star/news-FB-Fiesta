import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../src/lib/ai.ts", import.meta.url), "utf8");
const file = ts.createSourceFile("ai.ts", source, ts.ScriptTarget.Latest, true);
const router = file.statements.find(
  (statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === "runStructuredAiTask",
);

function findIf(condition: string): ts.IfStatement {
  const statement = router?.body?.statements.find(
    (candidate): candidate is ts.IfStatement =>
      ts.isIfStatement(candidate) && candidate.expression.getText(file) === condition,
  );
  assert.ok(statement, `Expected provider branch for ${condition}`);
  return statement;
}

test("AI router keeps Cohere immediately after Groq and ahead of both Gemini keys and OpenRouter", () => {
  assert.ok(router?.body, "runStructuredAiTask must be present");
  const groq = findIf("groqKey");
  const cohere = findIf("cohereKey");
  const gemini = router.body.statements.find(
    (statement): statement is ts.ForOfStatement =>
      ts.isForOfStatement(statement) && statement.expression.getText(file) === "geminiProviders.entries()",
  );
  const openRouter = findIf("openRouterKey");

  assert.ok(gemini, "Expected ordered Gemini main/backup loop");
  assert.ok(groq.pos < cohere.pos && cohere.pos < gemini.pos && gemini.pos < openRouter.pos);
  assert.match(cohere.thenStatement.getText(file), /selectCohereModel/);
  assert.match(cohere.thenStatement.getText(file), /callCohereRawJson/);
});

test("Cohere key, optional model, readiness detection, and downstream time reservation are wired", () => {
  assert.match(source, /process\.env\.COHERE_API_KEY\?\.trim\(\)/);
  assert.match(source, /process\.env\.COHERE_MODEL\?\.trim\(\)/);
  assert.match(source, /\[groqKey, cohereKey, primaryKey, fallbackKey, openRouterKey\]/);
  assert.match(source, /cohereProviderCount \+ geminiProviders\.length \+ openRouterProviderCount/);
});

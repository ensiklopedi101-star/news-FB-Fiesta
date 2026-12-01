# POPBEEZ Original Editorial CMS — Audit & Incremental Change Map

- **Audit date:** 2026-11-16
- **Status:** Audit complete; pure evidence/quality core remains unconnected to editorial approval/publishing. A separate six-slot Hiburan schedule and single-story caption flow are now implemented; the new flow temporarily reuses existing RSS image selection by explicit user direction, without implying image rights.
- **Branch:** `arena/3b942210-news-fb-fiesta` (base `672d1879a4eb393f39be1edaa7bc630f93630863`).

This is an additive audit document. It does not replace `docs/hivecomp-api.md`, change application behavior, apply a database migration, or deploy anything. The checkout already contained substantial user work before this audit; preserve it. Do not reset, clean, or overwrite those changes.

## Executive summary

The repository already has a capable Next.js/TypeScript editorial and publishing system: RSS harvesting, AI-assisted curation and copy, an originality heuristic, a four-image PopBeez Roundup, several human-preview workflows, scheduled publishing, Facebook Insights, short-link counts, and a dashboard. Those parts should be extended, not replaced.

The principal gap is not a lack of content generation; it is the lack of one **evidence-and-rights-aware approval path** that applies consistently to the ordinary RSS Roundup and to new original formats. Source links and credits are present in some manual flows, but the application does not yet persist or enforce shared claim-to-source verification or reusable asset-license records, and normal entertainment Roundup publishing can proceed through cron without a human approval step. The current originality score is useful as a heuristic, not as a fact-check or a prediction of monetization eligibility.

The first implementation slice now adds a versioned evidence/asset data model and pure weighted triage evaluator. No current route, dashboard, or publish path consumes them yet; they do not change Roundup selection, images, captions, or publishing.

The existing Roundup is a fixed **four-photo carousel**. Keep that format and its selection/rendering path separate from the proposed six-slide Drama Ranking and Actor Trivia formats. The user confirmed no Soompi photo license exists and chose to leave the existing Roundup image behavior untouched temporarily; this is not rights clearance. Do not add a Soompi-image exception or allow unlicensed photos through new rights-aware workflows; see [Soompi rights status and Roundup handling](#soompi-rights-status-and-roundup-handling).

## Subsequent schedule update

The publisher now has six WITA slots: **08:30, 10:00, 12:00, 15:30, 18:00, and 20:30**. The original four slots remain four-story/four-photo Roundups. At **10:00 and 18:00**, PopBeez Hiburan selects one queued article with one eligible photo and publishes one single-image post. Its caption follows the natural, unlabeled sequence hook → context → key information → editorial insight → relevant CTA → at most three hashtags. If no eligible single-image article is available, the slot is skipped rather than borrowing from Berita or sending a carousel.

The user explicitly chose to reuse the existing RSS image-selection behavior for these two slots temporarily. This is not a license, not a Soompi-specific allowlist, and not a claim that source photos are cleared. The two new posts therefore retain the same unresolved source-image rights status described above. The default daily cap is now six posts, with one post per hour and a 90-minute minimum gap so the six slots can run. Existing Vercel environment overrides for `PUBLISH_SLOTS_WITA`, `PUBLISH_MAX_PER_DAY`, or `PUBLISH_MIN_GAP_MINUTES` still take precedence and must be updated if they contain the old four-slot/4-post/210-minute values.

This scheduler/caption change does not wire the separate evidence bundle or weighted quality evaluator into database persistence, dashboard review, or publish gates.

## Current architecture and working features

- **Runtime/data:** Next.js 15 App Router, TypeScript/React, Drizzle ORM, Neon PostgreSQL, Vercel Blob, and Sharp-based image composition.
- **Ingestion:** RSS feeds are harvested in `src/lib/feeds.ts`; article pages can add a bounded text excerpt and image candidates. URL validation/SSRF controls in the image path make a URL safer to fetch; they do **not** grant permission to republish its image.
- **AI/editorial:** `src/lib/ai.ts`, `src/lib/ai-draft.ts`, and `src/lib/content-manager-core.ts` provide provider routing, JSON validation, Roundup selection, a deterministic fallback, voice/theme/brief recommendations, and duplicate heuristics. The Content Manager makes an editorial selection from feed candidates; it is not independent research or claim-by-claim verification.
- **Roundup:** `src/lib/roundup.ts` enforces exactly four ordered image-eligible stories. `roundupSlideUrls()` and `/api/og/[id]` keep each card, title, image, and story order aligned. `selectedRoundupImage()` prefers a manual image, then the main RSS/article image, then the first gallery image. The Soompi feed presets remain an existing input to this path. `composeRoundupCaption()` is the current updated caption contract: headline, optional editorial lead, four numbered bold headline/summary pairs, a Beezers question, and hashtags; `ai-draft.ts` uses it and tests protect it. Keep source photos and this caption format separate from the six-slide templates. The Roundup is not a six-item ranking or a single-image post.
- **Human-reviewed formats:** manual Top Five review renders six images (cover plus five ranked entries) and has a preview-then-publish flow. It supports Film, Drama, and Music. Existing Artist/Bio modules are separate: the artist-content form uses four sourced/credited slides and a `rightsConfirmed` boolean; Artist Bio has its own fact/source flow. The Quiz is a separate five-poster-plus-brand grid, not an Actor Trivia carousel.
- **Original visuals:** existing SVG/Sharp composition and a Gemini-assisted silhouette helper in `src/lib/quiz-silhouette.ts` are potential building blocks. The helper currently has no caller in `src`; the Quiz renderer uses poster crops. There is no general-purpose original-art workflow with asset provenance, rights metadata, or a publishing gate.
- **Publishing/scheduling:** the cron-driven publisher runs six WITA slots: four existing Roundups at 08:30, 12:00, 15:30, and 20:30, plus one-image Hiburan singles at 10:00 and 18:00. Defaults are six automated posts/day, one per hour, and a 90-minute minimum gap. These schedule controls are not a per-draft calendar in which an editor approves and schedules a particular piece.
- **Analytics:** Facebook Insights tracks only metrics returned by Meta and stores which metrics were actually available; the summary explicitly has no earnings data. Short-link counters are also present. Do not convert missing metrics into measured zeroes, views into revenue, or engagement into an official monetization decision.
- **Operational safeguards:** manual-review, Artist Bio, artist-content, and Quiz include some preview/revision/approval or one-use state transitions. Those safeguards are not universal across the ordinary Roundup. Several existing flows correctly avoid blind retries when a publishing outcome is unknown.
- **Existing rights language:** the README already warns that citing a source does not itself satisfy copyright or platform policy. This is consistent with adding a real permission record rather than treating a credit line or a `rightsConfirmed` checkbox as proof of license.

## Findings and risks to address

| Area | What exists | Gap / implication |
| --- | --- | --- |
| Research and sourcing | RSS/article URLs and excerpts; some manual review/Bio payloads store source URLs alongside facts; a new versioned evidence-bundle schema now models claims and sources | No active shared claim-to-source verification workflow: the schema is not yet persisted by routes or reviewed in the dashboard. Existing source URLs are useful provenance but do not show that a source substantiates a claim. |
| Fact vs. opinion | Editorial takes and opinion-oriented prompts; some source-backed manual copy | No shared typed representation that labels each statement as fact, opinion, or interpretation and applies the right evidence rule to it. |
| Originality | `src/lib/originality.ts` computes a 0–100 score from word-shingle overlap, longest matching run, and lexical signals for opinion/analysis/question/context. The default blocking threshold is 45; the `safe` band starts at 65. | Helpful deterministic warning signal, but it cannot establish factual accuracy, semantic paraphrase, source legitimacy, copyright status, or Meta monetization eligibility. Never present the score as an official platform decision. |
| Weighted quality | `src/lib/editorial-quality.ts` now provides a pure 30/20/25/15/10 weighted assessment and critical blockers. | It is not wired into a route, dashboard, draft store, or publish path. Weights are a dry-run proposal and need editorial calibration; the evaluator itself never approves or publishes. |
| Photo/asset rights | Safe URL fetching, Blob persistence, source URLs and credits in some manual flows, a per-form `rightsConfirmed` boolean in artist-content, and a new rights-record shape in the evidence bundle | No persisted centralized license/permission registry or publish-time check. The new shape is not consumed by current flows. RSS/article images can enter rendering without proof, allowed-use scope, expiry/revocation status, or reviewer. Safe URL and attribution do not establish rights. |
| Original editorial templates | Six-image Top Five review preview; four-slide artist-content; separate Quiz grid | A Drama Top Five is available through the generic review flow, but there is no dedicated Actor Trivia six-slide format. Do not repurpose or merge the existing four-image Roundup, four-slide Artist modules, or Quiz grid. |
| Human approval | Explicit preview/approval in several manual tools | General Roundup cron is not universally gated by an editor's approval of the exact content/assets that will be published. Approval should be revision-bound and cover both copy and rendered media. |
| Per-item schedule | Fixed WITA slots, daily/hourly/gap caps | No durable `scheduledAt` workflow for an approved editorial draft. Keep the existing Roundup schedule independent while adding scheduling for new approved pieces. |
| Analytics | Read-only Facebook Insights, metric-availability samples, and short-link totals | No A/B-test module was found in the inspected code. In `getContentManagerPerformance()`, the seven-day article set is selected by `updatedAt`, and short-link rows are selected by link `createdAt` before their cumulative click counts are summed. These values should not be described as clicks or publications that necessarily occurred in the last seven days. |
| Schema rollout | Drizzle schema and numbered SQL files; `editorial_drafts.payload` is JSONB | There are two `0004` migrations (`0004_fresh_queue.sql` and `0004_hivecomp_posts_index.sql`) and two `0019` migrations (`0019_popbeez_segments_bio_drafts.sql` and `0019_quiz_preview.sql`). README instructions refer to individual migrations without resolving those collisions. Some modules also issue `CREATE TABLE IF NOT EXISTS`/`ALTER TABLE` at runtime (for example Content Manager, Insights, and automation logs). Reconcile the migration sequence and runtime DDL before any DB change. No live schema was inspected. |
| Dependency advisories | `npm audit` against the current lockfile | 15 reported vulnerabilities: 10 moderate, 4 high, 1 critical. Reported packages include transitive `cross-spawn` (critical advisory for versions 7.0.0–7.0.6), `@vercel/blob`, and `zod`. The suggested Blob fix is a breaking downgrade; do not run `npm audit fix --force` blindly. Review exact dependency paths and compatible patches separately. |

## First implementation slice (core only; not active in publishing)

- `src/lib/editorial-evidence.ts` defines a version-1 Zod bundle for claims, source metadata, human verification, asset-rights basis/status, permitted uses, proof reference, review time, and expiry. Incomplete/legacy records default to unverified claims and unknown rights. Cross-references and duplicate IDs are checked.
- `src/lib/editorial-quality.ts` implements the dry-run **30 / 20 / 25 / 15 / 10** weighted score (claim support / source quality / originality / asset rights / format-brand) with 85/70 triage thresholds. Unverified or disputed facts, unreviewed sources, missing corroboration when required, low originality/verbatim runs, unapproved/expired/out-of-scope assets, slide-count mismatch, brand mismatch, and unreadable previews produce critical blockers. A passing result is only eligible for human review; it is not approval or publication.
- `src/lib/safe-url.ts` now exposes the same public-HTTPS check under the generic name `isSafePublicHttpsUrl`; `isSafePublicImageUrl` delegates to it, preserving the prior check for existing image callers.
- `tests/editorial-evidence.test.ts` and `tests/editorial-quality.test.ts` add 14 tests. These validate pure model/score behavior only. No existing form, database payload, route, dashboard, Roundup image, caption, or publisher consumes this code yet; the score weights remain a proposal to calibrate with editors.

## Soompi rights status and Roundup handling

The user confirmed that PopBeez does **not** currently have a written license for Soompi photos. They also want the existing Roundup to keep source photos and use the updated caption format, and selected the option to leave the existing image path untouched temporarily. The caption format is already implemented in `composeRoundupCaption()` and covered by tests.

This is an operational preference, **not** proof of permission. For this increment, the existing feed/image path was left unchanged; no new Soompi allowlist, rights exception, or assertion that the photos are licensed was added. Attribution, hotlinking, or copying a photo into Blob does not resolve the rights status.

When rights-aware workflow integration is added, Soompi photos must remain `unknown`/unlicensed unless valid permission evidence is recorded for the exact storage, channel, and derivative uses. They must not pass the new asset-rights gate based only on their source name. New Drama Ranking/Actor Trivia assets should be PopBeez-owned, independently licensed, or original visuals with documented provenance. Any later Roundup change to replace its photos should preserve the four-photo carousel and caption contract and be handled as a separate, explicit product change.

## Proposed phased implementation map

Each phase should be a small, reviewable change with tests and feature flags where appropriate. Do not begin the rights-dependent Roundup change until the decision above is recorded.

### Phase 0 — Preserve baseline and settle migration order

1. Keep the current branch and all pre-existing modified/untracked files intact. This audit observed 34 modified tracked files and 55 untracked files before adding this document.
2. Resolve both migration-number collisions (`0004` and `0019`), document the canonical order and actual deployment baseline, and consolidate request-time DDL into reviewed migrations where practical.
3. Do not run `drizzle-kit push`, deploy, or apply SQL to Neon as part of this audit. Confirm the target schema and backup/restore path first.
4. Keep the existing `docs/hivecomp-api.md`; this audit is a separate document.

### Phase 1 — Structured research and claim verification

1. Wire `src/lib/editorial-evidence.ts` into editorial drafts: claim text, claim type (`fact`, `opinion`, `interpretation`), supporting source IDs/URLs, publisher, publication/access timestamps where known, verification status, and reviewer/notes. The initial Zod model exists; route persistence and dashboard review do not.
2. Let AI suggest candidate claims, source leads, and copy only. Do not treat generated citations, a source URL, or a model confidence score as verification. Preserve source URLs supplied by ingestion/editorial tools and make the human verification result explicit.
3. Store only the minimum excerpt or a hash/short note needed for audit; avoid copying entire publisher articles into new tables. Require traceable support for material factual claims, direct primary/official sources when appropriate, and a second independent source for claims that warrant corroboration.
4. Continue to mark editorial opinion and interpretation as such; do not make them appear to be sourced facts.
5. Start with a versioned JSON payload in the existing editorial draft where feasible, so legacy rows remain readable and this phase can be tested without a schema migration. Add normalized source/claim tables only if querying/reporting requires them, with the migration documented first.

### Phase 2 — Weighted quality score and non-compensatory blockers

Integrate and calibrate `src/lib/editorial-quality.ts` as a transparent **editorial triage aid**, not a publish authorization and not an official monetization predictor. Its draft weights for dry-run use are:

- Claim support and verification: **30 points**
- Source quality and corroboration: **20 points**
- Original editorial value and transformation: **25 points**
- Asset provenance and rights: **15 points**
- Format, readability, accessibility, and brand fit: **10 points**

Test/calibrate weights against editor-reviewed examples before relying on them. A possible initial triage is 85–100 = eligible for human review, 70–84 = revise/research, below 70 = hold; the score never publishes automatically. Irrespective of total score, block publication for critical failures, including:

- An unsupported/contradicted material fact, fabricated number/quote, or source that cannot substantiate its claim.
- Unknown, expired, denied, or out-of-scope rights for a third-party visual; missing required credit/provenance; or treating attribution as permission.
- A stale/mismatched preview, changed revision after approval, missing human approval, or incomplete required slide set.
- A material copied passage/originality failure, unsafe or mismatched image, or an unverified claim about monetization/revenue.

A critical blocker can be cleared by correcting and re-verifying the draft, not by compensating for it with points elsewhere.

### Phase 3 — Asset rights and original visual generation

1. Persist and evolve the asset-rights record already shaped in `src/lib/editorial-evidence.ts`, keyed by a stable asset identifier (prefer a content hash plus stored URL/reference), with rights status, owner/licensor, proof/reference, permitted channels/derivatives/storage, required attribution, territory/term/expiry, reviewer and decision time. Unknown must remain distinct from approved.
2. Re-check the record when the exact preview is approved and immediately before publication. A changed image, expired license, or new channel requires a new decision. Keep source discovery and permission evidence separate.
3. Reuse the existing SVG/Sharp composition and Quiz image helper where suitable, but create a modular, general original-visual path with provenance (provider/model, generation time, prompt/version, output hash, and applicable provider terms). Generated art is not evidence of a real event and must not be represented as a real photograph or official poster.
4. Keep any new rights gate behind an explicit rollout switch until migration order and legacy-row treatment are reviewed. Treat Soompi assets as unknown unless case-specific permission evidence is recorded. Do not silently disable the existing Roundup or grandfather an unlicensed image based only on its source name.

### Phase 4 — Dedicated formats and revision-bound editorial workflow

1. Leave `roundup.ts`, its four story IDs/order, and its carousel rendering behavior as a regression-protected workflow.
2. Keep Drama Ranking separate: six images (cover plus five ranked entries), ratings/facts linked to evidence, and its own preview/approval state. Reuse the current manual Top Five renderer where possible rather than replacing it.
3. Add a genuinely separate six-image Actor Trivia format (cover plus five source-backed trivia cards); do not turn the Quiz grid or existing four-slide Artist Bio into this format.
4. Use a shared, typed workflow boundary with revision-bound states such as `draft → researched → quality_checked → previewed → approved → scheduled → publishing → published` plus failure/unknown outcomes. Preserve the existing atomic claim, one-use draft, expiry, and no-blind-retry safeguards.
5. Add dashboard actions in order: research/evidence review → draft/edit → score and blocker explanation → render preview → approve exact revision → schedule/publish → inspect results. No dashboard shortcut may bypass a critical gate.
6. Add per-draft scheduling only for the new approved formats (explicit timezone, initially WITA). Keep the existing four-slot Roundup cadence and its selection logic unchanged unless separately requested.

### Phase 5 — Honest analytics and experiments

1. Continue to show actual Meta metrics with availability/sample counts; clearly distinguish unavailable from zero and separate Facebook post clicks from tracked short-link clicks.
2. Correct time-window labels: use publication timestamps for published-post windows and dated click events for click windows. If historical click events are unavailable, label cumulative totals precisely rather than claiming a seven-day event count.
3. Add segment/format comparisons only with sample counts and clear caveats. Implement A/B assignment and comparison as a later, separately gated feature; do not declare a winner from tiny or incomplete samples.
4. Do not add estimated earnings, payout eligibility, or monetization status. Show those only if a suitable official, authorized data source is actually integrated and returns the metric.

### Phase 6 — Migration, tests, documentation, and staged release

Before any schema change, publish a migration note listing exact DDL, defaults/backfill behavior, null/legacy handling, indexes, rollout order, backup/restore plan, and rollback. Prefer additive tables/nullable fields and dual-read compatibility. Existing records without rights evidence must not be silently labeled licensed. Do not alter or delete existing Roundup data as part of a backfill.

For production database work, take and verify a Neon backup/branch or `pg_dump` for the correct database, test the migration on a copy first, apply it through one documented migration path, and run pre/post row-count/schema checks. Deploy code with new behavior disabled, verify health and rendering without publishing, then enable it for a small editorial cohort. Rollback should first disable the feature and return to the compatible code path; retain additive schema unless a separately reviewed data-safe rollback is necessary. No such database or deployment operation has been performed in this audit.

## Acceptance criteria for implementation

- Existing Roundup still selects exactly four image-ready stories and preserves the same story/image/caption order; no Ranking/Trivia template can alter its slide count or selection.
- Each approved factual claim has a source and explicit verification state; facts, opinions, and interpretations are visibly distinguished in the editor workflow.
- Missing/expired/out-of-scope image permission blocks new publication regardless of score. Credits are present when required but never treated as a license.
- Weighted score is explainable and tested; critical failures always block. A human approves the exact rendered revision before new Ranking/Trivia content can publish or be scheduled.
- Drama Ranking and Actor Trivia each render exactly six images and have distinct validation, copy, visual, source, preview, and approval tests.
- Original visuals are attributable internally to their generation/provenance and are not presented as documentary photographs.
- WITA scheduling is deterministic, idempotent, and cannot publish an unapproved/stale draft. Existing Roundup slots remain unchanged by default.
- Dashboard and analytics never infer missing values, earnings, or monetization eligibility; metric windows and sample sizes are explicit.
- Unit/route tests use mocks and do not publish to Facebook, Instagram, Buffer, or call a live AI provider. Migration tests run against disposable/staging data.
- Migration documentation, backup/restore procedure, backward-compatibility behavior, and rollback switch exist before production schema rollout.

## Validation performed for this audit

After installing the lockfile dependencies with `npm ci` and adding the pure evidence/quality core:

- `npm test` — **263 passed, 0 failed**.
- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run build` — passed with Next.js 15.5.29.
- `git diff --check` — passed; a separate whitespace check passed for the new untracked source/test/document files.
- `npm audit` — **15 advisories** (10 moderate, 4 high, 1 critical); see the dependency note above. No automated dependency remediation was run.

These are local checks only. No live integration credentials were tested; no Supabase/Neon query, database migration, Vercel action, Facebook/Instagram/Buffer publish, or deployment was run. This increment added the audit document, a generic HTTPS URL-check alias, versioned evidence/rights schemas, a pure weighted quality evaluator, and unit tests. The evaluator is not connected to a route, dashboard, database, or publisher; no application publishing behavior or migration SQL was changed.

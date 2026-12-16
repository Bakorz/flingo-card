# FlingoCard — Sprint 3.1: Organization stabilization

**Status:** Complete; A41–A51 and reopened A32, A35, and A36 verified on branch `fix/sprint-3.1-stabilization` · **Estimate:** Two working days for one developer · **Shipped baseline:** [Sprint 3](#flingocard--sprint-3-decks-folders-and-categories)

**Goal:** A pasted blank name cannot make groups inaccessible, a malformed assignment cannot move a card, and saving organization refreshes both the visible cards and their counts without requiring a page reload.

## Sprint 3.1 baseline

Independent validation on merged `main` at `eeeb735` passed 184 backend unit/API tests, 13 PostgreSQL integration tests, 107 frontend tests, the production build, and six Chromium runs (AI disabled and `fake-ai`, each at desktop, 320 px, and native 200% zoom). Additional probes reproduced the following failures. **Reopen A32, A35, and A36**; the earlier passes describe the original scenarios, not these edge cases. These results are a baseline, not evidence that 3.1 has shipped.

| Defect | Reproduction on Sprint 3 | Impact |
| --- | --- | --- |
| BUG-01 | In Manage groups, create a category containing only a non-breaking space (`U+00A0`). The server persisted it with `201`; the client rejected the receipt and subsequent organization reads. | Reloading did not restore Manage groups or the collection's group controls. |
| BUG-02 | On a filed card, submit only `categoryIds`. The server returned `200` and unfiled it. In separate requests, `deckId: 1.7` and `categoryIds: [1.9]` were accepted as ID `1`. | Invalid requests changed saved relationships instead of failing without a write. |
| BUG-03 | Open Organize for 水. In another client, add 茶 to Lesson 1. Save 水 to Lesson 1 in the first client and filter by that deck. Only organization was refetched. | The view showed 水 alone and “2 cards in Lesson 1 · 1 total” until a full reload. |

## Follow-up after independent validation

Independent validation of the first Sprint 3.1 implementation passed every existing suite and browser matrix, then reproduced two additional failures on the working tree. These remain within Sprint 3.1 stabilization: no migration, cleanup, new feature, background synchronization, or write retry was introduced.

| Defect | Reproduction | Impact |
| --- | --- | --- |
| BUG-04 | After a confirmed save, let the flashcard read finish, delay or fail the organization read, then add and file 茶 in another client before retrying. | The view combined a fresh card list with an older organization snapshot: “2 cards in Lesson 1 · 1 total” showed 水 alone until a full reload. |
| BUG-05 | Seed a Sprint 3 category whose stored comparison key is padded with `U+00A0`, then create or rename another category to `Books`. | The new canonical name returned `201` beside the legacy equivalent instead of `409 NAME_CONFLICT`. |

## Sprint 3.1 backlog

| ID | Priority | Work | Traceability |
| --- | --- | --- | --- |
| FIX-04 | High | Align Unicode group-name validation and provide non-destructive recovery for existing blank names. | US-16 · A32 · A41–A42 |
| FIX-05 | Medium | Enforce complete assignment requests and integer IDs before mutation. | US-17 · A35 · A43–A44 |
| FIX-06 | Medium | Refresh cards and organization together after a confirmed assignment save. | US-18 · A36 · A45–A47 |
| FIX-07 | Medium | Reject incompatible card/organization snapshots after a save or recovery and re-pair the reads without replaying the write. | US-18 · A36 · A46–A47 · A50–A51 |
| FIX-08 | Medium | Reject new or renamed names that canonically match legacy whitespace-padded comparison keys, without rewriting saved rows. | US-16 · A32 · A41 · A49 |
| TEST-01 | Required | Reproduce each failure in a failing regression first; retain positive controls for valid requests, recovery, and focus. | A41–A51 |
| DOC-02 | Required | Distinguish the merged Sprint 3 baseline from new results; update the recovery and request contracts after verification. | A48 |
| REL-02 | Required | Run the offline release suite and record evidence and limitations. | A48 |

**Scope:** Fix existing behavior only. Keep the schema and V1–V3 migrations, vocabulary fields, routes, AI provider, and one-deck model unchanged. No automatic data cleanup, new features, background synchronization, or write retries. If safe recovery needs a migration, stop and review the scope before proceeding; never modify an applied migration or reset a learner volume.

## Sprint 3.1 schedule

### Day 1 — Prevent invalid writes and restore access

- [x] **TEST-01 / FIX-04:** Reproduce BUG-01 through the browser and API. Test the [name normalizer](../backend/src/main/java/com/flingocard/service/OrganizationNameNormalizer.java) and [client validation](../frontend/src/services/api.ts) against the same cases. Cover create, rename, and a pre-existing invalid row. Keep strict write receipts; verify a learner can rename the affected group without losing assignments. Run A41–A42.
- [x] **TEST-01 / FIX-05:** Test raw JSON at the HTTP boundary, not just constructed Java records. Distinguish omitted `deckId` from explicit `null` and prevent fractional coercion before the [assignment transaction](../backend/src/main/java/com/flingocard/service/OrganizationService.java). Compare database state before and after each refusal. Run A43–A44.

### Day 2 — Refresh the right view and verify the release

- [x] **TEST-01 / FIX-06:** Reproduce BUG-03 with two clients and a deterministic delayed-read test. Update the [collection refresh path](../frontend/src/pages/CollectionPage.tsx) so a confirmed save refreshes both sources for the current query. Cover reverse completion order, changed filters, failed reads, and keyboard focus. Run A45–A47.
- [x] **DOC-02 / REL-02:** Repeat A32, A35, and A36 with the new cases, run A48, and reconcile the [product](PRD.md), [interaction](Design.md), [technical](Architecture.md), and [handoff](Agents.md) guidance with the actual result. If a blocker remains, leave that check open and report it rather than dropping the recovery tests.

### Follow-up from independent validation

- [x] **FIX-07 / TEST-01:** Reproduce BUG-04 with delayed and failed organization reads plus a concurrent card addition. Pair card and organization reads with the same `cardSetVersion`, reconcile a mismatch with one bounded read-only refresh, and offer explicit read-only retry if the roster still differs. Verify scoped counts, Study, and focus without a second PUT. Run A50–A51.
- [x] **FIX-08 / TEST-01:** Reproduce BUG-05 in disposable PostgreSQL. Make create and rename compare the normalized candidate against `btrim`-normalized stored comparison keys per group type, excluding only the edited row. Verify conflicts, self-renames, blank repair, and unchanged legacy rows. Run A49.
- [x] **REL-02 / DOC-02:** Rebuild the JAR and frontend, repeat both Chromium matrices, audit links and migrations, and reconcile the [contracts](Architecture.md#sprint-31-stabilization-contract) and [verification](#sprint-31-verification).

## Sprint 3.1 acceptance checks

Use synthetic cards and isolated PostgreSQL 17 only. Restore the fixture between mutating cases. See the [technical decisions](Architecture.md#sprint-31-stabilization-contract) and [recovery behavior](Design.md#sprint-31-recovery-and-refresh).

| ID | Exercise | Pass condition |
| --- | --- | --- |
| A41 | Create and rename folders, decks, and categories with blank, ordinary-space, `U+00A0`, `U+202F`, `U+3000`, `U+FEFF`, and mixed whitespace names. Also test controls, padded valid names, `Unfiled`, NFC equivalents, and 80/81 code points. | Invalid names produce `400 VALIDATION_ERROR` with `fieldErrors.name`, no mutation, and a focused inline error. Equivalent duplicates remain `409`. Valid names retain internal spacing, accents, and spelling. A fresh organization read works. |
| A42 | Seed an already-persisted blank group in a disposable V3 fixture with linked decks/cards. Open Browse and Manage groups, cancel a rename, then explicitly rename and reload. | Other groups stay available. The affected row is identifiable and renamable; simply opening or cancelling writes nothing. The same ID, links, card content, timestamps, and order survive. Unrelated malformed responses are still rejected. |
| A43 | Start with a filed and categorized card. Omit each required property separately; send fractional, string, boolean, zero, negative, duplicate, or null element IDs and a null category list. | Every malformed request returns a structured `400`, never a successful coerced ID. No deck, category link, card field, or timestamp changes. |
| A44 | Send valid integer IDs, explicitly unfile while retaining categories, then clear with `{deckId:null, categoryIds:[]}`. Repeat stale reference, missing CSRF, mid-write failure, and lost confirmation cases. | A valid `200` receipt matches the saved assignment. `404`, `403`, and known rollback leave state intact. Lost confirmation retains choices and offers read-only recovery with no replay. |
| A45 | Repeat BUG-03. Inspect requests and visible IDs after the save, without refreshing the browser. Repeat with `q=shui` in Lesson 1. | One deliberate PUT triggers fresh card and organization reads. Both 水 and 茶 appear once without search; `shui` shows one match, two in the deck, two total. **Study Lesson 1 (2)** includes both. |
| A46 | Delay either read, change scope/query before completion, and save once with the card staying in scope and once with it moving out. | No stale response replaces a newer view or mixes old totals with new assignments. Preserve filters, announce the result, and restore focus to the card's Organize button or the results heading as appropriate. |
| A47 | After a confirmed save, fail the card read and organization read separately. Retry reads; also drop the original PUT response in a separate run. | A confirmed save stays confirmed. A failed refresh is not an empty collection or a failed save. Retry never resends the PUT. Unfiltered actions remain independent of group loading; a scoped view never falls back to all cards. An uncertain write stays distinct. |
| A48 | Run the release gates below and check handoff documentation. | Record actual new results, outstanding risks, and any skips. Keep historical release evidence separate. |
| A49 | Seed disposable V3 folder, deck, and category rows with legacy padded comparison keys, including `U+00A0`, `U+202F`, and `U+FEFF`. Try equivalent creates and renames in each type, then rename an existing row to itself, adjust its internal spaces, and repair a blank legacy row. | Equivalent creates and renames return `409 NAME_CONFLICT` and leave every stored row, link, and timestamp unchanged. Self-renames and blank repair succeed, unrelated names remain usable, and no extra migration or automatic row rewrite occurs. |
| A50 | After a confirmed save in a scoped view, let the card read finish normally while delaying or failing the organization read. Add a card in another client before the second source arrives or retry, then inspect the view and study the group. | The client never shows cards from one roster with counts or Study membership from another. A fresh compatible pair replaces a mismatched one, counts match the visible membership, and a conflicting roster can be retried read-only. |
| A51 | Hold delayed responses indefinitely or change the roster between every paired read; include same-size roster changes and changes from an unfiltered view. | At most one automatic paired refresh follows a mismatch, with no mixed totals, false empty state, or GET/PUT loop. The learner sees a read-only notice and explicit retry; the confirmed write notice remains, focus settles safely, and no retry sends another PUT. |

## Sprint 3.1 release gates

- [x] Record before/after evidence for BUG-01–BUG-05. A41–A51 and the reopened A32, A35, and A36 must pass before closing the defects.
- [x] Run `./mvnw -B -ntp -o verify` under JDK 21 in `backend/` with live provider settings unset, including fresh and upgraded PostgreSQL fixtures and rollback. Run `npm test` and `npm run build` in `frontend/`. Inspect test counts and failures rather than relying on the previous totals.
- [x] Run the integrated browser checks with AI disabled and `fake-ai` at desktop, 320 px, and native 200% zoom. Verify keyboard and pointer recovery, scoped Study, Study all, manual saves, AI batch atomicity and explicit approval, no external provider traffic, and cleanup of disposable resources. Do not repeat live A22.
- [x] Verify links, historical records, and `git diff --check`. Record the tested revision, commands, results, and limitations. No commit or push without separate instruction.

## Sprint 3.1 verification

**Status:** Complete; A41–A51 and reopened A32, A35, and A36 pass on branch `fix/sprint-3.1-stabilization` (branched from `develop` at `0fb3ece`; changes verified cleanly in the working tree with no commit or push made). The Sprint 1, Sprint 2, Sprint 2.1, and Sprint 3 verification sections below remain unchanged as historical evidence.

### Defect reproductions and fixes

- **BUG-01 / FIX-04 (Unicode blank group names & non-destructive recovery):**
  - *Before fix:* Running `./mvnw -B -ntp -o test -Dtest=OrganizationNameNormalizerTest,OrganizationApiTest` failed **9 / 24** tests in `OrganizationNameNormalizerTest` because `rawName.strip()` relied on `Character.isWhitespace(int)`, accepting `U+00A0`, `U+2007`, `U+202F`, `U+FEFF`, mixed whitespace, and `U+00A0`-padded `"UNFILED"`, and miscounting code points on whitespace-padded emoji names. In the frontend before fix, `npm test` failed **8** new tests across [api.test.ts](../frontend/src/services/api.test.ts), [OrganizePage.test.tsx](../frontend/src/OrganizePage.test.tsx), and [BrowseAndStudyScope.test.tsx](../frontend/src/BrowseAndStudyScope.test.tsx): `GET /api/organization` rejected pre-existing Unicode-blank rows (`"Invalid organization response."`), write receipts accepted raw ISO controls (`\u0085`, `\t`), `/organize` and `/flashcards` rendered raw invisible strings instead of distinguishable labels, and `VALIDATION_ERROR` responses left stale error alerts visible.
  - *After fix:* [OrganizationNameNormalizer.java](../backend/src/main/java/com/flingocard/service/OrganizationNameNormalizer.java) rejects ISO `Cc` control characters before trimming and trims the exact shared boundary set (`0xFEFF`, `Zs`, `Zl`, `Zp`) aligned with [organization utilities](../frontend/src/utils/organization.ts). [api.ts](../frontend/src/services/api.ts) keeps strict write receipts (`isValidGroupName`) while allowing non-empty, non-control pre-existing rows on `GET /api/organization` reads (`isReadableGroupName`). [OrganizePage.tsx](../frontend/src/pages/OrganizePage.tsx), [CollectionPage.tsx](../frontend/src/pages/CollectionPage.tsx), and [FlashcardItem.tsx](../frontend/src/components/FlashcardItem.tsx) display `Unnamed folder/deck/category #<id>` wherever a blank name appears, add high-contrast `.group-repair-hint` guidance on `/organize`, initialize blank Rename/Edit inputs to `""`, and clear stale form alerts on field validation errors.
- **BUG-02 / FIX-05 (Assignment boundary deserialization):**
  - *Before fix:* Running `./mvnw -B -ntp -o test -Dtest=OrganizationNameNormalizerTest,OrganizationApiTest` failed **14 / 47** cases in `OrganizationApiTest`: default Jackson record deserialization accepted omitted `deckId` / `categoryIds` as `null`, coerced floats (`1.7`, `1.0`, `1e1`, `1.9`) and numeric strings (`"1"`) to `Long`, and let duplicate JSON keys overwrite prior entries (`200` instead of `400`).
  - *After fix:* [FlashcardOrganizationRequestDeserializer.java](../backend/src/main/java/com/flingocard/dto/FlashcardOrganizationRequestDeserializer.java) on [FlashcardOrganizationRequest.java](../backend/src/main/java/com/flingocard/dto/FlashcardOrganizationRequest.java) scopes strict Jackson 3 parsing exclusively to `PUT /api/flashcards/{id}/organization`: requiring a JSON object with exact presence of both `deckId` and `categoryIds`, rejecting duplicate or extra keys, rejecting non-integer numbers (`VALUE_NUMBER_FLOAT`), strings, booleans, arrays/objects for scalars, and `BIG_INTEGER` overflow before entering [OrganizationService.java](../backend/src/main/java/com/flingocard/service/OrganizationService.java). Both `400 INVALID_REQUEST` and domain `400 VALIDATION_ERROR` preserve intact database rows, links, and card timestamps.
- **BUG-03 / FIX-06 (Paired post-save collection refresh & failure isolation):**
  - *Before fix:* Running `npm test` before the fix failed **3 / 3** new tests in [OrganizeCard.test.tsx](../frontend/src/OrganizeCard.test.tsx): saving an inline assignment refetched only `GET /api/organization` and never re-fetched `GET /api/flashcards`, rendering stale mixed totals (`"2 cards in Lesson 1 · 1 total"`), failing to wait cleanly during delayed reads, and dropping concurrent edits (e.g. `茶`) until a full page reload.
  - *After fix:* [CollectionPage.tsx](../frontend/src/pages/CollectionPage.tsx) coordinates post-save `GET /api/flashcards?q=...` and `GET /api/organization` refreshes under a monotonic `syncEpoch` and request-ID guards, withholding count calculation (`countsReady`) and card rendering until matched snapshots settle, ignoring superseded delayed responses across filter/scope changes, announcing `"Organization updated."` separately from read-only refresh error alerts (`"Organization saved. We couldn't refresh your cards."`, `"Organization saved. We couldn't refresh your groups."`, `"Organization saved. We couldn't refresh your groups for this view."`) with zero PUT replay on retry, and restoring focus to `Organize <term>` or `My flashcards` only after the settled view commits.
- **BUG-04 / FIX-07 (Concurrent roster refresh):**
  - *Before fix:* Independent Chromium probes let the flashcard read finish, delayed or failed the organization read after a confirmed save, and added 茶 in another client before releasing or retrying. The first client showed `"2 cards in Lesson 1 · 1 total"` with only 水 while both cards were saved; a full reload showed both. The delayed and failed-read regressions failed before the follow-up.
  - *After fix:* [FlashcardService.java](../backend/src/main/java/com/flingocard/service/FlashcardService.java) and [OrganizationService.java](../backend/src/main/java/com/flingocard/service/OrganizationService.java) derive `cardSetVersion` from the sorted full card-ID roster; the organization read uses `REPEATABLE_READ` so its assignments and version share one snapshot. [CollectionPage.tsx](../frontend/src/pages/CollectionPage.tsx) and [StudyPage.tsx](../frontend/src/pages/StudyPage.tsx) compare the versions before rendering counts, cards, or a scoped Study session. A mismatch triggers one bounded paired read-only refresh, keeps the confirmed write notice, and then offers explicit read-only retry (`Your collection changed while loading. Refresh to see current groups and counts.`). Post-save card and organization retries re-pair both sources; no retry replays the PUT.
- **BUG-05 / FIX-08 (Legacy padded-name equivalence):**
  - *Before fix:* A seeded category with stored key `\u00A0books\u00A0` and a subsequent valid `Books` create returned `201`, leaving two equivalent categories. The new PostgreSQL regression failed before the fix.
  - *After fix:* [OrganizationNameNormalizer.java](../backend/src/main/java/com/flingocard/service/OrganizationNameNormalizer.java) exports the exact boundary set, and each group repository compares the normalized candidate to `btrim(comparison_key, boundarySet)` while excluding only the edited ID. Creates and renames return `409 NAME_CONFLICT` for equivalent legacy rows, while self-renames and explicit blank repair still work. Stored names, keys, IDs, links, and timestamps are unchanged, and V1–V3 remain untouched.

### Release checks

- **Backend (`cd backend && JAVA_HOME=/home/bakorz/orca/workspaces/flingo-card/.local/jdk21 env -u FLINGOCARD_AI_ENABLED -u DEEPSEEK_API_KEY -u SPRING_PROFILES_ACTIVE ./mvnw -B -ntp -o verify`):** `BUILD SUCCESS` after the follow-up with **239 Surefire tests** (`AiApiTest` 20, `AiGenerationServiceTest` 16, `DeepSeekDraftProviderTest` 36, `DraftResponseParserTest` 63, `FlashcardApiTest` 31, `FlashcardRequestTest` 1, `OrganizationApiTest` 47, `OrganizationNameNormalizerTest` 25) and **19 Failsafe Testcontainers PostgreSQL 17 ITs** (`AiPostgresIT` 1, `BatchFlashcardPostgresIT` 3, `FlashcardPostgresIT` 6, `OrganizationPostgresIT` 8, `OrganizationUpgradePostgresIT` 1) — **0 failures, 0 errors, 0 skips**.
- **Frontend (`cd frontend && npm test && npm run build`):** Passed **132 Vitest tests across 7 files** (`api.test.ts` 49, `GenerateDrafts.test.tsx` 27, `SprintFlows.test.tsx` 20, `App.test.tsx` 10, `BrowseAndStudyScope.test.tsx` 9, `OrganizePage.test.tsx` 7, `OrganizeCard.test.tsx` 10), TypeScript check (`tsc --noEmit`), and Vite production build (`37` modules) — **0 failures, 0 skips**.
- **Integrated Chromium regression matrix (`node .local/sprint3/verify_sprint3.cjs`):** Passed **6 / 6** runs (desktop `1280×900`, `320×720`, and native `200% zoom` CSS width `1280→640`, DPR `1→2`, `visualViewport.scale=1`, across **AI disabled** and **`fake-ai`**) against the rebuilt JAR, `frontend/dist`, and ephemeral PostgreSQL 17 after the follow-up, with zero regressions across `A1–A11` and `A32–A39`.
- **Integrated Chromium stabilization matrix (`node .local/sprint31/verify_sprint31.cjs`):** Passed **6 / 6** runs (desktop `1280×900`, `320×720`, and native `200% zoom` across **AI disabled** and **`fake-ai`**) verifying `A41–A47`, manual & AI batch unfiled saves, Study all & scoped Study, batch rollback atomicity, contrast (`>= 4.5:1` including `.group-repair-hint`), `>= 44 × 44` CSS-pixel action targets, zero horizontal overflow (including 80-code-point emoji category names), zero external traffic, zero page errors, zero prompt/draft/trigger/group strings in backend logs, and clean removal of disposable test containers.
- **Additional follow-up probes:** Disposable PostgreSQL + Chromium checks covered delayed and failed organization reads after a confirmed save with a concurrent card addition, legacy padded-name create and rename conflicts, self-renames, and blank repair. The `OrganizationPostgresIT` suite also verifies kept legacy rows, IDs, links, and timestamps are unchanged; the Vitest suite covers same-size roster changes, the bounded one-shot reconciliation, and scoped Study snapshot compatibility.
- **Migration & documentation audit:** `git diff --stat -- backend/src/main/resources/db/migration/` is empty (`V1`–`V3` untouched; no V4 added); `flingo-card-postgres-1` (`postgres_data`) remained untouched; `git diff --check` exited `0`; local Markdown link, heading anchor, and `#L...` line-range audit across [README.md](../README.md) and `docs/*.md` passed with **0** broken references.

### Acceptance results

| Check | Result |
| --- | --- |
| Reopened A32 / A41 | **Pass.** [OrganizationNameNormalizerTest](../backend/src/test/java/com/flingocard/OrganizationNameNormalizerTest.java), [OrganizationPostgresIT](../backend/src/test/java/com/flingocard/OrganizationPostgresIT.java), [api.test.ts](../frontend/src/services/api.test.ts), [OrganizePage.test.tsx](../frontend/src/OrganizePage.test.tsx), and Chromium verified create & rename rejections (`""`, `"   "`, `U+00A0`, `U+202F`, `U+3000`, `U+FEFF`, mixed whitespace, raw ISO `Cc` controls, padded `Unfiled` decks, 81 code points) returning `400 VALIDATION_ERROR` with focused inline `fieldErrors.name` and zero mutation, `409 NAME_CONFLICT` on NFC equivalents, internal-space/accent/80-code-point preservation, and readable `GET /api/organization`. |
| A42 | **Pass.** Pre-existing V3 `U+00A0` folder/deck/category rows seeded in PostgreSQL 17 kept healthy groups working, rendered distinguishable `Unnamed folder/deck/category #<id>` labels everywhere (Browse Group selector, qualified decks, card tags, inline Organize, scoped Study headings, `/organize` with `.group-repair-hint`), opened Rename/Edit with `""`, rejected blank renames with zero mutation, ignored Cancel/`Escape`, and repaired via explicit `PUT` while preserving exact IDs, deck/card links, vocabulary content, `created_at`/`updated_at`, and newest-first card order. |
| Reopened A35 / A43 | **Pass.** Raw JSON boundary suites in [OrganizationApiTest](../backend/src/test/java/com/flingocard/OrganizationApiTest.java), [OrganizationPostgresIT](../backend/src/test/java/com/flingocard/OrganizationPostgresIT.java), and JAR HTTP probes returned structured `400` (`INVALID_REQUEST` or `VALIDATION_ERROR`) for `{}`, omitted `deckId`, omitted `categoryIds`, fractional (`1.7`, `1.9`, `1.0`, `1e1`), string (`"1"`), boolean (`true`/`false`), zero, negative, duplicate, `null` element, `null` list, scalar list, duplicate/unknown keys, non-object JSON, and 64-bit overflow while leaving DB rows, links, timestamps, and order completely unchanged. |
| Reopened A35 / A44 | **Pass.** Valid integer IDs, explicit unfile retaining categories (`{deckId:null, categoryIds:[id]}`), and full clear (`{deckId:null, categoryIds:[]}`) returned exact `200` receipts; `404` stale references, `403` missing CSRF, and mid-replacement PostgreSQL trigger rollbacks left assignments intact; dropped committed `PUT` responses in Chromium retained selections and offered read-only **Refresh collection** without auto-replay. |
| Reopened A36 / A45 | **Pass.** Two-client Chromium + PostgreSQL check (`水` organized after Client 2 added & filed `茶` in `Lesson 1`) issued one `PUT` followed by fresh `GET /api/flashcards` and `GET /api/organization`, rendering `'2 cards in Lesson 1 · 2 total'` and both cards immediately without page reload and studying both in **Study Lesson 1 (2)**; with `q=shui` displayed `'1 of 2 cards in Lesson 1 · 2 total'`, `水` alone visible, and both cards in **Study Lesson 1 (2)**. |
| A46 | **Pass.** Deterministic Vitest and Chromium route delays confirmed delayed card or organization reads hold loading cleanly without mixed totals or false empty states, mid-flight filter/scope navigation ignores superseded responses, and focus lands on `Organize <term>` when staying in view or `My flashcards` heading (with `"Moved out of <scope>."`) after settled renders. |
| A47 | **Pass.** Separating confirmed `200 PUT` status (`"Organization updated."`) from subsequent `GET /api/flashcards` (`"Organization saved. We couldn't refresh your cards."`), unfiltered `GET /api/organization` (`"Organization saved. We couldn't refresh your groups."`, keeping refreshed cards and `Study all` usable), and scoped `GET /api/organization` (`"Organization saved. We couldn't refresh your groups for this view."`, never falling back to all cards) verified read-only retry sends zero extra `PUT`s while dropped `PUT` responses remain distinct as unconfirmed. |
| A48 | **Pass.** Offline release gates (`./mvnw -B -ntp -o verify`, `npm test && npm run build`, both 6-run Chromium matrices), link/anchor audit, `git diff --check`, and doc reconciliation passed with Sprint 1–3 records preserved intact. |
| A49 | **Pass.** [OrganizationPostgresIT](../backend/src/test/java/com/flingocard/OrganizationPostgresIT.java) passed three parameterized legacy-equivalence cases for folders, decks, and categories (create, rename, self-rename, blank repair, unchanged rows/links/timestamps). An independent built-API probe seeded `U+00A0`-padded legacy rows in all three tables, confirmed `409 NAME_CONFLICT` for equivalent creates, verified stored keys unchanged, and explicitly repaired each row to the canonical name. No migration or automatic cleanup was added. |
| A50 | **Pass.** Independent Chromium plus disposable PostgreSQL probes delayed and failed the organization read after a confirmed save, then added and filed 茶 from the API before release/retry. Each run restored `2 cards in Lesson 1 · 2 total`, both 茶 and 水, **Study Lesson 1 (2)**, **Study all 2**, and scoped Study `1 of 2: 茶`; only one PUT was sent. Vitest covers delayed/failed reads, same-size roster changes, scoped Study pairing, and the unfiltered view. |
| A51 | **Pass.** Vitest holds responses, repeats a mismatched pair, changes the roster while preserving its size, and checks the unfiltered view. It confirms one automatic paired read-only reconciliation per attempt, an explicit **Try again** that re-pairs both reads (four calls to each read across the initial and manual attempts), no stale mixed count or false empty state, a preserved `Organization updated.` notice, and zero additional PUTs. `/study` without scope still does not call `/api/organization`. |

**Remaining limitations:** Live DeepSeek (`A22`) remains a historical Sprint 2 record and was not repeated. Browser verification ran in headless Chromium (desktop, 320 px viewport, and native 200% zoom via local extension) and Vitest/jsdom rather than physical mobile hardware or a spoken screen reader. Per [Architecture](Architecture.md#sprint-31-stabilization-contract), strict deserialization in FIX-05 applies to `PUT /api/flashcards/{id}/organization` (`FlashcardOrganizationRequest`), leaving `DeckRequest.folderId` unchanged. The follow-up adds additive `cardSetVersion` metadata to card-list and organization reads; it does not change writes or the Flyway schema.

---

# FlingoCard — Sprint 3: Decks, folders, and categories

**Status:** Shipped; original A31–A40 results below. [Post-merge validation](#sprint-31-baseline) reopened A32, A35, and A36. · **Capacity:** Five working days for one developer · **Shipped records:** [Sprint 2.1](#flingocard--sprint-21-stabilization) · [Sprint 2](#sprint-2-record) · [Sprint 1](#sprint-1-record)

**Goal:** Organize saved Mandarin cards without copying them, then study exactly one folder, deck, or category offline. Keep **Study all** and the existing manual and AI save flows working as before.

## Sprint 3 backlog

| ID | Priority | Learner outcome | Acceptance |
| --- | --- | --- | --- |
| US-15 | Must | Upgrade without losing cards or changing their order. Existing cards start Unfiled with no categories. | A31 |
| US-16 | Must | Create, rename, and safely delete folders, decks, and categories; move a deck between folders or to the top level. | A32–A33 |
| US-17 | Must | Move a saved card to one deck or Unfiled and assign multiple categories without changing its vocabulary. | A34–A35 |
| US-18 | Must | Browse one group at a time, combine it with search, and return to the same view after refresh or browser navigation. | A36, A38 |
| US-19 | Must | Study an entire selected group, or explicitly study all cards, without saving session progress. | A37–A38 |
| Release | Required | Verify accessibility, offline operation, and earlier release behavior. | A39–A40 |

**Scope:** Folders are one level deep and contain decks, not cards. Decks can sit at the top level; each card belongs to at most one deck. Categories label cards across decks. **Unfiled** is the built-in view of cards without a deck. New manual and AI saves start unfiled with no categories; organize cards individually after saving. Removing a folder moves its decks to the top level; removing a deck unfiles its cards and preserves categories; removing a category removes only its assignments. These operations never delete vocabulary.

**Deferred:** Nested folders, cards shared across decks, bulk edits, drag-and-drop, custom ordering, multiple simultaneous group filters, assignment during manual entry or AI review, AI classification, scoring, study history, and spaced repetition. No sample data, new dependency, or external service is needed.

## Sprint 3 schedule

- [x] **Day 1 — US-15:** Add forward-only Flyway V3 (`TEXT` `comparison_key`, non-blank and reserved `Unfiled` deck checks), organization persistence, and deterministically ordered read model. Exercise both empty install and a dedicated Testcontainers V2 → V3 populated upgrade under the existing migrator/app roles across all six V3 tables. Exit: A31.
- [x] **Day 2 — US-16:** Add code-point and ISO control-character name validation, `400 VALIDATION_ERROR` for reserved `Unfiled`, `409 NAME_CONFLICT` (`fieldErrors.name`) / SQLState `23505`/`23503` mapping, and transactional writes. Build one **Manage groups** page with folder `decks · cards` counts, inline `fieldErrors.name`, explicit deletion consequences, strict write receipts, and unconfirmed-write recovery. Exit: A32–A33.
- [x] **Day 3 — US-17:** Add atomic assignment replacement in deterministic SQL order without changing `created_at` or `updated_at`, plus strict `api.ts` receipt validation (`redirect: 'error'`, exact status/shape). Build an inline **Organize** panel (mutually exclusive with Delete across cards) showing saved names, preserving choices on rejection, and offering read-only refresh on unconfirmed outcomes. Exit: A34–A35.
- [x] **Day 4 — US-18 and US-19:** Add shared membership logic with strict `?scope=` parsing, folder card counts in the Browse selector, URL-backed scope/search, dual refresh on card create/delete, Create/Edit/Delete returning to `/flashcards`, `/study` skipping `GET /api/organization`, scoped Study heading/return path, and distinct empty/error/invalid-scope precedence. Exit: A36–A38.
- [x] **Day 5 — Release:** Run integrated, accessibility, and prior-sprint regression checks. Fix blockers and record actual evidence in the verification section. Exit: A39–A40 and all required story checks.

Write tests alongside each story. Group management and migration are the largest new pieces; use native controls and one management page.

## Sprint 3 demo

Use disposable PostgreSQL with synthetic cards only. Create **HSK 1** with **Lesson 1** and **Lesson 2** inside it. File `水 · shuǐ · water` in Lesson 1 and `茶 · chá · tea` in Lesson 2. Label both **Drinks** and 水 **Nouns**; leave `绿 · lǜ · green` unfiled. Browse Drinks and search `shui`: only 水 matches, but **Study Drinks (2)** rehearses both cards. Study Lesson 1 for 水 alone, HSK 1 for 水 and 茶, or **Study all** for all three. Move 水 to Lesson 2 and reload to see the same card with both labels intact. Remove Lesson 2 and verify its vocabulary remains available under Unfiled.

## Sprint 3 acceptance checks

All Sprint 3 acceptance checks passed on the `feat/sprint-3-organization` branch after the final application edit. Checks used disposable Testcontainers and ephemeral Docker PostgreSQL 17 fixtures; no learner volume was modified.

| ID | Pass condition |
| --- | --- |
| A31 | Fresh install and populated V2 → V3 upgrade work. Preserve card IDs, seven fields, timestamps, language, count, and newest-first order. Existing cards appear in Unfiled without categories. Verify migrator ownership and runtime privileges. |
| A32 | Create and rename each group type; move a deck between folders and the top level. Reject blank, overlength, control-character, duplicate equivalent, and reserved deck names. Preserve Chinese names and distinct accents. |
| A33 | Cancel each deletion with no mutation, then confirm separately. Folder removal keeps its decks, deck removal keeps its cards and categories, category removal removes only its links, and deleting a card cleans up only its own links. |
| A34 | File 水 in Lesson 1 with two categories, move it, remove a category, and unfile it. Reload after each write. Ordinary card edits preserve assignments; organizing does not duplicate or reorder cards or change vocabulary. |
| A35 | Reject a stale reference, duplicate category ID, and missing CSRF token. Inject a database failure midway through replacement and verify full rollback. Drop a committed response and verify honest uncertainty, retained selections, read-only recovery, and no write replay. |
| A36 | Browse all supported scopes. Verify counts, ordering, `shui` matching `shuǐ`, independent clear actions, refresh, and Back/Forward. No duplicated cards. |
| A37 | Study Lesson 1 for 水 only, HSK 1 and Drinks for 水 and 茶 once each, Unfiled for 绿, and Study all for all three despite a group or text filter. Shuffle stays within scope and a new visit sees changes made since the last session. |
| A38 | Cover zero, one, and many cards, invalid or deleted scopes, failed reads, and superseded responses. No false empty state, accidental all-card session, exposed answer before reveal, or `1 of 0`. Unfiltered actions remain usable when organization data fails to load. |
| A39 | Complete management, assignment, search, and study with keyboard and pointer at 320 px, desktop, and 200% zoom. Verify names, focus, announcements, contrast, wrapping, and no horizontal overflow. |
| A40 | Run backend `./mvnw verify`, frontend `npm test` and `npm run build`, and integrated offline checks with AI disabled and `fake-ai`. Verify manual and AI saves start unfiled, batch saves remain atomic, and applicable A1–A21 and A23–A30 behaviors still pass. Do not repeat the live A22 check. |

## Sprint 3 definition of done

- [x] Record evidence for A31–A40, including actual commands, failures, skips, and limitations. Do not count historical results as Sprint 3 evidence.
- [x] Test both clean install and populated V2 → V3 upgrade on disposable Testcontainers PostgreSQL. Update both the [table inventory assertion](../backend/src/test/java/com/flingocard/BatchFlashcardPostgresIT.java#L200-L212) and the [ownership and privilege assertion](../backend/src/test/java/com/flingocard/FlashcardPostgresIT.java#L57-L89) (alongside [OrganizationUpgradePostgresIT](../backend/src/test/java/com/flingocard/OrganizationUpgradePostgresIT.java) and [OrganizationPostgresIT](../backend/src/test/java/com/flingocard/OrganizationPostgresIT.java)) to verify all six V3 tables (`categories`, `decks`, `flashcard_categories`, `flashcards`, `flyway_schema_history`, `folders`), retaining the guard against persisted prompts, drafts, or study history.
- [x] Document `pg_dump` / `pg_restore` backup and restore instructions in the [startup guide](../README.md#backup-and-restore-pg_dump--pg_restore) before applying V3 to real learner data. Never reset the learner's volume or use it as a test fixture.
- [x] Reconcile the [startup guide](../README.md), [PRD](PRD.md), [design](Design.md), [architecture](Architecture.md), [contributor guide](Agents.md), and [index](README.md) with the verified build. Run a local link audit and `git diff --check`. No commit or push without separate instruction.

## Sprint 3 verification

**Status:** Complete; A31–A40 pass on branch `feat/sprint-3-organization`. Historical Sprint 1, Sprint 2, and Sprint 2.1 sections below remain unchanged.

### Release checks

- **Backend (`./mvnw -B -ntp -o verify` under JDK 21, live provider vars unset):** Passed **184 Surefire tests** (`DraftResponseParserTest` 63, `DeepSeekDraftProviderTest` 36, `FlashcardApiTest` 31, `AiApiTest` 20, `AiGenerationServiceTest` 16, `OrganizationApiTest` 9, `OrganizationNameNormalizerTest` 8, `FlashcardRequestTest` 1) and **13 Failsafe Testcontainers ITs** against ephemeral PostgreSQL 17 (`FlashcardPostgresIT` 6, `BatchFlashcardPostgresIT` 3, `OrganizationPostgresIT` 2, `OrganizationUpgradePostgresIT` 1, `AiPostgresIT` 1) with zero failures, errors, or skips.
- **Frontend (`npm test` then `npm run build`):** Passed **107 Vitest tests across 7 files** (`api.test.ts` 36, `GenerateDrafts.test.tsx` 27, `SprintFlows.test.tsx` 20, `App.test.tsx` 10, `BrowseAndStudyScope.test.tsx` 7, `OrganizePage.test.tsx` 4, `OrganizeCard.test.tsx` 3), TypeScript checking (`tsc --noEmit`), and the Vite production build with zero failures or skips.
- **Browser release fixes verified:** Day 5 CSS verification identified and fixed three defects before re-running the full browser matrix and frontend suite: added `#BBCBFF` chevron contrast and Forced Colors `appearance: auto` fallback for native `<select class="form-select">`, styled `<button class="card-edit">` cleanly with `>= 44 × 44` CSS-pixel target minimums (`min-inline-size: 2.75rem`) across `Edit`/`Organize`/`Delete`, and added `overflow-wrap: anywhere` / `max-inline-size: 100%` wrapping so 80-character unbroken group names reflow without horizontal overflow.
- **Integrated Chromium checks (desktop `1280×900`, `320×720`, and native 200% zoom CSS width `1280→640`, DPR `1→2`, `visualViewport.scale=1`):** Executed against the compiled Spring Boot JAR, `frontend/dist`, and an ephemeral PostgreSQL 17 container in both **AI disabled** and **`fake-ai`** modes with zero external HTTP(S)/WebSocket requests, zero page errors, zero prompt/draft/trigger/organization strings in backend logs, verified WCAG text/control/focus contrast (`>= 4.5:1` text, `>= 3:1` borders), and zero horizontal overflow or sub-44 px action targets.
- **Migration & documentation audit:** `git diff --check` exited clean (`0`); `V1__initial_schema.sql`, `V2__add_example_sentence_pinyin.sql`, and Sprint 1/2/2.1 records in `docs/Sprint.md` remain unchanged; all local Markdown links, anchors, and line-range citations audited valid. This evidence was collected on `feat/sprint-3-organization` before merge to `main` at `eeeb735`.

### Acceptance results

| Check | Result |
| --- | --- |
| A31 | **Pass.** Both clean V1 → V3 installs (`FlashcardPostgresIT`, `BatchFlashcardPostgresIT`) and populated V2 → V3 upgrade (`OrganizationUpgradePostgresIT`) preserved exact IDs, seven fields, timestamps, `language_code`, count, and newest-first order, initialized pre-existing cards as Unfiled with no categories, enforced V3 `CHECK` constraints, and verified `flingocard_migrator` ownership and `flingocard_app` DML privileges across all six tables while denying `flyway_schema_history`. |
| A32 | **Pass.** `OrganizationNameNormalizerTest`, `OrganizationApiTest`, `OrganizationPostgresIT`, `OrganizePage.test.tsx`, and Chromium verified creating, renaming, moving decks between folders and `No folder`, Chinese names, distinct accents (`xué`/`xuě`), NFC/case equivalence conflicts (`409 NAME_CONFLICT` + inline `fieldErrors.name`), reserved deck `Unfiled` (`400 VALIDATION_ERROR` + inline `fieldErrors.name`), raw ISO control-char rejection before trimming, and 80- vs 81-code-point limits. |
| A33 | **Pass.** Verified `Escape` and `Cancel` (Cancel focused first, trigger focus restored on close, zero API mutation) and confirmed deletions refocusing section `<h2>` headings: folder delete moved decks to top level (`No cards will be deleted`), deck delete unfiled cards keeping categories, category delete removed only links leaving `created_at`/`updated_at` untouched, and card deletion removed only that card's links. |
| A34 | **Pass.** Verified inline **Organize** panel (`flashcard_id`, sorted `categoryIds`, clear body `{deckId: null, categoryIds: []}`), saved group tags without disturbing card `<dl>` Details, ordinary `PUT /api/flashcards/{id}` edits preserving assignments, and organization writes leaving timestamps, vocabulary, and card order unchanged. |
| A35 | **Pass.** Verified `404` stale references, `400` duplicate/invalid category/deck IDs, `403` missing CSRF, mid-replacement PostgreSQL trigger rollback of both `flashcards.deck_id` and `flashcard_categories` (`OrganizationPostgresIT`), and live Chromium post-commit dropped `PUT /api/flashcards/{id}/organization` response staying unconfirmed with selections preserved and **Refresh collection** reading state without replay. |
| A36 | **Pass.** Verified Browse **Unfiled**, folder (with card counts matching `Study HSK 1 (2)`), qualified deck, and category filters combined with `shui` search, explicit submit (no `<select>` auto-submit), independent **Clear search** / **All cards**, reload & browser Back/Forward restoration, Create/Edit/Delete returning to `/flashcards` with dual refresh, and heading focus when moving a card out of active scope. |
| A37 | **Pass.** Verified scoped `/study?scope=...` (Lesson 1, HSK 1, Drinks, Unfiled), `Study — <group>` heading with Hanzi-only prompt cards, hidden answer prior to reveal, in-scope shuffle, validated `/flashcards...` Back links (rejecting `//...`), and **Study all** (`/study`) making zero `GET /api/organization` calls even when group filters or text search are active. |
| A38 | **Pass.** Verified 0/1/many card collections, invalid/deleted scopes evaluated before empty collection states, empty-group vs search-no-match distinction when both `scope` and `q` are active, superseded-response cancellation, zero `1 of 0`, and unfiltered CRUD/search/**Study all** usability under `500` `/api/organization` failures. |
| A39 | **Pass.** Verified keyboard and pointer completion across `/organize`, Browse filters, inline **Organize**, and scoped Study in desktop (`1280×900`), `320×720`, and native Chromium 200% zoom (`1280→640`, `visualViewport.scale=1`) with passing contrast, visible focus rings, `>= 44 px` action targets, 80-char wrapping (`overflow-wrap: anywhere`), and zero horizontal overflow. |
| A40 | **Pass.** Backend `./mvnw -B -ntp -o verify` (184 unit/API + 13 Postgres ITs), frontend `npm test && npm run build` (107 tests + clean bundle), and offline AI-disabled & `fake-ai` integrated Chromium checks passed; manual & AI batch saves started unfiled, atomic batch rollback preserved cards and assignments, and A1–A21 / A23–A30 remained green without repeating live `A22`. |

**Remaining limitations:** Live DeepSeek (`A22`) remains a historical Sprint 2 record and was not repeated. Browser verification ran in headless Chromium (desktop, 320 px viewport, and native 200% page zoom via local extension) and Vitest/jsdom rather than physical mobile hardware or a spoken screen reader. For the additional cases found on merged `main`, see the [Sprint 3.1 baseline](#sprint-31-baseline).

---

# FlingoCard — Sprint 2.1 stabilization

**Status:** Complete; A23–A30 verified · **Estimate:** 3 development days for one developer · **Previous releases:** [Sprint 2](#sprint-2-record) · [Sprint 1](#sprint-1-record)

**Goal:** Only a deliberate Save action can add cards. If the response is uncertain, the learner can check the collection without losing edits or being told to save again. A stalled AI response should be reported as a timeout, not an outage.

The Sprint 2 review reproduced three defects despite a passing baseline of 163 backend unit/API tests, 10 PostgreSQL integration tests, 65 frontend tests, and a production build. These are baseline results, **not** Sprint 2.1 verification. Each defect was reproduced with a failing regression before its fix; the new-run evidence is recorded under [Sprint 2.1 verification](#sprint-21-verification).

## Stabilization backlog

| ID | Priority | Work | Existing requirement | Acceptance |
| --- | --- | --- | --- | --- |
| FIX-01 | High | Prevent Enter in an editor from saving the selection | US-12, US-13 · A21 | A23, A24 |
| FIX-02 | High | Distinguish confirmed, rejected, and unconfirmed batch saves | US-13, US-14 · A17–A20 | A25, A26, A27 |
| FIX-03 | Medium | Classify a timeout after response headers correctly | US-11, US-14 · A15 | A28 |
| DOC-01 | Required for handoff | Reconcile release status and recovery instructions | Sprint 2 record | A29 |
| REL-01 | Required for handoff | Run offline regressions and inventory untracked application files | Both releases | A30 |

**Scope:** Keep the existing seven fields, 1–5 card limit, atomic transaction, provider, and routes. No migration, redesign, persisted drafts, automatic retries, or new AI features. Use `fake-ai`, loopback HTTP fixtures, and disposable PostgreSQL only. The one approved live A22 call was completed in Sprint 2; do not repeat it.

## Stabilization schedule

### Day 1 — Protect explicit approval

- [x] **FIX-01:** Reproduce Enter in an unchecked draft while another draft is selected. Count outgoing batch POSTs, not just visible changes. Cover both checked and unchecked editors in [GenerateDrafts.test.tsx](../frontend/src/GenerateDrafts.test.tsx).
- [x] Scope the fix to [draft review](../frontend/src/pages/GenerateFlashcardsPage.tsx). Keep normal keyboard activation on Save, multiline editing, Chinese input composition, and manual create/edit intact. Verify A23–A24 in Chromium.

### Day 2 — Make save results trustworthy

- [x] **FIX-02:** Add response-contract cases in [api.test.ts](../frontend/src/services/api.test.ts). In the [API client](../frontend/src/services/api.ts), require `201` and a valid batch receipt: one created card per submitted item, with distinct server IDs. Never infer success from the requested count. Preserve bodyless `204` for DELETE.
- [x] Test the [review screen](../frontend/src/pages/GenerateFlashcardsPage.tsx) against A25–A27. Keep the selection and edits on failure. Replace “Nothing saved yet” with an unconfirmed status when appropriate. Keep **Check collection** available in a new tab; never replay the POST automatically.

### Day 3 — Correct timeouts and verify the release

- [x] **FIX-03:** Extend [DeepSeekDraftProviderTest.java](../backend/src/test/java/com/flingocard/DeepSeekDraftProviderTest.java) with a loopback server that flushes `200` headers and one byte, then stalls past a short test deadline. Correct the [provider adapter](../backend/src/main/java/com/flingocard/service/DeepSeekDraftProvider.java) without reclassifying unrelated network failures. Verify A28.
- [x] **DOC-01:** Update the [PRD](PRD.md), [design](Design.md), [architecture](Architecture.md), [contributor guide](Agents.md), [index](README.md), and [startup guide](../README.md) to match verified behavior. Preserve the original release evidence. Check A29.
- [x] **REL-01:** Run the full offline suites and build, repeat the affected browser flows, and prepare the Git handoff in A30. Record actual results, skips, and remaining risks below.

## Stabilization acceptance checks

Use the [Sprint 2 lunch fixture](#sprint-2-acceptance-checks) with drafts 1 and 3 checked and draft 2 unchecked. Reset between scenarios. Inject malformed responses in the test harness, not in the production API.

| ID | What to try | Pass condition |
| --- | --- | --- |
| A23 | Press Enter in Hanzi, Pinyin, and meaning on drafts 2 and 3. Commit a Chinese IME candidate and press Enter in Notes. | Zero batch requests and no navigation. Composition completes, Notes accepts a newline, and edits and selection remain. |
| A24 | Activate the focused Save button with Enter, Space, and pointer in separate runs. Double-activate while pending, then try with no selection. | Each deliberate save sends exactly one request containing drafts 1 and 3 only. No duplicate while pending; no request with zero selected. |
| A25 | Drop the connection after sending the batch. Separately simulate `204`, unexpected `200`, or `201` with unreadable JSON, missing/empty items, wrong count, missing IDs, or duplicate IDs. | Stay in review. Say the save could not be confirmed; never claim success, “Nothing saved yet,” or “No cards were added.” Keep edits and offer **Check collection** without another write. |
| A26 | Return an indexed `400` for `items[1].pronunciation`, then test `403` and a known rollback on the second insert. | Open and focus draft 3 for the field error. Keep edits and selection. Confirm no partial rows. Refresh CSRF only on the next deliberate attempt. |
| A27 | Return a valid `201` for one card and for two. Fail the collection read after one success, then retry the read. | Announce the confirmed count with correct singular/plural wording. Show the unfiltered collection. Only the read is retried; no duplicate cards. |
| A28 | Delay headers, then separately stall the body after its first byte. Compare a fast response, refused connection, and `429`. | Both timeouts produce `504 AI_TIMEOUT`. Controls remain success, `503 AI_UNAVAILABLE`, and `429 AI_RATE_LIMITED`. No retries or prompt/key leakage. A subsequent valid request can proceed after the timeout. |
| A29 | Check release labels, local links, approval wording, and recovery instructions across the documentation. | Sprint 2 is described as implemented. Sprint 2.1 status reflects evidence. No instruction implies permission to repeat the live smoke test. |
| A30 | Run the release checks below and inspect `git status --short` plus the proposed file list. | Record test/build results and browser evidence. Account for all source, configuration templates, wrappers, and documentation. Exclude secrets, local tooling, dependencies, and build output. |

## Stabilization definition of done

- [x] A23–A30 pass. Record each defect's failing reproduction and passing regression; do not use the previous release's test counts as proof.
- [x] Run `./mvnw verify` in `backend/` with no live key, including PostgreSQL rollback, then `npm test` and `npm run build` in `frontend/`. Confirm existing manual CRUD, search, and Study still work with AI disabled.
- [x] Repeat the review and recovery checks with `fake-ai` at 320 px, desktop width, and 200% zoom. Verify keyboard focus, visible feedback, request counts, and no external provider traffic.
- [x] Check Markdown links and `git diff --check`. Review untracked files separately: the current Git history contains documentation but not the application. Prepare a proposed commit list for the owner. **Committing or pushing requires separate instruction.**

## Sprint 2.1 verification

**Status:** Complete; A23–A30 pass. All evidence in this section was produced for Sprint 2.1 after the fixes. The prior release records below are historical evidence, not Sprint 2.1 results.

### Defect reproductions and fixes

- **FIX-01:** The pre-fix frontend regression observed **six** unintended batch POSTs from pressing Enter in Hanzi, Pinyin, and meaning across a checked and an unchecked draft. The fixed [review region](../frontend/src/pages/GenerateFlashcardsPage.tsx) keeps draft controls outside the Save-only native form. Chromium now sends zero batch requests from editor Enter, preserves edits and selection, completes synthetic Chinese IME composition, accepts a newline in Notes, and saves once only when the focused Save button is activated by Enter, Space, or pointer. Repeat activation while pending sends no second request.
- **FIX-02:** The pre-fix API tests accepted bodyless `204`, unexpected `200`, and malformed `201` receipts; the review also showed “Nothing saved yet” beside the unconfirmed alert. The [API client](../frontend/src/services/api.ts) now requires `201` with exactly one valid created card per submitted item and distinct safe positive server IDs. Known `400` validation/invalid-request, `403` CSRF, `500 INTERNAL_ERROR`, and `503 DATABASE_UNAVAILABLE` refusals stay distinct; lost, unexpected, or malformed responses become unconfirmed. The review keeps edits and selection, displays **Save not confirmed**, offers **Check collection** in a new tab, and never replays the POST. Route-stub cases covered `204`, unexpected `200`, unreadable/missing/empty/wrong-count/missing-ID/duplicate-ID `201`, and a `307` redirect. Real disposable-PostgreSQL checks covered an actual committed response dropped after `201` and an actual second-insert failure that rolled back the whole batch.
- **FIX-03:** Before the fix, the loopback server that flushed `200` headers and one byte then stalled beyond the test deadline produced `503 AI_UNAVAILABLE` instead of `504 AI_TIMEOUT`. The [provider adapter](../backend/src/main/java/com/flingocard/service/DeepSeekDraftProvider.java) now applies one cancellable deadline from request start through the complete response body. Loopback tests cover delayed headers, a one-byte stall, slow trickle, socket close, refused connection, mid-body reset, `429`, the 256 KiB response cap, no retries, no prompt/key leakage, and a later successful generation.

### Acceptance results

| Check | Result |
| --- | --- |
| A23 | **Pass.** Chromium at desktop, 320 px, and native 200% zoom: Enter in Hanzi, Pinyin, and meaning on drafts 2 and 3 sent zero batch POSTs; edits/selection remained; synthetic Chromium IME composition completed; Notes accepted a newline. |
| A24 | **Pass.** Enter, Space, and pointer each saved exactly one batch with drafts 1 and 3 after an edit; double activation while pending sent no duplicate; zero selection exposed disabled Save and sent no request. |
| A25 | **Pass.** A real committed batch with its response aborted stayed in review as unconfirmed with both cards present in PostgreSQL; edits remained and **Check collection** opened the collection in a separate tab. Route-stub `204`, unexpected `200`, unreadable/missing/empty/wrong-count/missing-ID/duplicate-ID `201`, and `307` stayed unconfirmed with no success or “Nothing saved yet” claim and no replay. |
| A26 | **Pass.** Real `400` for `items[1].pronunciation` opened and focused draft 3 Pinyin, retaining edits and selection; a real trigger failure on the second insert returned a known `500` and rolled back the first insert. Browser `403` refreshed CSRF only on the next deliberate Save; no automatic POST. |
| A27 | **Pass.** Confirmed `201` saves for one and two cards announced the correct singular/plural count, showed the unfiltered collection, and cleared the prior search. When the list read failed after a confirmed save, only the GET was retried; no duplicate POST. |
| A28 | **Pass.** Offline provider tests returned `504 AI_TIMEOUT` for delayed headers, a stalled body after its first byte, and a slow trickle. A fast response remained successful, a refused connection and mid-body reset remained `503 AI_UNAVAILABLE`, and `429` remained rate-limited. No retries or prompt/key leakage; the next valid generation succeeded. |
| A29 | **Pass.** Release labels, recovery copy, and approval wording were reconciled across [PRD](PRD.md), [Design](Design.md), [Architecture](Architecture.md), [Agents](Agents.md), [documentation index](README.md), and [startup guide](../README.md). The local link audit found **120** valid links/anchors across seven Markdown documents. The Sprint 1 and Sprint 2 records are unchanged (SHA-256 prefix `6b48b050a046`), and the consumed `A22` approval is not presented as permission to repeat the live test. |
| A30 | **Pass.** Full offline suites/build and browser checks are recorded below. The proposed handoff is **83 paths**: 6 modified tracked documentation files plus 77 untracked files (47 backend, 25 frontend, 3 root, 1 database initialization script, 1 Compose file). This accounts for the Maven wrapper, package lock, configuration templates, and documentation. `.env`, `.local/`, dependencies, build output, coverage, and editor files are ignored; no common credential pattern was found in candidate files. Nothing is staged, committed, or pushed. |

### Release checks

- **Backend:** `./mvnw -B -ntp -o verify` (JDK 21, live provider settings unset) passed **167 Surefire tests** (`DraftResponseParserTest` 63, `DeepSeekDraftProviderTest` 36, `FlashcardApiTest` 31, `AiApiTest` 20, `AiGenerationServiceTest` 16, `FlashcardRequestTest` 1) and **10 Failsafe Testcontainers tests** (`FlashcardPostgresIT` 6, `BatchFlashcardPostgresIT` 3, `AiPostgresIT` 1) against disposable PostgreSQL 17.12 with zero failures, errors, or skips. This includes rollback, CSRF, indexed validation, loopback timeout/control cases, and no-write generation checks.
- **Frontend:** `npm test` passed **90 Vitest tests across 4 files** (`GenerateDrafts.test.tsx` 27, `api.test.ts` 33, `SprintFlows.test.tsx` 20, `App.test.tsx` 10), and `npm run build` passed TypeScript checking and the Vite production build, with zero failures or skips.
- **Manual regression (A1–A11):** Chromium against the final backend JAR and disposable PostgreSQL with AI disabled passed manual CRUD, validation, persistence across an actual Compose container recreation with the named volume retained, search/URL/history, Study reveal/navigation/shuffle, and keyboard-only create/edit/study/delete. Checks covered 320 px, desktop width, and native Chromium 200% zoom, with zero external app HTTP(S) or WebSocket requests and zero page errors.
- **Real `fake-ai` browser integration:** Actual Spring `fake-ai` generation and disposable PostgreSQL were exercised with the built frontend at 320×720, desktop 1280×900, and native Chromium 200% zoom (CSS width 1280→640, DPR 1→2, `visualViewport.scale` 1). Each mode passed real generation/edit/review, Enter-safe Notes, keyboard Save, `201` confirmation and unfiltered reload persistence, a real second-insert rollback keeping the review, an actual committed response dropped after `201` remaining unconfirmed with **Check collection** in an isolated tab, exactly one POST per deliberate attempt, and zero horizontal overflow. Because six synthetic generations run across three modes, only the disposable harness raised the in-memory test quota to 20; no application setting or default changed. No external provider traffic, page errors, automatic replays, or submitted prompt/trigger text in the tested backend log were observed.
- **Synthetic failure matrix:** **78/78** Chromium checks passed for A23–A27 across desktop, 320 px, and native 200% zoom. This route-stubbed matrix independently covered the failure outcomes and accessibility live regions (Chromium AX tree), including synthetic IME composition via CDP. Its simulated rollback is a UI check; durable rollback and committed-response loss were verified separately against PostgreSQL. A Chromium-native zoom assertion confirmed the layout width halved and `visualViewport.scale` stayed `1`.
- **Handoff audit:** `git diff --check` passed for tracked edits; all untracked candidates passed whitespace checks (the upstream Windows Maven wrapper keeps its native CRLF line endings). Candidate files and ignored-path checks were re-run after the documentation reconciliation. The application remains untracked in Git as it was at the start; **no commit or push was made.**

**Remaining limitations:** No live DeepSeek request was made in Sprint 2.1; the single approved `A22` request remains a Sprint 2 record. Provider timeout behavior was verified with loopback HTTP fixtures. Chinese IME verification used Chromium DevTools synthetic composition events rather than a physical desktop IME. Accessibility checks used the Chromium accessibility tree rather than a spoken screen-reader session, and zoom was verified in headless Chromium at native page zoom plus the 320 px viewport rather than on a physical phone.

---

## Sprint 2 record

**Status:** Complete; Days 1–7 verified · **Estimate:** 7 development days · **Team:** One developer · [Sprint 1 record](#sprint-1-record)

**Goal:** Ask for Mandarin vocabulary, review up to five editable drafts, and save only the selected cards. A single save adds the entire selection or none of it. Generating, editing, deselecting, and discarding drafts never change the collection.

[Product stories](PRD.md#sprint-2-stories) · [Review flow](Design.md#sprint-2-draft-review) · [API contract](Architecture.md#sprint-2-contract) · [Contributor guide](Agents.md) · [Acceptance checks](#sprint-2-acceptance-checks)

## Day 1 decisions

**Confirmed for Sprint 2:** Review batches of **1–5** drafts, allow edits and deselection, and save the selected cards in one transaction. Keep manual creation, search, and Study independent of AI.

| Decision | Starting point | Decision record |
| --- | --- | --- |
| Provider and model | Compare a local model with a hosted API for beginner Mandarin, tone marks, structured output, setup, and latency. Choose one, not both. | Locked: Hosted DeepSeek API (`https://api.deepseek.com/chat/completions`), model `deepseek-flash` via Spring `RestClient` (no third-party SDK), `response_format: {"type":"json_object"}`, `thinking: {"type":"disabled"}`. Disabled by default (`FLINGOCARD_AI_ENABLED=false` + `DEEPSEEK_API_KEY`); deterministic fake via Spring profile `fake-ai`. |
| Privacy and consent | Name who processes the prompt, where, and under what retention terms. Approve the exact notice shown before sending. Never attach collection data. | Locked: Inline notice above **Generate drafts** (clicking **Generate drafts** is explicit consent, no extra checkbox). Provider: `"DeepSeek"`. Exact notice: "Your prompt and FlingoCard's generation instructions are sent to DeepSeek (api.deepseek.com, servers in China). Your saved flashcards and search history are never sent. DeepSeek may retain or use API inputs under its Open Platform terms, and each request uses your configured prepaid API balance. Avoid entering personal or sensitive information." |
| Usage and cost | Propose 500 characters per prompt, one generation at a time, five requests per minute, a 30-second deadline and no automatic retries. Set an output budget, spending ceiling and enforcement for the chosen model, or record why billing does not apply. | Locked: 500-char trimmed prompt max (invalid 400s do not consume quota), 1 concurrent generation (overlap fails fast with `429`), 5 requests per rolling 60s in memory (valid provider-bound calls only), 30s deadline (10s connect / 30s read), 0 retries, `max_tokens: 2000`. Hard spending ceiling enforced via DeepSeek's prepaid balance (recommended small top-up, e.g., $5). |
| Incomplete output | Propose accepting fewer **complete** drafts than requested. Reject an empty, malformed, oversized, or partly invalid batch without truncating it. Optional fields may be absent. | Locked: Strict whole-reply validation on `{"drafts":[...]}`. Accept 1–5 complete valid drafts even if fewer than requested (optional fields may be absent/null/blank -> `null`). Reject the entire reply with `502 AI_INVALID_RESPONSE` on invalid JSON, wrong types, extra fields, 0 or >5 drafts, `null` drafts, missing required fields, overlong values, or truncated (`finish_reason=length`) / refusal replies. |

**Live smoke test (`A22`):** The single approved synthetic request to `deepseek-flash` was completed on Day 7. That approval does not extend to new requests. Generation remains disabled by default; automated tests use fakes and local HTTP fixtures.

## Sprint 2 backlog

All five stories are required. The **17 story points** measure relative effort, not hours. Defer prompt history, saved drafts, regeneration of individual cards, duplicate detection, and provider switching. Do not cut review, validation, rollback, or offline operation to meet the estimate.

| Story | Deliverable | Points | Depends on | Acceptance checks |
| --- | --- | ---: | --- | --- |
| US-10 | Make AI optional and explain what will be sent | 2 | Day 1 decisions | A12, A13 |
| US-11 | Generate 1–5 unsaved Mandarin drafts | 5 | US-10 | A13, A14, A15, A20, A22 |
| US-12 | Review, correct, deselect, or discard drafts | 3 | US-11 response contract | A16, A17, A21 |
| US-13 | Save only the selection, all or nothing | 5 | US-12, existing US-01 validation | A17, A18, A19, A20, A21 |
| US-14 | Recover from generation and save failures without automatic retries | 2 | US-11, US-13 | A12, A15, A19, A20, A22 |

## Sprint 2 implementation order

### Day 1 — Decide and prepare fixtures

- [x] Resolve the [decision table](#day-1-decisions) with the owner. Update the PRD, design copy, and API limits together. Record any permission for a live smoke test separately.
- [x] Define a deterministic fake provider activated exclusively via the `fake-ai` Spring profile (`@Profile("fake-ai")`) with single, mixed optional fields, five-card, malformed, slow, and rate-limited responses. Use only synthetic data.

### Day 2 — Optional access and request boundary

- [x] **US-10:** Add disabled-by-default backend configuration (`FLINGOCARD_AI_ENABLED=false`, `DEEPSEEK_API_KEY`) and `GET /api/ai/status` with `Cache-Control: no-store`. Missing or blank configuration must not break startup or require a provider call.
- [x] **US-11:** Define `POST /api/ai/generate` with `Cache-Control: no-store`, prompt validation, Cookie CSRF, and the `fake-ai` provider. Test that invalid requests never reach a provider, consume rate-limit quota, or touch the repository. Run the API portions of A12–A14.

### Day 3 — Generate without saving

- [x] **US-11:** Connect DeepSeek (`https://api.deepseek.com/chat/completions`, `deepseek-flash`) behind the Java interface using Spring `RestClient` (`response_format: {"type":"json_object"}`, `thinking: {"type":"disabled"}`, `max_tokens: 2000`). Apply the 1-concurrent / 5-per-minute limits and 30-second deadline (`10s` connect / `30s` read, `0` retries), accept only the seven card fields, and validate the whole response before returning drafts.
- [x] **US-14:** Map provider failures (`401`/`402`/`403`/`5xx`/unreachable → `503 AI_UNAVAILABLE`, `429` → `429 AI_RATE_LIMITED`, timeout → `504 AI_TIMEOUT`, refusal/truncation/malformed → `502 AI_INVALID_RESPONSE`) to safe `ApiError` responses. Test outbound data, logs, timeouts, bad output, and no retries (A13–A15). No provider secrets in React.

**Days 1–3 verification:** Backend verification (`./mvnw verify` in `backend/`) passed completely offline without a real `DEEPSEEK_API_KEY`: 148 Surefire unit/MockMvc/mock-HTTP tests (`DraftResponseParserTest`: 63, `DeepSeekDraftProviderTest`: 32, `AiApiTest`: 20, `AiGenerationServiceTest`: 16, `FlashcardApiTest`: 16, `FlashcardRequestTest`: 1) and 7 Failsafe Testcontainers (`postgres:17`) integration tests (`FlashcardPostgresIT`: 6, `AiPostgresIT`: 1) passed with zero failures, errors, or skipped tests, covering the API portions of A12–A15 alongside Sprint 1 backend behavior. Browser UI flows (Days 4–6), atomic batch saves (Day 5), and live smoke test `A22` (Day 7) remain pending.

### Day 4 — Prompt and review

- [x] **US-10, US-11:** Add the secondary collection action and `/flashcards/generate` with disclosure, prompt, pending state, and manual fallback. Prevent duplicate requests, ignore late replies after leaving, and run A12–A15 in the browser.
- [x] **US-12:** Reuse the editor fields for every draft. Keep values and selections in memory, announce the count, and support discard without a write. Exercise A16 and the review portion of A21.

### Day 5 — Atomic batch creation

- [x] **US-13:** Add `POST /api/flashcards/batch` for 1–5 selected cards. Reuse `FlashcardRequest`, return indexed field errors, and insert in one service transaction. Do not loop over the single-card HTTP endpoint.
- [x] Verify the API portions of A17–A19 with MockMvc and Testcontainers, including a failure after the first insert. Confirm no new draft table or change to existing rows.

**Days 4–5 verification:** Backend (`./mvnw verify` in `backend/`) and frontend (`npm test && npm run build` in `frontend/`) verification passed completely offline without a real `DEEPSEEK_API_KEY`: 163 Surefire unit/MockMvc/mock-HTTP tests (`DraftResponseParserTest`: 63, `DeepSeekDraftProviderTest`: 32, `FlashcardApiTest`: 31, `AiApiTest`: 20, `AiGenerationServiceTest`: 16, `FlashcardRequestTest`: 1), 10 Failsafe Testcontainers (`postgres:17`) integration tests (`FlashcardPostgresIT`: 6, `BatchFlashcardPostgresIT`: 3 including trigger rollback on insert #2, `AiPostgresIT`: 1), 56 Vitest + React Testing Library tests (`SprintFlows.test.tsx`: 20, `GenerateDrafts.test.tsx`: 18, `App.test.tsx`: 10, `api.test.ts`: 8), and `tsc --noEmit && vite build` all passed with zero failures or skipped checks. These cover the automated frontend/jsdom flows for A12–A16 + review A21 and the backend API portions of A17–A19; Day 6 batch-save UI wiring, live Chromium visual checks (320 px / desktop / 200% zoom), and Day 7 release verification / `A22` remain pending.

### Day 6 — Connect saving and recovery

- [x] **US-13:** Submit the selected snapshot once. Map errors to the correct visible draft, retain edits, and return to the unfiltered collection only after `201` (A17–A18).
- [x] **US-14:** Distinguish rejection, lost confirmation, and a failed collection reload after success. Cover manual retry, stale CSRF metadata, and double activation (A19–A20).

### Day 7 — Release checks and handoff

- [x] Run A12–A22 against the integrated application and repeat [A1–A11](#acceptance-matrix) with generation disabled. Record actual results, limitations, and any deferred work below.
- [x] Document approved setup, limits, data sharing, disablement, and a repeatable demo in the [project README](../README.md). Do not publish secrets, prompts from real learners, or raw provider replies.

**Days 6–7 release verification:** Backend verification (`./mvnw verify` in `backend/`, offline without `DEEPSEEK_API_KEY`) passed 163 Surefire unit/MockMvc/mock-HTTP tests (`DraftResponseParserTest`: 63, `DeepSeekDraftProviderTest`: 32, `FlashcardApiTest`: 31, `AiApiTest`: 20, `AiGenerationServiceTest`: 16, `FlashcardRequestTest`: 1) and 10 Failsafe Testcontainers (`postgres:17`) integration tests (`FlashcardPostgresIT`: 6, `BatchFlashcardPostgresIT`: 3 including PostgreSQL trigger rollback on insert #2, `AiPostgresIT`: 1) with zero failures or skipped checks. Frontend verification (`npm test && npm run build` in `frontend/`) passed 65 Vitest tests across 4 files (`GenerateDrafts.test.tsx`: 22, `SprintFlows.test.tsx`: 20, `api.test.ts`: 13, `App.test.tsx`: 10), `tsc --noEmit`, and `vite build`, with zero provider environment or secret references in `frontend/`. Integrated headless Chromium (CDP) checks against disposable PostgreSQL 17, native Spring Boot, and Vite passed with zero external requests and zero page errors: `A12` and Sprint 1 regression `A1`–`A11` passed with generation disabled (including Chromium accessibility-tree exclusion before reveal, pointer drag-select/click guards, and `A6` Compose container recreation with still-open tab CSRF save); `A13`–`A21` and the Sprint 2 DoD demo passed under `fake-ai` across `320×720`, `640×450` (200% zoom reflow), and `1280×900` viewports with ≥ 44px touch targets, ≥ 4.5:1 button/card contrast, literal `<script>` rendering, IME-safe Enter guards, snapshot field-error mapping, lost-confirmation **Check collection** + list-reload recovery, and clean backend log audits; and pre-approved live smoke test `A22` succeeded once against `deepseek-flash` (3 reviewable drafts returned, zero writes during review, clean discard, zero log leaks, then manual offline flow re-verified with AI disabled). **Deferred beyond Sprint 2:** prompt history, saved drafts, single-card regeneration, duplicate detection, provider switching, and single-JAR frontend bundling.

## Sprint 2 acceptance checks

Use a disposable collection with one saved card, `水 · shuǐ · water`. Reset between checks. The fake returns `菜单 · càidān · menu`, `茶 · chá · tea`, and `米饭 · mǐfàn · cooked rice` for the lunch example. Include an example sentence with Pinyin on at least one draft. **Verified across offline `fake-ai`, disabled-AI Sprint 1 regression, Testcontainers rollback, Chromium UI checks, and pre-approved live smoke test `A22`.**

| ID | What to try | Pass condition |
| --- | --- | --- |
| A12 | Start without AI configuration. Make the status request fail, then visit the generation route directly. | No provider call or unusable collection action. The route offers manual entry. Creating, searching, editing, deleting, and studying still work offline. |
| A13 | Enable the `fake-ai` Spring profile. Open the screen, type, then submit once. Inspect the browser, provider spy and application logs. | The notice displays the approved DeepSeek destination, retention, and prepaid billing copy before submission. Only an explicit request sends the prompt and fixed generation instructions to the provider. No collection context, secret in the browser, or private text in URLs or logs. |
| A14 | Try whitespace, the 500-character prompt limit, and 501 characters. Try `学习`, `ordering lunch`, and “Give me five beginner words for ordering lunch.” | Invalid prompts (including 501 characters) return `400 VALIDATION_ERROR` without a provider call or consuming rate-limit quota. Valid fixtures yield 1–5 editable drafts with tone marks, no saved IDs, and no database change. |
| A15 | Simulate fewer valid drafts, missing Pinyin, extra fields, invalid JSON, truncated output (`finish_reason=length`), zero or six drafts, refusal, `401`/`402` auth or balance error, concurrency/rate limit (`429`), timeout (`504`), and outage (`503`). | Show the actual count for a valid shorter batch. Reject unusable output as a whole (`502 AI_INVALID_RESPONSE`). Map `401`/`402`/`403`/`5xx`/unreachable cleanly to `503 AI_UNAVAILABLE`, rate/concurrency limits to `429 AI_RATE_LIMITED`, and timeout to `504 AI_TIMEOUT`. Keep the prompt and offer a manual next step; no automatic retry, raw error, key/balance leak, or write. |
| A16 | Edit all seven fields, deselect and reselect a draft, then deselect all. Discard, reload, or leave while a response is pending. | Edits survive toggles, the selected count is accurate, and zero selection cannot save. Discarded or late results do not reappear. No draft reaches the collection or Study. |
| A17 | Deselect draft 2. Clear Pinyin in draft 3 and submit drafts 1 and 3. Also send an empty and a six-item batch directly. | `400 VALIDATION_ERROR`; `items[1].pronunciation` points to visible draft 3, not 2. Keep every edit and selection, focus the error, and insert nothing. Invalid batch sizes also write nothing. |
| A18 | Correct draft 3, leave an invalid draft 2 unchecked, and save drafts 1 and 3. Reload, search, and start Study. | One batch POST returns `201`. Only the two edited selections join 水. The unfiltered total is 3, optional blanks are omitted, tone marks survive, and refresh does not resubmit. |
| A19 | Force a database failure on the second insert. Separately, drop the save response, then simulate a failed list reload after a confirmed save. | A failed transaction rolls back every insert. Unknown outcome keeps drafts and advises checking the collection. Confirmed success remains success; only the list read is retried. |
| A20 | Double-activate Generate and Save. Try each POST with invalid CSRF, then retry deliberately. | At most one request per pending action. `403 CSRF_INVALID` causes no provider call or insert. The next manual attempt refreshes CSRF; no POST is automatically replayed. |
| A21 | Use keyboard and pointer at 320 px, desktop and 200% zoom. Compose Chinese, inspect repeated field labels, and review long text and markup-like output. | No accidental submit, focus loss, clipping, or interpreted markup. Each draft and error is identifiable, and selection and save results are announced. |
| A22 | Using the owner's advance approval, once fake-provider checks pass and `DEEPSEEK_API_KEY` is present in `.env`, smoke-test one synthetic prompt against live `deepseek-flash`. Then disconnect it and repeat the manual flow. | Real output is reviewable without saving. Provider failure is contained. Existing cards and offline use are unaffected. A fake-only run does not count as live verification. (Approved in advance; executed once with one synthetic prompt against live `deepseek-flash` during Day 7 verification.) |

## Sprint 2 definition of done

- [x] Day 1 decisions recorded. US-10–US-14 pass A12–A22, including authorized provider verification. A1–A11 still pass without AI.
- [x] `./mvnw verify` in `backend/` and `npm test` plus `npm run build` in `frontend/` pass without a real key or model. Verify rollback against disposable PostgreSQL, not just a mock.
- [x] Demonstrate: request lunch words → correct one → exclude another → save two → reload → study the two new words alongside 水. Show that discarding a second batch adds nothing.
- [x] Record evidence and update startup, privacy, and troubleshooting instructions. **Verification:** Passed (see Days 6–7 release verification above).

---

## Sprint 1 record

**Status:** Complete; Days 1–7 verified · **Timebox:** 5–7 development days · **Team:** One developer

**Goal:** A learner can create a Mandarin flashcard, study it without seeing the answer first, correct it, and remove it. Saved changes survive a restart. No AI service or user account is required.

**Delivery target:** Run React + TypeScript + Vite and the Java 21 Spring Boot REST API natively. Use Spring Data JPA, Flyway, and Testcontainers (`postgres:17`) with local PostgreSQL in Docker Compose (`postgres` only). The timebox is a planning estimate. Check it after the frontend, API, and database first communicate successfully.

[Product requirements](PRD.md) · [Screen design](Design.md) · [Architecture](Architecture.md) · [Contributor guide](Agents.md)

## Backlog

Story points estimate relative effort, not hours. The **12-point core** is the release commitment. Search adds 2 points. Two optional stories bring the total to **16 points**. If time runs short, defer US-09 and US-08 first, then US-07. Do not cut validation, persistence, accessibility, or testing.

| Story | Deliverable | Priority | Points | Depends on | Acceptance checks |
| --- | --- | --- | ---: | --- | --- |
| US-01 | Create and validate a flashcard | Must | 3 | Setup | A1, A2, A6 |
| US-02 | Browse, count, and expand saved cards | Must | 2 | US-01 | A1, A3, A6 |
| US-03 | Edit and clear fields without duplicating a card | Must | 2 | US-02 | A4, A6 |
| US-04 | Confirm or cancel deletion | Must | 1 | US-02 | A5, A6 |
| US-05 | Study a prompt and reveal or hide the answer | Must | 2 | US-02 | A7, A8 |
| US-06 | Navigate with position and boundary states | Must | 2 | US-05 | A7, A8 |
| US-07 | Search by Hanzi, Pinyin, or meaning | Should | 2 | US-02 | A9 |
| US-08 | Shuffle a session without changing stored order | Could | 1 | US-06 | A10 |
| US-09 | Use optional study shortcuts | Could | 1 | US-06 | A11 |

## Implementation order

### Day 1 — Backend, PostgreSQL & persistence setup

- [x] Add `docker-compose.yml` with only the `postgres` service (`postgres:17`), loopback port `127.0.0.1:5432:5432`, a `pg_isready` health check, and the `postgres_data` named volume. Provide `.env.example` and ignore `.env`.
- [x] Add first-run scripts under `database/init/` for the UTF-8 development database `flingocard`, the `flingocard_migrator` schema-owner role, the restricted `flingocard_app` runtime role, and default privileges. Start PostgreSQL with `docker compose up -d --wait postgres` from the project root.
- [x] Scaffold `backend/` with Java 21, the Maven wrapper, Spring Boot Web, Validation, Security (stateless Cookie CSRF), Data JPA, Flyway (`V1__initial_schema.sql`), the PostgreSQL driver, and Testcontainers.
- [x] Implement `/api/health`, `/api/csrf`, standardized `ApiError` mapping (including `AccessDeniedHandler` for `403 CSRF_INVALID` and non-numeric ID → `404 NOT_FOUND`), and the `Flashcard` entity and repository.
- [x] Round-trip `学习`, `xuéxí`, and `lǜ` in a Testcontainers (`postgres:17`) JPA + Flyway integration test (`./mvnw verify`).

### Day 2 — Frontend setup & first complete flow

- [x] Scaffold `frontend/` with React, TypeScript, Vite, `react-router-dom`, Bootstrap 5 CSS-only, Vitest, and React Testing Library. Configure browser routes, `/api` development proxy, and centralized `src/services/api.ts` (Cookie CSRF bootstrap and `ApiError` mapping). Verify `/api/health` reaches the local API through Vite.
- [x] **US-01:** Connect the seven-field React form (`noValidate`, no HTML `maxLength`) to `POST /api/flashcards`. Trim inputs in the `FlashcardRequest` Java record constructor before `@Valid`, persist once, and return `201`. Map `400 VALIDATION_ERROR` `fieldErrors` without losing the draft.
- [x] **US-02:** Implement `GET /api/flashcards`. Display `items`, `total`, and optional details in newest-first order. Distinguish loading, failure, no matches, and an empty collection.

**Days 1–2 verification:** A1–A3 passed in Chromium with disposable PostgreSQL data. Create, reload, keyboard details, and the API outage state were exercised at 320 px; collection layout was also checked at desktop width. Hanzi and Pinyin survived a PostgreSQL and API restart. This initial pass simulated no matches and did not include Compose recreation. The example Pinyin follow-up verified length errors and tone marks after reload at 320 px and desktop width.

### Day 3 — Correct and remove cards

- [x] **US-03:** Load the editor with `GET /api/flashcards/{id}` and save with `PUT /api/flashcards/{id}`. Test clearing optional fields, canceling, missing IDs (`404`), and non-numeric IDs (`404`).
- [x] **US-04:** Implement inline card delete confirmation (one card at a time, focus on Cancel, Escape returns focus to Delete) before `DELETE /api/flashcards/{id}`. Test cancel, successful `204` with no body, failed requests, and deleting the last card.

### Day 4 — Study

- [x] **US-05:** Load the unfiltered list on entering Study. Keep reveal state in React with one semantic `Show answer` / `Hide answer` `<button>` (`aria-expanded`/`aria-controls`), selectable card text, and card-surface pointer clicks active only when no text is selected.
- [x] **US-06:** Implement Previous, Next, position, boundary states, and exit. Test zero, one, and multiple cards. Hide the previous answer after every move.

**Days 3–4 verification:** A4, A5, A7, and A8 passed across Chromium with disposable PostgreSQL, the API suite (20 tests), and the frontend suite (27 tests); the production build passed. Browser checks covered keyboard focus and activation, the accessibility tree before reveal, and reflow at 320 px, desktop width, and with 200% CSS zoom. Full A6 (including Compose recreation) was reserved for the Day 5 release verification below.

### Day 5 — Verify core, then search

- [x] Run A1–A8 and verify keyboard access on narrow and wide screens. For A6, recreate a disposable Compose PostgreSQL container without removing its volume, verify the saved edit and deletion, and save once more from the same browser tab after restarting the native processes.
- [x] **US-07:** Submit search by button or Enter and keep it in `/flashcards?q=...` and `GET /api/flashcards?q=xuexi`. Match Hanzi, Pinyin, or meaning; use NFD case and accent folding only on Java comparison copies (`xuexi` → `xuéxí`, `lu` → `lǜ`; no `v`→`ü`). Preserve literal `%`/`_`, the unfiltered `total`, and original PostgreSQL values. Successful writes clear the active search.

### Days 6–7 — Buffer, optional work, and handoff

- [x] **US-08:** Shuffle a copy of the session and reset to the first hidden answer. Every card appears once, saved order is unchanged, and reopening starts newest-first.
- [x] **US-09:** Add guarded Study shortcuts: Space flips and Left/Right move. Native controls, focused fields, composition and modifier keys are unaffected. Ignore held-key repeats and active text selection.
- [x] Retest the release candidate and record [startup, test, and demo instructions](../README.md).

**Release verification:** A1–A11 passed across Chromium with disposable PostgreSQL, 22 backend tests, and 35 frontend tests. The production build passed. A6 recreated the Compose container while preserving its named volume; the saved tone marks and edits survived, the deleted card stayed absent, and a single edit from the still-open tab succeeded using the existing CSRF cookie and header. Keyboard-only create, edit, study, and delete passed at 320 px, desktop width, and native 200% Chromium zoom. Long Hanzi and Pinyin wrapped without clipping in the rendered pages. The browser checks passed with external requests blocked. The development database was not changed.

**Shipped:** US-01–US-09. No Sprint 1 stories were deferred. Single-JAR frontend bundling and AI drafts are outside this release.

## Acceptance matrix

Use a disposable collection. Start empty. Create `学习 · xuéxí · to study` with `我每天学习中文。`, `Wǒ měitiān xuéxí Zhōngwén.`, and `I study Chinese every day.` Add `水 · shuǐ · water` without optional fields, then `绿 · lǜ · green`. Reset the fixture between checks that change it. These examples are test data only.

| ID | What to try | Pass condition |
| --- | --- | --- |
| A1 | Start empty. Save a valid card and refresh the result page. | The empty state offers New flashcard. After refresh exactly one card exists; its characters and tone marks are intact. |
| A2 | Submit a whitespace-only required field, then paste and submit a 256-character meaning (`noValidate`, no HTML `maxLength`). Simulate a failed save. | Input is not truncated; errors are actionable and the rest of the draft remains. No invalid or partial row is inserted. No false success appears. |
| A3 | Load all three cards. Expand details for 学习 and inspect 水. | Count is 3, 绿 appears first, and the example sentence, example Pinyin, and translation appear in that order and only where populated. |
| A4 | Edit 学习, cancel, then save an edit that clears the example Pinyin but keeps the Hanzi sentence and translation. Try updating an ID that no longer exists and visiting a non-numeric ID (`/flashcards/abc/edit`). | Cancel preserves values. Save changes the same row without changing its position or count. Both missing and non-numeric targets show the not-found message, not a new card. |
| A5 | Request deletion, cancel, then confirm. Remove all remaining cards. | Cancel preserves the card. Confirmation removes only the named card. The final deletion restores the empty state. |
| A6 | With disposable data, save, edit, and delete different cards. Stop the API and reload the collection. Stop Vite, run `docker compose down` without volume removal, then `docker compose up -d --wait postgres`. Restart the native API and Vite, and save another edit from the existing open tab. | During the API outage, React shows a load error, not an empty collection. After container recreation with the same `postgres_data` volume, the saved edit and tone marks remain intact, the deleted card stays absent, and stateless Cookie CSRF continues working (or recovers cleanly on manual retry without auto-replaying writes). |
| A7 | Open Study, reveal, hide, reveal again, then move forward and back. | Only Hanzi is initially available, including to a screen reader. The revealed answer includes example Pinyin where saved. Each move resets to the front and updates position. Flip and navigation make no database writes. |
| A8 | Study with zero, one, and three cards. Try moving beyond both ends. | Zero offers creation. One can flip but cannot move. Three starts at “1 of 3” and stops at “3 of 3”. Exit and reentry start a fresh session. |
| A9 | Search `学`, `xuexi`, `STUDY`, `%`, and a nonexistent word. Refresh a filtered `/flashcards?q=...` page, then clear the search. Open Study from a filtered list. | The first three find 学习. `%` is literal. Refresh preserves the active query. No results offers Clear search, and clearing restores `/flashcards` with all three cards. Study always includes all three. |
| A10 | Shuffle with an answer visible. Visit every position, exit, then reopen. | The first prompt is face down. Each saved ID occurs once. Reopening restores the default order. A random shuffle may legitimately produce the original order. |
| A11 | Use Space and arrows in Study, activate a focused button, then enter Chinese text in the form. | One keystroke causes at most one intended action. Native controls and input composition are unaffected. |

## Definition of done

- [x] All six Must stories pass A1–A8. The three additional stories pass A9–A11. No Sprint 1 stories were deferred.
- [x] Run `./mvnw verify` in `backend/` to execute JUnit, MockMvc, and ephemeral Testcontainers (`postgres:17`) integration tests covering Flyway migrations, Hibernate validation, the JSON `ApiError` contract, input validation, missing/non-numeric IDs, writes, search, and Cookie CSRF rejection (without sharing the development `postgres_data` volume).
- [x] Run `npm test` and `npm run build` in `frontend/` so Vitest and React Testing Library cover form errors, loading and empty states, duplicate-submit prevention, search, and Study, and TypeScript compilation + Vite bundling succeed. Sprint 1 runs natively via Vite dev + Spring Boot (single-JAR frontend bundling is deferred).
- [x] Exercise the real React → Spring Boot → PostgreSQL path with disposable data. Verify that the browser flow works with requests restricted to the loopback Vite origin after setup.
- [x] Apply the approved [Blue Hour Lemon palette](Design.md#blue-hour-lemon) to the collection and new-flashcard editor. Verify contrast and visible focus in the rendered app.
- [x] Reuse the palette for Edit and Study, and verify contrast and visible focus there.
- [x] Verify creation, edit, deletion, and study at 320 px and desktop width, with keyboard-only navigation and 200% zoom. Check long Chinese text and Pinyin tone marks for clipping.
- [x] Confirm learner input displays as plain text, local credentials are ignored, and the documented configuration binds PostgreSQL, Spring Boot, and Vite to loopback.
- [x] Document how a developer can run the application, execute tests, and repeat the demonstration in the [README](../README.md).

**Sprint review demo:** Create 学习 and 水. Show that 水 appears first. Reveal its answer, move to 学习, and show that its answer remains hidden. Correct a note, restart the application, and show the saved correction. Cancel a deletion before deliberately removing the card.

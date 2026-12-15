# FlingoCard — Sprint 1 plan

**Status:** Planned, not started · **Timebox:** 5–7 development days · **Team:** One developer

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

- [ ] Add `docker-compose.yml` with only the `postgres` service (`postgres:17`), loopback port `127.0.0.1:5432:5432`, a `pg_isready` health check, and the `postgres_data` named volume. Provide `.env.example` and ignore `.env`.
- [ ] Add first-run scripts under `database/init/` for the UTF-8 development database `flingocard`, the `flingocard_migrator` schema-owner role, the restricted `flingocard_app` runtime role, and default privileges. Start PostgreSQL with `docker compose up -d --wait postgres` from the project root.
- [ ] Scaffold `backend/` with Java 21, the Maven wrapper, Spring Boot Web, Validation, Security (stateless Cookie CSRF), Data JPA, Flyway (`V1__initial_schema.sql`), the PostgreSQL driver, and Testcontainers.
- [ ] Implement `/api/health`, `/api/csrf`, standardized `ApiError` mapping (including `AccessDeniedHandler` for `403 CSRF_INVALID` and non-numeric ID → `404 NOT_FOUND`), and the `Flashcard` entity and repository.
- [ ] Round-trip `学习`, `xuéxí`, and `lǜ` in a Testcontainers (`postgres:17`) JPA + Flyway integration test (`./mvnw verify`).

### Day 2 — Frontend setup & first complete flow

- [ ] Scaffold `frontend/` with React, TypeScript, Vite, `react-router-dom`, Bootstrap 5 CSS-only, Vitest, and React Testing Library. Configure browser routes, `/api` development proxy, and centralized `src/services/api.ts` (Cookie CSRF bootstrap and `ApiError` mapping). Verify `/api/health` reaches the local API through Vite.
- [ ] **US-01:** Connect the six-field React form (`noValidate`, no HTML `maxLength`) to `POST /api/flashcards`. Trim inputs in the `FlashcardRequest` Java record constructor before `@Valid`, persist once, and return `201`. Map `400 VALIDATION_ERROR` `fieldErrors` without losing the draft.
- [ ] **US-02:** Implement `GET /api/flashcards`. Display `items`, `total`, and optional details in newest-first order. Distinguish loading, failure, no matches, and an empty collection.

### Day 3 — Correct and remove cards

- [ ] **US-03:** Load the editor with `GET /api/flashcards/{id}` and save with `PUT /api/flashcards/{id}`. Test clearing optional fields, canceling, missing IDs (`404`), and non-numeric IDs (`404`).
- [ ] **US-04:** Implement inline card delete confirmation (one card at a time, focus on Cancel, Escape returns focus to Delete) before `DELETE /api/flashcards/{id}`. Test cancel, successful `204` with no body, failed requests, and deleting the last card.

### Day 4 — Study

- [ ] **US-05:** Load the unfiltered list on entering Study. Keep reveal state in React with one semantic `Show answer` / `Hide answer` `<button>` (`aria-expanded`/`aria-controls`), selectable card text, and card-surface pointer clicks active only when no text is selected.
- [ ] **US-06:** Implement Previous, Next, position, boundary states, and exit. Test zero, one, and multiple cards. Hide the previous answer after every move.

### Day 5 — Verify core, then search

- [ ] Run A1–A8, fix core defects, and verify keyboard access on a narrow and wide screen.
- [ ] **US-07:** If capacity allows, sync search to `/flashcards?q=...` and `GET /api/flashcards?q=xuexi`. Test NFD case and accent folding on Java comparison copies (`xuexi` → `xuéxí`, `lu` → `lǜ`; no `v`→`ü`), literal `%`/`_`, the unfiltered `total`, unchanged PostgreSQL values, and clearing search on create, edit, or delete.

### Days 6–7 — Buffer, optional work, and handoff

- [ ] **US-08:** If the core passes, shuffle the session without changing stored order and verify that no card is lost or repeated.
- [ ] **US-09:** If time remains, add guarded shortcuts (ignoring focused buttons, inputs, and text composition so `Space` never flips twice). Test keyboard activation and Chinese text input.
- [ ] Retest the release candidate, document local startup and test instructions, and record completed and deferred stories.

## Acceptance matrix

Use a disposable collection. Start empty. Create `学习 · xuéxí · to study` with `我每天学习中文。` and `I study Chinese every day.` Add `水 · shuǐ · water` without optional fields, then `绿 · lǜ · green`. Reset the fixture between checks that change it. These examples are test data only.

| ID | What to try | Pass condition |
| --- | --- | --- |
| A1 | Start empty. Save a valid card and refresh the result page. | The empty state offers New flashcard. After refresh exactly one card exists; its characters and tone marks are intact. |
| A2 | Submit a whitespace-only required field, then paste and submit a 256-character meaning (`noValidate`, no HTML `maxLength`). Simulate a failed save. | Input is not truncated; errors are actionable and the rest of the draft remains. No invalid or partial row is inserted. No false success appears. |
| A3 | Load all three cards. Expand details for 学习 and inspect 水. | Count is 3, 绿 appears first, and the sentence and translation appear only where populated. |
| A4 | Edit 学习, cancel, then save an edit that clears the example. Try updating an ID that no longer exists and visiting a non-numeric ID (`/flashcards/abc/edit`). | Cancel preserves values. Save changes the same row without changing its position or count. Both missing and non-numeric targets show the not-found message, not a new card. |
| A5 | Request deletion, cancel, then confirm. Remove all remaining cards. | Cancel preserves the card. Confirmation removes only the named card. The final deletion restores the empty state. |
| A6 | With disposable data, save, edit, and delete different cards. Stop the API and reload the collection. Stop Vite, run `docker compose down` without volume removal, then `docker compose up -d --wait postgres`. Restart the native API and Vite, and save another edit from the existing open tab. | During the API outage, React shows a load error, not an empty collection. After container recreation with the same `postgres_data` volume, the saved edit and tone marks remain intact, the deleted card stays absent, and stateless Cookie CSRF continues working (or recovers cleanly on manual retry without auto-replaying writes). |
| A7 | Open Study, reveal, hide, reveal again, then move forward and back. | Only Hanzi is initially available, including to a screen reader. Each move resets to the front and updates position. Flip and navigation make no database writes. |
| A8 | Study with zero, one, and three cards. Try moving beyond both ends. | Zero offers creation. One can flip but cannot move. Three starts at “1 of 3” and stops at “3 of 3”. Exit and reentry start a fresh session. |
| A9 | Search `学`, `xuexi`, `STUDY`, `%`, and a nonexistent word. Refresh a filtered `/flashcards?q=...` page, then clear the search. Open Study from a filtered list. | The first three find 学习. `%` is literal. Refresh preserves the active query. No results offers Clear search, and clearing restores `/flashcards` with all three cards. Study always includes all three. |
| A10 | Shuffle with an answer visible. Visit every position, exit, then reopen. | The first prompt is face down. Each saved ID occurs once. Reopening restores the default order. A random shuffle may legitimately produce the original order. |
| A11 | Use Space and arrows in Study, activate a focused button, then enter Chinese text in the form. | One keystroke causes at most one intended action. Native controls and input composition are unaffected. |

## Definition of done

- [ ] All six Must stories pass A1–A8. Each additional story shipped passes its own check. Record any deferred stories explicitly.
- [ ] Run `./mvnw verify` in `backend/` to execute JUnit, MockMvc, and ephemeral Testcontainers (`postgres:17`) integration tests covering Flyway migrations, Hibernate validation, the JSON `ApiError` contract, input validation, missing/non-numeric IDs, writes, and Cookie CSRF rejection (without sharing the development `postgres_data` volume).
- [ ] Run `npm test` and `npm run build` in `frontend/` so Vitest and React Testing Library cover form errors, loading and empty states, duplicate-submit prevention, and study navigation, and TypeScript compilation + Vite bundling succeed. Sprint 1 runs natively via Vite dev + Spring Boot (single-JAR frontend bundling is deferred).
- [ ] Exercise the real React → Spring Boot → PostgreSQL path with disposable data. Verify the core flow works without internet access after setup.
- [ ] Verify creation, edit, deletion, and study at 320 px and a desktop width, with keyboard-only navigation and 200% zoom. Check long Chinese text and Pinyin tone marks for clipping.
- [ ] Confirm learner input displays as plain text, secrets are not committed, and the local server is not publicly exposed.
- [ ] Another developer can follow the setup instructions to run the application, execute tests, and repeat the demonstration below.

**Sprint review demo:** Create 学习 and 水. Show that 水 appears first. Reveal its answer, move to 学习, and show that its answer remains hidden. Correct a note, restart the application, and show the saved correction. Cancel a deletion before deliberately removing the card.

## Next sprint — not part of this release

**Sprint 2 goal:** Generate editable drafts from a word, a topic, or a free-form prompt. Review each draft, deselect unwanted suggestions, and save only approved cards through the manual validation path. Before building, decide the provider, cost and request limits, privacy rules, and how to handle incomplete output. Generation failure must never prevent manual study or change saved cards.

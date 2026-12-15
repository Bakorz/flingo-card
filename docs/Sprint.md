# FlingoCard — Sprint 1 plan

**Status:** Planned, not started · **Timebox:** 5–7 development days · **Team:** One developer

**Goal:** A learner can create a Mandarin flashcard, study it without seeing the answer first, correct it, and remove it. Saved changes survive a restart. No AI service or user account is required.

**Delivery target:** Run React + Vite and the Java 21 Spring Boot REST API natively. Use Spring Data JPA with local PostgreSQL, the only service in Docker Compose. The timebox is a planning estimate. Check it after the frontend, API, and database first communicate successfully.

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

### Day 1 — Setup

- [ ] Scaffold `frontend/` with React, Vite, npm, and Vitest. Configure browser routes, a shared API client, and the `/api` development proxy.
- [ ] Scaffold `backend/` with Java 21, the Maven wrapper, Spring Boot Web, Validation, Security, Data JPA, the PostgreSQL driver, and tests. Implement the health and CSRF endpoints from [Architecture](Architecture.md).
- [ ] Add `docker-compose.yml` with just the `postgres` service (`postgres:17`), loopback port `127.0.0.1:5432:5432`, a `pg_isready` health check, and the `postgres_data` named volume. Provide `.env.example` and ignore `.env`.
- [ ] Add first-run scripts under `database/init/` for the UTF-8 databases `flingocard` and `flingocard_test` with separate restricted roles. Run `docker compose up -d --wait postgres` from the project root. Apply the first numbered SQL migration to both and enable Hibernate schema validation.
- [ ] Round-trip a Mandarin term and accented Pinyin in a JPA integration test. Verify a browser request to `/api/health` reaches the local API through Vite.

### Day 2 — First complete flow

- [ ] **US-01:** Connect the six-field React form to `POST /api/flashcards`. Validate the request DTO, persist once, and return `201`. Show field errors for `400` without losing the draft.
- [ ] **US-02:** Implement `GET /api/flashcards`. Display `items`, `total`, and optional details in newest-first order. Distinguish loading, failure, no matches, and an empty collection.

### Day 3 — Correct and remove cards

- [ ] **US-03:** Load the editor with `GET /api/flashcards/{id}` and save with `PUT /api/flashcards/{id}`. Test clearing optional fields, canceling, and a missing ID (`404`).
- [ ] **US-04:** Show the selected word before `DELETE /api/flashcards/{id}`. Test cancel, successful `204` with no body, failed requests, and deleting the last card.

### Day 4 — Study

- [ ] **US-05:** Load the unfiltered list on entering Study. Start with Hanzi only. Keep reveal state in React, without an API call to flip.
- [ ] **US-06:** Implement Previous, Next, position, and exit. Test zero, one, and multiple cards. Hide the previous answer after every move.

### Day 5 — Verify core, then search

- [ ] Run A1–A8, fix core defects, and verify keyboard access on a narrow and wide screen.
- [ ] **US-07:** If capacity allows, connect search to `GET /api/flashcards?q=xuexi`. Test case and accent folding on Java comparison copies, literal matching, the unfiltered total, and unchanged PostgreSQL values.

### Days 6–7 — Buffer, optional work, and handoff

- [ ] **US-08:** If the core passes, shuffle the session and verify that no card is lost or repeated.
- [ ] **US-09:** If time remains, add guarded shortcuts. Test keyboard activation and Chinese text input.
- [ ] Retest the release candidate, document local startup and test instructions, and record completed and deferred stories.

## Acceptance matrix

Use a disposable collection. Start empty. Create `学习 · xuéxí · to study` with `我每天学习中文。` and `I study Chinese every day.` Add `水 · shuǐ · water` without optional fields, then `绿 · lǜ · green`. Reset the fixture between checks that change it. These examples are test data only.

| ID | What to try | Pass condition |
| --- | --- | --- |
| A1 | Start empty. Save a valid card and refresh the result page. | The empty state offers New flashcard. After refresh exactly one card exists; its characters and tone marks are intact. |
| A2 | Submit a whitespace-only required field, then a 256-character meaning. Simulate a failed save. | Errors are actionable and the rest of the draft remains. No invalid or partial row is inserted. No false success appears. |
| A3 | Load all three cards. Expand details for 学习 and inspect 水. | Count is 3, 绿 appears first, and the sentence and translation appear only where populated. |
| A4 | Edit 学习, cancel, then save an edit that clears the example. Try updating an ID that no longer exists. | Cancel preserves values. Save changes the same row without changing its position or count. A missing target shows a not-found message, not a new card. |
| A5 | Request deletion, cancel, then confirm. Remove all remaining cards. | Cancel preserves the card. Confirmation removes only the named card. The final deletion restores the empty state. |
| A6 | With disposable data, save, edit, and delete different cards. Stop the API and reload the collection. Stop Vite, run `docker compose down` without volume removal, then `docker compose up -d --wait postgres`. Restart the native API and Vite. | During the API outage, React shows a load error, not an empty collection. After container recreation with the same `postgres_data` volume, the saved edit and tone marks remain intact. The deleted card stays absent. |
| A7 | Open Study, reveal, hide, reveal again, then move forward and back. | Only Hanzi is initially available, including to a screen reader. Each move resets to the front and updates position. Flip and navigation make no database writes. |
| A8 | Study with zero, one, and three cards. Try moving beyond both ends. | Zero offers creation. One can flip but cannot move. Three starts at “1 of 3” and stops at “3 of 3”. Exit and reentry start a fresh session. |
| A9 | Search `学`, `xuexi`, `STUDY`, `%`, and a nonexistent word. Clear the search. Open Study from a filtered list. | The first three find 学习. `%` is literal. No results offers Clear search. Clearing restores all three. Study always includes all three. |
| A10 | Shuffle with an answer visible. Visit every position, exit, then reopen. | The first prompt is face down. Each saved ID occurs once. Reopening restores the default order. A random shuffle may legitimately produce the original order. |
| A11 | Use Space and arrows in Study, activate a focused button, then enter Chinese text in the form. | One keystroke causes at most one intended action. Native controls and input composition are unaffected. |

## Definition of done

- [ ] All six Must stories pass A1–A8. Each additional story shipped passes its own check. Record any deferred stories explicitly.
- [ ] JUnit and MockMvc cover the JSON contract, validation, missing IDs, successful writes, and CSRF rejection. Run `./mvnw verify` in `backend/` and confirm that integration tests use only the isolated local PostgreSQL database `flingocard_test`.
- [ ] Vitest and React Testing Library cover form errors, loading and empty states, duplicate-submit prevention, and study navigation. Run `npm test` and `npm run build` in `frontend/`.
- [ ] Exercise the real React → Spring Boot → PostgreSQL path with disposable data. Verify the core flow works without internet access after setup.
- [ ] Verify creation, edit, deletion, and study at 320 px and a desktop width, with keyboard-only navigation and 200% zoom. Check long Chinese text and Pinyin tone marks for clipping.
- [ ] Confirm learner input displays as plain text, secrets are not committed, and the local server is not publicly exposed.
- [ ] Another developer can follow the setup instructions to run the application, execute tests, and repeat the demonstration below.

**Sprint review demo:** Create 学习 and 水. Show that 水 appears first. Reveal its answer, move to 学习, and show that its answer remains hidden. Correct a note, restart the application, and show the saved correction. Cancel a deletion before deliberately removing the card.

## Next sprint — not part of this release

**Sprint 2 goal:** Generate editable drafts from a word, a topic, or a free-form prompt. Review each draft, deselect unwanted suggestions, and save only approved cards through the manual validation path. Before building, decide the provider, cost and request limits, privacy rules, and how to handle incomplete output. Generation failure must never prevent manual study or change saved cards.

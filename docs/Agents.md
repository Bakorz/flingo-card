# FlingoCard — Guide for coding agents and contributors

Work inside the FlingoCard project. Check the files that actually exist and the [sprint status](Sprint.md) before running build commands. Do not start implementation on a documentation-only request.

## Before changing anything

1. Read the [PRD](PRD.md) for learner outcomes and scope, then the [sprint plan](Sprint.md) for the story ID, priority, and acceptance checks.
2. For screen behavior, follow [Design](Design.md). For persistence, routes, and project structure, follow [Architecture](Architecture.md).
3. Inspect the relevant implementation and uncommitted changes. Keep unrelated files and other projects untouched. Extend an existing implementation rather than generating a replacement over it.
4. Work on the requested story only. If two documents disagree on a learner-visible behavior, surface the conflict before implementing an incompatible change. Update the affected documents together when the owner changes scope.

## Sprint boundaries

- Build for one local learner, one Mandarin collection, and an English interface. Use **FlingoCard** in the UI and `com.flingocard` for Java packages.
- **Sprint 1 shipped:** US-01–US-09, including search, shuffle and shortcuts. Preserve [A1–A11](Sprint.md#acceptance-matrix) without an AI service, credentials, or internet access after setup.
- **Sprint 2 shipped:** [US-10–US-14](Sprint.md#sprint-2-backlog) cover optional generation, review, and atomic creation. Keep the [Day 1 decisions](Sprint.md#day-1-decisions): DeepSeek (`deepseek-flash`) through Spring `RestClient`, disabled by default, with the `fake-ai` profile for offline checks.
- **Sprint 2.1 shipped:** The [stabilization schedule](Sprint.md#stabilization-schedule) and [A23–A30](Sprint.md#stabilization-acceptance-checks) cover explicit save activation, validated batch receipts, and complete-response timeouts. Keep the verified behavior: Enter in a review editor never submits, unexpected or malformed save receipts remain unconfirmed with edits and **Check collection**, and a stalled body returns `504 AI_TIMEOUT`. No new features, redesign, schema change, or provider access were added. Record results under [Sprint 2.1 verification](Sprint.md#sprint-21-verification).
- **Sprint 3 shipped:** [US-15–US-19](Sprint.md#sprint-3-backlog) add Flyway V3 one-level folders, single-deck membership, reusable card categories, `/organize`, inline card organization, and group-scoped Browse and Study while keeping **Study all** independent. Follow [Design](Design.md#sprint-3-organization-and-scoped-study), [Architecture](Architecture.md#sprint-3-organization-contract), and the guardrails below, and record verification evidence under [Sprint 3 verification](Sprint.md#sprint-3-verification).
- **Sprint 3.1 shipped:** [FIX-04–FIX-08](Sprint.md#sprint-31-backlog) close the reopened A32, A35, and A36 probes and the [independent-validation follow-up](Sprint.md#follow-up-after-independent-validation) under [the stabilization contract](Architecture.md#sprint-31-stabilization-contract) and [recovery behavior](Design.md#sprint-31-recovery-and-refresh). Preserve shared explicit `Zs`/`Zl`/`Zp`/`U+FEFF` boundary trimming after raw `Cc` control rejection, legacy-key `btrim` conflict checks without mutating saved rows or V1–V3, read-only `Unnamed <type> #<id>` repair, strict Jackson 3 deserialization scoped to `FlashcardOrganizationRequest`, and paired post-save `listFlashcards` + `getOrganization` refreshes compared by `cardSetVersion` under `syncEpoch` guards. Keep automatic roster reconciliation to one paired read-only refresh, then offer explicit retry without another PUT. Record [A41–A51](Sprint.md#sprint-31-acceptance-checks) evidence under [Sprint 3.1 verification](Sprint.md#sprint-31-verification), keeping the historical Sprint 3 record separate.
- Keep the application local. Do not open a public port, publish private vocabulary, commit credentials, seed the real database with examples, or reset a learner's data to make tests pass. No accounts, scoring, or study-history tables.

## Sprint 3 implementation guardrails

- Keep V1 and V2 unchanged. Test both fresh install and populated V2 → V3 upgrade in disposable PostgreSQL under the existing migrator/app roles across all six V3 tables, and keep `flashcards.created_at`, `flashcards.updated_at`, and vocabulary fields untouched by organization writes. Verify that removing a folder, deck, or category never deletes cards. Update the table inventory and ownership/privilege tests deliberately; keep prompts, drafts, and Study history out of the database. Keep `pg_dump` / `pg_restore` backup and restore instructions in the [startup guide](../README.md#backup-and-restore-pg_dump--pg_restore) current and never reset a learner volume.
- Keep saved vocabulary separate from assignment. Only organize cards after saving; do not change the manual or AI draft forms or batch contract. Keep organization local and never include it in a provider request. Use Cookie CSRF and strict write receipt validation (`redirect: 'error'`, exact status and JSON shape, throwing `UnconfirmedWriteError` on mismatches) on all Sprint 3 writes; never automatically replay an uncertain write.
- Parse `?scope=` strictly and use one shared group-membership rule for Browse and scoped Study. Refresh organization on card create/delete as well as confirmed organization writes, keep Create, Edit, and Delete returning to unfiltered `/flashcards`, and never call `GET /api/organization` on `/study` (Study all) so Study all and unfiltered CRUD/search stay independent of organization. Mock `getOrganization` in frontend test suites that render the collection (`App.test.tsx`, `SprintFlows.test.tsx`, `GenerateDrafts.test.tsx`). Retain previous-sprint protections and preserve [A31–A40](Sprint.md#sprint-3-acceptance-checks). A22 live approval remains consumed.

## Sprint 2 implementation rules

- Follow the [Sprint 2 API](Architecture.md#sprint-2-contract) and [review brief](Design.md#sprint-2-draft-review). Generation is off by default (`FLINGOCARD_AI_ENABLED=false`). Return `Cache-Control: no-store` on both `GET /api/ai/status` and `POST /api/ai/generate`, never throw `UnconfirmedWriteError` for `POST /api/ai/generate` failures, do not expose an unavailable action, never call a model on page load, and never make the collection wait for AI status.
- Only the backend may contact the approved provider. Send the submitted prompt and fixed generation instructions, never saved cards or prior requests. No prompts, drafts, raw replies, or credentials in logs, URLs, browser storage, or committed fixtures. Use synthetic test data only.
- Keep 1–5 drafts in memory. Reuse the seven editor fields and preserve edits on deselection and errors. Never treat provider output as markup or instructions. Generating and reviewing do not write to PostgreSQL.
- Only explicit approval submits `POST /api/flashcards/batch`. Validate every selected item using `FlashcardRequest`, map indexed errors to the submitted selection, and insert everything in one transaction. No client loop of single-card saves. Both new POSTs require CSRF and must never be auto-replayed.
- Keep automated tests independent of paid or live services. Use the `fake-ai` Spring profile (`SPRING_PROFILES_ACTIVE=fake-ai` / `@Profile("fake-ai")`) and disposable PostgreSQL; test failure on a later insert, not just invalid input. Sprint 2 consumed the one-time approval for `A22`; do not repeat it without new explicit owner authorization. Use loopback mock HTTP for provider timeout checks.

## Implementation conventions

- **Frontend (`frontend/`):** Use React, TypeScript, Vite, `react-router-dom`, Bootstrap 5 CSS-only (no Bootstrap JS), and npm. Keep browser routes, the shared create/edit form (`noValidate`, no HTML `maxLength`), inline card delete confirmation, loading and error states, and transient study state in React. In Study, keep one semantic `Show answer` / `Hide answer` `<button>` (`aria-expanded`/`aria-controls`) with selectable card text. Use the central `src/services/api.ts` client for relative `/api` calls proxied to Spring Boot in development. Never put database credentials or provider secrets in frontend code or `VITE_*` variables.
- **Visual design:** Use the approved [Blue Hour Lemon roles](Design.md#blue-hour-lemon) as the reference for future UI work. Reuse the semantic tokens and Bootstrap color mappings in [app.css](../frontend/src/styles/app.css). Preserve existing interactions and verify contrast, keyboard focus, and validation at narrow and desktop widths.
- **Backend (`backend/`):** Use Java 21, Maven, Spring Boot REST controllers, Java `record` request DTOs (trimming surrounding whitespace and blanking optional fields to `null` before `@Valid`), Spring Security with stateless `CookieCsrfTokenRepository`, Flyway migrations (`V1__initial_schema.sql`, `V2__add_example_sentence_pinyin.sql`, `V3__add_organization_groups.sql`), Spring Data JPA with Hibernate (`ddl-auto=validate`, `open-in-view=false`), and Testcontainers (`postgres:17`). Use constructor injection. Return the uniform `ApiError` shape (`{ code, message, fieldErrors }`) across `@RestControllerAdvice` and security `AccessDeniedHandler` failures; return `404 NOT_FOUND` for both missing and non-numeric card IDs. Never bind or return JPA entities directly.
- **Storage:** Run only PostgreSQL (`flingocard`) in Docker Compose. React + Vite and Spring Boot run natively. Use `database/init/` on an empty volume to provision the dev database, `flingocard_migrator`, `flingocard_app`, and default privileges. Flyway runs versioned migrations in `backend/src/main/resources/db/migration/` using `flingocard_migrator`, and Hibernate validates the schema using `flingocard_app`. Integration tests run against ephemeral Testcontainers (`postgres:17`), never against the development `postgres_data` volume.
- Follow the [REST contract](Architecture.md): POST to create, PUT to replace, DELETE to remove. Use stateless Cookie CSRF (`XSRF-TOKEN` cookie + `X-XSRF-TOKEN` header, seeded via `GET /api/csrf`) for each write. Handle `204` without parsing a body. On `403`, clear cached CSRF metadata for the next manual retry; keep drafts on failure and never auto-retry a write.
- Keep the seven editable fields consistent across the React form, Java DTOs, persistence, and tests. The server owns IDs, language, and timestamps. A missing or non-numeric edit target must never become a new card.
- Preserve Unicode end to end. Verify `学习`, `xuéxí`, and `lǜ` after a save and reload. In US-07, sync active search to `/flashcards?q=...`, keep strict NFD accent folding on Java comparison copies only (`Locale.ROOT`), preserve internal spaces, and treat `v`→`ü` substitution as outside Sprint 1; never change saved text to make search easier.
- Render vocabulary as plain text with `lang="zh-Hans"` for Chinese text and `lang="zh-Latn-pinyin"` for Pinyin. Give controls visible names, preserve focus, and check empty, single-card, and multi-card states. Do not expose a hidden answer to assistive technology. Flipping, navigating, and shuffling must not trigger database writes.

## Run and verify

Follow the [project startup guide](../README.md). Install JDK 21, Node.js 22.22+ or 24 LTS, npm, and Docker with Compose. No host PostgreSQL installation is needed.

1. Follow [local database setup](Architecture.md). Prepare the untracked `.env`, start the dev PostgreSQL container with `docker compose up -d --wait postgres` from the project root, and set `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME` (`flingocard_app`), `SPRING_DATASOURCE_PASSWORD`, `SPRING_FLYWAY_USER` (`flingocard_migrator`), and `SPRING_FLYWAY_PASSWORD` separately for the native backend. Manual CRUD, search, and Study require only those five `SPRING_*` variables. When enabling Sprint 2 AI locally, keep `FLINGOCARD_AI_ENABLED` and `DEEPSEEK_API_KEY` backend-only and untracked in `.env` (never in `VITE_*`). Use `127.0.0.1:5432`, not the container name. Flyway applies migrations automatically on Spring Boot startup; no manual migration step or static test database setup is required (Docker must be running for Testcontainers during `./mvnw verify`).
2. Use the indicated working directory for each command. On Windows PowerShell, replace `./mvnw` with `.\mvnw.cmd`. Run the API and Vite in separate terminals.

| Working directory | Task | Command |
| --- | --- | --- |
| `backend/` | Run unit, MockMvc, and Testcontainers (`postgres:17`) integration tests | `./mvnw verify` |
| `backend/` | Start the REST API on `127.0.0.1:8080` | `./mvnw spring-boot:run` |
| `frontend/` | Install locked dependencies | `npm ci` |
| `frontend/` | Run Vitest once and verify TypeScript + Vite build | `npm test` then `npm run build` |
| `frontend/` | Start Vite on `127.0.0.1:5173` | `npm run dev` |

3. Open `http://127.0.0.1:5173/`. Confirm `/api/health` works through the proxy, then load `/api/flashcards` to verify the database path. A passing health response alone does not prove persistence.
4. Inspect test reports before claiming PostgreSQL integration passed. For documentation-only edits, verify local links, story IDs, and agreement between the API, UI, and sprint plan instead of trying to run the application.

5. To shut down, stop the native frontend and API, then run `docker compose down` from the project root. Do not add `-v`: it deletes the development database on `postgres_data`. Only reset or seed disposable data in ephemeral tests or explicitly disposable local runs.

## Handoff checklist

- Report the story addressed, what changed for the learner, and which checks passed or were skipped. Explain any blocker without exposing credentials.
- Add a regression test when fixing a bug. For UI changes, exercise the affected flow with keyboard and pointer at phone and desktop widths.
- Keep [Sprint](Sprint.md) current. Mark a task done only after verification, and a story done only when its linked acceptance checks pass. Keep the [Sprint 1 record](Sprint.md#sprint-1-record) separate from new results.
- Keep this guide named `Agents.md` with the requested capitalization. If a tool does not discover it automatically, point the tool to it explicitly.

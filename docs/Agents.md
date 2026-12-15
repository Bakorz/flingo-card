# FlingoCard — Guide for coding agents and contributors

Work inside the FlingoCard project. The initial deliverable is a plan, not an app scaffold. Check the files that actually exist before running build commands, and do not start implementation on a documentation-only request.

## Before changing anything

1. Read the [PRD](PRD.md) for learner outcomes and scope, then the [sprint plan](Sprint.md) for the story ID, priority, and acceptance checks.
2. For screen behavior, follow [Design](Design.md). For persistence, routes, and project structure, follow [Architecture](Architecture.md).
3. Inspect the relevant implementation and uncommitted changes. Keep unrelated files and other projects untouched. Extend an existing implementation rather than generating a replacement over it.
4. Work on the requested story only. If two documents disagree on a learner-visible behavior, surface the conflict before implementing an incompatible change. Update the affected documents together when the owner changes scope.

## Sprint 1 boundaries

- Build for one local learner, one Mandarin collection, and an English interface. Use **FlingoCard** in the UI and `com.flingocard` for Java packages.
- Prioritize US-01 through US-06. Search is next. Shuffle and extra shortcuts are optional, not release blockers. Keyboard operation of core controls is required.
- No AI calls, provider SDKs, accounts, deck management, scoring, or study-history tables. Do not add controls that advertise unavailable features.
- Keep the application local. Do not open a public port, publish private vocabulary, commit credentials, seed the real database with examples, or reset a learner's data to make tests pass.

## Implementation conventions

- **Frontend (`frontend/`):** Use React, TypeScript, Vite, `react-router-dom`, Bootstrap 5 CSS-only (no Bootstrap JS), and npm. Keep browser routes, the shared create/edit form (`noValidate`, no HTML `maxLength`), inline card delete confirmation, loading and error states, and transient study state in React. In Study, keep one semantic `Show answer` / `Hide answer` `<button>` (`aria-expanded`/`aria-controls`) with selectable card text. Use the central `src/services/api.ts` client for relative `/api` calls proxied to Spring Boot in development. Never put database credentials or provider secrets in frontend code or `VITE_*` variables.
- **Backend (`backend/`):** Use Java 21, Maven, Spring Boot REST controllers, Java `record` request DTOs (trimming surrounding whitespace and blanking optional fields to `null` before `@Valid`), Spring Security with stateless `CookieCsrfTokenRepository`, Flyway migrations (`V1__initial_schema.sql`), Spring Data JPA with Hibernate (`ddl-auto=validate`, `open-in-view=false`), and Testcontainers (`postgres:17`). Use constructor injection. Return the uniform `ApiError` shape (`{ code, message, fieldErrors }`) across `@RestControllerAdvice` and security `AccessDeniedHandler` failures; return `404 NOT_FOUND` for both missing and non-numeric card IDs. Never bind or return JPA entities directly.
- **Storage:** Run only PostgreSQL (`flingocard`) in Docker Compose. React + Vite and Spring Boot run natively. Use `database/init/` on an empty volume to provision the dev database, `flingocard_migrator`, `flingocard_app`, and default privileges. Flyway runs versioned migrations in `backend/src/main/resources/db/migration/` using `flingocard_migrator`, and Hibernate validates the schema using `flingocard_app`. Integration tests run against ephemeral Testcontainers (`postgres:17`), never against the development `postgres_data` volume.
- Follow the [REST contract](Architecture.md): POST to create, PUT to replace, DELETE to remove. Use stateless Cookie CSRF (`XSRF-TOKEN` cookie + `X-XSRF-TOKEN` header, seeded via `GET /api/csrf`) for each write. Handle `204` without parsing a body. On `403`, clear cached CSRF metadata for the next manual retry; keep drafts on failure and never auto-retry a write.
- Keep the six editable fields consistent across the React form, Java DTOs, persistence, and tests. The server owns IDs, language, and timestamps. A missing or non-numeric edit target must never become a new card.
- Preserve Unicode end to end. Verify `学习`, `xuéxí`, and `lǜ` after a save and reload. In US-07, sync active search to `/flashcards?q=...`, keep strict NFD accent folding on Java comparison copies only (`Locale.ROOT`), preserve internal spaces, and treat `v`→`ü` substitution as outside Sprint 1; never change saved text to make search easier.
- Render vocabulary as plain text with `lang="zh-Hans"` for Chinese text and `lang="zh-Latn-pinyin"` for Pinyin. Give controls visible names, preserve focus, and check empty, single-card, and multi-card states. Do not expose a hidden answer to assistive technology. Flipping, navigating, and shuffling must not trigger database writes.

## Run and verify after scaffolding

These are **planned commands**, not evidence that the app exists or has been run. Install JDK 21, a Vite-compatible Node.js release, npm, and Docker with Compose v2. No host PostgreSQL installation is needed. Wait until the Compose definition, init scripts, wrapper, lockfile, and Flyway/Testcontainers configuration exist.

1. Follow [local database setup](Architecture.md). Prepare the untracked `.env`, start the dev PostgreSQL container with `docker compose up -d --wait postgres` from the project root, and set `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME` (`flingocard_app`), `SPRING_DATASOURCE_PASSWORD`, `SPRING_FLYWAY_USER` (`flingocard_migrator`), and `SPRING_FLYWAY_PASSWORD` separately for the native backend. Use `127.0.0.1:5432`, not the container name. Flyway applies migrations automatically on Spring Boot startup; no manual migration step or static test database setup is required (Docker must be running for Testcontainers during `./mvnw verify`).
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
- Update [Sprint](Sprint.md) only for work verified against its acceptance criteria. Do not mark a story complete because a route or button exists.
- Keep this guide named `Agents.md` with the requested capitalization. If a tool does not discover it automatically, point the tool to it explicitly.

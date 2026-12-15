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

- **Frontend (`frontend/`):** Use React, Vite, and npm. Keep browser routes, the shared create/edit form, loading and error states, and transient study state in React. Use the central API client for relative `/api` calls. Proxy them to Spring Boot in development. Never put database credentials or provider secrets in frontend code or `VITE_*` variables.
- **Backend (`backend/`):** Use Java 21, Maven, Spring Boot REST controllers, and Spring Data JPA with Hibernate. Use constructor injection. Controllers handle JSON and status codes, request DTOs define validation, services own transactions, and repositories own database reads. Never bind or return JPA entities directly.
- **Storage:** Run only PostgreSQL in Docker Compose. React + Vite and Spring Boot run natively. Use `database/init/` for first-run provisioning and `database/migrations/` for versioned changes to both UTF-8 databases. Validate the schema with Hibernate. Do not reset the shared `postgres_data` volume to fix an initialization or test failure.
- Follow the [REST contract](Architecture.md): POST to create, PUT to replace, DELETE to remove. Send the CSRF token for each write. Handle `204` without parsing a body. Keep drafts on failure and never retry a write automatically.
- Keep the six editable fields consistent across the React form, Java DTOs, persistence, and tests. The server owns IDs, language, and timestamps. A missing edit target must never become a new card.
- Preserve Unicode end to end. Verify `学习`, `xuéxí`, and `lǜ` after a save and reload. Normalize only comparison copies in the Java search service; never change saved text to make search easier.
- Render vocabulary as plain text. Give controls visible names, preserve focus, and check empty, single-card, and multi-card states. Do not expose a hidden answer to assistive technology. Flipping, navigating, and shuffling must not trigger database writes.

## Run and verify after scaffolding

These are **planned commands**, not evidence that the app exists or has been run. Install JDK 21, a Vite-compatible Node.js release, npm, and Docker with Compose v2. No host PostgreSQL installation is needed. Wait until the Compose definition, scripts, wrapper, lockfile, and test profile exist.

1. Follow [local database setup](Architecture.md). Prepare the untracked `.env`, start PostgreSQL with `docker compose up -d --wait postgres` from the project root, then apply pending migrations. Set `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, and `SPRING_DATASOURCE_PASSWORD` separately for the native backend. Use `127.0.0.1:5432`, not the container name. Confirm the test connection actually targets `flingocard_test` as `flingocard_test_app` before any fixture cleanup.
2. Use the indicated working directory for each command. On Windows PowerShell, replace `./mvnw` with `.\mvnw.cmd`. Run the API and Vite in separate terminals.

| Working directory | Task | Command |
| --- | --- | --- |
| `backend/` | Run backend tests and configured integration checks | `./mvnw verify` |
| `backend/` | Start the REST API on `127.0.0.1:8080` | `./mvnw spring-boot:run` |
| `frontend/` | Install locked dependencies | `npm ci` |
| `frontend/` | Run Vitest once and build the client | `npm test` then `npm run build` |
| `frontend/` | Start Vite on `127.0.0.1:5173` | `npm run dev` |

3. Open `http://127.0.0.1:5173/`. Confirm `/api/health` works through the proxy, then load `/api/flashcards` to verify the database path. A passing health response alone does not prove persistence.
4. Inspect test reports before claiming PostgreSQL integration passed. For documentation-only edits, verify local links, story IDs, and agreement between the API, UI, and sprint plan instead of trying to run the application.

5. To shut down, stop the native frontend and API, then run `docker compose down` from the project root. Do not add `-v`: both development and test data share the named volume. Only clean test fixtures in the test database.

## Handoff checklist

- Report the story addressed, what changed for the learner, and which checks passed or were skipped. Explain any blocker without exposing credentials.
- Add a regression test when fixing a bug. For UI changes, exercise the affected flow with keyboard and pointer at phone and desktop widths.
- Update [Sprint](Sprint.md) only for work verified against its acceptance criteria. Do not mark a story complete because a route or button exists.
- Keep this guide named `Agents.md` with the requested capitalization. If a tool does not discover it automatically, point the tool to it explicitly.

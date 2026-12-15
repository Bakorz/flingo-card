# FlingoCard — Application architecture

**Decision:** Option C with Docker Compose for PostgreSQL only. **Status:** Architecture selected; implementation has not started.

[Product requirements](PRD.md) · [Screen behavior](Design.md) · [Implementation sequence](Sprint.md) · [Working agreements](Agents.md)

## System boundaries

React + TypeScript + Vite and the Java 21 Spring Boot REST API run natively on the host. Docker Compose runs only PostgreSQL, hosting the local development database `flingocard`. Backend integration tests spin up an ephemeral PostgreSQL 17 instance via Testcontainers rather than sharing the development volume. Only the backend accesses saved cards. After dependencies and container images are downloaded, Sprint 1 requires no external services.

```text
Browser: React + TypeScript + Vite      127.0.0.1:5173
  │  /api/*  JSON over HTTP (Vite development proxy)
  ▼
Spring Boot REST API                     127.0.0.1:8080
  FlashcardController → FlashcardService → FlashcardRepository
                                              │
                                   Spring Data JPA / Hibernate + Flyway
                                              │ PostgreSQL JDBC
                                              ▼
Host loopback                            127.0.0.1:5432
  └─ Docker Compose: postgres            container port 5432
       ├─ flingocard                     development database
       └─ postgres_data                  named volume for development only

Backend integration tests (./mvnw verify)
  └─ Testcontainers (postgres:17)        ephemeral per run (no shared volume)
```

| Area | Technology and responsibility |
| --- | --- |
| Frontend | React, TypeScript, Vite, `react-router-dom`, npm, Bootstrap 5 CSS-only (imported via npm for offline use; no Bootstrap JS), and local styles. React owns navigation, forms, feedback, and in-memory study state. |
| Backend | Java 21, Maven wrapper, Spring Boot Web (REST controllers), Jakarta Bean Validation, Spring Security (stateless Cookie CSRF), Flyway, and embedded Tomcat. |
| Persistence | Spring Data JPA, Hibernate (`ddl-auto=validate`, `open-in-view=false`), Flyway migrations (`V1__initial_schema.sql`), PostgreSQL JDBC driver, and the Spring Boot-managed connection pool. Services own transactions. |
| Verification | Vitest and React Testing Library for the UI; JUnit, MockMvc, and Testcontainers (`postgres:17`) for Java, HTTP, Flyway, and PostgreSQL integration tests. |

The browser uses relative `/api` URLs. In Sprint 1 local development, Vite runs on `127.0.0.1:5173` and proxies `/api` requests to Spring Boot on `127.0.0.1:8080` without stripping `/api`. Running `npm run build` and building the backend executable JAR serve as build-verification checks; bundling and serving `frontend/dist` from the Spring Boot JAR (with a non-`/api` SPA fallback route) is deferred beyond Sprint 1. Keep the browser on one origin, bind both servers to `127.0.0.1`, do not enable wildcard CORS, and handle browser routes in React. No public deployment is in scope.

## Planned project layout

Keep the planning documents under `docs/` (`README.md`, `PRD.md`, `Design.md`, `Architecture.md`, `Sprint.md`, `Agents.md`). Add a root `README.md` and application directories when implementation begins.

```text
FlingoCard/
  docs/                               planning documentation
  frontend/
    package.json, package-lock.json, tsconfig.json, vite.config.ts
    src/
      App.tsx                         browser routes
      pages/                          collection, editor, study
      components/                     shared form, card, inline delete confirmation
      services/api.ts                 JSON requests, Cookie CSRF, ApiError mapping
      types/flashcard.ts              DTO and ApiError TypeScript types
      styles/                         local styles
  backend/
    pom.xml, mvnw, mvnw.cmd
    src/main/java/com/flingocard/
      FlingoCardApplication.java
      controller/                     REST endpoints and @RestControllerAdvice ApiError mapping
      dto/                            FlashcardRequest record, FlashcardResponse, list and ApiError bodies
      service/FlashcardService.java   rules, normalization, transactions
      repository/FlashcardRepository.java
      model/Flashcard.java            JPA entity
      config/                         local web, security (Cookie CSRF), and error configuration
    src/main/resources/
      application.properties
      db/migration/V1__initial_schema.sql  Flyway PostgreSQL schema
    src/test/                         unit, MockMvc, and Testcontainers integration tests
  docker-compose.yml                  one service: postgres (dev only)
  .env.example                        placeholders for local database settings
  .gitignore                          exclude .env and local secrets
  database/
    init/                             first-run dev database, migrator/app roles, and default privileges
```

## Browser routes and data flow

| React route | Responsibility | API use |
| --- | --- | --- |
| `/` | Open the collection. | Navigate to `/flashcards` in the client. |
| `/flashcards` | Browse, expand details, search (`/flashcards?q=...`), and confirm deletion inline. | Fetch the list, optionally with `q`. Active search syncs with the URL `?q=` query parameter. Details use the loaded record. |
| `/flashcards/new` | Open a blank six-field editor. | POST a new card. |
| `/flashcards/:id/edit` | Reuse the editor with saved values, including on direct navigation. | GET one card, then PUT the complete edited card. Missing or non-numeric IDs show the not-found message. |
| `/study` | Load a new, unfiltered session. | GET all cards without `q`. No request per flip, move, or shuffle. |

A successful create, edit, or deletion navigates to `/flashcards` (clearing any active `?q=` filter). React fetches the latest list and announces the result. The REST API returns data or a status code, never a page redirect. Refreshing a screen repeats a read (preserving `?q=` when on `/flashcards?q=...`), not the last write.

## REST contract

Use JSON with camelCase keys. Send `Content-Type: application/json` for request bodies. The API accepts only the six editable fields on card writes. The path identifies the target for updates and deletions.

| Method and path | Successful response |
| --- | --- |
| `GET /api/health` | `200` with `{"status":"ok"}`. This checks the API process, not database readiness. |
| `GET /api/csrf` | `200` with `{"headerName":"X-XSRF-TOKEN","token":"..."}` and sets the `XSRF-TOKEN` cookie (`SameSite=Lax`). Do not cache this response. |
| `GET /api/flashcards` | `200` with `{"items":[],"total":0}` for an empty collection, otherwise full card objects in newest-first order. |
| `GET /api/flashcards?q=xuexi` | `200` with matching `items` and the **unfiltered** `total` if US-07 ships. The result count is `items.length`. |
| `GET /api/flashcards/{id}` | `200` with one card. |
| `POST /api/flashcards` | `201` with the saved card and a `Location` header pointing to `/api/flashcards/{id}`. |
| `PUT /api/flashcards/{id}` | `200` with the updated card. Clear optional text by sending `null` or blank text. Never insert on a missing ID. |
| `DELETE /api/flashcards/{id}` | `204` with no body. The client must not try to parse JSON. |

### Example card request

```json
{
  "term": "学习",
  "pronunciation": "xuéxí",
  "meaning": "to study",
  "exampleSentence": "我每天学习中文。",
  "sentenceTranslation": "I study Chinese every day.",
  "notes": null
}
```

A card response contains these fields plus `id`, `languageCode`, `createdAt`, and `updatedAt`. Serialize timestamps as ISO 8601 UTC instants. Keep JPA entities internal; map them to response DTOs rather than exposing persistence objects directly.

### Validation and errors

1. Define `FlashcardRequest` as a Java `record` whose compact constructor trims surrounding whitespace on all six fields and maps missing or blank optional fields (`exampleSentence`, `sentenceTranslation`, `notes`) to `null` **before** Jakarta Bean Validation (`@NotBlank` on the three required values and `@Size` for the [field limits](PRD.md)) runs. PUT replaces all six editable values.
2. In React, use server-authoritative validation: set `noValidate` on the `<form>` and **never** set HTML `maxLength` attributes (which silently truncate pasted input) or native HTML5 `required` popups.
3. In a transactional service method, load the existing entity for PUT or DELETE. Apply changes only to that record. Commit before returning success, and roll back failed writes.
4. Standardize one uniform `ApiError` JSON shape across all `@RestControllerAdvice` and Spring Security error handlers: `{ "code": "...", "message": "...", "fieldErrors": {} }`, where `fieldErrors` is always present (`{}` when empty). Never include SQL, credentials, or stack traces.

```json
{
  "code": "VALIDATION_ERROR",
  "message": "Check the highlighted fields.",
  "fieldErrors": { "pronunciation": "Enter the Pinyin for this word." }
}
```

| Status | `code` | When returned |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | Field validation fails; `fieldErrors` maps DTO JSON keys to learner-friendly messages. |
| `400` | `INVALID_REQUEST` | Request body is malformed JSON or unreadable (`fieldErrors: {}`). |
| `403` | `CSRF_INVALID` | Missing or invalid CSRF token (`fieldErrors: {}`). |
| `404` | `NOT_FOUND` | Card ID does not exist or path ID is non-numeric, such as `/api/flashcards/abc` (`fieldErrors: {}`). |
| `503` | `DATABASE_UNAVAILABLE` | PostgreSQL or the datasource is unavailable (`fieldErrors: {}`). |
| `500` | `INTERNAL_ERROR` | Unexpected server failure (`fieldErrors: {}`). |

The React API client (`src/services/api.ts`) handles errors centrally. Preserve form values on failure, match `fieldErrors` by JSON key, and never treat a failed list request as an empty collection. Prevent duplicate submissions. If the connection drops before a write is confirmed, do not replay it automatically: let the learner check the collection first.

### Local request protection

There is no sign-in in Sprint 1. Spring Security permits page/API access without a login flow while enforcing stateless CSRF checks for `POST`, `PUT`, and `DELETE` via `CookieCsrfTokenRepository.withHttpOnlyFalse()` (issuing the `XSRF-TOKEN` cookie with `SameSite=Lax` and validating the `X-XSRF-TOKEN` header through Spring Security's SPA request handler, `SpaCsrfTokenRequestHandler` / `CsrfTokenRequestAttributeHandler`). No HTTP session is created, so CSRF tokens survive Spring Boot restarts (including Acceptance Check A6).

Have the client call `GET /api/csrf` (non-cached, which materializes the deferred `CsrfToken` cookie and returns `{ "headerName": "X-XSRF-TOKEN", "token": "..." }`) before the first write and send that header alongside the cookie. Configure a custom Spring Security `AccessDeniedHandler` that returns the standard `403` `ApiError` body (`code: "CSRF_INVALID"`, `fieldErrors: {}`). If a write receives `403`, the client clears its cached CSRF metadata so the learner's next manual retry refreshes `/api/csrf`—never auto-replay a failed write. Render all vocabulary as plain text, not HTML.

## Local PostgreSQL with Docker Compose

Use Docker with Compose v2. A native PostgreSQL installation is not required. The planned Compose service `postgres` uses the official `postgres:17` image, publishes `127.0.0.1:5432:5432`, and mounts the named volume `postgres_data` at `/var/lib/postgresql/data` for the local development database `flingocard`. Add a `pg_isready` health check so the host can wait for PostgreSQL before starting Spring Boot.

### First run and daily use

1. From the project root, copy `.env.example` to an untracked `.env` and supply private bootstrap (`POSTGRES_PASSWORD`), migration (`SPRING_FLYWAY_PASSWORD`), and application (`SPRING_DATASOURCE_PASSWORD`) credentials. Pass only the container-required variables into the `postgres` service. Never use the bootstrap administrator as the runtime application login.
2. Run `docker compose up -d --wait postgres` from the project root. Mount `database/init/` read-only at `/docker-entrypoint-initdb.d/`. On an **empty volume only**, these scripts create the UTF-8 database `flingocard`, the schema-owner/migration role `flingocard_migrator`, the restricted runtime role `flingocard_app`, and `ALTER DEFAULT PRIVILEGES FOR ROLE flingocard_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO flingocard_app` (plus `USAGE` on sequences). Editing `.env` or an initialization script does not update an existing cluster.
3. Start Spring Boot and Vite on the host. Flyway runs pending migrations automatically against `flingocard` on Spring Boot startup before Hibernate validates the schema.
4. For routine shutdown, stop the host processes and run `docker compose down`. The named volume survives container removal. Use the same startup command to reconnect to that volume. **Do not use `docker compose down -v` for routine shutdown or testing:** it deletes the development database. The volume is not a backup.

### Host connection, migrations, and test isolation

The host API connects through `127.0.0.1`, not the Compose service name. If host port 5432 is occupied, choose a free loopback port and adjust `SPRING_DATASOURCE_URL`. Set these variables explicitly in the backend shell or IDE; Compose does not export its `.env` to a native Java process.

| Variable | Development setting |
| --- | --- |
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://127.0.0.1:5432/flingocard` |
| `SPRING_DATASOURCE_USERNAME` | `flingocard_app` — restricted runtime role (DML only) |
| `SPRING_DATASOURCE_PASSWORD` | Password supplied privately on the developer's machine |
| `SPRING_FLYWAY_USER` | `flingocard_migrator` — schema-owner role for Flyway migrations |
| `SPRING_FLYWAY_PASSWORD` | Password supplied privately on the developer's machine |

1. On startup, Flyway connects using `SPRING_FLYWAY_USER` and `SPRING_FLYWAY_PASSWORD`, applies versioned migrations from `backend/src/main/resources/db/migration/` (starting with `V1__initial_schema.sql`), and records them in `flyway_schema_history`. Grant `flingocard_app` only the schema, table, and sequence access it needs via default privileges; never run schema setup or resets from the React client.
2. Configure `spring.jpa.hibernate.ddl-auto=validate` and `spring.jpa.open-in-view=false`. Hibernate validates the migrated schema using the least-privilege `flingocard_app` runtime datasource and never mutates DDL.
3. **Test isolation:** Backend integration tests (`./mvnw verify`) use Testcontainers (`postgres:17`) to start an ephemeral PostgreSQL container per test run, automatically executing Flyway migrations and Hibernate schema validation. Tests never connect to the development database or share the `postgres_data` volume, and do not require `docker compose up`.

### Table: `flashcards`

| Column | PostgreSQL type | Rule |
| --- | --- | --- |
| `id` | `BIGINT GENERATED ALWAYS AS IDENTITY` | Primary key. Map to Java `Long` using identity generation. |
| `term` | `VARCHAR(255)` | Required Hanzi. Repeated terms are allowed. |
| `pronunciation` | `VARCHAR(255)` | Required Pinyin. Preserve tone marks. |
| `meaning` | `VARCHAR(255)` | Required English meaning. |
| `example_sentence` | `TEXT` | Nullable, 1,000-character request limit. |
| `sentence_translation` | `TEXT` | Nullable, 1,000-character request limit. |
| `notes` | `TEXT` | Nullable, 2,000-character request limit. |
| `language_code` | `VARCHAR(15)` | Required. The server sets `zh-Hans` on creation. |
| `created_at` | `TIMESTAMPTZ` | Required. The application sets an `Instant` once at creation. |
| `updated_at` | `TIMESTAMPTZ` | Required. The application sets an `Instant` on each write. |

### Ordering, search, and study

- **Order:** The repository reads `created_at DESC, id DESC`. An edit does not move a card. One small personal collection fits in memory; defer pagination until there is evidence it is needed.
- **Search (US-07):** Trim `q` and sync active search in the browser URL (`/flashcards?q=...`; clearing search or completing a create, edit, or delete navigates to `/flashcards`). An absent or blank query returns everything. For a nonblank query, the Java service filters the ordered list using literal substring matching on `term`, `pronunciation`, and `meaning` separately. For comparison only, lowercase both sides with `Locale.ROOT`, normalize to Unicode NFD, and remove combining marks. Keep internal spaces and treat `%` and `_` literally. Return the original text and the pre-filter count.
- **Why not just `ILIKE`?** Case-insensitive matching alone does not remove tone marks. The comparison above finds `xuéxí` with `xuexi` without a PostgreSQL extension. It also folds `ü` to `u` (`lu` finds `lǜ`) for search only; `v` → `ü` substitution (`lv`) is outside Sprint 1. Test both the match and the unchanged stored value `lǜ`.
- **Study:** React keeps a snapshot of all saved cards, the current index, and the visible face in memory. Start on the first front, hide the answer on every move, and stop at either end. Shuffle a copy if enabled. Empty lists have no active index. A new session fetches the latest cards and discards previous progress.

## Sprint 2 extension point

Later, `POST /api/ai/generate` can return **unsaved drafts** matching the six editable fields. The Java backend will own provider calls and secrets. React will let learners review, edit, and select drafts before using the usual validated save path. Do not add a generator endpoint, SDK, provider credentials, or an AI button in Sprint 1.

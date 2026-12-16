# FlingoCard — Application architecture

**Current:** Native React and Spring Boot, Docker Compose for PostgreSQL only. Sprint 1 provides create, browse, search, edit, delete, and read-only Study. Sprint 2 adds the [AI draft and transactional batch contract](#sprint-2-contract); Sprint 2.1 stabilizes explicit save activation, batch receipt validation, and provider timeouts; Sprint 3 adds the [organization schema, group CRUD, card assignment, and scoped Study contract](#sprint-3-organization-contract).

[Product requirements](PRD.md) · [Screen behavior](Design.md) · [Implementation sequence](Sprint.md) · [Working agreements](Agents.md) · [Sprint 3 contract](#sprint-3-organization-contract)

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
| Persistence | Spring Data JPA, Hibernate (`ddl-auto=validate`, `open-in-view=false`), Flyway migrations (`V1__initial_schema.sql`, `V2__add_example_sentence_pinyin.sql`, `V3__add_organization_groups.sql`), PostgreSQL JDBC driver, and the Spring Boot-managed connection pool. Services own transactions. |
| Verification | Vitest and React Testing Library for the UI; JUnit, MockMvc, and Testcontainers (`postgres:17`) for Java, HTTP, Flyway, and PostgreSQL integration tests. |

The browser uses relative `/api` URLs. In Sprint 1 local development, Vite runs on `127.0.0.1:5173` and proxies `/api` requests to Spring Boot on `127.0.0.1:8080` without stripping `/api`. Running `npm run build` and building the backend executable JAR serve as build-verification checks; bundling and serving `frontend/dist` from the Spring Boot JAR (with a non-`/api` SPA fallback route) is deferred beyond Sprint 1. Keep the browser on one origin, bind both servers to `127.0.0.1`, do not enable wildcard CORS, and handle browser routes in React. No public deployment is in scope.

## Project layout

The [root README](../README.md) covers startup and tests. Keep the project documents under `docs/`. The layout includes the Sprint 2 AI provider services, batch endpoint, review page, and their tests; no table or migration stores drafts or prompts.

```text
FlingoCard/
  docs/                               planning documentation
  frontend/
    package.json, package-lock.json, tsconfig.json, vite.config.ts
    src/
      App.tsx                         browser routes (including /organize and scoped /flashcards, /study)
      pages/                          collection, editor, generate/review, organize groups, study
      components/                     shared form, card, inline delete confirmation & organize panel
      services/api.ts                 JSON requests, Cookie CSRF, strict write receipts, ApiError mapping
      types/                          flashcard and organization DTO TypeScript types
      utils/organization.ts           strict ?scope= parsing, membership filtering, and group counts
      styles/                         local styles (Blue Hour Lemon)
  backend/
    pom.xml, mvnw, mvnw.cmd
    src/main/java/com/flingocard/
      FlingoCardApplication.java
      controller/                     REST endpoints (FlashcardController, OrganizationController, AiController, SystemController) and ApiExceptionHandler
      dto/                            request/response records and ApiError
      service/                        FlashcardService, OrganizationService, AiGenerationService, DraftResponseParser, DeepSeekDraftProvider
      repository/                     Flashcard, Folder, Deck, Category Spring Data repositories
      model/                          Flashcard, Folder, Deck, Category JPA entities
      config/                         web, security (Cookie CSRF), and AI configuration
    src/main/resources/
      application.properties
      db/migration/                    Flyway V1 schema, V2 example sentence Pinyin, and V3 organization groups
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
| `/flashcards/new` | Open a blank seven-field editor. | POST a new card. |
| `/flashcards/:id/edit` | Reuse the editor with saved values, including on direct navigation. | GET one card, then PUT the complete edited card. Missing or non-numeric IDs show the not-found message. |
| `/study` | Load a new, unfiltered session. | GET all cards without `q`. No request per flip, move, or shuffle. |

A successful create, edit, or deletion navigates to `/flashcards` (clearing any active `?q=` filter). React fetches the latest list and announces the result. The REST API returns data or a status code, never a page redirect. Refreshing a screen repeats a read (preserving `?q=` when on `/flashcards?q=...`), not the last write.

## REST contract

Use JSON with camelCase keys. Send `Content-Type: application/json` for request bodies. The API accepts only the seven editable fields on card writes. The path identifies the target for updates and deletions.

| Method and path | Successful response |
| --- | --- |
| `GET /api/health` | `200` with `{"status":"ok"}`. This checks the API process, not database readiness. |
| `GET /api/csrf` | `200` with `{"headerName":"X-XSRF-TOKEN","token":"..."}` and sets the `XSRF-TOKEN` cookie (`SameSite=Lax`). Do not cache this response. |
| `GET /api/flashcards` | `200` with `{"items":[],"total":0,"cardSetVersion":"<64 lowercase hex>"}` for an empty collection, otherwise full card objects in newest-first order. `cardSetVersion` hashes the sorted card-ID roster across the whole collection. |
| `GET /api/flashcards?q=xuexi` | `200` with matching `items`, the **unfiltered** `total`, and the collection-wide `cardSetVersion`. The result count is `items.length`; a search does not change the roster version. |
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
  "exampleSentencePinyin": "Wǒ měitiān xuéxí Zhōngwén.",
  "sentenceTranslation": "I study Chinese every day.",
  "notes": null
}
```

A card response contains these fields plus `id`, `languageCode`, `createdAt`, and `updatedAt`. Serialize timestamps as ISO 8601 UTC instants. Keep JPA entities internal; map them to response DTOs rather than exposing persistence objects directly.

### Validation and errors

1. Define `FlashcardRequest` as a Java `record` whose compact constructor trims surrounding whitespace on all seven fields and maps missing or blank optional fields (`exampleSentence`, `exampleSentencePinyin`, `sentenceTranslation`, `notes`) to `null` **before** Jakarta Bean Validation (`@NotBlank` on the three required values and `@Size` for the [field limits](PRD.md)) runs. PUT replaces all seven editable values.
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

Use Docker with Compose v2. A native PostgreSQL installation is not required. The Compose service `postgres` uses the official `postgres:17` image, publishes `127.0.0.1:5432:5432`, and mounts the named volume `postgres_data` at `/var/lib/postgresql/data` for the local development database `flingocard`. Its `pg_isready` health check lets the host wait for PostgreSQL before starting Spring Boot.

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
| `example_sentence_pinyin` | `TEXT` | Nullable, 2,000-character request limit. Added by [Flyway V2](../backend/src/main/resources/db/migration/V2__add_example_sentence_pinyin.sql); existing rows keep `NULL`. |
| `sentence_translation` | `TEXT` | Nullable, 1,000-character request limit. |
| `notes` | `TEXT` | Nullable, 2,000-character request limit. |
| `language_code` | `VARCHAR(15)` | Required. The server sets `zh-Hans` on creation. |
| `created_at` | `TIMESTAMPTZ` | Required. The application sets an `Instant` once at creation. |
| `updated_at` | `TIMESTAMPTZ` | Required. The application sets an `Instant` on each write. |

### Ordering, search, and study

- **Order:** The repository reads `created_at DESC, id DESC`. An edit does not move a card. One small personal collection fits in memory; defer pagination until there is evidence it is needed.
- **Search (US-07):** Trim `q` and sync active search in the browser URL (`/flashcards?q=...`; clearing search or completing a create, edit, or delete navigates to `/flashcards`). An absent or blank query returns everything. For a nonblank query, the Java service filters the ordered list using literal substring matching on `term`, `pronunciation`, and `meaning` separately. For comparison only, lowercase both sides with `Locale.ROOT`, normalize to Unicode NFD, and remove combining marks. Keep internal spaces and treat `%` and `_` literally. Return the original text and the pre-filter count.
- **Why not just `ILIKE`?** Case-insensitive matching alone does not remove tone marks. The comparison above finds `xuéxí` with `xuexi` without a PostgreSQL extension. It also folds `ü` to `u` (`lu` finds `lǜ`) for search only; `v` → `ü` substitution (`lv`) is outside Sprint 1. Test both the match and the unchanged stored value `lǜ`.
- **Study:** React keeps a snapshot of all saved cards, the current index, and the visible face in memory. Start on the first front, hide the answer on every move, and stop at either end. Shuffle a copy when there are at least two cards. Empty lists have no active index. A new session fetches the latest cards and discards previous progress.

## Sprint 2 contract

**Implemented in Sprint 2 and stabilized in Sprint 2.1.** The learner reviews up to five drafts. Generation and saving are independent operations: the generator cannot write cards, and the save service never calls a model. [Day 1](Sprint.md#day-1-decisions) locks in DeepSeek (`deepseek-flash` via Spring `RestClient`), inline disclosure, limits, and strict whole-reply validation. Sprint 2.1 keeps that contract and makes save receipts and provider deadlines explicit.

```text
/flashcards/generate in React
  1. Ask      → POST /api/ai/generate       → Java generator → approved provider
              ← 1–5 unsaved drafts          ← parse and validate; no repository
  2. Review   → edit / select / discard in memory; no request
  3. Approve  → POST /api/flashcards/batch  → FlashcardService → one PostgreSQL transaction
              ← 201 + created cards         → reload /flashcards without a filter
```

### Endpoints

| Method and path | Request | Success |
| --- | --- | --- |
| `GET /api/ai/status` | No body. Read local configuration only; no provider probe. | `200` with `{"enabled":false}` when off or unconfigured. When enabled, include `enabled: true`, `provider: "DeepSeek"`, the approved `notice`, and `maxPromptLength: 500`. This is configuration, not a guarantee of availability. |
| `POST /api/ai/generate` | `{"prompt":"Give me five beginner words for ordering lunch."}` | `200` with `{"drafts":[…]}`. Return 1–5 drafts, never a saved record. |
| `POST /api/flashcards/batch` | `{"items":[…]}` containing only the 1–5 selected and edited card requests, in review order. | `201` with `{"items":[…]}` containing the new card responses in request order, after commit. No provider dependency. |

Both POSTs require JSON and the [existing Cookie CSRF exchange](#local-request-protection), even though generation makes no database write. Return `Cache-Control: no-store` on both `GET /api/ai/status` and `POST /api/ai/generate` responses. Keep single-card APIs unchanged. Neither endpoint is an instruction to run a provider from the browser.

### Generation boundary

1. Default to disabled via `FLINGOCARD_AI_ENABLED` (default `false`) and `DEEPSEEK_API_KEY` (backend environment only, empty in `.env.example`, never `VITE_*`). Missing or blank credentials must never break startup and keep generation safely disabled (`enabled: false` on status, `503 AI_UNAVAILABLE` on generate). Connect to DeepSeek (`https://api.deepseek.com/chat/completions`, model `deepseek-flash`) through Spring Boot's built-in `RestClient` with no third-party SDK; keep base URL and model defaults in `application.properties` (overridable only in backend test properties, never accepted as client-supplied settings or system instructions).
2. Trim `prompt` and enforce a **500-character** limit (`400 VALIDATION_ERROR` with `fieldErrors.prompt` before calling the provider and without consuming rate-limit quota). Enforce **1 concurrent** generation at a time (overlapping calls fail fast with `429 AI_RATE_LIMITED`), **5 requests per rolling 60 seconds** in memory (counted only for valid provider-bound requests), a **30-second** response deadline (a `10s` connect timeout and one `30s` budget covering headers and the complete body), `max_tokens: 2000`, `thinking: {"type": "disabled"}`, and `response_format: {"type": "json_object"}`. Rely on DeepSeek's prepaid account balance as the hard spending ceiling alongside these local caps. One deliberate action makes at most one provider request; disable transport retries.
3. Pass only the submitted text and fixed instructions for beginner Simplified Chinese, tone-marked Pinyin, English meanings, optional examples, and the expected `{"drafts":[...]}` JSON shape. Never attach saved cards, search terms, history, or review edits. No tools or database access in the generator. Do not hold a database transaction open during inference.
4. Treat output as untrusted data. Parse `{"drafts":[...]}` strictly using only the [seven editable fields](#example-card-request), never IDs, timestamps, or instructions. Accept **1–5 complete, valid drafts**, even if fewer than requested (optional fields may be omitted, `null`, or blank, normalizing to `null`). Reject the entire reply with `502 AI_INVALID_RESPONSE` on invalid JSON, wrong types, unsupported/extra fields (top-level or per-draft), 0 or >5 drafts, any `null` draft, missing required values, a field-limit violation, or a truncated (`finish_reason=length`) / refusal completion. Apply the same normalization and constraints as `FlashcardRequest`; never silently truncate, slice, or repair text.
5. Return only normalized drafts, not the raw provider envelope. Keep credentials, prompts, drafts, and provider bodies out of logs and error details. Render plain text only. Activate the deterministic fake provider exclusively via Spring profile `fake-ai` (`SPRING_PROFILES_ACTIVE=fake-ai` / `@Profile("fake-ai")`) to cover success and failures without an external service or key.

### Review state and batch validation

React keeps the prompt and drafts only for the lifetime of `/flashcards/generate`, never in URLs, navigation state, or persistent browser storage. Map nullable optional values to empty strings in `FlashcardDraft`. Give each draft a stable UI-only key independent of its text and selection. Extract the existing editor's field controls rather than nesting forms. Use a named review region and keep draft fields outside the native Save form, so Enter in an editor cannot implicitly submit; only the submit button triggers saving. Use the central `src/services/api.ts` client for both POSTs, reserving `UnconfirmedWriteError` strictly for database writes (`POST /api/flashcards`, `PUT`, `DELETE`, `POST /api/flashcards/batch`): network or proxy drops on `POST /api/ai/generate` throw a generation failure and never tell the learner to check the collection.

For example, if the learner excludes draft 2, the batch request for drafts 1 and 3 could be:

```json
{
  "items": [
    { "term": "菜单", "pronunciation": "càidān", "meaning": "menu" },
    { "term": "米饭", "pronunciation": "mǐfàn", "meaning": "cooked rice" }
  ]
}
```

- Take a snapshot of the selected keys at submission. Send only the matching card fields. Validate the list size, reject null entries, and cascade `@Valid` to every `FlashcardRequest` **before inserting**. Use the existing `ApiError` map with `items` for a list-size error or zero-based paths such as `items[1].pronunciation` for fields. Map that index back through the snapshot to draft 3, not the unchecked draft 2. Do not widen the manual form's field keys indiscriminately.
- Create all selected cards in one `@Transactional` service method. Reuse single-card mapping and server-owned language, IDs and timestamps. Roll back on any insert or commit failure. Do not call the single-card HTTP endpoint repeatedly, deduplicate by Hanzi, or update existing rows. Sprint 2.1 adds no table or migration.
- Treat a save as confirmed only for `201` with `{"items":[...]}` containing exactly one valid created card per submitted item, in request order, with distinct server IDs. Require safe positive integer IDs and the normal card shape. A `400 VALIDATION_ERROR`/`INVALID_REQUEST`, `403 CSRF_INVALID`, or documented backend rejection (`500 INTERNAL_ERROR` or `503 DATABASE_UNAVAILABLE` with the uniform error shape) is a confirmed refusal. Do not infer success from the submitted count; any lost connection, unexpected status, or unreadable/malformed, empty, wrong-count, or duplicate-ID receipt is **unconfirmed**.
- On confirmed success, clear review state and refetch the unfiltered collection in its normal newest-first order. On unconfirmed writes, preserve the review and edits, say the save could not be confirmed, and offer **Check collection** in a new tab without replaying the POST. Atomicity prevents partial writes, **not** duplicates from replaying a committed request. Never automatically retry either POST, including after `403`. A batch-only redirect error prevents a proxy redirect from turning the POST into a different endpoint.

### Error mapping

Retain `{ code, message, fieldErrors }` for every failure. Only validation errors carry field details. The existing `400 INVALID_REQUEST`, `403 CSRF_INVALID`, `503 DATABASE_UNAVAILABLE`, and `500 INTERNAL_ERROR` still apply where relevant.

| HTTP and code | Condition | Recovery |
| --- | --- | --- |
| `400 VALIDATION_ERROR` | Invalid `prompt` (>500 chars or blank), `items`, or indexed card fields | Correct input without losing edits. |
| `429 AI_RATE_LIMITED` | Overlapping in-flight generation, local 5-per-minute rolling limit reached, or DeepSeek `429` throttle | Wait before trying manually. |
| `502 AI_INVALID_RESPONSE` | Refusal, truncated completion (`finish_reason=length`), invalid JSON, extra fields, 0 or >5 drafts, `null` draft, missing required fields, or field-limit violation | Revise the request or create a card manually. |
| `503 AI_UNAVAILABLE` | Disabled/unconfigured, blank key, DeepSeek `401`/`402` (empty prepaid balance)/`403`/`5xx`, or provider unreachable (safe generic message, never leaking key/balance details) | Offer manual entry. Do not label it a database outage. |
| `504 AI_TIMEOUT` | Provider exceeded the 30-second deadline, whether headers were delayed or the body stalled after its first byte | Keep the prompt. No automatic retry. |

Verify the boundaries with the [Sprint 2 checks](Sprint.md#sprint-2-acceptance-checks) and [Sprint 2.1 checks](Sprint.md#stabilization-acceptance-checks): capture outbound data with the fake, test rollback and true post-commit response loss against disposable PostgreSQL, and use loopback HTTP fixtures for provider timeout checks. The one approved live `A22` smoke test was completed in Sprint 2 and its approval is consumed; do not repeat it or include it in automated suites without new explicit owner authorization.

## Sprint 3.1 stabilization contract

**Implemented and verified on `fix/sprint-3.1-stabilization` ([FIX-04–FIX-08](Sprint.md#sprint-31-backlog)).** These stabilization rules close the gaps identified in the [post-merge findings](Sprint.md#sprint-31-baseline) against `eeeb735` and the [independent-validation follow-up](Sprint.md#follow-up-after-independent-validation):

- **FIX-04 — Group names:** Reject ISO controls before trimming. Use the same explicit boundary characters in Java and TypeScript: Unicode space, line, and paragraph separators plus `U+FEFF`. Do not rely on `String.strip()` and JavaScript `trim()` being equivalent. Preserve internal characters and keep code-point limits, comparison keys, per-type uniqueness, and the reserved deck name rule. Validate new writes on the server. For existing rows only, allow an otherwise valid organization read to identify a whitespace-only name for [explicit repair](Design.md#sprint-31-recovery-and-refresh). Do not accept that name in a write receipt, hide the row, change IDs, or persist a fallback label. **FIX-08 — Legacy uniqueness:** Per-type create and rename conflict checks compare the new normalized key with existing stored keys trimmed by PostgreSQL `btrim` using the same explicit boundary-character set, excluding only the row being edited. Existing comparison keys, IDs, links, and timestamps remain untouched; duplicates return `409 NAME_CONFLICT` without an automatic rewrite or migration.
- **FIX-05 — Assignment input:** At the HTTP boundary for `PUT /api/flashcards/{id}/organization`, require both properties. Only `deckId` may be explicitly `null`. Accept positive JSON integer IDs only; reject coercion from decimals, strings, or booleans and reject missing properties before replacing any links. Keep `categoryIds` a non-null array of distinct positive integer IDs. Use the existing `400 INVALID_REQUEST` or `400 VALIDATION_ERROR` envelope as appropriate; well-formed missing references remain `404`. Scope the change to organization assignment, not global JSON parsing.
- **FIX-06 / FIX-07 — Collection refresh and snapshot compatibility:** After confirmed assignment replacement, refetch `GET /api/flashcards` with the current `q` and `GET /api/organization`. Both reads include an additive `cardSetVersion`: a SHA-256 digest of the sorted card-ID roster, independent of search and assignments. The organization read computes it in the same repeatable-read transaction as its assignment data. Associate both results with the current view and ignore superseded responses. Do not calculate scoped counts, membership, or scoped Study sessions from mismatched `cardSetVersion` values. A mismatch triggers at most one automatic paired read-only refresh; if the roster still differs, offer explicit read-only retry and keep the confirmed write distinct. If one read fails, separate the confirmed write notice from read recovery; retry reads only. No polling or promise of live cross-tab updates. `/study` without scope remains independent of organization.

## Sprint 3 organization contract

**Implemented in Sprint 3 ([US-15–US-19](Sprint.md#sprint-3-backlog)).** Keep the loopback-only stack, the seven-field flashcard requests and responses, the unfiltered count and text search contract, and the AI generation and batch receipt contracts unchanged. Organization is PostgreSQL data, not browser storage, and never goes to DeepSeek.

### Flyway V3

- Leave V1 and V2 untouched. Add `folders`, `decks`, and `categories` with `BIGINT GENERATED ALWAYS AS IDENTITY` IDs, display names, non-blank `CHECK` constraints, and database-enforced unique `comparison_key` columns per type. Reject any ISO control character (`Character.isISOControl` / Unicode category `Cc`) anywhere in the raw input before trimming, then trim surrounding non-control Unicode whitespace (`String.strip()`), enforce `1–80` Unicode code points (`codePointCount`, not UTF-16 `char` length/`@Size`), and preserve display spelling and tone marks. For comparison, lowercase with `Locale.ROOT` and normalize to NFC; size `comparison_key` (and `name`) as `TEXT` or `VARCHAR(255)` — never `VARCHAR(80)` — because `Locale.ROOT` lowercasing and normalization can expand length (such as `İ`). Deck names are unique across folders; reserve the comparison key `'unfiled'` for deck names in both Java validation (`400 VALIDATION_ERROR` with `fieldErrors.name`) and PostgreSQL (`CHECK (comparison_key <> 'unfiled')` on `decks`).
- Add nullable `decks.folder_id → folders.id` and `flashcards.deck_id → decks.id` with `ON DELETE SET NULL`. A null folder means a top-level deck; a null deck means Unfiled. Add `flashcard_categories(flashcard_id, category_id)` with a composite primary key. Cascades from card or category deletion remove corresponding join rows only. Index both nullable foreign keys and the category-first join lookup `(category_id, flashcard_id)`.
- Do not rewrite existing cards or seed groups. Existing cards retain IDs, content, language, timestamps, and order and start with no assignments. New manual and atomic AI batch saves do likewise. Ordinary content updates must preserve assignment; organization writes must not modify `flashcards.created_at`, `flashcards.updated_at`, vocabulary fields, or collection order.
- Use the existing migrator and runtime roles. Test both a clean install and a dedicated Testcontainers populated V2 → V3 upgrade (migrating to V2, inserting Unicode cards as `flingocard_app`, upgrading to V3 as `flingocard_migrator`, and verifying preserved rows). Verify table ownership and runtime privileges across all six V3 tables (`categories`, `decks`, `flashcard_categories`, `flashcards`, `flyway_schema_history`, `folders`), including continued denial of Flyway metadata access. Document `pg_dump` / `pg_restore` backup and restore instructions in the [startup guide](../README.md) before upgrading the learner database; do not reset its volume.

### REST endpoints

| Method and path | Request and response |
| --- | --- |
| `GET /api/organization` | `200` with `{folders, decks, categories, assignments, cardSetVersion}` in deterministic order (`comparison_key ASC, id ASC` for groups; `flashcard_id ASC` for assignments; ascending sorted `categoryIds`). Groups contain `id` and `name`; decks also contain nullable `folderId`. Assignments contain `flashcardId`, nullable `deckId`, and distinct `categoryIds`. Omit cards with no assignments. `cardSetVersion` hashes the same sorted full card-ID roster as `GET /api/flashcards`, in the same repeatable-read transaction as the assignments. New collections return empty arrays with the empty-roster digest. |
| `POST /api/folders`, `/api/decks`, `/api/categories` | Accept `{name}` or `{name, folderId}` for decks. Return `201` and the created group. |
| `PUT /api/folders/{id}`, `/api/decks/{id}`, `/api/categories/{id}` | Replace editable group properties; exclude the target `id` (`comparison_key = ? AND id <> ?`) in uniqueness checks so self-renames and deck moves succeed. Return `200` and the saved group. A null `folderId` moves a deck to the top level. |
| `DELETE /api/folders/{id}`, `/api/decks/{id}`, `/api/categories/{id}` | Apply the non-destructive relationship rules in one transaction. Return `204` with no body. |
| `PUT /api/flashcards/{id}/organization` | Require `{deckId, categoryIds}` with non-null `categoryIds`, no `null` elements, no duplicates, and positive IDs. Validate every reference and execute `UPDATE flashcards SET deck_id = ?`, `DELETE FROM flashcard_categories WHERE flashcard_id = ?`, and `INSERT` new join rows in deterministic SQL order inside one `@Transactional` method without changing `created_at` or `updated_at`; `{deckId:null, categoryIds:[]}` clears the assignment and returns `200` with `{"flashcardId": id, "deckId": null, "categoryIds": []}`. |

Use the existing Cookie CSRF flow, `404 NOT_FOUND` for missing or non-numeric path IDs, and uniform `ApiError`. Return `400 VALIDATION_ERROR` (with `fieldErrors`) for invalid input, reserved deck name `Unfiled`, or missing/null/duplicate/non-positive `categoryIds` (or non-positive `deckId`), `404 NOT_FOUND` for missing targets or references (including concurrent foreign-key deletion PostgreSQL SQLState `23503`), and `409 NAME_CONFLICT` with `fieldErrors.name` for duplicate group names (including PostgreSQL unique violation SQLState `23505`, while other non-validation errors retain `fieldErrors: {}` and unexpected database/trigger failures return `500 INTERNAL_ERROR`). Rejected replacements must leave the original assignment intact. Keep form edits on rejection. In the frontend API client, every Sprint 3 write must use `redirect: 'error'`, verify the exact expected status (`201`, `200`, or bodyless `204`) and response JSON shape, and throw `UnconfirmedWriteError` on lost connections, redirects, unexpected statuses, or malformed bodies; report uncertain outcomes as unconfirmed with a read-only refresh to check it, and never automatically resend a write. Refresh a rejected CSRF token only on the next deliberate attempt.

### Shared Browse and Study membership

Load organization separately with bounded queries (`GET /api/organization`); do not add per-card requests. Use `GET /api/flashcards?q=…` for ordered text matches and the unfiltered collection total. `/study` (Study all, when `scope` is omitted) must **not** call `GET /api/organization`, keeping unfiltered Study independent of organization read failures. Parse `?scope=` strictly: accept only `unfiled` or `^(deck|folder|category):([1-9]\d*)$` with a safe positive integer, treating empty `?scope=`, duplicate `?scope=`, `?scope=all`, leading zeros, or malformed values as an invalid scope rather than falling back to all cards or Study all. Build lookup maps once and use the same membership logic for Browse and scoped Study. Folder membership comes from its decks. Derive group counts from assignments, clamping Unfiled at `Math.max(0, total - assignedToDeckCount)`. Intersection with search results preserves card order.

For scoped Study, read cards without `q` and use only the requested membership. Ignore superseded requests, refresh both `GET /api/flashcards` and `GET /api/organization` after card create/delete as well as confirmed organization changes, keep Create/Edit/Delete returning to unfiltered `/flashcards`, and distinguish malformed or missing scopes from valid empty groups. A failed organization read blocks scoped views and assignment until retry, not unfiltered CRUD, text search, or Study all. See the [Sprint 3 screen behavior](Design.md#sprint-3-organization-and-scoped-study).

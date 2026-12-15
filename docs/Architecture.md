# FlingoCard — Application architecture

**Decision:** Option C with Docker Compose for PostgreSQL only. **Status:** Architecture selected; implementation has not started.

[Product requirements](PRD.md) · [Screen behavior](Design.md) · [Implementation sequence](Sprint.md) · [Working agreements](Agents.md)

## System boundaries

React + Vite and the Java 21 Spring Boot REST API run natively on the host. Docker Compose runs only PostgreSQL, with development and test databases in one local container. Only the backend accesses saved cards. After dependencies and the database image are downloaded, Sprint 1 requires no external services.

```text
Browser: React + Vite                    127.0.0.1:5173
  │  /api/*  JSON over HTTP (Vite development proxy)
  ▼
Spring Boot REST API                     127.0.0.1:8080
  FlashcardController → FlashcardService → FlashcardRepository
                                              │
                                   Spring Data JPA / Hibernate
                                              │ PostgreSQL JDBC
                                              ▼
Host loopback                            127.0.0.1:5432
  └─ Docker Compose: postgres            container port 5432
       ├─ flingocard                     development
       ├─ flingocard_test                tests only
       └─ postgres_data                  named volume for both databases
```

| Area | Technology and responsibility |
| --- | --- |
| Frontend | React, Vite, npm, Bootstrap 5 CSS and local styles. React owns navigation, forms, feedback, and in-memory study state. |
| Backend | Java 21, Maven wrapper, Spring Boot Web with Spring MVC REST controllers, Jakarta Bean Validation, Spring Security for CSRF, and embedded Tomcat. Build an executable JAR. |
| Persistence | Spring Data JPA, Hibernate, PostgreSQL JDBC driver, and the Spring Boot-managed connection pool. Services own transactions. |
| Verification | Vitest and React Testing Library for the UI; JUnit, MockMvc, and an isolated local PostgreSQL database for Java and persistence tests. |

The browser uses relative `/api` URLs. In development, Vite proxies them to Spring Boot without stripping `/api`. Keep the browser on one origin and bind both servers to `127.0.0.1`. Do not enable wildcard CORS. Browser routes are handled by React, not by Java. No public deployment is in scope.

## Planned project layout

Keep the five planning documents at the project root. Create the application directories only when implementation begins.

```text
FlingoCard/
  frontend/
    package.json, package-lock.json, vite.config.js
    src/
      App.jsx                         browser routes
      pages/                          collection, editor, study
      components/                     shared form, card, delete confirmation
      services/api.js                 JSON requests, CSRF, error mapping
      styles/                         local styles
  backend/
    pom.xml, mvnw, mvnw.cmd
    src/main/java/com/flingocard/
      FlingoCardApplication.java
      controller/                     REST endpoints and exception mapping
      dto/                            FlashcardRequest, FlashcardResponse, list and error bodies
      service/FlashcardService.java   rules, normalization, transactions
      repository/FlashcardRepository.java
      model/Flashcard.java            JPA entity
      config/                         local web and security configuration
    src/main/resources/application.properties
    src/test/                         service, HTTP, PostgreSQL integration tests
  docker-compose.yml                  one service: postgres
  .env.example                        placeholders for local database settings
  .gitignore                          exclude .env and local secrets
  database/
    init/                             first-run role and database creation
    migrations/001_initial_schema.sql versioned PostgreSQL schema
```

## Browser routes and data flow

| React route | Responsibility | API use |
| --- | --- | --- |
| `/` | Open the collection. | Navigate to `/flashcards` in the client. |
| `/flashcards` | Browse, expand details, search, and confirm deletion. | Fetch the list, optionally with `q`. Details use the loaded record. |
| `/flashcards/new` | Open a blank six-field editor. | POST a new card. |
| `/flashcards/:id/edit` | Reuse the editor with saved values, including on direct navigation. | GET one card, then PUT the complete edited card. |
| `/study` | Load a new, unfiltered session. | GET all cards without `q`. No request per flip, move, or shuffle. |

A successful save or deletion returns the learner to the unfiltered collection. React fetches the latest list and announces the result. The REST API returns data or a status code, never a page redirect. Refreshing a screen repeats a read, not the last write.

## REST contract

Use JSON with camelCase keys. Send `Content-Type: application/json` for request bodies. The API accepts only the six editable fields on card writes. The path identifies the target for updates and deletions.

| Method and path | Successful response |
| --- | --- |
| `GET /api/health` | `200` with `{"status":"ok"}`. This checks the API process, not database readiness. |
| `GET /api/csrf` | `200` with the Spring CSRF token and header name for this browser session. Do not cache this response. |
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

1. Trim surrounding whitespace in the request DTO before validation. Use `@NotBlank` for the three required values and `@Size` for the [field limits](PRD.md). Map missing or blank optional text to `null`. PUT replaces all six editable values.
2. In a transactional service method, load the existing entity for PUT or DELETE. Apply changes only to that record. Commit before returning success, and roll back failed writes.
3. Return `400` for an invalid request, `403` for a missing or invalid CSRF token, `404` for a missing card, and `503` when the database is unavailable. Return safe JSON errors without SQL, credentials, or stack traces. Use the same error shape for security and controller failures.

```json
{
  "code": "VALIDATION_ERROR",
  "message": "Check the highlighted fields.",
  "fieldErrors": { "pronunciation": "Enter the Pinyin for this word." }
}
```

The React API client handles errors centrally. Preserve form values on failure, match field errors by JSON key, and never treat a failed list request as an empty collection. Prevent duplicate submissions. If the connection drops before a write is confirmed, do not replay it automatically: let the learner check the collection first.

### Local request protection

There is no sign-in in Sprint 1. Spring Security should allow access without a login page while retaining CSRF checks for POST, PUT, and DELETE. Have the client request `GET /api/csrf` before the first write, keep the returned token in memory, and send it in the named header with the same session cookie. The session carries CSRF state, not learner accounts or study progress. Render vocabulary as text, not HTML.

## Local PostgreSQL with Docker Compose

Use Docker with Compose v2. A native PostgreSQL installation is not required. The planned Compose service `postgres` uses the official `postgres:17` image, publishes `127.0.0.1:5432:5432`, and mounts the named volume `postgres_data` at `/var/lib/postgresql/data`. Add a `pg_isready` health check so the host can wait for PostgreSQL before starting Spring Boot.

### First run and daily use

1. From the project root, copy `.env.example` to an untracked `.env` and supply private bootstrap, application, and test passwords. Pass only the required variables into the database container. Never use the bootstrap administrator as an application login.
2. Run `docker compose up -d --wait postgres` from the project root. Mount `database/init/` read-only at `/docker-entrypoint-initdb.d/`. On an **empty volume only**, these scripts create the UTF-8 databases `flingocard` and `flingocard_test` and their separate restricted roles. Editing `.env` or an initialization script does not update an existing cluster.
3. Apply pending SQL migrations separately to both databases as described below. A healthy container means PostgreSQL accepts connections, not that the application schema is ready. Start Spring Boot and Vite on the host after migration.
4. For routine shutdown, stop the host processes and run `docker compose down`. The named volume survives container removal. Use the same startup command to reconnect to that volume. **Do not use `docker compose down -v` for routine shutdown or testing:** it removes both databases. The volume is not a backup.

### Host connection and schema

The host API connects through `127.0.0.1`, not the Compose service name. If host port 5432 is occupied, choose a free loopback port and adjust both development and test JDBC URLs. Set these variables explicitly in the backend shell or IDE; Compose does not export its `.env` to a native Java process.

| Variable | Development setting |
| --- | --- |
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://127.0.0.1:5432/flingocard` |
| `SPRING_DATASOURCE_USERNAME` | `flingocard_app` — a dedicated, non-superuser application role |
| `SPRING_DATASOURCE_PASSWORD` | Password supplied privately on the developer's machine |

1. Verify that `flingocard_app` can access only the development database and `flingocard_test_app` only `flingocard_test`. The test profile uses `jdbc:postgresql://127.0.0.1:5432/flingocard_test` and separate credentials. Neither application role should own the databases.
2. Apply the numbered SQL migrations in order to each database using the schema owner. Grant the application role only the schema, table, and identity-sequence access it needs. Never run schema setup or fixture resets from the React client.
3. Configure `spring.jpa.hibernate.ddl-auto=validate` and `spring.jpa.open-in-view=false`. Do not let the application recreate the schema at startup. Configure the test profile with its own connection settings; fail before fixture cleanup if the target is not `flingocard_test`.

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
- **Search (US-07):** Trim `q`. An absent or blank query returns everything. For a nonblank query, the Java service filters the ordered list using literal substring matching on `term`, `pronunciation`, and `meaning` separately. For comparison only, lowercase both sides with `Locale.ROOT`, normalize to Unicode NFD, and remove combining marks. Keep internal spaces and treat `%` and `_` literally. Return the original text and the pre-filter count.
- **Why not just `ILIKE`?** Case-insensitive matching alone does not remove tone marks. The comparison above finds `xuéxí` with `xuexi` without a PostgreSQL extension. It also folds `ü` to `u` for search only. Test both the match and the unchanged stored value `lǜ`.
- **Study:** React keeps a snapshot of all saved cards, the current index, and the visible face in memory. Start on the first front, hide the answer on every move, and stop at either end. Shuffle a copy if enabled. Empty lists have no active index. A new session fetches the latest cards and discards previous progress.

## Sprint 2 extension point

Later, `POST /api/ai/generate` can return **unsaved drafts** matching the six editable fields. The Java backend will own provider calls and secrets. React will let learners review, edit, and select drafts before using the usual validated save path. Do not add a generator endpoint, SDK, provider credentials, or an AI button in Sprint 1.

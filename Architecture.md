# FlingoCard — Application architecture

**Status:** Proposed implementation for Sprint 1. This is a build plan, not a running application.

[Product requirements](PRD.md) · [Screen behavior](Design.md) · [Implementation sequence](Sprint.md) · [Working agreements](Agents.md)

## One application, one database

Use Java 21 and Maven to build a single Spring Boot application. Spring MVC and Thymeleaf serve the pages. Spring Data JPA persists cards in MySQL 8. Bootstrap 5 and a small local stylesheet handle layout. Vanilla JavaScript handles study interactions and the delete confirmation. No separate frontend server, JSON API, or AI provider is needed.

```text
Browser  ── GET pages / POST forms ──►  Spring MVC controllers
   ▲                                            │
   │                                      FlashcardService
   │                                            │
   └──────── rendered Thymeleaf views     FlashcardRepository
                                                │
                                           MySQL 8
```

**Why this split?** A save must survive a restart, so the server owns validation and persistence. A flip only changes what the learner can see, so it stays in the browser. Flipping and navigating should work without a request per card.

## Planned structure

Use `com.flingocard` as the root package. Keep the entry point above the other packages so Spring can discover them.

```text
src/main/java/com/flingocard/
  FlingoCardApplication.java
  controller/FlashcardController.java   collection, search, create, edit, delete
  controller/StudyController.java       initial unfiltered study view
  form/FlashcardForm.java               the six editable fields and validation
  model/Flashcard.java                  persistence entity
  service/FlashcardService.java         normalization, lookup, transactional writes
  repository/FlashcardRepository.java   ordered reads and optional search
src/main/resources/
  templates/flashcards.html             collection and inline details
  templates/flashcard-form.html         shared create/edit form
  templates/study.html                  one active prompt and its answer
  static/css/                           local styles
  static/js/                            study controls and confirmation behavior
  application.properties                local defaults, no credentials
src/test/java/com/flingocard/            tests mirroring the relevant packages
```

Use the Spring Boot dependency set for MVC, Thymeleaf, Data JPA, Bean Validation, MySQL Connector/J, and tests. Pin a Java 21-compatible stable Spring Boot release and generate the Maven wrapper at project setup. Serve assets locally so study does not depend on third-party services.

## HTTP contract

These are server-rendered page and form routes. Write operations never use GET.

| Method and route | Purpose | Successful result |
| --- | --- | --- |
| `GET /` | Entry point | Redirect to `/flashcards`. |
| `GET /flashcards` | List cards, optionally filter with `?q=...` | Render the collection with matching cards and total count. |
| `GET /flashcards/new` | Start creating | Render the empty form. |
| `POST /flashcards` | Validate and insert | Redirect to `/flashcards` with a creation message. |
| `GET /flashcards/{id}/edit` | Load the selected card | Render the populated form. |
| `POST /flashcards/{id}` | Validate and update an existing card | Redirect to `/flashcards` with a save message. |
| `POST /flashcards/{id}/delete` | Remove the confirmed card | Redirect to `/flashcards` with a deletion message. |
| `GET /study` | Start a new session | Render all cards in default order or the empty state. |

Reading the full card uses **Details** in the collection, not a separate detail route. The delete confirmation is a user-interface step, not a second write endpoint.

### Write path and failure behavior

1. Bind only the six editable fields to `FlashcardForm`. Normalize surrounding whitespace before validating. Use `@NotBlank` on required fields and `@Size` for the limits below. Blank optional text becomes `null`.
2. If validation fails, render the same form with the submitted values and field errors. Do not write or redirect.
3. For an update or delete, load the record by the path ID inside the write transaction. Never bind an ID from the form or create a new entity to handle a missing update. For a valid edit, replace all six editable values so clearing an optional field works.
4. Commit once, then use Post/Redirect/Get with a one-time success message. Refreshing the collection repeats a read, not the write.
5. Return a friendly 404 for a missing card. On a database failure, roll back and show a retryable error, retaining any submitted draft. A failure to load cards must not appear as an empty database. Do not return exception details or credentials to the browser.

## Storage contract

Use one application table, `flashcards`, with `utf8mb4` and the MySQL 8 `utf8mb4_0900_ai_ci` collation. Provide an initial SQL schema at implementation time, apply it once to a local database, then let Hibernate validate the schema at startup. Do not recreate tables on restart.

| Column | MySQL type | Rule |
| --- | --- | --- |
| `id` | `BIGINT` | Primary key, auto-increment. |
| `term` | `VARCHAR(255)` | Required. Hanzi in Sprint 1. |
| `pronunciation` | `VARCHAR(255)` | Required. Pinyin in Sprint 1. |
| `meaning` | `VARCHAR(255)` | Required. English in Sprint 1. |
| `example_sentence` | `TEXT` | Nullable, 1,000-character form limit. |
| `sentence_translation` | `TEXT` | Nullable, 1,000-character form limit. |
| `notes` | `TEXT` | Nullable, 2,000-character form limit. |
| `language_code` | `VARCHAR(15)` | Required, set by the server to `zh-Hans` on creation. |
| `created_at` | `DATETIME(6)` | Required, UTC by convention, immutable after insert. |
| `updated_at` | `DATETIME(6)` | Required, UTC by convention, set on insert and update. |

Use application-managed timestamps and configure the database connection consistently for UTC. Keep names language-neutral so the first three columns can later describe other writing systems. Do not put a unique constraint on `term`.

### Reads and search

- Default order: `created_at DESC, id DESC`. Use this for both the collection and the initial study list. Editing must not reorder cards.
- A blank or missing `q` returns the full collection. If search ships, trim the query and match a literal substring in `term`, `pronunciation`, or `meaning`. Use bound parameters and escape wildcard characters so `%` and `_` are literal. Keep the total count independent of the filter.
- The chosen collation makes matching case- and accent-insensitive without modifying stored text. Verify `xuexi` → `xuéxí` against MySQL itself. This forgiving search may also match `u` and `ü`; the saved answer must preserve the distinction.
- One small personal collection can be loaded in full. Revisit pagination and study batching only if actual collection sizes make this slow.

### Study state

Render the ordered cards as escaped text. Keep the current order, zero-based index, and whether the answer is visible in memory for this page only. Do not expose hidden or inactive content to assistive technology.

| Event | State change |
| --- | --- |
| Load | For zero cards, render the empty view and skip initialization. Otherwise start at index 0 with the answer hidden. |
| Flip | Toggle the current answer. No server write. |
| Previous / Next | If the target index exists, change index and hide the answer. Otherwise leave state unchanged. |
| Shuffle (optional) | Apply Fisher–Yates to a copy of the session order. Return to index 0 with the answer hidden. Never reorder stored records. |
| Reload or start again | Fetch the latest collection. Discard the previous session state. |

## Local operation and safeguards

- Bind the web server to `127.0.0.1`. Use a dedicated local MySQL database and a non-root application user. Supply `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, and `SPRING_DATASOURCE_PASSWORD` through the environment. Keep test data and credentials separate.
- No accounts or sign-in in this release. Retain CSRF protection for all POST forms, for example through a minimal Spring Security configuration permitting local page access without login while keeping CSRF enabled. A confirmation prompt is not a substitute for server protection.
- Treat typed and generated vocabulary as plain text. Use escaped Thymeleaf output and text-only DOM updates. Never execute or render user-supplied markup. Do not log form bodies or secrets.
- Verify validation and mapping in service tests, routes and redirects with MockMvc, and Unicode, search, and persistence against an isolated MySQL 8 schema. See the [acceptance matrix](Sprint.md) for the manual checks.

## Sprint 2 extension point

Introduce a generator only when Sprint 2 begins. It should return **unsaved drafts** with the same six fields as the manual form. Let the learner review the generated content, then submit only selected drafts through the existing validation and creation path. Keep provider credentials and calls on the server. Provider timeouts or invalid responses must not change stored cards or block manual CRUD.

Do not add AI dependencies, provider-specific columns, background jobs, or placeholder endpoints in Sprint 1.

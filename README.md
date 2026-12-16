# FlingoCard

A local Mandarin flashcard collection. Create, browse, search, edit, and delete cards. Study shows a Hanzi prompt first so you can recall the Pinyin and meaning before revealing them. Optional examples, example Pinyin, translations, and notes appear in card Details and after revealing an answer.

**Available now:** [Sprint 1](docs/Sprint.md#sprint-1-record), [Sprint 2](docs/Sprint.md#sprint-2-record), [Sprint 2.1 stabilization](docs/Sprint.md#sprint-21-verification), [Sprint 3](docs/Sprint.md#sprint-3-verification), and [Sprint 3.1 stabilization](docs/Sprint.md#sprint-31-verification) are complete. Manual collection management, search, Study, and group organization run completely offline with no account or AI key required. Optional Sprint 2 AI draft generation is **disabled by default** (`FLINGOCARD_AI_ENABLED=false`) and lets you request 1–5 editable Mandarin drafts, review and exclude cards in memory, and save only your selection in one PostgreSQL transaction.

Sprint 3 adds one-level folders, single-deck membership, reusable categories, **Manage groups** (`/organize`), inline per-card organization, and group-scoped Browse and Study while keeping **Study all** and all manual and AI save flows unchanged (new cards start **Unfiled** with no categories). Sprint 3.1 hardens group-name Unicode trimming, rejects new names equivalent to legacy whitespace-padded rows, and supports non-destructive repair of pre-existing blank groups. It enforces strict JSON integer/key validation on card organization updates without changing saved cards, and refreshes visible flashcards, group counts, and scoped Study from a compatible card roster after saving, with one bounded read-only reconciliation if another client changes the collection mid-refresh.

Sprint 2.1 keeps that workflow and fixes three reliability defects: Enter in a draft editor never submits the batch, malformed or uncertain save responses remain **unconfirmed** with edits preserved and **Check collection** available, and a response body that stalls past the deadline reports `504 AI_TIMEOUT`. Saving still requires an explicit button activation and never retries automatically.

## Run locally

You need **JDK 21**, **Node.js 22.22+ or 24 LTS** with npm, and **Docker with Compose**. The Maven wrapper downloads Maven on first use. PostgreSQL is the only container; the API and frontend run on the host. The browser uses system fonts. If Hanzi appears as empty squares on a minimal Linux installation, install a CJK font such as `fonts-noto-cjk` (Debian/Ubuntu) and restart the browser.

1. From the project root, copy `.env.example` to `.env`. Fill in `POSTGRES_PASSWORD`, `SPRING_FLYWAY_PASSWORD`, and `SPRING_DATASOURCE_PASSWORD` with different private values, for example by running `openssl rand -hex 24` once for each. Then start PostgreSQL:

   ```sh
   docker compose up -d --wait postgres
   ```

2. Start the API from the root in one shell. This exports the same settings to Java that Compose used for database initialization. Use a shell-compatible `.env` (hex passwords need no quoting).

   ```sh
   set -a
   . ./.env
   set +a
   cd backend
   ./mvnw spring-boot:run
   ```

   On Windows, set the five `SPRING_*` variables from `.env` in your shell or IDE and use `mvnw.cmd`.

3. Open another terminal at the project root and start Vite:

   ```sh
   cd frontend
   npm ci
   npm run dev
   ```

Open [FlingoCard](http://127.0.0.1:5173/) and add a card. [Health through Vite](http://127.0.0.1:5173/api/health) checks the API process; [the collection response](http://127.0.0.1:5173/api/flashcards) also checks the database path. If port `8080` is occupied, run the API with `SERVER_PORT=18080` and set `FLINGOCARD_API_TARGET=http://127.0.0.1:18080` in the Vite shell before `npm run dev`. Keep both servers on loopback.

To shut down, stop the native processes and run `docker compose down` from the project root. The volume keeps the collection. Do not add `-v`. Database initialization runs only on an empty volume; editing `.env` does not change passwords on existing database roles.

### Backup and restore (`pg_dump` / `pg_restore`)

Before upgrading an existing `postgres_data` collection (such as applying Flyway `V3` to an existing V2 database) or moving machines, create a PostgreSQL custom-format backup while the `postgres` container is running:

```sh
docker compose exec -T postgres pg_dump -U flingocard_migrator -Fc flingocard > flingocard-backup.dump
```

Wait for `docker compose up -d --wait postgres` before running `pg_dump`, and store `.dump` files outside Git. To restore that backup into a fresh, empty database instance (with roles already provisioned by `database/init/01-provision-flingocard.sh`), restore using the schema-owner role without resetting a collection you still need:

```sh
docker compose exec -T postgres pg_restore -U flingocard_migrator -d flingocard --no-owner < flingocard-backup.dump
```

Never run `docker compose down -v` unless you intend to discard `postgres_data` permanently after verifying a backup.

## Verify changes

| Where | Command | What it checks |
| --- | --- | --- |
| `backend/` | `./mvnw verify` | Java API, validation, strict assignment JSON parsing, Cookie CSRF, AI request/parser/provider contracts (`fake-ai` & mock HTTP, strictly offline without a key), atomic batch and card-organization rollback, group CRUD/Unicode uniqueness/deletion safety, and Flyway V1–V3 / populated V2 → V3 upgrade + privilege checks against ephemeral PostgreSQL 17. Requires a running Docker daemon, not the development database. |
| `frontend/` | `npm ci`, then `npm test` and `npm run build` | Component, organization, scoped Browse/Study, draft-review, recovery, and API-client regressions, TypeScript checking, and the Vite production build. |

The Vite build and executable backend JAR are separate; serving the bundled frontend from the JAR is not part of these releases. Manual CRUD, search, and Study need no internet connection at runtime once the container image, dependencies, and tools are installed. First-time setup and test image pulls may need internet access.

## Optional AI draft generation

AI draft generation stays disabled by default (`FLINGOCARD_AI_ENABLED=false`, empty `DEEPSEEK_API_KEY=` in `.env.example`) so FlingoCard works without credentials or outbound network access. Keep `FLINGOCARD_AI_ENABLED` and `DEEPSEEK_API_KEY` strictly in backend environment variables or untracked `.env` — never add provider secrets or `FLINGOCARD_AI_*` flags to `frontend/` or `VITE_*`. Missing or blank credentials never prevent startup.

### Modes

| Mode | Backend configuration | External network |
| --- | --- | --- |
| Disabled (default) | `FLINGOCARD_AI_ENABLED=false` (no key needed) | None. **Generate drafts** is hidden; direct visits to `/flashcards/generate` offer manual card creation. |
| Deterministic offline fake (`fake-ai`) | Start the backend with `SPRING_PROFILES_ACTIVE=fake-ai` (for example `SPRING_PROFILES_ACTIVE=fake-ai ./mvnw spring-boot:run`) and either unset `FLINGOCARD_AI_ENABLED` or set `FLINGOCARD_AI_ENABLED=true` | None. Returns deterministic synthetic drafts (`菜单`, `茶`, `米饭`, etc.) and scripted edge-case fixtures without calling DeepSeek. *(Note: if `.env` sets `FLINGOCARD_AI_ENABLED=false`, override it to `true` when running `fake-ai`.)* |
| Live DeepSeek (`deepseek-flash`) | Set `FLINGOCARD_AI_ENABLED=true` and `DEEPSEEK_API_KEY=<your-key>` in untracked `.env`, source `.env` into the backend shell, and start without `fake-ai` | Calls `https://api.deepseek.com/chat/completions` (`deepseek-flash`, `response_format: json_object`, `thinking: disabled`) only when you explicitly click **Generate drafts**. |

### Privacy, limits, and disablement

- **Data sent:** Opening the app or typing never calls the model. Only when you explicitly submit on `/flashcards/generate` are your prompt (up to 500 characters) and FlingoCard's fixed generation instructions sent to DeepSeek (`api.deepseek.com`, servers in China). Saved flashcards, search queries, and review edits are never sent. DeepSeek may retain or use API inputs under its Open Platform terms, and requests draw from your configured prepaid API balance (set a small top-up ceiling such as $5). Prompts and unsaved drafts stay in React memory only and clear on discard, navigation, or refresh.
- **Usage & cost caps:** 500-character trimmed prompt max (`400` validation errors do not consume quota), **1–5 drafts** (`max_tokens: 2000`), **1 concurrent** generation, **5 requests per rolling 60 seconds**, **10-second** connect timeout, a **30-second** overall response deadline covering headers and the complete body, and **0 automatic retries** across generation and saving.
- **Disabling AI cleanly:** Set `FLINGOCARD_AI_ENABLED=false` (or remove `DEEPSEEK_API_KEY` / stop using `fake-ai`) and restart the backend. Existing flashcards, search, and Study continue offline normally.

### Troubleshooting

- **`Generate drafts` does not appear or `/flashcards/generate` says unavailable:** Ensure the backend started with `FLINGOCARD_AI_ENABLED=true` and either `SPRING_PROFILES_ACTIVE=fake-ai` or a non-blank `DEEPSEEK_API_KEY`. Check `GET http://127.0.0.1:5173/api/ai/status` (`{"enabled":false}` means off/unconfigured).
- **Rate or concurrency limit (`429 AI_RATE_LIMITED`):** Wait until the in-flight request completes or up to 60 seconds after five provider-bound generation requests, or add a card manually.
- **Unusable response (`502 AI_INVALID_RESPONSE`), timeout (`504 AI_TIMEOUT`), or provider outage (`503 AI_UNAVAILABLE`):** Revise the prompt or create a card manually. In live mode, `503` may also reflect an invalid key (`401`), empty prepaid balance (`402`), or upstream `5xx` (details are intentionally withheld from the browser).
- **Stale security token (`403 CSRF_INVALID`) or unconfirmed save:** FlingoCard never replays failed POSTs automatically. Only the native **Save N cards** button submits a batch; Enter in a draft editor does not save. A documented validation error highlights the affected draft; a documented CSRF, invalid-request, or rollback error says “No cards were added.” Both keep the review intact. If the connection drops, the status is unexpected, or the receipt is unreadable, empty, the wrong count, or contains duplicate IDs, the review says **Save not confirmed** and “We couldn't confirm the save. Check your collection before trying again.” It keeps edits and selections and offers **Check collection** in a new tab. Check before deliberately saving again; after a `403`, the next manual attempt refreshes `/api/csrf` without replaying the write. A malformed `201` or unexpected `200` must not be treated as success or as proof that nothing was saved.
- **Database startup failure after changing `.env`:** `database/init/` scripts run only when `postgres_data` is empty. Keep existing passwords aligned with the initialized volume rather than running `docker compose down -v` on a collection you want to keep.

## Sprint 1 walkthrough

Use a fresh collection or cards you are willing to remove. For a disposable release check, use a separate Compose project and volume with its own loopback host port instead of testing against a collection you want to keep.

1. Create `学习 · xuéxí · to study`, optionally adding `我每天学习中文。`, `Wǒ měitiān xuéxí Zhōngwén.`, and `I study Chinese every day.` Then create `水 · shuǐ · water`. Water should appear first.
2. Search for `学`, `xuexi`, or `STUDY`. Refresh and confirm the query survives. Clear the filter, or choose **Study all** directly to study the whole collection.
3. In Study, reveal the answer, then move to the next card. Its answer starts hidden. With no controls focused, Space flips the card and Left/Right move. **Shuffle** starts at the first prompt of a new order and never changes the saved collection.
4. Edit a note and save. Stop the native processes and run `docker compose down` without `-v`, then restart using the steps above. The correction should still be there. Cancel a deletion before confirming it, then verify only the named card disappears.

## Sprint 2 walkthrough (offline `fake-ai`)

Start PostgreSQL, run the backend with `SPRING_PROFILES_ACTIVE=fake-ai` and `FLINGOCARD_AI_ENABLED=true`, and start Vite (`npm run dev`). Seed a disposable collection with a single saved card, `水 · shuǐ · water`.

1. Open `/flashcards`, verify **Generate drafts** sits beside **New flashcard**, and open **Generate drafts**. Read the inline DeepSeek notice above the submit button.
2. Enter `"Give me five beginner words for ordering lunch."` and click **Generate drafts**. Review the three returned drafts (`菜单 · càidān · menu`, `茶 · chá · tea`, `米饭 · mǐfàn · cooked rice`), expand **Edit draft 3** to tweak its meaning or notes, and uncheck **Include draft 2** (`茶`).
3. Press Enter in an edited draft field; it should only move the caret or accept the IME candidate, never send a batch. Then click **Save 2 cards**. You should return to `/flashcards` with `"2 flashcards added."` and `3 cards` (`米饭`, `菜单`, `水`). Reload the page to confirm the edited words and tone marks survive with no duplicate save.
4. Choose **Study all 3** and step through the cards alongside `水`. Then open **Generate drafts** again, generate `"five-card"`, and click **Discard drafts** — confirm the collection count stays `3 cards`.
5. Stop the backend and restart it without `fake-ai` (`FLINGOCARD_AI_ENABLED=false`). Confirm **Generate drafts** disappears and creating, searching, and studying cards still work offline.

## Sprint 3 walkthrough (offline organization and scoped Study)

Use disposable data or cards you are willing to organize. With PostgreSQL, backend, and Vite running:

1. Open `/flashcards` and follow **Manage groups** (`/organize`). Create folder **HSK 1**, then create **Lesson 1** and **Lesson 2** inside **HSK 1**, plus categories **Drinks** and **Nouns**. Try creating a deck named `Unfiled` or a case/accent equivalent duplicate: the inline field error rejects it while keeping your entry focused.
2. Return to `/flashcards` containing `水 · shuǐ · water`, `茶 · chá · tea`, and `绿 · lǜ · green` (leaving `绿` unfiled). On `水`, click **Organize**, assign deck **Lesson 1 · HSK 1** plus categories **Drinks** and **Nouns**, and save. On `茶`, assign **Lesson 2 · HSK 1** and **Drinks**. Refresh `/organize` and verify **HSK 1** reports `2 decks · 2 cards`.
3. In Browse, choose **Drinks (2)** from **Group**, type `shui`, and click **Search**. Only `水` appears under the matches while the action bar offers **Study Drinks (2)** with a note that it studies the full group. Open **Study Drinks (2)** to see `Study — Drinks`, a Hanzi-only front prompt, **Shuffle** scoped to those two cards, and **Back to my flashcards** restoring your filtered Browse view.
4. Browse **HSK 1 (2)**, **Lesson 1 · HSK 1 (1)**, and **Unfiled (1)**, test **Clear search** (keeps the group) and **All cards** (keeps your query), and verify **Study all** (`/study`) always covers all cards independently. Remove **Lesson 2** or **HSK 1** on `/organize` after confirming the non-destructive impact notice and verify no cards are lost.

See the [Sprint 1 acceptance matrix](docs/Sprint.md#acceptance-matrix), [Sprint 2 acceptance checks](docs/Sprint.md#sprint-2-acceptance-checks), [Sprint 2.1 acceptance checks](docs/Sprint.md#stabilization-acceptance-checks), and [Sprint 3 acceptance checks](docs/Sprint.md#sprint-3-acceptance-checks) for full verification details, or review [PRD](docs/PRD.md), [Design](docs/Design.md), [Architecture](docs/Architecture.md), and the [contributor guide](docs/Agents.md).

# FlingoCard — Product requirements

**Released:** Sprint 1, Sprint 2, Sprint 2.1 stabilization, Sprint 3, and Sprint 3.1 stabilization · **Audience:** An English-speaking beginner learning Mandarin Chinese

FlingoCard lets a learner turn words from a lesson into a personal set of flashcards. During Study, they see only the Chinese prompt until they choose to reveal the pronunciation and meaning. Manual entry remains available whether or not the learner uses AI.

[Sprint 2 stories](#sprint-2-stories) · [Sprint 3 stories](#sprint-3-stories) · [Screen design](Design.md) · [Architecture](Architecture.md) · [Sprint plan](Sprint.md) · [Contributor guide](Agents.md)

## What counts as a successful first session?

After a lesson, a learner wants to remember **学习**. They save it with **xuéxí** and **to study**, add **我每天学习中文。** as an example, and open Study. They try to recall the word before revealing the answer. If they spot a mistake, they can return to the collection, correct it, and study the corrected card. Their work survives an application restart.

The MVP is complete when that journey works with one local collection, without an account, a preloaded deck, or an AI service. The learner must also be able to remove a card without risking an accidental one-click deletion.

## Release boundary

| Release | Scope |
| --- | --- |
| Sprint 1 — shipped | Manual create, read, update, delete (CRUD); persistence; search; Study with reveal, navigation, position, shuffle, and shortcuts. |
| Sprint 2 — shipped | Optional AI suggestions from a word, topic, or request. Review up to five, edit or exclude drafts, and save the selection together. No automatic saves or edits to existing cards. |
| Sprint 2.1 — shipped | Stabilization: only a deliberate Save adds a batch, uncertain or malformed save responses are reported as unconfirmed, and stalled provider response bodies report a timeout. Existing fields, routes, provider, and atomic saving are unchanged. |
| Sprint 3 — shipped | Organize saved cards into decks, group decks in folders, label cards with categories, and browse or study one group offline. |
| [Sprint 3.1 — shipped](Sprint.md#sprint-31-verification) | Stabilize US-16–US-18: reject blank and legacy-equivalent group names consistently, recover pre-existing blank names without losing links, refuse malformed assignments without changing cards, and refresh counts, results, and scoped Study from a compatible card roster after saving. No new organization features. |
| Out of scope for Sprint 3 and 3.1 | Nested folders, cards shared across decks, bulk organization, assignment during manual creation or AI review, saved prompts and drafts, automatic duplicate removal, provider switching, accounts, other languages, quizzes, audio, spaced repetition, streaks, and analytics. |

### Sprint 3 stories

| ID | As a learner, I want to… | Observable result |
| --- | --- | --- |
| US-15 | Keep my collection when I upgrade. | Existing cards retain their content and order and appear under **Unfiled**. No setup or sample deck is required. |
| US-16 | Set up and manage groups for my lessons. | I can create, rename, and remove folders, decks, and categories, and move decks between folders or to the top level. Removing a group never removes any cards. |
| US-17 | File each card and label it by topic. | After saving, I can put the same card in one deck (or leave it Unfiled) and give it several reusable categories. Editing vocabulary does not reset its groups. |
| US-18 | Find vocabulary in a selected group. | I can browse Unfiled or one folder, deck, or category across refresh and browser history and search within it. Clearing text search does not clear the group. |
| US-19 | Practice one group without studying the rest. | The group’s Study action uses its complete membership, regardless of text search. **Study all** still uses the entire collection. Each visit starts fresh and records no scores or history. |

Folders contain decks only, with no nesting. A category can label cards in different decks or in Unfiled. Removing a folder moves its decks to the top level; removing a deck unfiles its cards without removing labels; removing a category only removes that label and its assignments. Existing cards and new manual or AI saves start Unfiled without categories. Verify these outcomes with the [Sprint 3 acceptance checks](Sprint.md#sprint-3-acceptance-checks).

## Local-first release constraints

- **Selected architecture:** React + TypeScript with Vite and the Java 21 Spring Boot REST API run natively on the learner's computer. Only local PostgreSQL runs in Docker Compose. Spring Data JPA, Hibernate, and Flyway connect the API to that local database. See [Architecture](Architecture.md) for the API and setup contract.
- FlingoCard serves one person on their own computer. The collection lives in PostgreSQL, not in browser storage. After initial dependency and container-image setup, manual CRUD, search, and Study must work without internet access, a hosted database, a model, or a cloud account. Only explicit draft generation may require an external provider.
- There is no sign-in or separation between learners. Keep the frontend, API, and database accessible only on the local machine. Do not publish this version as a shared service.

## What a learner enters

| Field | Required | Example | Maximum length |
| --- | --- | --- | ---: |
| Hanzi | Yes | 学习 | 255 |
| Pinyin | Yes | xuéxí | 255 |
| English meaning | Yes | to study | 255 |
| Example sentence | No | 我每天学习中文。 | 1,000 |
| Example sentence Pinyin | No | Wǒ měitiān xuéxí Zhōngwén. | 2,000 |
| Sentence translation | No | I study Chinese every day. | 1,000 |
| Notes | No | Also means “to learn.” | 2,000 |

- Trim surrounding whitespace. Reject blank required fields and overlong values without discarding the draft. Never silently truncate input.
- Preserve the learner's characters, tone marks, capitalization, and punctuation. Manual entry never guesses tones, generates Pinyin, translates, or corrects pasted text. In Sprint 2, only an explicit generation request may suggest these values. Validation checks structure and length, not linguistic accuracy.
- Each optional field stands alone. Omit empty sections when displaying a card. Accept repeated Hanzi because the learner may want separate cards for different meanings.
- Use Simplified Chinese (`zh-Hans`) as the collection default. There is no language selector in Sprint 1 or Sprint 2.

## Sprint 1 stories

| ID | As a learner, I want to… | Observable result |
| --- | --- | --- |
| US-01 | Add a word from class. | A valid save creates one card and returns to the collection. Refreshing the result does not create another card. Invalid input leaves the draft editable and the collection unchanged. |
| US-02 | Browse my vocabulary and inspect a card. | The collection shows the total count and newest cards first. I can read all saved fields without entering edit mode. An empty collection offers a way to add the first card. |
| US-03 | Correct a mistake. | Edit opens with all saved values. Saving changes only the selected card, including any optional text I cleared. Cancel leaves the saved version intact. |
| US-04 | Remove a card deliberately. | I see the selected word before confirming. Cancel changes nothing. Confirm removes only that card, including from future study sessions. Deleting the last card restores the empty state. |
| US-05 | Recall the answer before seeing it. | Study starts with Hanzi alone. Activating the card reveals Pinyin, meaning, and any optional text. Activating it again hides the answer. |
| US-06 | Move through the collection. | The position reads “1 of N” initially. Moving either way shows the new card's front. Navigation stops at each end. An empty collection never displays “1 of 0”. |
| US-07 | Find a word even if I cannot type its tone marks. | A partial match in any of the three required fields returns the card. `xuexi` finds `xuéxí`; `STUDY` finds `to study`. Clearing the search restores all cards. |
| US-08 | Vary the order of practice. | Shuffle starts at the first prompt of a shuffled set containing each card exactly once. It does not change the saved collection order. |
| US-09 | Practice without a mouse. | Optional Space and arrow shortcuts behave like the visible controls. They do not interfere with typing or trigger an action twice. |

## Study and search rules

A study session uses **all saved cards** at the time Study opens, even if the collection is filtered. The initial order matches the unfiltered collection. Exiting and reopening starts a new session. Position is a place in the current set, not a mastery score. Nothing about a study session is saved.

Search is a literal substring match, ignoring case and accents (so `xuexi` finds `xuéxí` and `lu` finds `lǜ`). Spaces still matter. No Hanzi-to-Pinyin conversion or `v`→`ü` substitution is included in Sprint 1. “No matches” is different from “no cards”: the learner can clear a search without adding a card.

## Quality bar

- Saved values and edits survive restarting the frontend and API and recreating the PostgreSQL container with its named volume intact. Deleted cards do not return.
- The entire core flow works with a keyboard and at narrow phone widths. A hidden answer is also hidden from assistive technology.
- A failed load never looks like an empty collection. An unconfirmed save keeps the draft visible and is not automatically repeated. A missing card cannot be silently recreated by an edit.
- Verify these outcomes with the [Sprint 1 acceptance checks](Sprint.md#acceptance-matrix) and [Sprint 2 acceptance checks](Sprint.md#sprint-2-acceptance-checks). No analytics or tracking are needed.

## Sprint 2 stories

**Shipped in Sprint 2.** A learner asks, “Give me five beginner words for ordering lunch.” They receive three drafts, correct the translation for `米饭 · mǐfàn`, exclude `茶 · chá` because they know it, and save `菜单 · càidān` and `米饭`. The collection grows by exactly two. Neither the prompt nor the excluded draft becomes part of the collection.

| ID | As a learner, I want to… | Observable result |
| --- | --- | --- |
| US-10 | Know where my words go and choose whether to use AI. | Manual entry stays primary. When configured, generation explains who receives the prompt and any cost before I send it. Opening a page sends nothing to a provider. |
| US-11 | Ask for vocabulary using a word, topic, or free-form request. | I get 1–5 unsaved suggestions with Simplified Hanzi, tone-marked Pinyin and English meaning, plus optional examples, example Pinyin, translations and notes. I see how many drafts actually arrived. |
| US-12 | Check suggestions before trusting them. | I can edit all seven fields, deselect and reselect without losing edits, or discard the batch. No unsaved draft appears in search or Study. |
| US-13 | Add only the cards I choose. | One explicit save creates all selected cards or none. An invalid selected field points to its draft and leaves my work intact. Unselected drafts never block the save. |
| US-14 | Recover without repeated requests or duplicate cards. | I can revise a failed prompt or add a card manually. A rejected save retains edits. If confirmation is lost, I can check the collection before trying again. Neither operation retries automatically. |

### Review and privacy rules

- Generation is optional and off by default. Send only the submitted prompt (up to 500 characters) and fixed generation instructions on explicit submit to the approved provider, **DeepSeek** (`api.deepseek.com`, `deepseek-flash`, servers in China). Never append saved vocabulary, search history, prior requests, or review edits. Keep prompts and drafts in memory only; disclose DeepSeek's Open Platform retention and prepaid billing inline before use.
- Show a reminder to check AI suggestions. The learner can correct errors or omit optional fields. A valid batch starts selected, but **only the explicit Save button** approves it. Pressing Enter in a draft editor never saves, including while a Chinese input method is composing text. Discarding or leaving/refreshing clears the unsaved draft session immediately; display an inline reminder that leaving or refreshing clears unsaved drafts.
- Apply the [manual field rules](#what-a-learner-enters) to every selected card. Accept repeated terms; never overwrite a saved card. A successful save requires a valid `201` receipt with one newly created card per submission and distinct server IDs, clears the search, reports the count added, and makes the new cards available to normal edit, delete, search, and Study flows.
- A documented validation, CSRF, or rollback error confirms that no cards were added and keeps every edit. A lost connection, unexpected status, or malformed/empty/wrong-count/duplicate-ID receipt is **unconfirmed**, never success or a claim that nothing was saved: keep the review and offer **Check collection** in a new tab without replaying the write. Refresh CSRF only on the next deliberate attempt.
- The [Day 1 decisions](Sprint.md#day-1-decisions) lock in DeepSeek (`deepseek-flash`), the approved inline disclosure, usage and cost limits, and strict whole-reply validation. The single approved synthetic live smoke test (`A22`) was completed in Sprint 2; that approval is consumed and must not be repeated without new owner authorization. Generation remains disabled by default until configured.

Examples in this document are illustrative, not a starter deck.

# FlingoCard — Product requirements

**Release:** Sprint 1 · **Status:** Planned · **Audience:** An English-speaking beginner learning Mandarin Chinese

FlingoCard lets a learner turn words from a lesson into a personal set of flashcards. The learner writes the cards, sees only the Chinese prompt during study, and chooses when to reveal the pronunciation and meaning.

[Screen design](Design.md) · [Architecture](Architecture.md) · [Sprint plan](Sprint.md) · [Contributor guide](Agents.md)

## What counts as a successful first session?

After a lesson, a learner wants to remember **学习**. They save it with **xuéxí** and **to study**, add **我每天学习中文。** as an example, and open Study. They try to recall the word before revealing the answer. If they spot a mistake, they can return to the collection, correct it, and study the corrected card. Their work survives an application restart.

The MVP is complete when that journey works with one local collection, without an account, a preloaded deck, or an AI service. The learner must also be able to remove a card without risking an accidental one-click deletion.

## Release boundary

| Priority | Scope |
| --- | --- |
| Must ship | Manual create, read, update, delete (CRUD); persistent storage; reveal and hide an answer; previous/next navigation with position. |
| Should ship | Search the collection by Hanzi, Pinyin, or English meaning. |
| Could ship | Shuffle the study order and add keyboard shortcuts beyond standard keyboard operation. |
| Later | AI-generated drafts in Sprint 2. Multiple decks, accounts, other languages, quizzes, audio, spaced repetition, streaks, and analytics are outside Sprint 1. |

## Local-first release constraints

- **Selected architecture:** React + TypeScript with Vite and the Java 21 Spring Boot REST API run natively on the learner's computer. Only local PostgreSQL runs in Docker Compose. Spring Data JPA, Hibernate, and Flyway connect the API to that local database. See [Architecture](Architecture.md) for the API and setup contract.
- Sprint 1 serves one person on their own computer. The collection lives in PostgreSQL, not in browser storage. After initial dependency and container-image setup, manual CRUD and study must work without internet access, a hosted database, or a cloud account.
- There is no sign-in or separation between learners. Keep the frontend, API, and database accessible only on the local machine. Do not publish this version as a shared service.

## What a learner enters

| Field | Required | Example | Maximum length |
| --- | --- | --- | ---: |
| Hanzi | Yes | 学习 | 255 |
| Pinyin | Yes | xuéxí | 255 |
| English meaning | Yes | to study | 255 |
| Example sentence | No | 我每天学习中文。 | 1,000 |
| Sentence translation | No | I study Chinese every day. | 1,000 |
| Notes | No | Also means “to learn.” | 2,000 |

- Trim surrounding whitespace. Reject blank required fields and overlong values without discarding the draft. Never silently truncate input.
- Preserve the learner's characters, tone marks, capitalization, and punctuation. Do not guess tones, translate, or check linguistic accuracy. The learner can type or paste Pinyin.
- Each optional field stands alone. Omit empty sections when displaying a card. Accept repeated Hanzi because the learner may want separate cards for different meanings.
- Use Simplified Chinese (`zh-Hans`) as the collection default. There is no language selector in Sprint 1.

## User stories and acceptance criteria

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
- Verify these outcomes with the [Sprint 1 acceptance checks](Sprint.md). No analytics or tracking are needed.

## Sprint 2 — Generate drafts from scratch

The learner can supply a word, a topic, or a natural-language request such as “Give me five beginner words for ordering lunch.” The proposed flow is **generate → review → edit or deselect → save selected cards**. For example, a topic could produce `菜单 · càidān · menu` and `米饭 · mǐfàn · cooked rice`.

Generated content may be wrong. Nothing enters the collection until the learner explicitly saves it. Apply the same validation as manual entry. A failed request or discarded draft must leave existing cards untouched. Choose the AI provider, limits, and data-sharing policy before implementing Sprint 2, not during Sprint 1.

Examples in this document are illustrative, not a starter deck.

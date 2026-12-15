# FlingoCard — Screen and interaction design

**Sprint 1 design brief.** Three screens serve one learner: **My flashcards**, **New/Edit flashcard**, and **Study**. The collection helps the learner recognize words quickly. Study deliberately hides the same information so they can practice recall.

[Requirements and field limits](PRD.md) · [Routes and data](Architecture.md) · [Acceptance checks](Sprint.md) · [Contributor guide](Agents.md)

## React screens and navigation

React + TypeScript + Vite (using `react-router-dom` and Bootstrap 5 CSS-only, with no Bootstrap JS) and the Spring Boot REST API run natively. Docker Compose runs only local PostgreSQL. React calls the API through one client and never connects directly to the container. The addresses below are browser routes, not API endpoints.

| Browser route | Screen | Source of displayed data |
| --- | --- | --- |
| `/` or `/flashcards` | My flashcards | The collection response supplies cards and the total count. `/` opens `/flashcards`. Active search syncs to `/flashcards?q=...` so browser refresh preserves the query, while create, edit, and delete return to `/flashcards`. |
| `/flashcards/new` | New flashcard | A blank draft held in React until saved or discarded. |
| `/flashcards/:id/edit` | Edit flashcard | Fetch the saved card by ID, then edit a copy. A direct link must work after refresh. Missing IDs and non-numeric IDs (for example `/flashcards/abc/edit`) show the same not-found message (“This card is no longer in your collection.”) and never open a blank create form. |
| `/study` | Study | Fetch the entire collection without a search filter. Keep the session in memory. |

Use the same form component for both editor routes. Keep success messages separate from the next list request: if a save succeeds but reloading the collection fails, tell the learner the card was saved and offer to reload the list, not resubmit the card.

## 1. My flashcards

The collection is the home screen. Put the name of the collection, its count, and the two available actions above the vocabulary. Do not add a welcome page or dashboard.

```text
FlingoCard                                            Study all 3

My flashcards                                     + New flashcard
3 cards

[ Search Hanzi, Pinyin, or English                 ]  Search

你好                  学习                  再见
nǐ hǎo                xuéxí                 zàijiàn
hello                 to study              goodbye

Details               Details               Details
Edit    Delete        Edit    Delete        Edit    Delete
```

- Use a three-column grid when space allows, two columns on smaller tablets, and one on a narrow phone. Preserve reading order. Each card presents Hanzi first, then Pinyin and the English meaning.
- **Details** expands the available example, translation, and notes in place. Hide the control when there are no extra fields. **Edit** opens the shared form. **Delete** always asks before removing anything.
- **New flashcard** is the primary action. Label the study link **Study all N** using the total, not the search result count. Use singular wording for one card.
- If search ships, support submitting with Enter as well as the Search button. Sync the query in the browser URL (`/flashcards?q=...`), show a result count such as “2 of 18 cards”, and offer **Clear search** (which returns to `/flashcards`). A successful create, edit, or delete returns to the unfiltered `/flashcards` collection with a short success message.

### Collection states

| State | What the learner sees | Next step |
| --- | --- | --- |
| Waiting for the collection | “Loading flashcards…” | Wait for the latest request. Do not show a zero count or empty state yet. |
| First visit or last card deleted | “No flashcards yet. Add a word you want to remember.” | **New flashcard**. Omit search and study controls. |
| No results | “No matches for ‘train’.” The total remains visible. | **Clear search** or change the query. |
| Delete requested | “Delete 学习?” followed by “xuéxí · to study” and “This can't be undone.” | **Cancel** or **Delete flashcard**. Put focus on Cancel. Escape cancels. |
| Card no longer exists | “This card is no longer in your collection.” | **Back to my flashcards**. |
| API or database unavailable | “We couldn't load your flashcards.” | **Try again** repeats the read. Never show an empty collection, container details, or instructions to reset storage. |

Render the delete confirmation **inline inside the selected card** (replacing or expanding that card's action area; only one card can be in delete-confirmation state at a time). On opening confirmation, move focus to **Cancel**; on cancel (button click or `Escape`), return focus to that card's **Delete** button. While the delete request is pending, prevent a second submission. Only announce removal after the API confirms deletion. Refresh the collection to get the new count. If the outcome is unknown, offer to reload before trying again. Never rely on a red icon alone to convey deletion.

## 2. New and Edit flashcard

Use the same single-column form for both modes. Place the three essential fields first so the learner can save a useful card without writing an example. Use real labels, not placeholder-only instructions.

```text
Back to my flashcards

New flashcard

Hanzi (required)
[ 学习                                    ]

Pinyin (required)
[ xuéxí                                   ]
Include tone marks when you can.

English meaning (required)
[ to study                                ]

Example sentence (optional)
[ 我每天学习中文。                        ]

Sentence translation (optional)
[ I study Chinese every day.              ]

Notes (optional)
[ Also means “to learn.”                  ]

                Cancel      Save flashcard
```

The sketch shows a filled draft. A new form starts blank. Stack labels above inputs on all devices. Allow multiple lines for examples, translations, and notes. Let learners finish composing Chinese text before treating Enter as a submit action. Use server-authoritative validation: set `noValidate` on the `<form>` and **do not** add HTML `maxLength` attributes (which silently truncate pasted input) or native HTML5 `required` popups.

| Mode or event | Behavior |
| --- | --- |
| Create | Title **New flashcard**. Submit **Save flashcard**. Success: “Flashcard added.” |
| Edit | Title **Edit flashcard**. Show “Loading flashcard…” until the record arrives. Prefill all six fields. Submit **Save changes**. Success: “Changes saved.” A missing card never opens a blank create form. |
| Cancel or Back | Return to the collection without saving the draft. |
| Saving | Show “Saving…” and prevent duplicate submissions. Return to the collection only after the server confirms the write. |
| Invalid input | Keep every entered value. Map the API's `fieldErrors` to inputs. Put a specific message by the problem field, such as “Enter the Pinyin for this word.” Move focus to the first error and associate it with the input. |
| Save rejected | Keep the draft on the page. Say “We couldn't save this card. Try again.” Never show a success message for a failed write. |
| Connection lost during save | Keep the draft visible. Say “We couldn't confirm the save. Check your collection before trying again.” Do not automatically repeat the request. |

## 3. Study

Keep the Hanzi in the same visual position when the answer appears. The learner should be able to compare the characters and pronunciation without looking for the word again.

```text
Back to my flashcards                         Shuffle

                        1 of 3
                 ────────┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈

          FRONT                       BACK

           学习                        学习
                                      xuéxí
                                     to study

                               我每天学习中文。
                          I study Chinese every day.
                               Also means “to learn.”

       Show answer                Hide answer

             Previous             Next
```

The sketch compares the two faces. **Display only one face at a time.** Keep the Hanzi in the same visual position at the top, render the revealed answer between the prompt and the toggle control, and keep the hidden answer absent from both visual layout and the accessibility tree until revealed.

Use one semantic **`Show answer` / `Hide answer` `<button>`** (with `aria-expanded` and `aria-controls`) as the sole keyboard focus stop for flipping. Keep all card text (Hanzi, Pinyin, meaning, example, translation, and notes) outside that `<button>` so learners can select and copy text and screen readers receive a clean button label. Pointer clicks on the card surface may also toggle the answer **only when no text is selected**, without adding a second Tab stop. Keep navigation outside the card area.

| Action or state | Result |
| --- | --- |
| Open Study | Show “Loading flashcards…” while requesting the unfiltered list. On failure offer **Try again**, not **New flashcard**. On success with cards, start on the newest prompt and show its position as text. Position does not measure learning or accuracy. |
| Show / Hide answer | Toggle only the current card. Keep focus on the toggle. Hide blank optional sections. |
| Previous / Next | Move one position and hide the answer, even when moving backward. Announce the new position and prompt. Do not wrap at the boundaries. |
| First, last, or only card | Disable Previous at the start and Next at the end. With one card, both are disabled but flipping still works. |
| Zero cards | Replace study controls with “Add a flashcard to start studying” and **New flashcard**. |
| Shuffle, if included | Reorder the session, reset to the first front, and preserve every card. Omit for fewer than two cards. |
| Exit | Return to the full collection. A new session does not resume the old position. |

Standard Tab and button activation must work regardless of scope. If shortcuts ship, use Space to flip and Left/Right to move only in Study. Ignore keystrokes while typing, composing text, using modifiers, or operating an interactive control (including the `Show answer` / `Hide answer` button itself, which natively handles `Space`) so a single keypress never flips twice.

## Presentation and review

- **Reading hierarchy:** Use clear system fonts with a Simplified Chinese fallback. Make the study prompt the largest text on the screen. Leave room above and below Pinyin for tone marks. Test `nǐ hǎo`, `lǜ`, and `xuéxí` on actual devices.
- **Language:** Use English for controls and feedback. Mark Chinese text (Hanzi and example sentences) with `lang="zh-Hans"` and Pinyin with `lang="zh-Latn-pinyin"` for assistive technology. Do not replace selectable text with images.
- **Layout:** Center the form and study surface in a comfortable reading column. Let long text wrap and the page grow vertically. Do not clip notes, hide controls behind a fixed footer, or require a swipe to proceed.
- **Access:** Maintain visible focus, text contrast of at least 4.5:1 for normal text, and comfortably sized touch controls (aim for 44 × 44 CSS pixels). Test at 320 px wide, at desktop width, and with 200% zoom. Information must remain clear without color or motion.
- **Scope:** Use direct changes of state for answer reveal. No animation, score, timer, AI button, deck selector, or sign-in screen is necessary for Sprint 1.

The example cards illustrate the layout. They must not be inserted into a new learner's database.

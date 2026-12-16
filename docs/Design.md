# FlingoCard — Screen and interaction design

**Shipped:** My flashcards, New/Edit flashcard, Study, optional [Sprint 2 draft review](#sprint-2-draft-review), and [Sprint 3 organization and scoped Study](#sprint-3-organization-and-scoped-study). The collection helps the learner recognize words quickly. Study deliberately hides the same information so they can practice recall. Draft review prepares new cards without changing manual entry.

[Requirements and field limits](PRD.md) · [Routes and data](Architecture.md) · [Acceptance checks](Sprint.md) · [Contributor guide](Agents.md) · [Sprint 3 screens](#sprint-3-organization-and-scoped-study)

## Blue Hour Lemon

**Applied to the collection, New/Edit editor, and Study.** Keep the same color roles, layout conventions, and typography across screens. Midnight-blue surfaces set the mood; lemon gives the primary action a cheerful lift. The vocabulary, not the accent, should be the most prominent content on each card.

| Role | Color | Use |
| --- | --- | --- |
| Canvas | `#161B30` | Page and header backgrounds; text on bright filled controls. |
| Surface | `#222A43` | Flashcards, editor fields, empty-state panels, and the study card. |
| Primary text | `#F4F4FF` | Headings, Hanzi, meanings, and entered text. |
| Secondary text | `#BEC7E4` | Pinyin, counts, optional labels, and helper text. |
| Primary action | `#FFE26E` | New flashcard, Save flashcard, Save changes, and the answer toggle in Study. Use canvas-colored text, not white. |
| Primary action hover and active | `#FFEDAA` | Use with the same dark label. |
| Links, focus, and selection | `#BBCBFF` | Underlined links, Details, outlined secondary actions, and visible keyboard focus. Use canvas-colored text on a filled selection. |
| Input boundary | `#788CB9` | Input and textarea borders. |
| Decorative separator | `#3B4969` | Card edges and dividers only; do not rely on it to identify an interactive control or state. |
| Error and destructive feedback | `#FFA9BC` on `#492E43` | Use the foreground for invalid-field text and borders; use the pair for notices. Keep the message or destructive action explicitly labeled. |
| Success feedback | `#ACE5C8` on `#233D40` | Use for labeled confirmation notices after a successful write. |

Use lemon for one primary action per screen. Keep Cancel and other secondary actions quieter. On an invalid field, keep the rose border and its message distinct from the periwinkle focus ring. Preserve the existing system font stack and Simplified Chinese fallback. The palette does not add a theme picker or change any screen behavior.

The preview pairs measure **13.0:1** for primary text on cards, **13.3:1** for dark labels on lemon, and **4.2:1** for the input border against the field surface. When applying the palette, check the rendered default, hover, focus, disabled, and validation states: aim for at least **4.5:1** for normal text and **3:1** for meaningful control boundaries and focus indicators. Keep error and success messages understandable without color, and preserve visible borders and focus in forced-colors mode.

## React screens and navigation

React + TypeScript + Vite (using `react-router-dom` and Bootstrap 5 CSS-only, with no Bootstrap JS) and the Spring Boot REST API run natively. Docker Compose runs only local PostgreSQL. React calls the API through one client and never connects directly to the container. The addresses below are browser routes, not API endpoints.

| Browser route | Screen | Source of displayed data |
| --- | --- | --- |
| `/` or `/flashcards` | My flashcards | The collection and organization responses supply cards, counts, saved groups, and scope options. `/` opens `/flashcards`. Active filter and search sync to `/flashcards?scope=...&q=...` so browser refresh preserves both, while create, edit, and delete return to unfiltered `/flashcards`. |
| `/organize` | Manage groups | Fetch `GET /api/organization` and let the learner create, rename, move, or safely delete folders, decks, and categories. |
| `/flashcards/new` | New flashcard | A blank draft held in React until saved or discarded. |
| `/flashcards/generate` | Generate drafts → Review drafts | Start with a blank prompt. Keep the response, selections, and edits in React only. A direct visit never generates or saves anything. |
| `/flashcards/:id/edit` | Edit flashcard | Fetch the saved card by ID, then edit a copy. A direct link must work after refresh. Missing IDs and non-numeric IDs (for example `/flashcards/abc/edit`) show the same not-found message (“This card is no longer in your collection.”) and never open a blank create form. |
| `/study` | Study | When `scope` is omitted, fetch only `GET /api/flashcards` without organization data. When `?scope=...` is present, read cards without `q` alongside `GET /api/organization` and study that full group. Keep the session in memory. |

Use the same form component for both editor routes. Keep success messages separate from the next list request: if a save succeeds but reloading the collection fails, tell the learner the card was saved and offer to reload the list, not resubmit the card.

## 1. My flashcards

The collection is the home screen. Put the name of the collection, its count, and the available actions above the vocabulary. Do not add a welcome page or dashboard. The sketch shows the baseline with AI off.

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
- **Details** expands the available example sentence, its Pinyin, its English translation, and notes in that order. Omit blank values and hide the control when there are no extra fields. **Edit** opens the shared form. **Delete** always asks before removing anything.
- **New flashcard** is the primary action. Label the study link **Study all N** using the total, not the search result count. Use singular wording for one card.
- Submit search with Enter or the **Search** button, not on every keystroke. Sync the query in the browser URL (`/flashcards?q=...`), announce the result count such as “2 of 18 cards”, and offer **Clear search** (which returns to `/flashcards`). A successful create, edit, or delete returns to the unfiltered `/flashcards` collection with a short success message.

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

Example sentence Pinyin (optional)
[ Wǒ měitiān xuéxí Zhōngwén.               ]

Sentence translation (optional)
[ I study Chinese every day.              ]

Notes (optional)
[ Also means “to learn.”                  ]

                Cancel      Save flashcard
```

The sketch shows a filled draft. A new form starts blank. Stack labels above inputs on all devices. Allow multiple lines for example sentences, their Pinyin and translations, and notes. Let learners finish composing Chinese text before treating Enter as a submit action. Use server-authoritative validation: set `noValidate` on the `<form>` and **do not** add HTML `maxLength` attributes (which silently truncate pasted input) or native HTML5 `required` popups.

| Mode or event | Behavior |
| --- | --- |
| Create | Title **New flashcard**. Submit **Save flashcard**. Success: “Flashcard added.” |
| Edit | Title **Edit flashcard**. Show “Loading flashcard…” until the record arrives. Prefill all seven fields. Submit **Save changes**. Success: “Changes saved.” A missing card never opens a blank create form. |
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
                          Wǒ měitiān xuéxí Zhōngwén.
                          I study Chinese every day.
                               Also means “to learn.”

       Show answer                Hide answer

             Previous             Next
```

The sketch compares the two faces. **Display only one face at a time.** Keep the Hanzi in the same visual position at the top, render the revealed answer between the prompt and the toggle control, and keep the hidden answer absent from both visual layout and the accessibility tree until revealed.

Use one semantic **`Show answer` / `Hide answer` `<button>`** (with `aria-expanded` and `aria-controls`) as the sole keyboard focus stop for flipping. Keep all card text (Hanzi, word Pinyin, meaning, example sentence, example Pinyin, translation, and notes) outside that `<button>` so learners can select and copy text and screen readers receive a clean button label. Pointer clicks on the card surface may also toggle the answer **only when no text is selected**, without adding a second Tab stop. Keep navigation outside the card area.

| Action or state | Result |
| --- | --- |
| Open Study | Show “Loading flashcards…” while requesting the unfiltered list. On failure offer **Try again**, not **New flashcard**. On success with cards, start on the newest prompt and show its position as text. Position does not measure learning or accuracy. |
| Show / Hide answer | Toggle only the current card. Keep focus on the toggle. Hide blank optional sections. |
| Previous / Next | Move one position and hide the answer, even when moving backward. Announce the new position and prompt. Do not wrap at the boundaries. |
| First, last, or only card | Disable Previous at the start and Next at the end. With one card, both are disabled but flipping still works. |
| Zero cards | Replace study controls with “Add a flashcard to start studying” and **New flashcard**. |
| Shuffle | Reorder only the session, reset to the first front, and preserve every card. Omit for fewer than two cards. |
| Exit | Return to the full collection. A new session does not resume the old position. |

Standard Tab and button activation work alongside the Study shortcuts. Space flips and Left/Right move when no interactive control is focused. Ignore typing, text composition, modifiers, held-key repeats, and selected text. In particular, the `Show answer` / `Hide answer` button handles Space natively so it never flips twice.

## Sprint 2 draft review

**Implemented interaction (US-10–US-14).** The learner is preparing cards after a lesson, not chatting with an assistant. Extend the existing single-column editor and [Blue Hour Lemon](#blue-hour-lemon) controls. Use one primary action per step: **Generate drafts**, then **Save N cards**. No new theme, chat history, or modal editor.

### Ask for vocabulary

- Only when the backend reports generation enabled, show **Generate drafts** as a secondary link beside **New flashcard** — inside the empty-state panel when `total === 0`, and in the header actions when the collection is populated. Do not delay collection loading for this check. If unavailable on a direct visit, offer **New flashcard** and **Back to my flashcards**.
- At `/flashcards/generate`, label a multiline prompt **What would you like to learn?** Show an example outside the field: “Give me five beginner words for ordering lunch.” Explain the 500-character limit and that up to five drafts can be returned. Do not truncate pasted text.
- Display the [approved Day 1 notice](Sprint.md#day-1-decisions) inline right before **Generate drafts** (with no separate consent checkbox; clicking **Generate drafts** acts as explicit consent): “Your prompt and FlingoCard's generation instructions are sent to DeepSeek (api.deepseek.com, servers in China). Your saved flashcards and search history are never sent. DeepSeek may retain or use API inputs under its Open Platform terms, and each request uses your configured prepaid API balance. Avoid entering personal or sensitive information.” Typing or opening the page never generates drafts.
- **Generate drafts** submits once. Enter in the prompt inserts a newline; accepting a Chinese input candidate must never trigger generation or saving. Show **Generating…** while pending. Keep a failed prompt editable; explain whether to change it, wait, or use manual entry. Ignore late replies after leaving.

### Check and select

```text
Review drafts
AI can make mistakes. Check the words, tones, and meanings.
2 of 3 selected · Nothing saved yet

[x] Include draft 1     菜单   càidān   menu           Edit draft 1
[ ] Include draft 2     茶     chá      tea            Edit draft 2
[x] Include draft 3     米饭   mǐfàn    cooked rice    Edit draft 3

Discard drafts                                      Save 2 cards
```

The sketch shows a selection after review in a strict two-step flow: once drafts arrive, **Review drafts** replaces the prompt view (with no inline "Regenerate" button alongside edits). On arrival, focus **Review drafts** and show the actual count with every draft checked. Display all populated optional text beneath the matching word in the same order as Details. Show the visible notice “Leaving or refreshing clears unsaved drafts.” without intercepting navigation or reloads with a browser `beforeunload` popup.

- Each draft has a labeled native checkbox and **Edit draft N** disclosure. Expand the seven labeled editor fields inline, retaining input when closed or unchecked. Keep each draft's original number, even if two Hanzi match. Stack the controls on narrow screens; do not turn the sketch into a fixed-width table.
- Use a named review region and one native Save form containing only the submit button. Keep the draft checkboxes and editor fields outside that form so Enter in any field cannot implicitly submit the batch; do not put a form inside another form. Group each draft with a distinct legend, use unique label and error IDs, and expose the expanded state. Edit and discard are non-submit actions. Keep native keyboard behavior, let Chinese input methods finish composition, and never add a custom Enter shortcut. Report the selected count politely without announcing every keystroke.
- With none checked, show “Select at least one draft to save.” and make Save unavailable. Use **Save 1 card** or **Save N cards** otherwise. **Discard drafts** immediately clears the whole batch and returns to the blank Step 1 prompt without a confirmation dialog or API request. Never replace edits with an unsolicited new batch.

### Save and recover

| Event | Feedback and next step |
| --- | --- |
| Save pending | Show **Saving…**. Freeze edits and selection until the single batch request settles. Do not allow a second save or discard during the request. |
| Invalid selection | Keep all drafts and selections. Open the affected editor, associate the message with its field and focus the first error. For example, with drafts 1 and 3 selected, the second submitted item is draft 3. |
| Confirmed rejection | A documented validation error opens the affected draft and focuses the first field, retaining the review. A known backend rollback, CSRF refusal, or invalid request says “No cards were added. Check your drafts and try again.” and retains the review. Do not call the provider again. |
| Unconfirmed save | A dropped connection, unexpected success status, or malformed, empty, wrong-count, or duplicate-ID receipt says “We couldn't confirm the save. Check your collection before trying again.” and the selected-count line says **Save not confirmed**, never “Nothing saved yet.” Keep drafts and edits visible and offer **Check collection** in a new tab so review is not lost. Keep the warning and recovery link if the learner edits or makes another rejected attempt. Never automatically resubmit or treat an unrecognized response as proof of failure. |
| Confirmed save | Require a `201` receipt containing one valid created card per submitted selection with distinct server IDs. Clear the session and return to `/flashcards`. Announce the confirmed count (“2 flashcards added.” or “1 flashcard added.”). If the unfiltered list fails to load, keep the confirmation and retry only the list read. |

## Presentation and review

- **Reading hierarchy:** Use clear system fonts with a Simplified Chinese fallback. Make the study prompt the largest text on the screen. Leave room above and below Pinyin for tone marks. Test `nǐ hǎo`, `lǜ`, and `xuéxí` on actual devices.
- **Language:** Use English for controls and feedback. Mark Chinese text (Hanzi and example sentences) with `lang="zh-Hans"` and Pinyin with `lang="zh-Latn-pinyin"` for assistive technology. Do not replace selectable text with images.
- **Layout:** Center the form and study surface in a comfortable reading column. Let long text wrap and the page grow vertically. Do not clip notes, hide controls behind a fixed footer, or require a swipe to proceed.
- **Access:** Maintain visible focus, text contrast of at least 4.5:1 for normal text, and comfortably sized touch controls (aim for 44 × 44 CSS pixels). Test at 320 px wide, at desktop width, and with 200% zoom. Information must remain clear without color or motion.
- **Shipped scope:** Use direct changes of state for answer reveal, with no animation, score, timer, or sign-in screen. Sprint 2 adds the optional secondary **Generate drafts** link when enabled; Sprint 3 adds **Manage groups** (`/organize`), inline per-card **Organize**, and group-scoped Browse and Study.

The example cards illustrate the layout. They must not be inserted into a new learner's database.

## Sprint 3.1 recovery and refresh

**Implemented and verified against the [Sprint 3.1 stabilization requirements](Sprint.md#sprint-31-acceptance-checks).**

- **Blank name on create or rename:** Focus the name field and show the server's inline validation message. Keep the form editable; clear stale form-level alerts so the UI does not show a success notice or ask the learner to reload for a known refusal.
- **Already saved blank name:** Keep other groups usable. Give the affected group a temporary, distinguishable label such as **Unnamed category #12** (similarly **Unnamed folder #12** and **Unnamed deck #12**) wherever its name is needed across Manage groups, Browse Group options, card tags, inline Organize, and scoped Study headings. In Manage groups, explain (`Needs a name. Choose Rename to set one.` or `Needs a name. Choose Edit to set one.`) and use the existing rename/edit action. Initialize the Rename/Edit input to `""` so the temporary label is never saved automatically or treated as an editable default. Cancel/`Escape` preserves the original group and every assignment. After a confirmed rename, use its new name throughout.
- **After saving organization:** Keep search and group selection. Announce confirmed success (`Organization updated.`) separately from a failed refresh (e.g. `Organization saved. We couldn't refresh your cards.`, `Organization saved. We couldn't refresh your groups.`, or `Organization saved. We couldn't refresh your groups for this view.`) and offer a read-only retry without replaying the PUT. Post-save refresh and retry re-pair both reads so cards, group counts, and scoped Study use the same roster. Wait until both refreshed reads settle before restoring focus to the card's **Organize** button or the results heading. If the write itself is unconfirmed, retain the existing warning, selections, and read-only **Refresh collection** recovery instead.
- **When another client changes the card roster during a refresh:** Never render counts or Study membership from a card list paired with a different organization snapshot. Re-fetch both sources at most once without replaying the save. If the roster still differs, show `Your collection changed while loading. Refresh to see current groups and counts.` with a read-only **Try again**; keep the confirmed save notice and avoid an empty-collection or failed-save message. A later compatible pair clears the notice. The same paired-read check applies to scoped Study before it starts a session.

## Sprint 3 organization and scoped Study

**Implemented in Sprint 3 ([US-16–US-19](Sprint.md#sprint-3-backlog)).** Keep the Blue Hour Lemon palette, vocabulary-first card layout, and **New flashcard** as the collection's primary action.

| Surface | Behavior |
| --- | --- |
| My flashcards | Keep **Manage groups** available even if the collection is empty. Use a labeled native selector for **All cards**, **Unfiled**, folders (showing card count, e.g. `HSK 1 (2)`, matching **Study HSK 1 (2)**), decks qualified by folder, and categories. Preserve existing accessible labels (`Search Hanzi, Pinyin, or English`, `Search`, `Study all N`, and unfiltered `N cards` / `M of N cards`). Apply scope and text search on explicit submit. `/flashcards?scope=deck:12&q=shui` restores both after refresh or Back/Forward. **Clear search** preserves scope; **All cards** preserves active text search; Create, Edit, and Delete continue returning to unfiltered `/flashcards`. |
| Manage groups (`/organize`) | Use three named sections for Folders, Decks, and Categories, with alphabetical lists, counts (folders show both deck and card counts, e.g. `2 decks · 2 cards`), and inline create/edit controls. The deck form offers **No folder**. Show inline `fieldErrors.name` feedback for both `400 VALIDATION_ERROR` (including reserved `Unfiled`) and `409 NAME_CONFLICT`. Name the target before deletion and explain what stays: e.g., “Delete Lesson 1? Its 8 cards will move to Unfiled.” and “Delete HSK 1? Its 2 decks will move to the top level. No cards will be deleted.” Focus Cancel first; Escape cancels and returns focus to the trigger. After confirmed removal, focus the section heading and announce the result. On an unconfirmed write, keep edits visible, state that the change could not be confirmed, and offer a read-only reload without replaying the write. |
| Organize a saved card | Show saved deck and category names. Provide one inline action panel at a time across the collection, mutually exclusive with Delete. Use a labeled deck selector (including **Unfiled**) and native category checkboxes grouped with a fieldset and legend. **Save organization** submits once; Cancel discards changes. Keep choices on rejection; on an unconfirmed write, keep selections, say the save could not be confirmed, and offer a read-only refresh without replaying the write. If the saved card leaves the current view, retain the filter, announce the move, and focus the results heading; if it stays in view, close the panel, announce the update, and return focus to that card's **Organize** button. |
| Scoped Study | Keep **Study all N** on `/study`, ignoring both filters (without loading organization data). Show a separate **Study [group] (N)** link for a nonempty group, e.g. `/study?scope=deck:12`, and show the active scope in the Study page heading/context (e.g. `Study — Drinks`) while keeping the card prompt strictly Hanzi-only (never showing group labels on the prompt). When text search is active, explain that this studies the entire group, not just the matches. **Back** returns to validated originating `/flashcards...` navigation state (must start with `/flashcards` and not `//`) when known, otherwise to `/flashcards?scope=...` (or `/flashcards` when scope is omitted or invalid). |

Show the matching count, the group count before text search, and the total collection count distinctly. Empty collection, empty group, search with no matches, invalid or deleted scope, and failed reads get distinct states: check invalid/deleted scope and scoped organization-read failure before rendering the empty-collection state, and distinguish an empty group (`groupCount === 0`) from a search with no matches when both `scope` and `q` are active. Offer a retry for failed reads and a way back to **All cards** for an invalid or deleted scope; never silently open an all-card session. If organization cannot load, keep unfiltered actions usable while offering a retry for group-dependent actions.

Each Study visit starts a new snapshot in newest-first order. Keep Hanzi-only fronts, accessible answer reveal, position, navigation, shuffle, and shortcuts. Don't show group labels on the prompt or save session progress. Do not change manual creation or AI review to collect group assignments.

Use visible labels, native keyboard behavior, logical focus order, and announced results. Group names and other learner text render literally and wrap (`overflow-wrap: anywhere` on group names; `max-width: 100%; min-width: 0` on native `<select>` controls). Verify long names, contrast, focus, announcements, and reflow at 320 px, desktop, and 200% zoom ([A39](Sprint.md#sprint-3-acceptance-checks)).

---
status: live
verified: 2026-12-10
governs: [src/constants.ts, src/core/duplicate.ts, src/core/follow.ts, src/core/group-menu.ts, src/core/history.ts, src/core/paste.ts, src/core/section-actions.ts, src/obsidian/all-lists.ts, src/obsidian/move-section-to-list.ts, src/obsidian/move-to-list.ts, src/view/block-menu.ts, src/view/clipboard-actions.ts, src/view/clipboard-keys.ts, src/view/group-write.ts, src/view/item-clip-menu.ts, src/view/item-quick-menu.ts, src/view/keys.ts, src/view/list-clear.ts, src/view/list-pane-menu.ts, src/view/list-view.ts, src/view/menus.ts, src/view/section-clip-actions.ts, src/view/section-menus.ts, src/view/selection-bar.ts, src/view/selection-menu.ts]
---

# PrinceLists for Obsidian: move actions and clipboard copy, cut and paste

Moving a single item to another heading currently requires dragging it or entering multi-select,
and moving or copying items between lists or into a regular Markdown note requires switching to
Markdown mode. This design adds single-item **Move to…**, cross-list **Move to list…**, and
**Cut / Copy / Paste** (keyboard shortcuts and context/selection menus) across the list view,
top-level embedded `princelists` blocks, and mobile **(owner, 2026-12-10)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the owner decided it on 2026-12-10; **(call)** means the designer did, and a
builder may revisit it. Step one's rules still hold: only documented Obsidian APIs, Obsidian's CSS
variables, no `:has()`, no default hotkeys on Obsidian commands, and never rewriting a list file.

## At a glance

- **Single-item Move to… (owner).** Obsidian's documented `MenuItem` API has no submenu method, so a
  hover submenu is not possible without private APIs. Clicking **Move to…** on a single item opens
  the same headings menu that multi-select uses (with a separator and **Move to list…** at the
  bottom when other lists exist), anchored at the row (or below the card's `⋯` button); when the
  list has no headings, **Move to…** opens **Move to list…** directly.
- **Move to list… (owner).** Moves one or more items (with their notes) to another PrinceLists note
  in the vault via a `FuzzySuggestModal` list picker, followed by a heading picker when the target
  list has headings. Writes the target list first and rolls back on source-delete refusal so a
  failure never silently loses or duplicates items. On desktop (and tablet mouse/trackpad), dragging
  items directly into another open list pane, or onto a name in the
  [Lists tab](2026-12-22-lists-tab-design.md), shares this same cross-list write, rollback, and
  two-file Undo flow (#713).
- **Cut, Copy and Paste (owner).** `Mod+X`, `Mod+C` and `Mod+V` in the list view, plus **Cut**,
  **Copy** and **Paste** / **Paste below** in context menus, the open card's `⋯` menu, the list
  pane's `⋯` menu, and the selection bar's **More** menu. The clipboard holds plain Markdown so
  pasting into any regular Obsidian note works natively; pasting into a PrinceList accepts both
  checkbox lines and plain text lines.
- **Covers list view, embedded blocks and mobile (owner).** Menu actions and **Move to list…** work
  in both `PrinceListView` and top-level embedded `princelists` blocks (nested compact blocks stay
  unchanged), and are reachable on mobile without right-click through the open card's `⋯` menu,
  the list pane's `⋯` menu, heading tap menus, and the selection bar.

## Single-item Move to…

- **Where it appears (call):**
  - Closed item right-click menu in `PrinceListView` and top-level embedded `princelists` blocks.
  - Open item card's `⋯` menu (and right-clicking the open card body) in both list view and
    top-level embedded blocks (making it reachable on mobile for a single item without entering
    multi-select).
  - Hidden when the list has neither headings nor other lists in the vault, or while
    `isNewEmptyItem(view)` is true in the open card's `⋯` menu (closing an unsaved new empty item
    removes it).
- **Behavior (owner):**
  - When the list has headings, clicking **Move to…** closes the parent menu (`onMenuHide`) and
    opens a second `Menu` populated by `addMoveChoices`: `"Top of the list"` followed by each
    heading in list order, with duplicate heading names disambiguated via `headingChoices` (for
    example, `"Frozen, 2 of 2"`), plus a separator and **Move to list…** at the bottom when other
    lists exist. When the list has no headings, clicking **Move to…** opens **Move to list…**
    directly.
  - Because `trackWhileShown` untracks when the parent menu hides, the second menu re-tracks the
    item's line for its own lifetime **(call)**.
  - Anchored at the item row (or below the card's `⋯` button, falling back to `card.el`, when
    opened from an open card).
  - Choosing a target moves the item and its notes to the end of that section (or the end of the
    part before the first heading for `"Top of the list"`), expands the target section if collapsed,
    and shows an Undo notice (`"1 item moved."`). If the item is already at the end of that
    section, `planGroupMove` returns `null` (no write and no notice) **(call)**.
  - When triggered from an open card, any unsaved typing is saved first and the card closes only
    after a target is chosen (so canceling the headings menu keeps the card open) **(call)**.
  - When triggered via keyboard (`Shift+F10` / `ContextMenu`), focus restoration is deferred until
    the second menu closes, using `focusRowOrFallback` so focus lands on the moved item (or the
    nearest remaining shown row if an active filter hides it) **(call)**.

## Move to list…

- **Where it appears (call):**
  - Single-item **Move to…** (closed item right-click menu and open card `⋯` menu in both the list
    view and top-level embedded blocks): at the bottom of the headings menu after a separator when
    the list has headings, or opened directly when the list has no headings; hidden while
    `isNewEmptyItem(view)` is true.
  - Multi-select context menu, right after **Move to heading…** (only when items are selected and no
    heading is selected, matching **Move to heading…** and **Duplicate**).
  - Selection bar's **Move to** button:
    - Enabled whenever **Move to heading…** or **Move to list…** is available (`groupEntries` and
      `barButtons` take `hasOtherLists: boolean`, computed by short-circuiting `.some(...)` over
      `app.vault.getMarkdownFiles()`).
    - When the list has headings, **Move to** opens the headings menu with a separator and
      **Move to list…** at the bottom (`showMoveMenu` takes `includeMoveToList: true`; calling
      `openMoveMenu` from the multi-select context menu's **Move to heading…** passes `false` so
      **Move to list…** is not shown twice).
    - When the list has no headings, clicking **Move to** opens the list picker directly, and
      `syncSelectionBar` sets `aria-haspopup="dialog"` (omitting `aria-expanded`); when headings
      are present (or later added), `syncSelectionBar` restores `aria-haspopup="menu"` and
      `aria-expanded`.
  - Hidden when the vault has no other PrinceLists note.
- **Two-step picker (owner):**
  1. **List picker:** `FuzzySuggestModal<TFile>` listing every PrinceLists note in the vault except
     the current list (identified by `isMarkerValue` on cached frontmatter, sorted by basename then
     path, disambiguating duplicate basenames with their folder path — matching
     `openInsertEmbeddedList`). Placeholder: `"Move to list…"`. Opened inside `onMenuHide(menu, …)`
     so the hiding menu does not steal focus from the modal input.
  2. **Heading picker (when the chosen list has headings):** `FuzzySuggestModal` populated via
     `headingChoices`, listing `"Top of the list"` first, followed by the destination list's
     headings in order with duplicate heading names disambiguated. Because `"Top of the list"` is
     first, pressing `Enter` immediately moves items there without extra navigation. When the
     destination list has no headings, this step is skipped and items append to the end of the
     list's items.
  - Both `PrinceListView` and `ListBlock` maintain `activeModals` (closed in `onClose()` /
    `clearList()` / block unload) and `openModals`. One `TrackedLine[]` set and one `openModals`
    increment stay alive across the entire two-step flow — including the async `vault.read` between
    Modal 1 and Modal 2 — until cancel or move completion **(call)**.
  - When triggered via keyboard (`Shift+F10` / `ContextMenu`), focus restores via
    `focusRowOrFallback` when the modal flow ends **(call)**.
  - In Gallery view (or an inline open card), the open card closes *after* the user picks a
    destination (so canceling the modal keeps the card open); verify that `FuzzySuggestModal`
    stacks above `GALLERY_OVERLAY_CLASS` **(call)**.
- **Cross-file write and safety (call):**
  - Run the entire cross-file move inside `sourceView.enqueue(...)`: verify
    `!view.viewClosed && view.file === sourceFile`, flush `sourceView.save()`, and confirm every
    tracked source line is still non-null *before* touching the destination file.
  - Also flush `save()` on any open `PrinceListView` or `MarkdownView` (`getLeavesOfType`) holding
    the destination file so unsaved typing in another pane is never lost or overwritten (note:
    embedded `ListBlock` instances holding the destination file are not globally indexed and rely
    on `guardedApply`).
  - Read the destination file fresh and verify `isListText(destText)` live (do not trust stale
    `metadataCache` alone).
  - Move each item's exact Markdown verbatim (ticked state, dates, reminders, repeats, stars, tags,
    notes, block IDs and Tasks IDs). Inherited tags from the source list or heading are not
    materialized onto moved items, and relative Markdown links are not rewritten **(call)**. Adjust
    line endings to match the destination file's `dominantEol`.
  - Run `edit-check.ts` on both planned edits before writing.
  - **Write destination first, then delete from source:** write the destination file with
    `editListFile` (`guardedApply`). Only if the destination write returns `'written'`, delete the
    item(s) from the source file in one write. If the destination write fails or is refused,
    nothing is removed from the source list. If the destination write succeeds and the source
    delete is then refused, attempt a guarded rollback of the destination file; if rollback also
    fails, show `"Moved to <List>, but this list changed so the original wasn't removed."`.
  - When moving a multi-selection, clear the selection after the source delete succeeds.
  - **Undo notice and `Cmd+Z`:** add a `history: 'clear'` mark in `src/core/follow.ts` /
    `src/core/history.ts` so neither the cross-file source delete nor its two-file Undo restore
    pushes a one-sided step onto the source view's single-file `Cmd+Z` history. Show
    `"1 item moved to <List>."` (or `"N items moved to <List>."`) with an **Undo** button. Undo
    runs inside `sourceView.enqueue(...)`, flushes `save()` on open `PrinceListView` /
    `MarkdownView` panes holding the destination file, and checks both files' current text first;
    if either changed since the move, leave both untouched and show `"A list changed since that
    move, so it can't be undone."`. Otherwise restore both files to their pre-move text (guarded
    against outside edits); if the first restore succeeds and the second fails, show an explicit
    partial-undo notice.

## Cut, Copy and Paste

### What is copied and cut

- **Supported targets (call):**
  - A single item (closed row, focused row, or open card's `⋯` menu when not `isNewEmptyItem`).
  - A single text block (closed/focused text block).
  - A whole section (heading menu or focused heading row): copies or cuts the heading together with
    all items, text blocks, and untouched blocks before the next heading **(owner, 2026-12-10)**.
  - A multi-row selection of items (when no heading is selected, matching **Duplicate** and
    **Move to heading…** so Cut never orphans a heading's items unexpectedly).
  - In embedded `ListBlock`, all clipboard actions require `block.file && isListText(block.text)`.
- **Clipboard format (owner):**
  - Plain text (`text/plain`) written via `view.contentEl.win.navigator.clipboard.writeText`, holding
    the exact raw Markdown lines of the item(s) (with their indented notes, checklists, code
    blocks, ticked state, dates, reminders, stars and tags) or text block.
  - Trailing blank lines that only separate blocks in the source list are trimmed; multiple copied
    items are joined with the file's line ending.
  - Pasting into any regular Obsidian note or external app works as standard Markdown.
- **Open card and Cut safety (call):**
  - **Copy** from an open card's `⋯` menu reads live `view.text` and leaves the card open.
  - **Cut** writes to the clipboard *first*. Only if the clipboard write succeeds, close the open
    card (if cutting the open card's item), delete the item(s) or text block from the list in one
    write, and show an Undo notice (`"1 item cut."`, `"N items cut."`, or `"Text cut."`).
  - If the clipboard write fails, show `"Couldn't copy to the clipboard."` and delete nothing.
  - When cutting a multi-selection, clear the selection after deletion.

### Pasting into a list

- **Parsing pasted text (`src/core/paste.ts`) (owner):**
  - Read plain text via `view.contentEl.win.navigator.clipboard.readText()`. Normalize line endings
    to the target list's `dominantEol` and trim leading and trailing blank lines.
  - If the clipboard is empty or unreadable, show `"Nothing to paste."` or
    `"Couldn't paste from the clipboard."` and write nothing.
  - Dedent leading indentation using column-based measurement (`columnOf` / `stripIndent` in
    `src/core/parse.ts`) so tabs and spaces align accurately. If the first non-blank line is
    indented 4+ columns while a later line starts at column 0, trim leading indentation from that
    first line too so it never parses as an indented code block **(call)**.
  - Parse clipboard text with `commonmark` (matching `parseList` / `parseItemLine`) and emit
    **only valid item and heading blocks** so every pasted block is visible in PrinceLists, item
    counts and keyboard focus are always exact, and `edit-check.ts` never sees an invisible
    `untouched` block or an unclosed fence **(owner, 2026-12-10)**:
    - Recognized Markdown task items (`parseItemLine`) keep their indented notes, sub-lists,
      multi-paragraph notes, and fenced code blocks intact (closing any unclosed fence inside an
      item's notes), and normalize their top-level bullet marker to `-` for consistency with
      `insertItem`.
    - Plain bullet items (`- Foo`, `* Foo`, `+ Foo`) and numbered list items (`1. Foo`) convert to
      unticked `- [ ] Foo` items, keeping their indented children as notes.
    - Headings (`# Foo`) are preserved as Markdown heading blocks (stripping trailing block IDs,
      normalizing setext headings to ATX, and skipping bare empty headings) so copying or cutting a
      section and pasting it into a list keeps its heading intact **(owner, 2026-12-10)**.
    - Blockquotes (`> Foo`) strip their leading `>` markers and convert each non-blank line to an
      unticked `- [ ] <line>` item.
    - Plain paragraph lines convert line-by-line into unticked `- [ ] <line>` items (so pasting a
      shopping list like `Milk\nEggs` creates two items).
    - Bare thematic breaks (`---`, `***`, `___`) are skipped.
    - Top-level fenced/indented code blocks, HTML blocks, and tables become a single `- [ ]` item
      carrying the block indented as its notes (with any unclosed fence explicitly closed).
    - If nothing pasteable remains after parsing, show `"Nothing to paste."` and write nothing.
  - **ID sanitization (owner):** strip Obsidian block IDs (`^id`) and Tasks `🆔` IDs (and `⛔`
    references to those dropped internal IDs) on paste into a PrinceList, reusing the same
    sanitization rules as `src/core/duplicate.ts` so pasting never creates duplicate IDs.
  - **Preserve item state (owner):** unlike **Duplicate**, Paste keeps ticked state, done marks,
    checklist state, dates, reminders, repeats, stars and tags as copied.
  - Run `edit-check.ts` before writing (padding a leading blank line as well as a trailing one if
    needed when pasting next to a text block or untouched block) so pasted content never corrupts
    surrounding Markdown.
- **Where pasted items land (owner):**
  - **Closed item menu (`Paste below`):** right after that item (`{ after: line }`).
  - **Heading menu (`Paste`):** first under that heading (`{ firstUnder: headingLine }`),
    expanding the heading if collapsed.
  - **Text block menu (`Paste below`):** right after that text block (`{ afterText: line }`).
  - **List background menu (`Paste`):** at the end of the right-clicked section
    (`endOfSection(section)`), expanding that section if collapsed **(call)**.
  - **List pane `⋯` menu (`Paste`):** at the top of the list (`'first'`), making pasting possible
    in an empty or heading-less list on phones and desktop **(call)**.
  - **Embedded block `+` context menu (`showBlockAddMenu`, desktop-only):** `Paste` at the top of
    the list (`'first'`). On mobile, empty embedded blocks paste via **Open in list** → list pane
    `⋯` → **Paste** **(call)**.
  - **Selection menu / bar (`Paste below`):** after the last selected row (`placesBelow`),
    expanding a collapsed heading if the last selected row is one, and clearing the selection.
    Available even when headings are selected (since `placesBelow` handles headings) **(call)**.
  - **Keyboard `Mod+V`:**
    - When focus is on a closed item row: right after that item.
    - When focus is on a heading: first under that heading (expanding if collapsed).
    - When focus is on a text block: right after that text block.
    - While multi-selecting: after the last selected row (`placesBelow`), expanding a collapsed
      heading if last, and clearing the selection.
    - When focus is on `.princelists-scroll` with no focused row (or in an empty list): at the top
      of the list (`'first'`).
- **Feedback and undo (call):** one write and one `Cmd+Z` step, with an Undo notice
  (`"1 item pasted."` / `"N items pasted."`, or `"N items and M headings pasted."` via
  `countPhrase` when headings are pasted). When triggered from the keyboard, focus moves to the
  first pasted row (via `focusRowOrFallback`) after re-render.

### Section actions (heading menu and focused heading)

- **Duplicate section (owner, 2026-12-10):** copies the heading (stripping any block ID) and every
  item (unticked, stripping block IDs and Tasks `🆔` IDs, and `⛔` references to those dropped IDs),
  text block (stripping block IDs), and untouched block in the section right below itself in one
  write, with an Undo notice (`"Section duplicated."`). Also triggered by `Mod+D` when a heading
  row has focus.
- **Copy section / Cut section (owner, 2026-12-10):** puts the section's raw Markdown (heading
  through its last non-blank line before the next heading) on the clipboard. **Cut section** writes
  to the clipboard first, closes any open card inside the section, and deletes the whole section in
  one write with an Undo notice (`"Section cut."`). Also triggered by `Mod+C` and `Mod+X` when a
  heading row has focus.
- **Move section to list… (owner, 2026-12-10):** opens a single-step `FuzzySuggestModal` list
  picker (`"Move section to list…"`) and appends the section verbatim to the end of the chosen
  PrinceLists note. Writes the destination first, closes any open card inside the section, rolls
  back on source-delete refusal, and shows a guarded two-file Undo notice
  (`"Section moved to <List>."`) using `history: 'clear'`. Hidden when no other list exists.

### Keyboard shortcuts (`PrinceListView`)

Registered on `view.scope` in `src/view/keys.ts` (never as default Obsidian command hotkeys):

| Key | Behavior |
|---|---|
| `Mod+C` | Copies the focused item, text block, whole section (when a heading is focused), or multi-selection of items. Shows a brief notice (`"1 item copied."` / `"N items copied."` / `"Text copied."` / `"Section copied."`). |
| `Mod+X` | Cuts the focused item, text block, whole section (when a heading is focused), or multi-selection of items (copies first, then deletes with Undo notice). |
| `Mod+V` | Pastes from the clipboard at the focused row, selection, or top of the list (with Undo notice). |

All three return `true` (passing through to Obsidian/browser defaults) whenever:
- `!isListText(view.text)`, `evt.isComposing`, `view.shownMenu`, or `view.addMenu?.isOpen()`.
- `!target || !view.contentEl.contains(target)`, or focus is inside a text field, `view.card?.el`,
  `view.card?.overlay?.isConnected`, `view.headingField`, `view.textEditor`, a popover (date,
  repeat, tags), or a nested `princelists` block inside a card's notes (matching
  `duplicateFromKeyboard` in `src/view/keyboard-nav.ts`).
- When not multi-selecting, `Mod+C`, `Mod+X` and `Mod+V` only act when `target === view.listScrollEl`
  or `ownClosest(view.listScrollEl, target, NAV_ROW_SELECTOR)` (so pressing `Mod+V` while focus is
  on a header, filter, or tag-strip button does nothing) **(call)**.
- For `Mod+C`, `view.contentEl.win.getSelection()` has a non-collapsed text selection so
  highlighting text on a row still copies that text natively **(call)**.

### Menu layout and icons

All entries use sentence case and built-in Lucide icons:

- **Move to heading…:** `list-end`
- **Move to list…:** `folder-input`
- **Cut:** `scissors`
- **Copy:** `copy`
- **Paste / Paste below:** `clipboard-check` (matching `src/view/text-menu.ts`)
- **Duplicate:** updated from `copy` to `copy-plus` so **Copy** and **Duplicate** have distinct
  icons **(call)** (verify `folder-input` and `copy-plus` in Obsidian's Lucide set during build)

Menu placement (splitting shared tail helpers `itemMenu` / `addCardTailMenuItems` so closed and open
card menus never duplicate entries):
- **Closed item menu (list view & top-level embedded block):** `Select` — separator — slimmed
  quick actions (`Tick`/`Untick`, `Tag…`, `Add`/`Remove star`, `Repeat…`, `Set date…`, `Remove
  date`/`Remove time` when set) — separator — `New item below`, `New text below`, `New heading
  below` — separator — `Move to…`
  (heading menu with `Move to list…` at the bottom, or `Move to list…` directly when there are no
  headings), `Cut`, `Copy`, `Paste below`, `Duplicate` — separator — (`Open in list` in blocks),
  `Edit in Markdown` — separator — `Delete item` **(owner, 2026-12-10)**.
- **Open card `⋯` menu (list view & top-level embedded block):** `Move to…`, `Cut`, `Copy`,
  `Duplicate` (all four hidden while `isNewEmptyItem` is true; `Duplicate` saves unsaved card edits
  first; `Paste below` is omitted here) — separator — (`Open in list` in blocks), `Edit in
  Markdown` — separator — `Delete item` **(owner, 2026-12-10)**.
- **Heading menu (list view & top-level embedded block):** after `Tag…` and a separator, add
  `Move section to list…` (when other lists exist), `Cut section`, `Copy section`, `Paste`, and
  `Duplicate section`, followed by a separator before `Edit in Markdown` **(owner, 2026-12-10)**.
- **Text block menu (list view & top-level embedded block):** add `Cut`, `Copy`, `Paste below`
  before `Duplicate` (after a separator from `New … below`).
- **List background menu (list view) & list pane `⋯` menu:** add `Paste` (after `New heading` in
  the background menu, and in the list pane `⋯` menu).
- **Embedded block `+` context menu (`showBlockAddMenu`, desktop-only):** add `Paste` after
  `New heading`.
- **Multi-select context menu:** `Move to heading…`, `Move to list…`, existing mark/date/new
  entries, separator, `Cut`, `Copy`, `Paste below`, `Duplicate`, separator, `Delete …` (`duplicate`
  moves into the clipboard group in `PARTS`).
- **Selection bar:** `Move to` includes `Move to list…` (or opens it directly when the list has no
  headings); `More` includes `Cut`, `Copy`, `Paste below`, `Duplicate`.

## Every device

- **Desktop (macOS, Windows, Linux):** Full right-click menus, `Shift+F10` / `ContextMenu`,
  selection bar, and `Mod+C` / `Mod+X` / `Mod+V` (`Cmd` on macOS, `Ctrl` on Windows/Linux),
  including in popout windows via `view.contentEl.win`.
- **Tablet (iPadOS, Android):** All menu actions work via the open card's `⋯` menu, list pane `⋯`
  menu, heading tap menu, and selection bar (`Move to` and `More`). Hardware keyboards support
  `Mod+C` / `Mod+X` / `Mod+V`. `FuzzySuggestModal` for **Move to list…** adapts to tablet sheets
  natively.
- **Phone (iOS, Android):** No right-click is needed: single-item **Move to…**, **Cut**, **Copy**
  and **Duplicate** are reachable from the open card's `⋯` menu; **Paste** in an empty or
  heading-less list is reachable from the list pane's `⋯` menu;
  **Paste** under a heading is reachable from tapping a heading; and multi-item actions are
  reachable from the selection bar's **Move to** and **More** buttons. All touch targets use
  Obsidian's native `Menu`, `FuzzySuggestModal`, and existing selection bar buttons.
- **Screen readers (VoiceOver, NVDA, TalkBack):** Menus, `FuzzySuggestModal`, and notices use
  Obsidian's accessible primitives. The selection bar's **Move to** button switches `aria-haspopup`
  between `"menu"` and `"dialog"` to match what it opens. Every action announces its outcome via a
  `Notice` (with Undo where applicable), and keyboard-triggered moves and pastes restore focus via
  `focusRowOrFallback`.

## Not in this design

- **Native hover submenus on `MenuItem`:** not available in Obsidian's documented API (`obsidian.d.ts`).
- **Cutting or copying headings in multi-select:** omitted so Cut cannot orphan a heading's items;
  revisitable if needed **(call)**.
- **Nested compact embedded blocks (`block.compact`):** unchanged **(call)**.
- **Embedded block row keyboard shortcuts (`Mod+C`/`X`/`V`):** embedded blocks do not yet have
  row-level roving keyboard navigation (deferred in the
  [keyboard navigation design](2026-12-06-keyboard-navigation-design.md)). Top-level embedded block
  menus and selection bar are included here.

## Risks to check during the build

1. **Clipboard permissions on mobile (iOS / Android) for `navigator.clipboard.readText()`:** verify
   that menu-triggered **Paste** works cleanly in Obsidian's WebView on iOS and Android, and shows
   a clear notice if the OS blocks clipboard reads.
2. **Obsidian's own `Mod+C` / `Mod+X` / `Mod+V` handling:** verify on desktop (and popout windows)
   that `view.scope` receives `Mod+C` / `Mod+X` / `Mod+V` when a list row has focus, while leaving
   native copy/cut/paste completely intact inside text fields, card notes, and selected row text.
3. **Cross-file Undo and unsaved destination panes:** verify that flushing `destView.save()` before
   `app.vault.process` updates an open destination pane cleanly, and that two-file Undo reverts both
   files without racing `setViewData`.
4. **Lucide icon names and Gallery modal stacking:** verify `folder-input` and `copy-plus` render
   at `minAppVersion: "1.15.0"`, and that `FuzzySuggestModal` stacks cleanly above
   `GALLERY_OVERLAY_CLASS`.

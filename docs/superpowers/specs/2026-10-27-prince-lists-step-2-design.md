---
status: live
verified: 2026-12-03
governs: [src/**, styles.css, manifest.json]
---

# PrinceLists for Obsidian: step two, ready to move in

Step one made a single list work. Step two adds what the owner needs before moving their todos
into Obsidian for good **(owner, 2026-10-27)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the owner decided it on 2026-10-27 unless another date is given; **(call)** means
the designer did, and a builder may revisit it. Everything step one decided still holds, its rules
included: an edit replaces only the lines it concerns, nothing is written in the background, and
only documented Obsidian APIs are used.

**Keys:** Cmd in this design means Obsidian's `Mod` key, which is Ctrl on Windows and Linux.

## At a glance

- **Checklists** in an item's notes can be ticked in its card.
- **Cmd+F** filters the open list, or the Schedule.
- **A list can show inside another note,** such as a daily note, through a `princelists` code
  block. Its items can be ticked, added, deleted and dragged there, without cards.
- **"Turn into list"** adds the marker to the note you're in.
- **An item can have a When,** the day you plan to do it, shown as the day alone. A Schedule
  view gathers every list's items with a When under a month calendar: Overdue (when non-empty),
  Today and Upcoming.
- **An item can be starred.**
- **An empty list says how to add an item,** and Cmd+Enter adds one.
- **Dragging a heading moves its whole section,** and an arrow beside a heading collapses it.
- **Formatting in a card:** Cmd+B, Cmd+I and Cmd+K, a format bar under the notes, and "Edit in
  Markdown", which opens the list as Markdown at the item.
- **Notes edited one block at a time:** a card's notes and the list note stayed drawn as in a note,
  and only the paragraph, table or list item you clicked showed its Markdown. [Notes in one
  editor](2026-10-29-notes-in-one-editor-design.md) replaced this.
- **Right-click menus:** a heading's menu gains "Edit in Markdown" and collapsing or expanding
  every heading, and the list's background has a menu of its own on desktop.
- **A settings page:** a folder for new lists, how long ticked items stay before they're archived,
  where the floating "+" that adds an item shows, whether a list's header shows the Schedule
  button, and a button that brings back the Schedule's tab.
- **Not in step two:** a Favorites view, and a New list button on Obsidian's New tab screen (see
  "Still later").

**Done when (call):** step two is released and the owner has moved their lists in from their
current todo app. Step one's own "Done when" doesn't change. The maintainer called
this met on 2026-10-30 **(owner)**.

## What's written in the file

### When (owner)

- **The interface calls it the date (owner, 2026-10-28):** "When" is this design's name for it, and
  no text in the view, a label or the Schedule says "When".
- **Written as Tasks' scheduled date,** ` ⏳ YYYY-MM-DD`, among the title line's trailing Tasks
  fields, so Tasks and its queries read it as scheduled. Tasks also accepts `⌛`; the plugin reads
  both and writes `⏳` **(call)**.
- **In the view it never shows as `⏳`:** a row shows only the day, with no icon **(owner,
  2026-11-05)**: a date reads as one without it, and the icon took room on a phone's row. A
  repeating item's row also shows the `repeat` icon (repeating items' design, "Showing a repeat").
  An item with a `⏰` shows its time after the day (calendar reminders' design).
- **Setting a When (call)** on an item that has one replaces its date in place. A new one goes at
  the end of the trailing Tasks fields and tags, so after any tags, before a block ID (` ^id`)
  and trailing whitespace if the line has them. Clearing it removes the field and the space before it.
- **Several scheduled fields on one line (call),** for example after a Sync merge: the view shows
  the earliest, and setting or clearing a When replaces them all.
- **A day, no time:** Tasks' format has none. An item's `⏰` holds its time (calendar reminders'
  design).
- **Setting a When moves the `⏰` (owner, 2026-12-01):** a valid one goes to the new date, keeping its
  time. Removing the When removes the `⏰`; a `⏰` on an item with no When stays.

### Star (owner)

- **` ⭐` at the end of the title,** before any `✔` mark and the trailing Tasks fields, so Tasks
  still reads them. Tasks shows the star as part of the item's text.
- **The order on a line with everything:**
  `- [x] Buy milk ⭐ 🔚 5x ✔ 2026-10-27 18:05 🔁 every day ⏳ 2026-10-30 ^id`. The title, then the
  star, then a repeating item's `🔚` end, then the `✔` mark, then the `⏰` reminder, then the Tasks
  fields with the When last, then a block ID.
- **A title ending in a space and `⭐`** (with an optional U+FE0F) is starred **(call)**: `5⭐`
  isn't. The title is the text before any `✔` mark and the trailing Tasks fields, as the parser
  splits the line. The row hides the emoji and shows Lucide's `star` icon instead.
- **The title field shows the title without its star,** and saving puts ` ⭐` back, so typing can't
  drop the star or add a second one **(call)**.
- **Removing the star** removes the space, the `⭐` and any U+FE0F after it, and nothing else,
  except on an item with no title whose first field is a tag **(owner, 2026-11-03)**. Starring
  `- [ ] #errand` adds a space before the tag as well, which a tag needs, giving
  `- [ ]  ⭐ #errand`, and removing the star takes that space back. So star then unstar gives back
  the line it started from, as tick then untick does. Starring adds that space even when white
  space is already there, so `- [ ]  #errand` stars to `- [ ]  ⭐  #errand` and comes back too
  **(owner, 2026-11-04)**.

### Checklist lines

- **The format is step one's** ("Checklists"): checkbox lines in an item's notes are its checklist.
- **Ticking one writes `x` in its brackets, and unticking writes a space (call).** Nothing else on
  the line changes, no `✔` and no date: a checklist line is a step of an item, not an item. As for
  items, any character other than a space counts as ticked.

### The marker, added by "Turn into list" (owner: the marker only)

- **With frontmatter** (`getFrontMatterInfo`, at byte 0): `princelists: true` goes in as the last
  line before the closing `---`. The YAML is never re-serialized.
- **Only into frontmatter that is a mapping (call).** If the YAML isn't an object (a list, a
  single value or broken YAML), adding a line would leave it invalid, so the command changes
  nothing and says so. Empty frontmatter, or one holding only comments, counts as a mapping.
- **The YAML is read from the text being edited (call)** with `parseYaml`, as the marker is read,
  not from the metadata cache, which can lag the file.
- **A `princelists:` line already there** with another single-line value, such as `false`, is
  replaced. The key may be quoted or have spaces before its colon. If its value runs over several
  lines, the command changes nothing and says so **(call)**.
- **Without frontmatter:** `---`, `princelists: true` and `---` go before the first line, with the
  file's usual line ending.
- **Nothing else in the note changes.** `- [ ]` lines become items. Plain bullets stay content the
  plugin leaves alone.

## The features

### Ticking checklists

- **In a card's notes and the list note, a checklist's checkboxes work** (step one disables them).
  A click ticks or unticks that line through the same guarded write as other edits, and Cmd+Z
  undoes it.
- **Which line a checkbox ticks:** the notes' editor knows which line drew each box, so a box ticks
  its own line, and one inside a block Obsidian's renderer draws, such as a callout, is disabled
  ([notes in one editor](2026-10-29-notes-in-one-editor-design.md), "Checkboxes"). Step two
  counted rendered boxes against checklist lines instead, which that design replaces.
- **Nested checklist lines** tick the same way.
- **The list note's boxes tick the same way.** Its checkbox lines are always nested, under a
  bullet, since a top-level one is an item.
- **The row shows nothing about a checklist (call).** A progress count wasn't asked for.

### Cmd+F: filter the list or the Schedule (owner: the open view only)

- **Cmd+F, while a list has focus, opens a filter field** at the top of the list, below the list
  note **(call)**. It's registered on the view's own `scope`, as Cmd+Z is, so it applies only
  while the list has focus and isn't a default hotkey. Cmd+F in a Markdown note is untouched.
- **A "Filter list" command (owner, 2026-11-06)** opens the same field, for mobile and for anyone
  who wants another hotkey. It has no default hotkey **(call)**, and its id stays `find-in-list`.
- **A filter icon opens and closes it (owner, 2026-11-06),** on desktop and mobile: a `list-filter`
  view action in a list's header named "Filter list", with its key on desktop as "New item" has,
  shown only on a list. A magnifier was tried first and looked too much like Obsidian's own search.
  A press while the field is open closes it, as Escape does, which shows every row once nothing in the
  tag strip is lit, or with "Tag strip" set to "While filtering"
  ([filtering by tag](2026-11-07-tag-filter-design.md), "Filtering"). While it's open
  the icon is pressed, in the active icon color on desktop; on mobile Obsidian gives a header's
  icons one color, as its own bookmark icon shows, so the open field shows it there
  (owner, 2026-11-06). The field's row ends with the
  show-archived toggle, which the icon replaced in the header (step one, "Done and archived").
- **The field is Obsidian's own search field (owner, 2026-11-07),** whose clear button shows once
  it holds text and empties it as deleting the text does, keeping focus in it. Like Obsidian's own,
  it shows a magnifying glass and reads "Search..." (owner, 2026-11-07). On wide panes the field caps
  at 320 px and sits beside labeled outline pill toggles ("Starred" and "Archived") matching the tag
  strip; on narrow panes (480 px and below) the field fills the row and the toggles collapse to
  icon-only pills (owner, 2026-12-08).
- **As you type, items the text doesn't find hide.** The match is by words, with Obsidian's
  `prepareSimpleSearch` (owner, 2026-11-27): each word typed appears as written, in any order, so
  "oat mi" and "milk oat" find "Oat milk", and "mlk" finds nothing. Letters in order with gaps, as
  `prepareFuzzySearch` matches, found too much: two or three letters matched almost any long note
  (owner, 2026-11-27). It ignores case and folds accents as Obsidian does, so "e" finds "é"
  (owner, 2026-11-06), which needs Obsidian 1.15.0 (the design's "Minimum Obsidian version").
  - **It searches the title, the notes, and the When and `⏰` as the file writes them (owner,
    2026-11-06),**
    Markdown included. The words may be spread over the title and the notes, so "milk recipe"
    finds "Oat milk" whose notes say "recipe" (owner, 2026-11-27). The When matches letter for
    letter, as part of the day, apart from the words, so `2026-11` finds November's items and not
    `2026-12-01` (owner, 2026-11-06). The words a row shows for its day ("Tomorrow", "Fri") don't match,
    since they change each day and with Obsidian's language.
  - **Spaces around the text are ignored,** and spaces alone filter nothing **(call)**.
  - **The view builds the matcher and passes it to core,** which has no Obsidian imports **(call)**.
  - **The list redraws once typing pauses for 100 ms,** not at every letter, and at once when the
    field is emptied **(call)**.
- **While the field holds text, each word it matches is colored**
  ([highlighting what Find finds](2026-11-27-find-highlight-design.md)).
- **Every heading shows while filtering (owner, 2026-11-07),** whether or not one of its items
  matches, so the list keeps its shape. Headings themselves aren't searched.
- **Content the plugin leaves alone hides while filtering (call),** since it isn't an item and
  can't match. A paragraph between items is a text, which matches as an item does
  ([text between items](2026-12-02-text-in-lists-design.md), "Filters").
- **Archived items are searched only while "Show archived items" is on.**
- **"Show starred only" hides every item that isn't starred (owner, 2026-11-06),** in a list and
  in the Schedule. A star toggle in the field's row, before a list's archived toggle, turns it on
  and off, and so does an item of that name in the pane's menu: a list's ⋯ menu, beside "Show
  archived items", and the Schedule's, which in a sidebar opens from a right-click on its tab. It
  filters as typed text does: every heading shows, a Schedule group shows while one of its items
  shows, collapsed ones included, and content the plugin leaves alone hides. With text in the
  field too, an item shows only if it's starred and matches. While it's on, the toggle is filled in
  the star's color ("Star color" in Settings), as a row's star is, and a press on it doesn't take
  focus from the field **(call)**. Its tooltip stays "Show starred only", and it has no key **(call)**. It's on only
  while the field is open, so the lit toggle always shows why items are hidden: the menu item
  opens the field when it's closed, without focusing it **(call)**, and closing the field turns it
  off (owner, 2026-11-06). It isn't remembered (owner, 2026-11-06).
- **Escape in the field ends the filter,** as the filter icon does, and shows every row again once
  nothing in the tag strip is lit, or with "Tag strip" set to "While filtering".
- **The field stays open when focus leaves it (owner, 2026-11-06),** empty or not, until Escape,
  the filter icon, or another note or the list closing ends it. Like "Show archived items", it
  isn't remembered **(call)**.
- **Everything else works while filtering (call):** ticking, cards, dragging and adding. A drop
  goes after the visible row above it, as it does past hidden archived rows. A new item, or an item
  whose card is open, stays shown while its card is open even if it doesn't match.
- **The Schedule filters too (owner, 2026-11-06).** Cmd+F while it has focus, or "Filter list"
  while it's the active view, opens a field under its title, above the calendar, which reads
  "Search..."
  as a list's does. One command keeps one hotkey for both views. A filter icon at the right of its title,
  "Filter schedule", opens and closes it too, since a sidebar hides a view's header
  **(owner, 2026-11-06)**; its row has no archived toggle, since the Schedule never shows archived
  items. It works as a list's field, and:
  - **The list's name is searched too (owner, 2026-11-06),** besides the title, the notes and
    the When, so typing a list's name shows its dated items. The words may be spread over the
    title, the notes and the list's name (owner, 2026-11-27).
  - **A group shows while one of its items shows, collapsed ones too (owner, 2026-11-06),** and a
    collapsed group is collapsed again when the filter ends, as a list's sections are.
- **With no match, "No items match" shows (owner, 2026-11-07),** centered across the pane, below
  a list's headings or in the Schedule in place of its groups. It sits in the rows' own flow
  rather than centered in the space left, so nothing above it moves as it comes and goes
  **(call)**. A list with no items keeps its own hint, and a Schedule with no dated items its own
  message.

### A list inside another note (owner)

*Updated by [full item cards in embedded lists](2026-12-06-embedded-list-cards-design.md): top-level
embedded lists now open full item cards (with notes, tags, stars, dates, reminders and repeats),
show the full desktop right-click menu, and can be inserted with the **Insert embedded list**
command. Nested blocks inside another list's notes keep the compact inline title editor below.*

- **Written as a code block** naming the list with a link:

  ````markdown
  ```princelists
  [[Groceries]]
  ```
  ````

  It renders through `registerMarkdownCodeBlockProcessor` (since 0.9.7), in reading view and Live
  Preview. The block is typed by hand in step two **(call)**.
- **It shows (owner):** the list's name as a link to it, its headings, and its items as rows with
  a checkbox, the rendered title, the star and the When. The list note, the items' notes and
  content the plugin leaves alone don't show **(call)**, and there are no cards.
  - Done items stay gray until archived. Archived items are hidden, with no "Show archived items"
    **(call)**.
- **Repeating items that came due come back** when the note opens or gets focus, or Obsidian's
  window does, while the block is shown and no field or drag is open, never when the list
  changes. Every item in its list counts, hidden ones included
  ([repeating items](2026-11-13-repeating-items-design.md), "Coming back").
- **Ticking** works as in the list view.
- **Titles are edited in place (call).** A click on a row, not on its checkbox, the zone beside it
  or a link, turns its title into a field, so a row with no title can be edited too: Enter or
  leaving saves, Escape cancels. A change to the file from elsewhere while the field is open waits
  for it to close before the block draws it **(call)**; the field saves to its line as that change
  moved it. A line that went writes nothing and shows the list view's message with "Copy text" for
  what was typed, or "This list changed elsewhere. Try again." for a field emptied by hand; a field
  left as it opened shows nothing, since nothing is lost **(call)**. The same message shows when the
  block's link comes to lead to another note, or the list is renamed, while a field is open. Until
  the block draws again, its other rows may stand on lines the change moved, so a tick, a click, a
  right-click or a drag on one only closes the field and redraws: it never acts on the item that is
  now on that line **(call)**.
- **Adding:** a "New item" button below the rows adds an item where "+" puts one with nothing
  selected, as the list's first item, and opens its title field **(call)**. Shift+Enter adds the
  next one. Leaving a new item with an empty title removes it, as in the list view.
- **Deleting (call):** a trash button shows at the end of the title field while it's open, on
  desktop and mobile, since mobile has no long-press menu. On desktop, right-clicking an item
  offers Delete item too. Both show the Undo message, as Delete item does in the list view. The
  trash button deletes without saving what was typed in the field **(call)**, so Undo brings back
  the item as the file had it.
- **Dragging** works within the block, within and between sections: with a mouse or trackpad on
  desktop or mobile (and a pen on desktop), and hold-and-move for touch and mobile pens, with the
  list view's drop rules. Lifting an item closes an open
  title field and saves it. Until then, a mouse press that can lift another item leaves the
  field open, without its focus, so the rows don't move under the press; the press's click
  closes it as any click does, and a release outside the block, or a drag that ends before
  its lift, closes and saves it **(call)**.
  A hold on an item opens no menu, and a swipe that starts no lift scrolls the note.
  - **The item lands where the drop line showed (owner, 2026-11-02),** even when that save
    removes an empty new item and so moves the lines below it: the drag aims with the rows as
    drawn, and the move follows each drawn row's line to where it is now. A drop under the row
    that save removed goes under the row above it, as if that row had never shown **(call)**. A
    change from elsewhere between the drop and the move writes nothing and shows "This list
    changed elsewhere. Try again.", as a tick does **(call)**. A draw during the drag, such as for
    a change from elsewhere, ends it with nothing written, with the mouse as with a finger
    **(call)**.
- **No edge scrolling in a block (call):** the block sits in the note's scroller, which is
  Obsidian's, and the plugin doesn't reach into Obsidian's own elements. A drop beyond what shows
  needs the list view. For the same reason, a lifted row can shift once, as an open title field
  above it closes, instead of being scrolled back under the pointer.
- **Writes go to the list's file** through the same guarded edits. An open list view of that file
  follows them as a change from outside **(call)**. Cmd+Z doesn't step through edits made in a
  block, not even in a list view whose notes hold the block: each keeps its own history, and a
  block's delete shows an Undo message **(owner, 2026-11-04)**.
- **It follows changes to the list file,** and draws again only when they change its rows. Its
  listeners belong to a `MarkdownRenderChild`, so they go when the block does. The metadata cache
  reports each of the block's own writes, sometimes only after a later one has landed; a late report
  is the block's own write, not a change from outside.
- **In a list's own notes (owner, 2026-11-02):** a block in the list note or an item's notes draws
  its rows with the list view's classes and line attribute, for its own list's lines. The list
  view finds, renumbers and aims drops at only its own rows, and never acts on the block's rows:
  a click, right-click or drag on them is the block's. A click in a block in the list note still
  closes an open card, as any click on the list note does.
  - **The block works there as in a note (owner, 2026-11-03):** a click on a row's box or the zone
    beside it ticks it, a click elsewhere on the row opens its title field, and items drag, with the
    mouse and with hold-and-move. Keys and typing in the block, its title field included, are the
    block's alone, and so are keys after a press on one of its rows: the view's keys, such as
    Cmd+Enter, Cmd+Z and Escape, and its own field undo leave them be. A press elsewhere on the
    block shows its Markdown, as on any drawn block in the notes (the notes design, "What shows
    drawn").
- **A link to no file, or to a note without the marker,** shows a gray line saying so, naming the
  link. So does a block that names the note it's in **(call)**: that note may be open in an editor
  with typing not yet saved. A note from outside the vault can't be linked, so it can't be shown
  this way.

### Turn into list (owner)

- **A "Turn into list" command,** available while the active note is a Markdown note in the vault
  without the marker. The note's file menu (right-click in the file explorer, or a long-press on
  mobile) has it too **(call)**.
- **It writes the marker** as "What's written in the file" says, then opens the note as a list.
  - **The write path (call):** when the note is open in a Markdown editor, the view is saved first
    (`TextFileView.save`), so typing not yet saved isn't lost. The line then goes in with
    `vault.process`. Not through the editor, against Obsidian's guideline to prefer the Editor API
    for the active file: while the editor shows the note's properties, it drops an edit inside the
    frontmatter (observed in 1.14.4), so a `princelists: false` line stayed as it was.
  - The note opens as a list once the metadata cache reports the marker for it, not straight after
    the write. A wait that never sees the marker ends with the next "Turn into list", a failed
    write, or the note's rename or deletion, and otherwise when the plugin unloads: there's no
    timer, as everywhere in the plugin **(call)**.
  - **A CRLF note open in an editor is saved with LF line endings,** as Obsidian's editor saves
    any note (observed in 1.14.4). A note that isn't open keeps CRLF.
- **Only notes in the vault (call).** A note from outside the vault has no parent folder (observed
  in 1.14.4), which is how it's told apart, as step one does for pictures.
- **"Turn into note" undoes it (owner, 2026-10-29),** as a command and in a list's file menu, so
  turning a note into a list isn't a one-way door. It takes out only the marker's line, or the
  frontmatter with it when the marker was all it held, so a note Turn into list gave frontmatter
  gets back its text. Items stay `- [ ]` lines. A tab showing the list switches to Markdown by
  itself; otherwise the note opens as Markdown. Typing not yet saved, in an editor or the list, is
  saved first, and the write goes through `vault.process`, as for Turn into list.
  - A marker that isn't on a line of its own, such as `{princelists: true}`, or whose value runs
    over several lines, is left as it is, with a message saying so **(call)**.

### When and the Schedule view (owner)

- **Setting a When (owner, 2026-10-27):** the card's buttons under its notes have a calendar
  icon, after the repeat button. Once the item has a When, its day takes the icon's place, with no
  icon of its own, as on the row, in `--text-accent` as the repeat button is while the item repeats
  **(owner, 2026-11-17)**. Clicking either opens the date selector, a popover on desktop and
  tablet, and a modal on a phone, with Today, Tomorrow and a month grid PrinceLists draws, since
  Obsidian has no date picker API ([calendar reminders](2026-12-01-calendar-reminders-design.md),
  "Setting it", which says why the platform's own picker went). An item with a `⏰` shows its time
  after the day, as its row does.
  - **The card's buttons sit in a row under its notes (owner, 2026-11-17),** at every width, at the
    row's end, with the item's tags just before them, each with its ×. The buttons keep their
    places whatever tags it has: the tag button, the star, the repeat button, the When and ⋯, in
    the order a row shows its tags, star, repeat and day **(owner, 2026-11-17)**. Tags that don't
    fit beside the buttons take their own line above them, from the line's start, the buttons
    still at the end **(owner, 2026-12-02)**, and a tag wider than the card breaks within its text
    **(call)**, since on a phone the buttons leave little room beside them. The title has its line
    to itself, at the card's whole width. The format bar sits between the notes and the buttons,
    shown while the notes have focus and keeping its room while hidden, on a phone too, so the card
    never changes height and no button moves when the notes take or lose focus
    **(owner, 2026-11-17)**.
    While hidden, its room reads as part of the notes: it shows the text cursor, and a click or tap
    there puts the caret at the notes' end **(owner, 2026-11-17)**. This replaces the bar under the
    buttons, which made the card a row taller while the notes had focus. A mouse press on a button
    leaves focus in the notes through the click, since leaving them draws a link on the caret's line
    as its label and could pull the row up mid-press **(call)**; a phone's tap goes to what it
    touched, and lowers the keyboard for the date selector. Brought into view for a row's Set date…
    or Repeat…, or an item opened from the Schedule, the row stays clear of mobile's
    navigation bar and desktop's status bar, and on desktop of the floating "+" where it shows,
    since it hides on mobile while a card is open **(call)**; from the Schedule, the card's top
    shows too where the card fits. A card's popover floats clear of the same, and the list doesn't
    scroll for it **(owner, 2026-12-01)**
    (filtering by tag's design, "The card"). On a desktop
    card the buttons and the bar's room take two rows more than the title's line did, three on a
    card narrow enough that the bar wraps; with long notes on a phone, the row can be below the
    screen. This replaces the buttons at the title's right, and their line of their own under it in
    a view 480 px wide or narrower **(owner, 2026-11-05)** or too narrow for the title, which left
    half a phone's line empty.
  - **The date selector's Clear removes the When (owner, 2026-12-01),** as the item's menu's
    Remove date does. There is no clear button among the card's buttons: it crowded them.
- **On a row (call):** a short day at the row's end, with no icon of its own: "Today", "Tomorrow", a
  weekday for the rest of the next seven days, or else the date, in the language set in Obsidian.
  A past day shows "Yesterday" for the day before today and the date for any earlier day, ticked or
  not, unless the item is overdue (below). A repeating item's `repeat` icon stands just before it
  (repeating items' design, "Showing a repeat").
  - **A date in the current year has no year (owner, 2026-11-05),** such as "Nov 12", since the
    year took much of the row; one in another year keeps it, such as "Jan 4, 2027".
  - **An overdue item reads as late (owner, 2026-11-26, #163),** in a list, a list inside another
    note and the Schedule alike, so one item reads the same everywhere. It's overdue when it isn't
    ticked and its When, the `⏳` the row shows, is before today; a `📅` or `🛫` date doesn't count
    **(call)**. A ticked item shows its day as any past day does, and a tick or an untick changes
    the day's label and color at once **(call)**. Like every row, it runs no timer: an item turns
    overdue when its view next draws after midnight, and a list or a list inside another note draws
    again when it or Obsidian's window gets focus on a new day, as the Schedule does **(call)**.
  - **Its label is a setting (owner, 2026-11-26),** "Overdue label" (Settings, below):
    "Yesterday or the date", the default, which shows the day as any past day shows it, so a row
    shows when it slipped without opening the card; "Overdue", which matches its Schedule group; or
    "Today".
  - **Its color is a setting too (owner, 2026-11-27),** "Overdue color", None by default, with
    every label. Each choice is one of Obsidian's documented theme colors, such as `--color-red`, so
    it follows the theme and light and dark mode; a free color picker was weighed and turned down
    for that reason (owner, 2026-11-27). The `repeat` icon before it keeps `--text-muted`
    **(call)**.
  - **Today's day has a color of its own (owner, 2026-11-27),** "Today color", None by
    default: a row that isn't ticked and whose When is today takes it, the rule an overdue item
    follows **(call)**. An overdue item that shows "Today" keeps the overdue color, so it still
    reads as late.
  - **Upcoming days have a color too (owner, 2026-11-27),** "Upcoming color", None by default: a
    row that isn't ticked and whose When is after today, tomorrow included, takes it, by the same
    rule.
  - **A screen reader hears "Overdue,"** then the day as "Yesterday or the date" shows it, such as
    "Overdue, Yesterday" or "Overdue, Nov 23", whatever the label shows, since the color can't
    reach it. It's text only a screen reader reads, in place of the shown label, never an
    `aria-label`, which Obsidian shows as a tooltip **(call)**.
  - **The card shows the day as "Yesterday or the date" does,** in its accent color, whatever the
    setting, so an overdue item's date is one click away **(call)**. The repeat form's next days
    and the "Back …" notice are never past, so they don't change.
  - **Showing "Today" for every past day by default was weighed (owner, 2026-11-26)** and left as
    an option: it hides which items slipped.
- **The Schedule view** is a view of its own, opened with an "Open schedule" command and a ribbon
  icon **(call)**. The icon is Lucide's `calendar-clock`, not `calendar`, which the Daily notes
  core plugin's ribbon button uses **(owner, 2026-10-27)**. It gathers, from every list in the vault, the items with a When
  that are open or done but not yet archived. A row shows its tags too, after the title and before
  the star (filtering by tag's design, "Rows"). A compact month calendar always sits above the list,
  showing dots for dated items and filtering to a tapped day ([Schedule calendar](2026-12-06-schedule-calendar-design.md)).
  A vault note with `princelists: schedule` in its frontmatter also opens in the Schedule view
  ([Schedule note](2026-12-10-schedule-note-design.md)).
- **A list's ⋯ menu also has "Open schedule" (owner, 2026-10-27),** for anyone who keeps the
  ribbon hidden or doesn't know the command.
- **So can a list's header (owner, 2026-11-05):** a `calendar-clock` view action named "Open
  schedule", left of Filter list, which shows once the settings turn it on; it's off by
  default. Like Filter list, it shows only on a list. The ⋯ menu's item stays either way.
- **Its groups (owner, 2026-12-06):** Overdue (days before today), Today and Upcoming (days after
  today), replacing the earlier four-group layout (`Today`, `Tomorrow`, `Next 7 days`, `Later`).
  - While unfiltered and the vault has at least one dated item, `Overdue` hides when empty while
    `Today` and `Upcoming` always show, with a quiet empty hint when one has no items **(owner,
    2026-12-06)**. While filtering, empty groups hide as before.
  - Within a group, items go by day, then those whose reminder is on that day by its time (a date-only
    reminder at the default time), then by list name, then by their order in the list **(call)**.
- **Group by list (owner, 2026-11-15, #239)** splits each group into a subheading per list, so a busy
  Today can be read list by list.
  - **The toggle** is a `calendar-arrow-down` button left of the filter icon beside the title,
    rather than a view action: the right sidebar, where the Schedule lives, hides the view's
    header. Grouped is the default, so the button names the other view, "Sort by date", where each
    group's items are in date order across every list, and is lit while that view shows, as the
    filter icon is lit while filtering **(owner, 2026-11-15)**.
  - **It's remembered (owner):** it's kept in the plugin's data, so it stays as it was left after
    Obsidian restarts and in a Schedule opened later. A list's "Show archived" isn't restored, but
    grouping is a layout preference. Open Schedules follow at once, and again when Sync brings a
    change. Grouped is the default, since it's how the owner wants the Schedule to read, and a
    stored value that isn't true or false is read as the default.
  - **No setting (owner, 2026-11-15):** the button is the one place to switch it; a toggle on the
    settings page for the same value was dropped as a second way to do one thing.
  - **Subheadings go by list name,** then by path, so two lists of one name in different folders
    get one each **(call)**. Within one, items go by day, then by reminder time as above, then by
    their order in the list. A list with no item shown gets no subheading, as empty groups hide
    while filtering.
  - **A subheading shows (owner, 2026-12-08; its icon, owner, 2026-12-29)** the plugin's `list-todo` icon in the checkboxes'
    column, so it doesn't read as an item, and the list's name smaller and muted so tasks stand out
    first. A list in a folder keeps its path in a top-placed tooltip on the list name and shows the
    folder inline only when two lists share the same name. A name or folder that wraps stays beside
    the icon; group headings, list subheadings and Schedule rows all share a pointer cursor and a
    subtle hover highlight **(owner, 2026-12-08)**.
  - **A row under a subheading drops the list's name and folder,** since the subheading says them.
  - **A click on a subheading opens its list (owner),** in the tab a click on a row would use, with
    no card open: a card already open there closes, as Escape closes it **(owner, 2026-11-15)**. A
    subheading doesn't collapse, so that click has one meaning **(owner, 2026-11-15)**. Its name
    and folder are a button, so Tab reaches it, with Obsidian's focus ring, and Enter opens the
    list too **(owner, 2026-11-15)**; the button is styled as the subheading's text.
- **Each row shows** a checkbox, the title, the star, the list's name in gray unless grouped by
  list, the day and its reminder, if it has one. In a pane wider than 480 px, the list's name sits
  as a quiet left-aligned subtitle directly under the title so the first line matches a normal list
  row; in a narrower one it folds into the secondary metadata line **(owner, 2026-12-08)**. It shows
  the name only, and the list's path in a tooltip on hover, for a list in a folder **(owner,
  2026-11-15)**: the folder on every row made the Schedule busy. The star and the day stay right
  after the title in a wide pane, however long the list's name; in a narrow pane (480 px or less)
  metadata (star, repeat, day, reminder), list name and tags sit on a compact secondary line below
  the title so titles take the full width **(owner, 2026-12-08)**.
  - **Today's items show "Today" too (owner, 2026-10-28),** as in a list, so rows in the `Today`
    overview group still carry a date label (while rows under a selected calendar day omit the
    redundant day label; see [Schedule calendar](2026-12-06-schedule-calendar-design.md)).
- **The page (owner, 2026-12-06)** has a list's margins and readable line width, and "Schedule" as
  its title in a list's title style, with the month calendar directly below it (replacing the
  earlier muted description line so more items fit above the fold). The empty page says how an item
  gets a When **(owner, 2026-11-04)**.
  - **In a pane about as narrow as a sidebar (owner, 2026-11-04),** it has a sidebar's margins and
    the title at heading size, through a container query; the width where that starts, 480 px, is
    a **(call)**. On desktop its bottom margin grows by the floating "+"'s room for the status bar,
    so the last row scrolls clear of it **(call)**.
- **Ticking works in place.** A repeating item (🔁) ticks like any other, with the "Back" notice a
  tick in its list shows; one the plugin can't repeat shows the same message as in its list instead
  of ticking. A tick is worked out on the text the view last read, so a list changed, renamed or
  deleted since then shows "This list changed elsewhere. Try again." and writes nothing, and so does
  a click that opens a list that's gone. Rows can't be dragged: their order comes from the days.
- **A group's heading collapses as a list's does (owner, 2026-11-05),** with the same arrow in the
  checkboxes' column, so it doesn't read as an item without its checkbox, and clicking anywhere on
  the heading collapses or expands it **(owner, 2026-12-06)**. As in a list, it isn't remembered:
  every group is open each time the view opens.
- **A click on a row,** away from a link, its checkbox and the zone beside it, opens its list with
  that item's card open **(call)**: in a tab whose list view already shows that list, else in a new
  tab. The card opens only while the item's line still reads as the view showed it, so an edit since
  then opens the list with no card.
- **It's a view in the right sidebar (owner, 2026-11-02),** a tab with its `calendar-clock` icon
  beside core views such as Backlinks and Outline, so it stays beside the list in use. The ribbon
  icon, the command, and a list's menu item and header button open it there with
  `getRightLeaf(false)` and `setViewState`, or show it where it already is, such as in a main-area
  tab kept from an earlier version (independent of file-backed Schedule notes). It's a static view
  (`navigation` false), so a link in a row opens in the main area rather than in its place, and the
  file that was active stays active while it has focus (observed in 1.14.5).
  - **Its tab is added when the user turns the plugin on (owner, 2026-11-04),** in
    `onUserEnable` (`@since` 1.7.2), which Obsidian's docs name as the place to open a plugin's
    view. It's added without being shown, unless a Schedule is open already. It isn't added when
    Obsidian starts: Obsidian keeps the tab in its workspace from one start to the next, and adding
    it at every start brought back a tab the user had closed.
  - **A closed tab comes back from the settings (owner, 2026-11-04):** the "Add to sidebar" button of
    the "Schedule in sidebar" setting does what the ribbon icon does.
- **It updates (call)** when it opens, when it gets focus, and when a list changes, through the
  metadata cache's `changed` event and the vault's `rename` and `delete`. Those keep the lists it
  has read current, so focus reads only lists it doesn't hold yet, and it draws again only when
  today, its rows or the overdue settings change. Like a list, it runs no timer, so a view left
  open over midnight moves its items when it or Obsidian's window next gets focus.
- **Repeating items that came due come back** when it opens or gets focus, or Obsidian's window
  does, while shown, never when a list changes. Every item in
  the lists it reads counts, archived and undated ones included
  ([repeating items](2026-11-13-repeating-items-design.md), "Coming back").
- **Lists are found** by the marker in the metadata cache's frontmatter, and read with
  `vault.cachedRead`. Notes outside the vault aren't included.

### An empty list says how to add an item (owner)

- **A list with no items shows a gray hint** centered in the space below the list note, in
  `--text-faint`. It goes as soon as the first item is added and comes back if the last one is
  deleted. A list whose items are all archived and hidden doesn't show it **(call)**.
- **The text:** "Press Cmd+Enter or + to add an item" on macOS, with Ctrl+Enter on Windows and
  Linux, and "Tap + to add an item" on mobile, which usually has no keyboard. Where the settings
  show no "+" on that device, it leaves the "+" out: "Press Cmd+Enter to add an item", and "Press
  Enter in the title to add an item" on mobile **(owner, 2026-11-05)**. Changing the "+"'s
  setting draws open empty lists again, so the hint follows at once; a list with items only shows
  or hides its buttons. On mobile the hint keeps naming "+" while a new list's focused title hides
  the "+": it shows once the title loses focus, and Enter in the title also adds the first item
  **(call)**.
- **Cmd+Enter adds an item (owner),** the same as "+" on desktop: below the selected item, or as
  the list's first item when nothing is selected. It's registered on the view's own `scope` as
  `Mod+Enter`, like Cmd+Z, so it works anywhere in a list that has focus, a card's fields included,
  and isn't a default hotkey **(call)**.

### Dragging a heading (owner)

- **Dragging a heading moves its section:** the heading and every line up to the next heading.
  That covers its items with their notes, hidden archived items and content the plugin leaves alone.
- **A section ends at the next heading of any level (call),** as step one's sections do, so
  dragging a `##` doesn't take a `###` below it along.
- **It's started as an item drag is:** with a mouse or trackpad on desktop or mobile (and a pen on
  desktop), and by holding and then moving for touch and mobile pens, where a tap still opens the
  heading menu. While selecting, a tap selects the heading
  ([selecting several rows](2026-11-07-select-several-design.md), "While selecting").
  The drag closes an open card first. A heading whose name field is open doesn't drag **(call)**.
- **A section drops only between sections (call):** before another heading, or at the end of the
  list. The drop line shows above the heading it will go before, or under the last row for the
  end. It never drops above the items before the first heading, which would join the moved
  section, and that unnamed section has no heading to drag.
- **Over a row, the section goes before the first heading shown below the gap (call):** the gap is
  under the row in its lower half and above it otherwise, as for an item, and with no heading
  below, it goes to the end.
- **On mobile only the heading lifts (call);** its rows stay in place until the drop redraws
  the list.
- **The file (call):** the section's lines move as they are, and the move goes through step one's
  check (`src/core/edit-check.ts`): if it would change how the rest of the list reads, such as a
  moved setext heading joining the paragraph above it, one empty line goes before it, and if that
  doesn't help, nothing is written and a message says so. The file keeps its line endings and
  final-newline rules. Dropped where it already is, the section stays as it is in the file.
- **One Cmd+Z puts it back.** While Cmd+F filters the list, a section moves with its hidden rows.
- **The edge scrolling and the redraw rule** are step one's for items.
- **Headings don't drag in a list inside another note (call)** in step two; items do.
- **A dragged selection with a heading in it drops as a section does** ([selecting several
  rows](2026-11-07-select-several-design.md), "Dragging the selection").

### Collapsing a heading (owner)

- **An arrow in the checkboxes' column collapses and expands a heading's section (owner,
  2026-11-05),** with the heading's text lined up with the item titles; in the margin it was too
  hard to hit. It is drawn as Obsidian's own fold arrows are (owner, 2026-10-27): its `right-triangle`
  icon in `--collapse-icon-color`, turned to point right and in `--collapse-icon-color-collapsed`
  while collapsed. Only a click or tap on the arrow toggles; a tap on the heading still opens its menu
  on mobile, and while selecting a tap selects the heading ([selecting several
  rows](2026-11-07-select-several-design.md), "While selecting").
- **Its target is as wide as a row's tick zone (call):** the column and the gap after it, reaching
  into the view's margin. It runs from the space above the heading to the heading's bottom.
- **It always shows (owner, 2026-11-05),** so a heading has something in the column where an item
  has its checkbox; shown only on hover, the empty column made a heading read as an item without
  one. It shows no tooltip: its accessible name is
  "Collapse section", with `aria-expanded` saying whether the section is open **(call)**.
- **Collapsed, the section's rows hide;** the heading stays. The items before the first heading
  have no heading, so they can't collapse. The open card's item still shows in a collapsed
  section, so a card never vanishes under its heading **(call)**.
- **It isn't remembered (owner).** Every heading is open each time a list opens, as "Show
  archived items" is off. While the view is open, a collapsed heading stays collapsed through
  redraws and edits, following its line as a selection does **(call)**. Nothing is written to the
  file.
- **Adding into a collapsed section expands it (call):** New item from its heading menu, an item
  dropped under the heading, Cmd+Enter with its heading or an item in it selected, or Move to
  heading… picking it ([selecting several rows](2026-11-07-select-several-design.md), "The actions").
  A move opens it only once it's written: one that changes nothing, or that the list refuses, leaves
  it collapsed.
- **A collapsed section drags as any section does.** While Cmd+F filters the list, matches in a
  collapsed section show, and the section is collapsed again when the filter ends **(call)**.
- **Collapse all headings and Expand all headings (owner, 2026-10-28)** are in a heading's menu,
  on desktop and mobile, and the list's background menu, after a separator. Each shows only while
  it would change something: Collapse all while any heading is open, Expand all while any is
  collapsed. In the heading menu they come before Delete heading, which stays last, after a
  separator of its own **(owner, 2026-10-28)**. They aren't commands **(owner, 2026-10-28)**: a
  command ID can't change once released, so one waits until it's wanted.
- **Not in a list inside another note (call)** in step two.

### Star (owner: in its list only)

- **A star button among the card's buttons adds or removes the star (owner, 2026-11-17),** after
  the tag button. It is Lucide's `star`, filled in the star's color while the item has one, as
  on the row, and its tooltip says Add star or Remove star. This replaces Add star or Remove star
  in the card's ⋯ menu, with a star mark beside the title: the row under the notes has room for it.
  A list's row adds or removes it from its right-click menu too **(owner, 2026-10-29)**: the step
  one design's "Item actions".
- **The row shows Lucide's `star`** after the title, filled in the star's color, wherever rows
  show: a list, the Schedule view and a list inside another note.
- **The star's color is a setting (owner, 2026-11-27),** "Star color" (Settings, below), Yellow
  by default, as the star always was. It colors the row's star, the card's star button while the
  item has a star, and the starred-only toggle while it's on, so all three match.
- **Where the star and the day sit (owner, 2026-11-05):**
  - On the title's first line: the day on its baseline, and the checkbox and the star centered on
    its capital letters.
  - The checkbox and the star are drawn in one box a fifth taller than the title's capital
    letters. The checkbox reaches a little above and below them; the star, which Lucide draws
    inside a margin, runs from the baseline to the capitals' top. Each keeps the room its full size
    takes, so the text doesn't move and a tap anywhere the full-size box was still ticks. An open
    card's tag button, star, repeat button, day and ⋯ are buttons the ⋯'s height,
    centered on one line, with icons the format bar's size, since they stand with it under the
    notes **(owner, 2026-11-17)**. This replaces drawing them as small as the row's star on
    desktop, beside the title **(owner, 2026-11-07, #339)**. On desktop these buttons and every
    format bar's, the list note's too, are 28 by 28 CSS pixels, Apple's default macOS control size
    ([Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)),
    with 4 between them on desktop and on a phone **(owner, 2026-11-17)**. This replaces 24 by 24
    with 2 between, WCAG 2.2's minimum target size, which put them close enough to misclick. On a
    phone or tablet, where each is a finger-sized box, a day's text gets the room on each side that
    an icon has, so the buttons read as one evenly spaced group **(owner, 2026-11-07, #339)**.
    Where the app's web view lacks CSS's `cap` unit (before Chrome 118 and Safari 17.2) they keep
    their full size.
  - In a view or list block 480 px wide or narrower, such as a sidebar or a phone, the star and
    the day go to the row's right edge, so a title that wraps leaves no gap before them and the
    days line up. In a wider pane they stay after the title, where the right edge can be far away.

### Formatting in a card (owner, 2026-10-27)

A card's title is a plain text field and its notes are the plugin's own editor, so Editing Toolbar
and Obsidian's own formatting commands, which act on the active Markdown editor, don't reach them.
Obsidian documents no way to put its editor in a plugin's view.

- **"Edit in Markdown"** in the item menu opens the list as Markdown beside it, through the same
  path as "Open as Markdown", with the caret at the end of the item's title line and the editor
  focused. There, Editing Toolbar, Obsidian's commands and its mobile toolbar work.
  - Typing still waiting for the save is saved first, so the Markdown shows it.
  - It opens in a split (`getLeaf('split')`). A phone has no splits, and Obsidian opens a new tab
    there (observed on Android).
  - It opens in the view Obsidian's settings give new tabs, editing by default: Obsidian documents
    no way for a plugin to pick the mode.
- **Cmd+B, Cmd+I and Cmd+K** in a card's title and notes make the selection bold, italic or a
  link, as in a note, and Cmd+B or Cmd+I again takes it off **(call)**. The title's are registered
  on the view's own `scope`, as Cmd+Z is, and the notes' are in their editor's keymap; anywhere
  else the key stays Obsidian's.
- **A format bar under the notes** while their editor has focus, and in a card between its notes and
  its buttons ("When and the Schedule view"), in two groups: Bold, Italic,
  Strikethrough and Underline; then Task list, Bullet list, Numbered list, Add link, Add external
  link, Code, Code block and Table, in one group so the bar stays short **(owner, 2026-11-05)**. It has
  no Undo or Redo **(owner, 2026-11-05)**; Cmd+Z and Cmd+Shift+Z still undo and redo. A press
  keeps focus in the notes, so the phone's keyboard stays up, but for Add link, whose search box
  takes it. The list note has it too. The Table button inserts a 2×2 table and opens its first cell
  in the [table editor](2026-12-10-table-editor-design.md) (#213).
  - The buttons take the names and icons of Obsidian's own editor menu, where it has them
    **(owner, 2026-11-04)**, but for Code block's icon: Lucide's `square-code`, a boxed `<>`, so
    it doesn't look like Code's `</>` **(owner, 2026-11-05)**.
  - Its first icon lines up with the notes' text **(owner, 2026-11-05)**.
  - Add link asks for a note or list in Obsidian's search box, then links to it as the vault's link
    settings say, with selected text as the link's text. Add external link wraps the selection in
    `[` and `]()`, as Cmd+K does.
  - On a narrow desktop card, whole groups wrap to a second row, so every button stays in sight,
    with no menu to open **(call)**. On mobile it's one row that scrolls sideways ([notes in one
    editor](2026-10-29-notes-in-one-editor-design.md), "The format bar").
  - The list buttons turn each selected line that isn't blank into an item of that kind, or back
    into a plain line when every one already is one **(call)**. A caret on a blank line gets the
    marker, to type after.
  - A selection that takes in its markers, as a drag does, counts as the text inside them, so
    Bold, Italic or Code again takes them off.
  - Strikethrough wraps the selection in `~~`, as Obsidian writes it. Markdown has no underline,
    so Underline wraps it in HTML's `<u>` and `</u>` **(owner, 2026-10-28)**. Both take their
    marks off again, as Bold does. No key is added for them **(call)**.
  - The buttons can't be reached with Tab, which would leave the notes **(call)**.
- **A table and code in a card's notes are drawn as in a note,** with Obsidian's documented table
  and code variables: Obsidian's own style for them applies only inside its views.

### Editing notes a block at a time (owner, 2026-10-28)

**Replaced (owner, 2026-10-29)** by [notes in one editor](2026-10-29-notes-in-one-editor-design.md)
(#182): a card's notes and the list note are one editor each, drawn as Live Preview draws a note.
The block fields this section described are gone.

### Right-click menus (owner, 2026-10-28)

- **The heading menu gains "Edit in Markdown",** with the caret at the end of the heading's line,
  on desktop and on mobile, and Collapse or Expand all headings ("Collapsing a heading").
- **Right-clicking the list's background on desktop** opens the list menu: New item, New text,
  New heading, Tag list…, Show archived items, Show starred only, Collapse or Expand all headings,
  Open schedule, and Edit in Markdown at the bottom after a separator (owner, 2026-12-08). The
  background is anywhere a click lands on no row, heading, field, link or notes editor: the list
  note is its editor, and gets no list menu ([notes in one
  editor](2026-10-29-notes-in-one-editor-design.md), "Keys and touch").
  - New item, New text and New heading go at the end of the section the click is in: under the
    nearest heading above it, or in the part before the first heading **(owner)**. New item goes
    after the section's last item, before any text below it that isn't an item, which an item can't
    follow without joining it **(call)**. New text goes after the section's last row ([text between
    items](2026-12-02-text-in-lists-design.md), "Adding and deleting").
  - Edit in Markdown puts the caret at the end of that section's last line **(call)**.
  - Show archived items, Show starred only and Open schedule do what they do in the pane's ⋯ menu,
    which has Tag list… too, on a list ([tag from menus](2026-11-16-tag-from-menus-design.md)).
  - Mobile has no background menu: the plugin opens no menu on a long-press (step one, "Touch on
    mobile").
- **Right-clicking a picture on desktop** in a card's notes or the list note opens the picture's
  menu, laid out as Obsidian's own image menu: Copy image, Swap file…, Remove image, Reset size
  (when the link sets a size), then Obsidian's link menu, then Delete image at the bottom
  **(owner, 2026-12-07)**.
  - Remove image takes out the link only, and Delete image takes out the link and moves the file to
    the trash after Obsidian's own prompt **(owner, 2026-10-28)**. A cancel leaves both.
  - The link goes with one space beside it: the one before it after text, else the one after it,
    so the line's indent stays. A line left empty goes, with one empty line next to it, so one
    still separates the blocks around it; empty notes leave none under the title, and a block
    right under a title keeps the empty line that keeps it apart from the title; the list note
    keeps its empty line before an item or heading **(call)**. Cmd+Z puts it back.
  - Swap file…, Remove, Reset size and Delete show for every picture the notes' editor draws, which
    knows each one's link.
    In a block Obsidian's renderer draws, such as a callout, they show only while its drawn
    pictures line up one to one with its picture links ([notes in one
    editor](2026-10-29-notes-in-one-editor-design.md), "Pictures"). They show only while the
    edit is safe; a picture in an embedded note belongs to that note and gets no picture menu
    **(call)**.
  - Delete image checks the removal before Obsidian's prompt, so it doesn't trash a file whose
    link can't go. Either refuses once the list changed elsewhere after the menu opened, so a change
    while the prompt is open can still leave the link **(call)**.
  - Copy image copies PNG, the one picture format the clipboard takes, so any other is drawn into a
    PNG first **(call)**.

### Settings (owner, 2026-11-04)

PrinceLists' page in Obsidian's settings, built with `getSettingDefinitions` (`@since` 1.13.0, the
docs' way from 1.13 on). Each setting has a reason someone would change it, and its default keeps
the plugin as it was before the page existed, except the Add button's, below, and "Tag strip"'s
([filtering by tag](2026-11-07-tag-filter-design.md), "The setting").

- **Four headed sections on one page (owner, 2026-11-27; renamed 2026-12-04):** Lists, Schedule,
  Calendar sync and Appearance, each a `group` definition with a `heading`, in that order, holding
  the settings below. Obsidian has no tab bar for a plugin's settings, and one the plugin drew
  would be left out of Obsidian's settings search. Sub-pages (`type: 'page'`) were the other
  choice; the owner chose sections, which show every setting at once on a page this short.
- **The texts (owner, 2026-11-27):** a name says what the setting controls, and a description is
  one short sentence on what it changes, quoted with each setting below. That colors come from the
  theme is said once, on the preview. A setting whose name changed keeps its earlier name in
  `aliases`, so Obsidian's settings search still finds it by that name.

#### Lists

- **Folder for new lists:** "Where 'Create new list' puts a list. Leave empty to use Obsidian's
  location for new notes." Obsidian's `folder` control, which suggests the vault's folders. It sets
  where "Create new list" and the ribbon icon put a list, as step one's "Where a new list goes"
  says. Any path is kept, and a folder that isn't there is made with the next list (call): the
  field then agrees with what a new list does when a chosen folder has gone. Obsidian saves the
  value to the plugin's `data.json` when the user changes it, so it's never written in the
  background, and `onExternalSettingsChange` reads it again when Sync brings a change.
- **Hide ticked items after (owner, 2026-11-04):** "How long a ticked item stays in its list. One
  ticked on a day with no time counts from the end of that day." A `dropdown` control with at
  once, 1 hour, 12 hours, 1 day (the default), 2 days and 1 week, saved as the hours in a string,
  such as `"24"`. A value in `data.json` that is none of them is read as 1 day when the settings
  load, as Obsidian's docs ask a plugin to check stored values when it reads them; nothing is
  written back.
  - **A change redraws** the list views, the list blocks and the Schedule. The settings tab's
    `setControlValue`, and `onExternalSettingsChange` when Sync changes the delay, tell them
    through an `Events` object the plugin hands each view, which each one listens to with
    `registerEvent`. A list block with an open field or a drag draws it when the field closes or
    the drag ends.
  - **It writes nothing to any list,** since archived is worked out, never written down.
- **Add button (owner, 2026-11-05):** "The round + at a list's bottom right." Its alias is
  "Floating add button". A `dropdown` control with desktop and mobile, desktop only, mobile only
  and off, saved as `"both"`, `"desktop"`, `"mobile"` and `"off"`. Mobile is `Platform.isMobile`,
  a tablet included, as for keys' names. The floating "+" shows everywhere by default, so desktop
  gains it after the update: the owner chose that over the rule that opens this section. A stored
  value that is none of them is read as the default, as the delay's is. Open lists show or hide
  the button at once, and again when Sync brings a change. Cmd+Enter adds an item whatever it
  says.
- **No Header add button (owner, 2026-11-15, #423):** the header's "+" and its setting are gone,
  since the floating "+" and Cmd+Enter already add an item. A `headerAddButton` value an earlier
  version stored is no longer read.
- **Tag strip:** "The row of tags to filter by, in lists and the Schedule." Its choices are in
  [filtering by tag](2026-11-07-tag-filter-design.md), "The setting".

#### Schedule

- **Schedule button in lists (owner, 2026-11-05):** "A button in each list's header that opens the
  Schedule." Its alias is "Show Schedule button". A toggle that shows or hides the header's "Open
  schedule" button. It's off by default, so the header stays short and the ribbon icon and the
  command open the Schedule. Open lists show or hide the button at once, and again when Sync
  brings a change.
- **Schedule in sidebar:** "Puts the Schedule back in the right sidebar if you closed it." Its
  alias is "Schedule tab". An "Add to sidebar" button that opens the Schedule as the ribbon icon
  does, so a closed tab is easy to get back. A button saves nothing.
- **Schedule note (owner, 2026-12-10):** "Creates a note that opens as the Schedule, so you can
  bookmark it or keep it with your lists." Its alias is "Create schedule note". A "Create note"
  button that creates a `princelists: schedule` note and opens it in a new tab
  ([Schedule note](2026-12-10-schedule-note-design.md)).

#### Calendar sync

- **Default time (owner, 2026-12-01; renamed 2026-12-04):** "The time Add time starts at, and the
  time date-only items get in your calendar." Its alias is "Default reminder time". A `dropdown`
  control with a value per hour, `00:00` to `23:00`, each shown as `getLanguage()`'s clock writes
  it, saved as `HH:mm` in `defaultReminderTime`, `09:00` by default. A stored value that is none of
  them is read as the default, as the delay's is. A change redraws the rows and the Schedule through
  the look's `Events` object, and again when Sync brings one. It writes nothing to any list.
- **Calendar sync account controls:** see
  [calendar reminders](2026-12-01-calendar-reminders-design.md), "The calendar".

#### Appearance

- **Preview (owner, 2026-11-27):** "Colors come from your theme." The section's first row, a
  `render` definition that draws four sample rows, in date order, with the star, the tags, the
  dates and the styles a list's rows use: "Return the library books", due a week ago, so an overdue
  date shows; "Water the plants", starred, tagged `home` and due yesterday; "Call the dentist", due
  today; and "Pick up the parcel", tagged `errands` and due in three days, so a weekday shows in
  the upcoming color (owner, 2026-11-27). Tag colors follow
  [filtering by tag](2026-11-07-tag-filter-design.md), "Rows". It redraws when any of the label and
  color settings below changes, from the same `Events` object the views listen to.
  When Obsidian tears the row down, as it does to draw it again after Sync changes a setting, it
  stops listening and takes its rows away. A drawn imitation was the other choice; it
  would drift from the real rows the next time their look changes. The sample rows can't be
  ticked, opened or focused **(call)**.
- **Overdue label (owner, 2026-11-26, #163):** "What the date says once an unticked item is past
  due." Its alias is "Overdue dates show". A `dropdown` control with "Yesterday or the date" (the
  default), "Overdue" and "Today", saved as `"yesterday-or-date"`, `"overdue"` and `"today"`. What
  each shows is in "When and the Schedule view", "On a row". A stored value that is none of them
  is read as the default, as the delay's is.
- **Overdue color, Today color and Upcoming color (owner, 2026-11-27):** "The date of an item that's
  past due.", "The date of an item due today." and "The date of an item due after today." The first
  two keep "Overdue date color" and "Today date color" as aliases. Three `dropdown` controls, each
  with None, Red, Orange, Yellow, Green, Cyan, Blue, Purple and Pink, saved as `"none"`, `"red"` and
  so on. None leaves the day in `--text-muted`, as any other day; each color is `--color-` and its
  name. All three default to None, so the plugin looks as it did before them (owner, 2026-11-27). Of
  the colors, Red and Blue read most clearly as small text in light and dark alike; the light
  theme's orange and green are faint. A stored value that is none of the choices is read as the
  default.
  - **A change to the label or any of the three colors redraws** the list views, the list blocks and
    the Schedule, as the delay's does, and again when Sync brings a change. It writes nothing to any
    list.
- **Star color (owner, 2026-11-27):** "A starred item's star." A `dropdown` control with the date
  colors' choices, saved the same way. It defaults to Yellow, so the star looks as it did before
  the setting. None draws the star in `--text-muted`, still filled, so a starred item still reads
  as starred **(call)**. Each color is `--color-` and its name. A stored value that is none of the
  choices is read as the default.
  - **A change shows at once** in the list views, the list blocks and the Schedule, and again when
    Sync brings one. It writes nothing to any list.
- **Tag color:** "Tags on rows, in the tag strip, on open cards and in tag menus." See
  [filtering by tag](2026-11-07-tag-filter-design.md), "Rows".
- **Card animations:** "Animate cards when opening and closing. Always off when your system asks
  for reduced motion." See [card animations](2026-12-09-card-animations-design.md), "Goals and
  decisions".

### No onboarding (owner, 2026-11-04)

- **Turning PrinceLists on shows nothing of its own** beyond the Schedule's sidebar tab, which is
  added without being shown (see "When and the Schedule view"): no window, onboarding tab or
  example note. The README's Quick start shows how to begin.
- **Why:** steps drawn as list rows read as half a PrinceLists list and half another app's
  checklist. Onboarding worth having needs pictures, and a release ships only `main.js`,
  `manifest.json` and `styles.css`: bundled, they would make `main.js` several times bigger, and
  loading them would be a network request, which the privacy rule allows only after an issue
  agrees to it. An example note leaves a file the user has to delete.

## Still later

These go into step one's "Not in step one" list:

- **A Favorites view (owner)** that gathers starred items from every list.
- **A "New list" button on Obsidian's New tab screen (owner, 2026-10-27),** back from "Not wanted
  at all". Obsidian documents no API for that screen: `obsidian.d.ts` 1.14.4 has nothing for it,
  and plugins that add buttons there change Obsidian's own DOM, which this project's rules forbid.
  It waits until Obsidian documents a route. Until then, a list is created from the ribbon, the
  command palette (with any hotkey you give it) or a folder's menu.

## Risks to check during the build

1. **Checklist order:** the checkboxes Obsidian renders in a card's notes match the checkbox lines
   the core parser finds, in order, for step one's fixtures plus nested and mixed checklists. The
   notes' editor ticks a box's own line, so this no longer applies.
2. **Cmd+F on the view's scope** wins over Obsidian's own Cmd+F while a list has focus, on desktop
   and on mobile with a hardware keyboard.
3. **Renaming a list:** whether Obsidian updates a `[[link]]` inside a `princelists` code block.
   Links in code blocks usually aren't links to Obsidian, so a block may show "not found" after a
   rename until it's edited. Nothing may fix it in the background, so if it happens, it goes to the
   owner as an accepted cost or a change of format. Found: in Obsidian 1.14 a rename leaves the
   block's link as it was, and the block shows that the link doesn't lead to a note. Accepted
   **(owner, 2026-10-28):** the format stays, and the new name is typed into the block. It fails
   where it can be seen, it only follows renaming a list another note shows, and a fix would be a
   background write.
4. **Live Preview:** a click, a drag or typing inside a rendered block stays in the block and
   doesn't move the cursor into its source.
5. **A date picker on desktop and mobile:** the date selector draws its own month grid, so no
   platform picker is needed; the calendar reminders design's risk 1 checks the grid on each
   platform.
6. **Turn into list from an open editor:** the save and the line reach the file, and the metadata
   cache reports the marker, before the note switches to the list view. Found: an editor edit inside
   the frontmatter is dropped while the properties show, so the line goes in through the vault.
7. **The Schedule view on a large vault:** it reads only the lists' files, and stays quick with a
   few hundred lists.
8. **A heading on mobile:** a hold-and-move drags it, and a tap still opens the heading menu,
   with neither firing the other.
9. **Moving a section, byte for byte:** a setext heading moved under a paragraph gets its empty
   line or is refused, never joining the paragraph. A section moved off the end of a file without
   a final newline takes the file's usual line ending, and the new last line takes the old last
   line's, as AGENTS.md requires. Moving it back gives the original bytes when no empty line was
   added.
10. **Editing a list item alone:** the nth drawn list item of a block is the nth item CommonMark
    finds outside quotes and callouts, for nested, numbered and mixed lists, as risk 1 checks. Gone
    with the block fields.
11. **`<u>`** draws underlined in a card's notes.
12. **Lucide's `strikethrough` and `underline` icons** exist in Obsidian 1.5.7.

## Order (call)

Smallest first, each feature its own group of plan tasks that can be released alone: Turn into
list, star, the empty-list hint and Cmd+Enter, ticking checklists, Cmd+F, dragging and collapsing
headings, When on rows and in the card, the Schedule view, then lists inside other notes. Then,
before 0.4.0 **(owner, 2026-10-28)**: the two new format buttons, the right-click menus, and
editing notes a block at a time.

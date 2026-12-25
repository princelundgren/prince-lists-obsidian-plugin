---
status: live
verified: 2026-12-03
governs: [src/**, styles.css, manifest.json]
---

# PrinceLists for Obsidian: step one, a single list

An Obsidian plugin that shows a plain Markdown note as a todo list you can tick, drag and open
into cards. Step one covers creating a list and everything inside one list. [Step
two](2026-10-27-prince-lists-step-2-design.md) adds the Schedule view, which spans lists, and a
list shown inside another note. Other views across lists come later.

**How decisions are marked:**

- **(owner)** means the owner decided it in the design conversation on 2026-10-20. Changing it is
  the owner's call.
- **(call)** means the designer decided it. The designer is the AI assistant that wrote this
  design with the owner. A builder may revisit it.
- **Scope:** a tag on a heading covers its section, and a tag in a bold label, such as
  **Done when (owner):**, covers what follows the label. A tag in a bullet's bold lead covers that
  bullet and the bullets under it, and a tag after a sentence covers only that sentence. The
  narrower tag wins: a sentence's tag overrides its bullet's, and a bullet's overrides the
  heading's, the label's or an enclosing bullet's.

**Keys:** Cmd in this design means Obsidian's `Mod` key, which is Ctrl on Windows and Linux.

Three independent reviewers checked this document on 2026-10-20: Obsidian platform, file format
and data safety, and owner's advocate. Their findings are folded in.

## At a glance

- **A list is an ordinary note** with `princelists: true` at the top. Open it and it shows as a
  clean todo list. Turn the plugin off and it is still a readable note.
- **What's inside:** headings make sections and checkboxes are items. Anything indented under an
  item is that item's notes, and notes can hold any Markdown, pictures included.
- **Ticking an item** grays it out where it is, or hides it at once with the At once delay. A
  day later, or after the delay chosen in the settings, it is **archived** and hidden, and "Show
  archived items" brings them back.
- **Lists open in the list view.** The plain note shows for about 10 ms first, which the owner
  couldn't see on macOS or an iPhone.
- **A note from outside the vault** with the marker, opened in Obsidian on desktop, is a list too.
- **On desktop,** you right-click for actions and drag with the mouse.
- **On mobile,** you tap to open an item and hold-and-move to drag it. Item actions sit in the open
  card's buttons and its ⋯ button, and tapping a heading opens the heading menu.
- **It is built in two parts.** 1a is desktop plus the mobile basics. 1b adds dragging on mobile,
  pasting pictures into a card, and Cmd+Z undo.
- **Step one is done** when one real list has lived only in Obsidian for two weeks.
- **Dates use the Tasks plugin's format,** so other tools can still read your lists. Ticking writes
  `✔` with the date and time. Tasks sees the item as done, but not when.
- **No Obsidian plugin can do these:** home-screen widgets, or quick entry from anywhere on the
  system. Obsidian's own iPhone widgets and Quick Capture may cover part of both, and get tried
  during the two weeks. Reminders while Obsidian is closed come through a CalDAV calendar or
  Google Calendar instead ([calendar reminders](2026-12-01-calendar-reminders-design.md),
  [Google Calendar sync](2026-12-04-google-calendar-design.md)).
- **Everything from "Technical approach" down is for the builder.** The owner doesn't need to
  review it.

## Why

- **A separate todo app keeps lists apart from notes.** When the notes live in Obsidian, todos in
  another app sit in a second place, and that app often costs money too.
- **A whole standalone app is costly to maintain.** It has to bring its own sync, storage, phone
  app and the rest before any todo feature, and then keep all of it working.
- **The Tasks plugin doesn't cover it.** Its query views can tick and edit tasks, and since 8.4.0
  a columns view can drag a task to another column to change a field such as its due date. But a
  query view can't be reordered by hand: its results follow `sort by` instructions, and the
  closest to a hand-made order is sorting by path and line number, which shows the notes' order.
  Todos gathered for Tasks in one note pile up where they are hard to find.
- **What this plugin does instead:** it keeps each list as an ordinary note and draws it as a
  todo list. Obsidian already provides sync, search, backup, attachments and the phone app, so the
  plugin rebuilds none of them.

## Goals (step one)

1. **Create a list** the same ways you create a note.
2. **Open a list and see it as a todo list:**
   - a title with a note under it
   - headings
   - items that open into a card with notes
   - adding, editing, ticking, moving and deleting items
   - done items that disappear after a day
3. **Run on desktop and mobile (owner, 2026-10-27):** every platform Obsidian runs on, macOS,
   Windows, Linux, iOS, iPadOS and Android. Obsidian runs on all of them, and the code depends only
   on whether it runs on desktop or mobile, through Obsidian's `Platform`. This replaces the first
   targets, the Mac and the iPhone (2026-10-20). Hands-on checks have run on macOS, an iPhone
   (step one), an Android emulator (step two) and Windows so far; Linux, a real Android device and
   the iPad aren't checked yet.

**Two parts (owner):**

- **1a:**
  - Everything on desktop: the view, ticking, adding, editing, right-click actions, mouse
    dragging, and creating lists.
  - The mobile basics: open, tick, add, edit, the card's ⋯ actions and the heading menu.
  - Pictures already show in 1a.
- **1b:**
  - Dragging on mobile.
  - Pasting or dropping pictures into a card.
  - The Cmd+Z undo history.

**Done when (owner):** one real list, moved in from another todo app, has lived only in Obsidian
for two weeks, on desktop and mobile, without going back to the other app for it. The two
weeks may start once 1a is in use, but step one isn't done until 1b has shipped too **(call)**.
This finish line is what keeps step one from growing into a standalone app. The maintainer called
it met on 2026-10-30 **(owner)**.

## Anti-goals: failures even if it works

- **A standalone app:** a large codebase with many dependencies that becomes a second job. Keep
  the plugin small, and let Obsidian do what it already does.
- **Lock-in.** A list stays a readable, editable note without the plugin, and its dates stay
  readable by the Tasks plugin.
- **Workarounds on Obsidian internals (owner).** Use documented Obsidian APIs only.
  That rules out monkey-patching, reaching into Obsidian's own DOM, and private calls through
  `(app as any)`. The one exception is dragging items onto a list in the Files panel **(owner,
  2026-12-22)**.
- **Losing or mangling anything the user wrote.** Content the plugin doesn't understand survives
  byte for byte.
- **Background writes.** The plugin writes a file only in response to a user action: in the view,
  or a command, ribbon icon or menu item such as New list. Nothing is written on a timer, and
  nothing is written just because a list was opened or closed. The one exception is a repeating
  item coming back on its next date ([repeating items](2026-11-13-repeating-items-design.md),
  "Coming back").

## Not in step one

These are wanted later, roughly in this order. The file format already leaves room for them.

- **Views across lists:** a sidebar with views such as Inbox, Today, Upcoming and Done, grouped
  by area. An area is a list's folder. A Favorites view gathers starred items **(owner,
  2026-10-27)**. Step two's Schedule view is the first view across lists.
- **Deadlines on items.** [Filtering by tag](2026-11-07-tag-filter-design.md) adds tags and tag
  filters.
- **Smaller item features:**
  - a trash, IDs on single items, and sorting modes
- **Quick capture from outside Obsidian.** A plugin can't hear a global hotkey. The documented
  route is an `obsidian://` handler (`registerObsidianProtocolHandler`) that Raycast, Shortcuts
  or a phone's shortcut can call.
- **A command for the Obsidian CLI (owner, 2026-10-20).** `Plugin.registerCliHandler` (since
  1.12.2) adds a command to Obsidian's command-line tool, for example to add an item to a list
  from a script.
  - The CLI needs the Obsidian app running (Obsidian Help, "Obsidian CLI").
  - Whether it does anything on mobile is unverified.
  - It needs Obsidian 1.12.2, which `minAppVersion` already covers.
- **Importing from other todo apps.** Another app's lists could come in through its export or an
  integration; whether headings and notes survive is unverified.
- **Moving old archived items** into an archive note.
- **A "New list" button on Obsidian's New tab screen (owner, 2026-10-27).** It waits until
  Obsidian documents a route: there is no API for that screen, and adding a button there means
  changing Obsidian's own DOM. Until then, a list is created from the ribbon, the command palette
  or a folder's menu.
- **Tidier display in plain Markdown.** Making `✔` and dates look tidy when a list is opened as
  plain Markdown or embedded, using `registerMarkdownPostProcessor` for the reading view or
  `registerEditorExtension` for the editor.
- **A sidebar of all lists built on Bases.** A Base filtered on `princelists: true` already lists
  them all, and `registerBasesView` (since 1.10.0) lets a plugin add its own Bases view type.
- **Page previews of links in a card (owner, 2026-10-20).** A preview on hover needs the
  `hover-link` event. `obsidian.d.ts` names it only in the docs of `registerHoverLinkSource` and
  `HoverLinkSource`, with no payload type, so previews wait until Obsidian documents the payload.
  Links in a card still open, and on desktop they still get Obsidian's link menu.

**Not possible through the official API.** These limits matter for replacing a standalone todo app:

- **Reminders.** The only notification the API offers is the in-app `Notice`, and plugin code runs
  only while Obsidian is open. Nothing can fire an alert at a set time while Obsidian is closed,
  least of all on the phone.
  - A calendar raises them instead: PrinceLists keeps the items with a date in a calendar of its
    own, synced through CalDAV or Google Calendar
    ([calendar reminders](2026-12-01-calendar-reminders-design.md), **owner, 2026-12-01**;
    [Google Calendar sync](2026-12-04-google-calendar-design.md), **owner, 2026-12-04**).
- **Home-screen widgets and system-wide quick entry.** The API has nothing for either.
  - **Obsidian's app now has some of this itself,** as app features, not plugin APIs. They're on
    the iPhone (obsidian.md/changelog):
    - Since 1.11: Home Screen widgets that create a note, view a note or open the daily note (iOS
      18 or later), Lock Screen and Control Center widgets, and Capture shortcuts that add text to
      the start or end of a note without opening the app. The View Note widget renders
      checklists with checkmarks ("Obsidian 1.11 Mobile (Public)").
    - Quick Capture on iOS 26 since 1.14: from the Lock Screen, Control Center, Home Screen
      widgets or Shortcuts, into a new note, today's daily note, a bookmarked note or any chosen
      note, with optional templates ("Obsidian 1.14 Mobile (Public)").
  - Whether they work well with a list note is unverified: how a list looks in the View Note
    widget, whether a capture lands as a correctly formatted `- [ ]` item in the right place, and
    whether text added to the start of a note goes above the frontmatter, where it would stop the
    note being a list.
  - The owner tries them during the two-week trial **(owner, 2026-10-20)**.

**Not wanted at all:**

- **Lists shared across vaults.** The plugin builds nothing to share a list between vaults.
  - **A note from outside the vault is allowed in any vault (owner, 2026-10-20).** Opened from two
    vaults' windows, it works as a list in each. Nothing is built for this.
- **A long-press menu on item rows on mobile.** The owner chose: holding starts selecting, and a
  move after it drags ([selecting several rows](2026-11-07-select-several-design.md), "Starting to
  select").

## Constraints

- **Obsidian plugin API.** Every API named here was checked in `obsidian.d.ts` from
  `obsidianmd/obsidian-api` 1.14.4 on 2026-10-20. See "Verified facts" at the end.
  - Some behavior noted below isn't documented. It was seen in Obsidian 1.14.4 and is marked
    **observed**: pin it with a spike before relying on it.
- **Mobile.** Node.js and Electron APIs aren't available on mobile, and a plugin that calls them
  crashes there (Obsidian's mobile-development docs). `manifest.json` has `isDesktopOnly: false`.
- **Vaults (owner).** The plugin is installed per vault, and it sees only that vault's lists.
  - The exception is a note from outside the vault that Obsidian opens in that vault's window (see
    "What a list is").
  - It must work alongside the Tasks and Kanban plugins in the same vault.
- **Sync.** Obsidian Sync can carry a vault between devices, and agents may also edit notes in a
  vault. So a list file can change while it is open in the view.
- **Open source (owner, 2026-10-20).** `princelundgren/prince-lists-obsidian-plugin` is open source
  under the MIT license.
  - It goes to Obsidian's community directory after the first release.
  - An agent gives every pull request from a branch in this repository a first pass, as the
    [pull request review design](2026-10-20-pr-review-agent-design.md) describes. A fork's pull
    request gets the owner's review instead **(owner, 2026-10-20)**. Issues get a first pass
    later, under a design not yet written. The owner makes releases and decides what merges: an
    agent merges a pull request only when the owner asks **(owner, 2026-11-15)**.
- **Privacy (owner, 2026-10-20).** No telemetry of any kind. The plugin makes no network requests
  unless one is agreed on in an issue first, and any network use is disclosed in the README, as
  Obsidian's developer policies require. Rendered notes show a picture linked from the web, because
  Obsidian's renderer loads it, as in any note, and the README says so **(owner, 2026-10-21)**.
  Calendar sync makes network requests only when connecting or while connected: with CalDAV, to the
  server the user enters and the hosts it names for that account **(owner, 2026-12-01)**
  ([calendar reminders](2026-12-01-calendar-reminders-design.md), "Privacy and security"); with
  Google Calendar sync, to Google's OAuth and Calendar hosts and the stateless PrinceLists OAuth
  proxy **(owner, 2026-12-04)** ([Google Calendar sync](2026-12-04-google-calendar-design.md),
  "Privacy and security disclosure"). Both are disclosed in the README and `SECURITY.md`.

## Words used here

- **List file:** the `.md` note that is a list.
- **List note:** the text under the list's title.
- **Item:** a checkbox line together with its item notes.
- **Item notes:** the indented text under an item.
- **Section:** a heading and the items under it.
- **Tick:** mark an item done with its checkbox. The project says "tick" on purpose
  **(owner, 2026-10-20)**.
- **Done:** ticked.
- **Archived:** done and hidden by the archived rule (see the table under Completion). "Show
  archived items" shows it again.

## What a list is

- **One note is one list (owner).** The file name is the list's name.
- **The marker is the frontmatter property `princelists: true` (owner).** It matches the plugin's
  name and ID.
  - Only the YAML boolean `true` counts. `"true"` written as a string, or `false`, doesn't
    **(call)**.
  - A note without the marker is an ordinary note and opens normally.
  - The list's other frontmatter properties are kept as they are, and the plugin never rewrites
    the YAML.
- **A list can live in any folder.** The folder is its area, so `Areas/Shopping/Wishlist.md`
  belongs to "Shopping" **(owner)**. Nothing about areas is written into the file.
- **A note from outside the vault is a list too (owner, 2026-10-20).** Since Obsidian 1.14, the
  desktop app can open a Markdown file that isn't in the vault, in the current vault's window.
  Such a note with `princelists: true` behaves like any list note, except that pictures can't be
  added to it (see "Editing", Pictures).
  - Obsidian's 1.14 changelog lists this for desktop, and opening such a file needs Obsidian's
    latest installer. Whether the mobile app can open one is unverified, so the plan checks it on
    desktop only.
  - On desktop, the plugin does everything with such a note that it does with a vault note, except
    add pictures: opening, rendering, writing, renaming and links all work, so none of the
    fallbacks in "Notes outside the vault" was needed.

## File format

```markdown
---
princelists: true
---
Stuff for the new apartment. Check second-hand first.

- [ ] item before any heading

## Kitchen
- [ ] cutting board
- [ ] freezer storage boxes ⏳ 2026-10-21 📅 2026-10-30

	Buy 6:
	- one for the freezer
	- five for the pantry

	https://example.com/storage-box
	![[storage-box.jpg]]
- [x] glass jars 1 l ✔ 2026-10-20 23:55

## Living room
- [ ] balcony chair
```

The list's `tags` property counts for every item, and the tags in a heading's text for every item
in its section, in the tag filters ([inherited tags](2026-11-15-inherited-tags-design.md)). Nothing is written to the items.

### The list note (owner)

The list note is everything between the frontmatter and the first section or item. It can hold any
Markdown, pictures included, with three exceptions. Each would start a section or an item at the
top level:

- a heading
- a checkbox line
- a line of `-` or `=` signs directly under text, which turns the text above it into a heading.
  A single `-`, typed to start a bullet, counts until a space and more text follow it

If you type one of these, it becomes a section or an item when it is saved. The list note says so
in a gray line under it before it saves, checked on the whole note as it would be saved **(call)**.
A nested checkbox line under a bullet stays in the note, so it doesn't warn.

It also warns when the list note opens a fenced code block, a comment (`%%`) or a math
block (`$$`) without closing it, because an unclosed block hides every item below it **(owner,
2026-10-20)**. It warns the same way about an HTML block that CommonMark runs to the end of the
file when its end is missing, such as `<!--` without `-->` or `<pre>` without `</pre>` **(call)**.

When the list note isn't empty and an item or heading follows it directly, saving the note writes
one blank line between them **(owner, 2026-10-20)**. Without it, a list note that ends in an HTML
block such as `<div>x</div>` would swallow the first item: CommonMark continues that kind of block
until a blank line.

A note that warns about an unclosed block still saves, with no check of what follows, so
nothing typed is lost **(owner, 2026-10-21)**. Saving changes only the note's own lines, so what
follows is never lost:

- **While the block stays open,** the items and headings below are hidden. Where a fence or comment
  further down closes the block, the text after that line reads differently instead, as when a
  fenced block's checkbox lines become items.
- **The save that closes the block** skips the check as well **(call)**. It brings them back as they
  were, unless it also makes the note take them in, as a list item in the note does with an
  indented first item. Nothing is deleted then either, and leaving the note and coming back shows
  those lines in it.

This is the one exception to refusing an edit that changes how the rest reads (see "Content the
plugin leaves alone"). Any other note that would change what follows is refused **(call)**, as when
a first item indented to a list item's content column would join that item.

Each save replaces exactly the lines the list note's editor holds, as its previous save left them,
not the list note as the file now parses **(call)**. Typing can change how the note's own lines
parse: a `-` under text makes a heading, and an opening fence makes the rest of the file part of the
note. Re-reading the note's extent from the file after such a keystroke would delete or repeat
lines. That includes the blank line a save wrote under the note's last block, so a note typed and
erased again leaves none behind, but only while it is still blank and directly under that block
**(call)**: a line another device added there stays, and the blank line stays with it.

A line typed between two of the note's lines can read as a heading for a moment, as a lone `-`
under text or a `#` does, and the lines below it then parse as a section's. The keystroke that makes
it text again, such as the `f` of `#f` or the `e` of `- e`, gets one empty line after that line,
which keeps the lines below as they parsed (see "Content the plugin leaves alone"). The editor shows
that empty line too, so it holds exactly the lines the save wrote and the next keystroke below lands
on its own line **(owner, 2026-11-02)**. The editor adds it outside its undo history, so undo takes
back only what was typed and leaves the empty line, which can be deleted like any other **(call)**.

### Sections

- **A heading that isn't inside an item starts a section (owner).**
- **Any heading level counts (call).** The plugin writes `##`. It never writes an `#` title,
  because the file name is the title.
- **Items before the first heading are allowed.** They form an unnamed section at the top.

### Items

- **An item is a top-level task line (call).** It is a `-`, `*` or `+` bullet, or a numbered
  marker such as `1.`, followed by `[c]`, where c is any single character. Obsidian and Tasks
  accept the same forms.
- **`[ ]` is open, and any other character counts as done (call).** This is Obsidian's own rule.
  - The plugin keeps the marker and the character exactly as written.
  - Ticking writes `x`, and unticking writes a space.
- **The item's first line is its title.**
- **A repeating item (🔁) is ticked like any other,** and comes back open on its next date
  ([repeating items](2026-11-13-repeating-items-design.md), "Ticking a repeating item"). A line the
  plugin can't repeat is refused with a message, since ticking it would quietly end the repeat.

### Item notes (owner)

- **Notes are everything CommonMark puts inside the item:**
  - lines indented to at least the item's content column
  - blank lines between such lines
  - lazy continuation lines

  An item's block ends before any blank lines that trail it.
- **There is always a blank line between the title and the notes (call, forced by data safety).**
  - Without it, a `---` line in the notes turns the title into a heading. This was reproduced
    with the CommonMark reference parser.
  - Without it, notes that start like code merge into the title.
  - The cost: once any item has notes, the whole list it belongs to (usually its section)
    renders spaced out in reading view, because CommonMark makes it a loose list.
- **Indentation:** the plugin keeps whatever indent the item's notes already use, when it reaches
  the item's content column. Otherwise, as for new notes, it uses spaces up to the content column,
  or one tab, Obsidian's default, when the content column is 4 **(owner, 2026-11-02)**.
  - The card's notes start at the editor's column 0, which spaces up to the content column make
    CommonMark's, so the card and the rendered note agree. A tab always reaches column 4: under
    `- [ ] x`, at column 2, a line typed with 2 leading spaces would save as code, and under
    `100. [ ] x`, at column 5, a tab-indented paragraph after an empty line leaves the item as code.
  - Notes that open with indented code, 4 or more columns past the content column, don't lend
    that indent either **(call)**: every note written with it would become code.
  - A lazy line, indented less than the content column, still belongs to the item. A line written
    with its indent after an empty line would leave the item.
  - Notes that open with a lazy line or indented code borrow the indent of their first line that
    reaches the content column without going 4 past it **(call)**, so a tab-indented note keeps its
    tab. Only notes with no such line take the new notes' indent.
  - While the notes editor is open, every save uses the indent the notes had when it opened
    **(call)**. Taken afresh from the file after each keystroke, a space typed at the start of the
    notes would widen it, and the next save would turn a paragraph into code.
  - Blank lines are written empty.
- **Notes can hold any Markdown, with nothing escaped:** bullet points, headings, links, pictures,
  callouts, code, `---` lines and `$$` math.
  - All of these were tested with the CommonMark reference parser (`commonmark` 0.31.2,
    2026-10-20). Obsidian's help says it supports CommonMark.
  - Each case stayed inside its item, with tabs, 2 spaces, 4 spaces or a mix.
- **The one way to break it is a hand edit of the raw file:** an unindented line after a blank
  line falls out of the item.

### Content the plugin leaves alone

- **Some top-level blocks are never items (call),** even when they contain checkbox lines:
  - fenced code blocks
  - HTML blocks
  - `%%` comments
  - `$$` math
- **A `%%` comment or a `$$` block is recognized only when its opening line starts with `%%` or
  `$$` at column 0 (call):** an indented one may belong to an item's notes, where masking it would
  change the item's extent. The accepted cost: a top-level comment or math block indented 1 to 3
  spaces isn't recognized, so checkbox lines inside it become items. A top-level fenced code block
  indented 1 to 3 spaces is tracked, as one at column 0 is, so a `%%` or `$$` line inside it opens
  nothing. Masking also doesn't track
  HTML blocks such as `<div>`, which end at a blank line, so a fence line inside one, with no blank
  line before the fence, can leave a later `%%` or `$$` region unmasked. Likewise, a new item
  added right after such a block would join it: at the end of the file after a list note that
  ends in one, or in a section without items whose content does. So would a new heading added
  after a section whose content ends in one. Preventing that needs a blank line before the item
  or heading, outside the lines the edit replaces, so that insert is refused **(call)**, as below.
  A drag isn't bound by that, so it writes the blank line.
- **Other content is kept byte for byte where it is:** bullets without a checkbox, tables, and link
  reference definitions. A paragraph between items is a text, which the
  [text between items design](2026-12-02-text-in-lists-design.md) covers; the rest of this section
  holds for every other block.
  - **The view shows it in its place as gray plain text (call),** like the list note, so it can be
    seen. That goes for the blocks above too: fenced code, HTML blocks, comments and math.
  - It is never lost and never silently reordered.
  - **Edits leave it parsing as it did (call).** Every top-level block an edit doesn't touch keeps
    its type and source text, the list note's blocks included. Where an edit would leave text
    right below a block that would take it in, as a lazy line, as more of a paragraph or as a
    setext heading's text, the edit writes one empty line between them. Parsing the text before
    and after decides, not hand-written rules.
  - **An edit that one empty line can't make safe is refused (call),** and nothing is written. The
    view says the list's layout can't take that change and suggests making it in Markdown. An
    example: text indented to an item's content column, which would become the notes of the item
    above once the item between them is deleted. A list note that leaves a block open is the one
    exception (see "The list note").
  - A setext heading's line is its first line after any link reference definitions that open its
    paragraph, so those definitions stay untouched content **(call)**. The accepted cost: the
    check reads such a heading as starting at its definitions, so an edit that would separate
    them from its text is refused, as is any save of a list note that ends with them **(call)**.

### Checklists (call; the format is reserved now)

- Checkbox lines indented in an item's notes are that item's checklist.
- In step one they render as disabled checkboxes. Step two ticks them in the open card: a box
  ticks its own line, and nothing else on it changes. The row shows nothing about the checklist.

### Dates (owner: the Tasks emoji format)

- **Reserved now, used later** (step two writes ⏳ as an item's When):
  - ⏳ scheduled, the day you plan to do it. In step two it is the item's When, set from the
    card's calendar icon (step two's design, "When").
  - 📅 due, a deadline
  - 🛫 start
  - 🔁 repeat
- **Written the Tasks way:** at the end of the title line, as `YYYY-MM-DD`.
- **Step one sets none of them.** It keeps any that are already there and never breaks them.
- **A repeating item's 📅, ⏳ and 🛫 dates move when it comes back,** by the same number of days;
  the other dates stay as written (repeating items design, "The next date").

### Completion (owner)

- **Ticking an item writes `- [x]`** plus our own field, `✔ YYYY-MM-DD HH:mm`, in local time on a
  24-hour clock. A repeating item is ticked the same way (Items).
- **A tick drops a leftover `✅ …`,** as it drops a leftover `✔ …`, so an old completion date
  can't archive the item at once (owner, 2026-11-14).
- **One field, not two.** The owner wanted the date and time together.
- **Why not Tasks' ✅:** its field takes only a date. The pattern `✅\uFE0F? *(\d{4}-\d{2}-\d{2})$`
  in Tasks' `DefaultTaskSerializer.ts` accepts nothing else.
- **What this costs with Tasks:**
  - Tasks sees the item as done, because of the `[x]`, but not when.
  - Tasks shows the `✔ …` text as part of the item's description.
- **`✔` goes where Tasks stops reading the line,** so Tasks still reads the dates. "Where `✔` goes"
  in the implementation notes has the exact rule.
- **Unticking** turns `[x]` back into `[ ]` and removes `✔ …` and any `✅ …`. Tasks does the same
  when it unticks an item.

**When an item is archived (call):**

| What's on the line | Counts as done at | So it's hidden |
|---|---|---|
| `✔ date time` | that date and time | the delay later |
| `✔ date` only, or `✅ date` | the end of that day | the delay after the end of that day |
| `[x]` with no time | long ago | at once |
| a time that can't be read | long ago | at once |
| a time more than 24 hours in the future | long ago | at once |

- **Several marks on one line (call),** for example after a Sync merge: the earliest mark whose
  time can be read and is no more than 24 hours ahead counts. When there is none, the line counts
  as done long ago. The plugin collapses them the next time the line's title is edited, keeping the
  mark with the earliest time that can be read, or the first one when none can be read. A date or
  star edit changes only what it sets **(owner, 2026-10-30)**.
- **The plugin never adds a `✔` to a line it didn't tick.** That would be a write the user didn't
  make in the view.
- **A leftover `✔` on an open line** is ignored. It is removed the next time the line's title is
  edited or the line is ticked.

### Editing never rebuilds the file (call; this fixes a data-safety issue found in review)

- **The plugin holds the file's own text** and knows which lines each part occupies. It never
  rebuilds the file from its own picture of the list.
- **An edit replaces only the whole lines it concerns.** It keeps the file's line endings (LF or
  CRLF) and whether the file ends with a newline, and it applies no Unicode normalization.
  - In a file that doesn't end with a newline, an edit leaves no empty line last **(call)**. Empty
    lines it would leave at the end go, so the new last line keeps the missing newline. They only
    separate blocks, so nothing parses differently.
  - It adds one empty line where the text below would otherwise join the block above **(call)**:
    after a new item or rewritten notes, or in place of a deleted item or heading. When that isn't
    enough, the edit is refused. See "Content the plugin leaves alone".
- **Why:** this kind of view saves when it closes. If the text it hands back differed from the
  file in any way the user didn't cause, closing a list would write to the file, which is a
  background write.
- **A drag moves an item's whole block.** Only items change order: the blank lines between
  items, and content the plugin leaves alone, stay where they were **(call)**. A text between items
  splits its section for this: an item that crosses one moves as into another section, but keeps
  its own section's blank lines in place, except one below an item between two, which goes with it
  ([text between items](2026-12-02-text-in-lists-design.md),
  "Dragging").
  - **Into another section (call),** the item goes without a blank line. In the section it
    leaves, the blank lines after it move to that section's end when they no longer sit directly
    between two items.
  - **The blank lines before the item stay (call).** Moved away, untouched text after the item
    would join the item above as a lazy line.
  - **An item between two runs of blank lines (call)** takes the run after it to the section's
    end, as a delete removes it, so no double blank line is left between items. When only blank
    lines follow the item in its section, both runs end up at its end.
  - **A drag adds an empty line (call)** wherever the text below one of the boundaries it makes
    would otherwise join the block above, as any edit does. It checks again after each, since one
    can uncover the next. A join with a link reference definition, which belongs to no block,
    can't be traced to a boundary, so the drag then writes an empty line at every boundary it
    made. It's refused only when that isn't enough either.

## The list view

### Opening a list

- **A note with the marker opens in the list view (call).** The plugin watches for a note being
  opened and switches that pane to the list view. It does this with documented APIs only.
- **Not the Kanban way:** Kanban, the best-known plugin with its own view for notes, monkey-patches
  Obsidian's internals for this, which is off the table.
- **The cost is a short flash.** The normal editor shows for about 10 ms before the switch, under
  one frame at 60 Hz. The owner couldn't see it on macOS or an iPhone **(owner, 2026-10-21)**
  ([spike 1](../notes/2026-10-21-spike-open.md)). Even if it showed, the plugin wouldn't fall back
  to patching.
- **Links inside PrinceLists open a list straight in the list view, with no flash (owner,
  2026-12-10).** Clicking an internal link in a list, the Schedule or an embedded `princelists`
  block (including the block's header link) whose target is cached with the marker opens it
  directly through `setViewState` in the pane `workspace.getLeaf` picks, recording a Back entry
  when replacing another note or list. Links with a subpath (`#heading`, `^block`) open the list
  at its top. Non-lists, unresolved links, uncached targets and a pane that chose "Open as
  Markdown" for that list keep `openLinkText`.
- **"Open as Markdown" and "Open as list"** are in the pane's ⋯ menu and are also commands.
  Choosing Markdown holds for that note in that pane until it is switched back or Obsidian
  restarts **(owner, 2026-10-21)**. Another list opened in the same pane still opens as a list,
  and going Back to the first note shows it as Markdown again.
- **On restart,** Obsidian restores a list pane as the list view.
- **If the marker is removed** while the list is open, the pane switches to Markdown.
- **A note without the marker that loads in the list view stays there (owner, 2026-10-21).** That
  happens through Back, Forward or a restart. It shows the note's name, then "This note isn't a
  list", then an "Open as Markdown" button.
  - The pane can't switch by itself there: Back would loop on the note ("Opening and switching
    views").
  - The accepted cost: after the pane switches to Markdown by itself, Back stops once on the note,
    which shows the message. One more Back reaches the previous note.

### Layout (owner)

- **The title** is at the top, with the list note under it in gray. Step one has no icon beside
  the title **(call)**.
- **While filtering,** Cmd+F's field shows below the list note (step two's design, "Cmd+F").
- **Headings** are bold, with a thin rule below, their text lined up with the item titles (owner,
  2026-11-05). A tag in a heading is in normal weight, as on a row (owner, 2026-11-18). The rule
  sits 6 px under the text, so a tag pill in the heading clears it by about 4 px (call). In a list
  inside another note, which has no collapse arrow, they keep to the edge, so no empty column makes
  them read as items (owner, 2026-11-06). In step two, an arrow in the checkboxes' column collapses
  a heading's section (step two's design, "Collapsing a heading").
- **Items** show a checkbox and a title, one per line. In step two a row also shows its star and
  its When, and a row shows its tags too (filtering by tag's design, "Rows").
- **Item titles and headings are rendered as Markdown (owner, 2026-10-21),** with Obsidian's own
  rendering, as in any note: bold is bold, and links can be clicked. A click on a link in a row
  opens the link. It doesn't tick the item or open the card.
- **Web links show without Obsidian's external-link icon (owner, 2026-10-27),** in titles, notes,
  the list note, the Schedule view and a list inside another note, as Live Preview shows a bare
  URL. No CSS variable controls the icon, so the plugin's styles turn off the background image
  that draws it, inside its own views only, as Obsidian's web viewer does.
- **Clicking an item** (not a link in its title) opens it into a raised card that shows the title
  and the rendered notes.
  - **The checkbox and title stay where the row had them (owner, 2026-11-05):** the card reaches
    out into the view's side margin, so its padding and border don't push them right, and keeps
    the row's padding above the title, so they don't push them down.
  - **In dark mode the card takes Obsidian's secondary background (owner, 2026-10-27),** on
    desktop and mobile. A card in the page's own color, raised only by its shadow, can hardly be
    seen on a dark page, and on mobile's black one not at all. In light mode it keeps the page's
    color.
  - Notes are drawn as Live Preview draws a note, so pictures, links and embeds look the way they
    do in any note: tables, code, callouts, math and embeds by Obsidian's own Markdown rendering,
    the rest by the notes' editor ([notes in one
    editor](2026-10-29-notes-in-one-editor-design.md), "What shows drawn").
  - **A card's notes are at least two lines tall (owner, 2026-11-17),** empty or not, and stay so
    while they're typed in, so they're easy to tap. This replaces three lines (owner, 2026-10-27),
    which left too much empty room once the format bar kept its row under the notes. Empty notes
    show a gray "Notes".
  - **No field draws a frame or focus ring, notes included (owner, 2026-10-27):** a field being
    typed in reads as its text, as a title does.
  - Links in a card can be clicked.
  - On desktop, right-clicking an internal link in a card shows Obsidian's own link menu
    **(owner, 2026-10-20)**. The item menu doesn't open as well **(call)**. A picture has a menu of
    its own (step two's design, "Right-click menus").
  - On mobile there is no right-click. A tap opens the link, and there is no link menu,
    because the plugin opens no menu on a long-press **(call)**.

### Ticking

- **The checkbox only ticks and unticks (call).** It never opens the card. The open card shows the
  same checkbox.
- **A tap or click beside the checkbox ticks it too (owner, 2026-11-05),** so a finger needn't hit
  the box: the row's full height, from a little into a view's margin up to the title. A list inside
  a note stops at the note's text, since its margin is the editor's. The open card's runs from its
  edge and is only as tall as its title's first line and the padding around it, since the notes
  make the card tall (owner, 2026-11-05). While a card is open another row's zone only closes it
  ("Selecting").
- **With Cmd or Shift held, a click on the checkbox or beside it selects the row** instead of
  ticking it ([selecting several rows](2026-11-07-select-several-design.md), "Starting to select").
  While selecting, with no card open, a plain click or a tap on a selected row's checkbox or
  beside it ticks or unticks every selected item; on an unselected row, a tap selects it and on
  desktop a plain click ends selecting and ticks that item ("While selecting").
- **On mobile a one-line row is 40px tall (owner, 2026-11-05),** the size Obsidian 1.15 gives its
  undocumented `--touch-size-s`, so a tap doesn't land on the next row. Desktop keeps its rows
  denser.
- **A done item stays where it is,** with the box ticked and the text gray **(owner)**. There's no
  strikethrough **(call)**.

### Editing

- **Item titles (call):** edit them in the open card. Everything after the title is hidden in the
  title field while you edit: Tasks fields, tags, block ID and `✔`. It is put back as it was,
  except that doubled `✔` marks collapse to the earliest and a leftover `✔` on an open line is
  dropped (see Completion). Step two hides an item's star too, and saving puts it back once. The
  card shows the tail's tags in the row under its notes, just before its buttons, each with an ×
  that takes it off ([filtering by tag](2026-11-07-tag-filter-design.md), "The card").
- **An item's When (step two):** the calendar icon in the card's buttons under its notes, or the
  day in its place, opens the date selector, which sets it and its time, and the selector's Clear
  removes it ([calendar reminders](2026-12-01-calendar-reminders-design.md), "Setting it").
- **The list title (call):** editing it renames the file when you press Enter or leave the field,
  not on every keystroke. Switching to another window or app doesn't leave the field. The rename
  uses `fileManager.renameFile`, which updates links according to the user's link settings. Escape
  puts the old name back. If another note in the list's folder has the new name, compared without
  regard to case as macOS and iOS disks compare names, a message says so and the old name stays.
  So does a name with `/` or `\`, which would move the list to another folder. A note outside the
  vault has no folder in the vault (observed in 1.14.4), so for one the name counts as taken only
  when Obsidian finds a file at exactly the new path.
- **The list note and item notes (owner, #182):** each is one editor, drawn as in a note, which
  holds the notes without the item's indent; saving puts it back ([notes in one
  editor](2026-10-29-notes-in-one-editor-design.md), "The editor"). A click puts the caret on the
  character clicked, and a click on a link still follows it.
- **Pictures (owner):**
  - Pictures show from 1a on.
  - Pasting or dropping a picture into a card comes in 1b. In 1a you add a picture through "Open
    as Markdown".
  - Only a card takes pictures, not the list note **(owner, 2026-10-22)**: a picture goes in the
    list note through "Open as Markdown".
  - In 1b a pasted or dropped picture is saved with
    `fileManager.getAvailablePathForAttachment` and `vault.createBinary`, following the vault's
    attachment settings.
  - Its link is `!` and `fileManager.generateMarkdownLink`, so it follows the vault's link
    settings; with Obsidian's defaults that's `![[name]]` **(owner, 2026-10-22)**. A plain
    `![[name]]` could show the wrong picture when two files share a name.
  - **Pasting (call):** a picture pasted into an open notes editor is saved and linked; text
    pastes as text, and web or rich text as Markdown ([notes in one
    editor](2026-10-29-notes-in-one-editor-design.md), "Right-click on desktop"). A pasted picture in
    a card's title does nothing.
  - **Text wins (owner, 2026-10-27):** a paste that holds plain text pastes as text, even when it
    holds a picture too. Numbers, Excel, Pages and Word copy a picture of the text along with it.
    A card's notes are plain text, and the text is what was copied; Obsidian's own editor pastes a
    spreadsheet's text, too. Only a paste with no plain text adds its pictures.
  - **Dropping (call):** a picture file dropped on an open card is saved and linked. Any other drag
    leaves the card alone. Where the platform hides a drag's file kinds until the drop, as iOS does,
    the card accepts any file drag and checks each file when it lands **(owner, 2026-10-27)**.
    A file drag that lands with no file shows "No picture came with that drop. Paste it instead."
    **(owner, 2026-10-29)**. On iOS 18.7 a picture from Photos has done so, in Obsidian's own
    editor too.
  - **Names (call):** a pasted picture is named `Pasted image YYYYMMDDHHmmss.<ext>` in local time,
    as Obsidian names its own. A dropped one keeps its name, with `#`, `^`, `|`, `[` and `]`
    replaced by `-`, since in a link they start a heading, a block, an alias or the brackets.
  - **Refused formats (call):** only the formats Obsidian shows are added: avif, bmp, gif, jpeg,
    jpg, png, svg and webp. Others, such as HEIC, would be linked but not shown, so a notice says
    they weren't added.
  - **Pictures show at once (owner, 2026-10-28):** the links go in a block of their own, which is
    drawn straight away, and the caret moves to an empty line below it. Text typed there joins the
    picture's paragraph, as in Live Preview **(owner, 2026-10-29)**.
  - **Where the links go (call):** a pasted picture's block goes after the block the caret is in,
    or after its whole list when that block is one of its items, so the list stays whole. It also
    goes after any block that follows with no empty line between, such as a paragraph right under a
    heading, so it never runs into the next block. On an empty line between blocks, their block
    takes its place. A dropped picture's goes after the block it's dropped on, or at the end for a
    drop elsewhere on the card ([notes in one editor](2026-10-29-notes-in-one-editor-design.md),
    "Pictures"). They save as typing does, and Cmd+Z once the notes are left takes them out.
  - **A card that closed or lost its item first (call):** nothing is inserted, and a notice gives
    the saved path. So does a paste the notes couldn't take.
  - **A picture dragged from inside Obsidian (call)** isn't added: dropping a rendered picture back
    on the card would save a second copy.
  - **A list outside the vault takes no pictures (owner, 2026-10-27):** a paste or drop saves
    nothing and shows "Pictures can't be added to a list outside the vault." The link wouldn't
    resolve from a note outside the vault.

### Selecting and adding

- **Selecting (call):** clicking an item, anywhere except its checkbox, the zone beside it
  ("Ticking") or a link in its title, opens its card and makes it the anchor. Clicking empty space
  closes the card and clears the anchor; with nothing to close, below the last row on desktop, it adds
  an item (below). While selecting, a tap on an item selects it instead of
  opening its card, and on desktop a plain click ends selecting and opens it; a click or a tap on
  empty space ends selecting, while no card is open **(owner, 2026-11-17)** ([selecting several
  rows](2026-11-07-select-several-design.md), "What the selection is").
  - **While a card is open, a click outside it only closes it (owner, 2026-10-27):** a click on
    another item, a heading or the list note doesn't also open it. A checkbox still only ticks; the
    zone beside another row's only closes the card, as empty space does (owner, 2026-11-05). A
    click on a row or heading with Cmd or Shift held starts selecting instead: the card closes, and
    its item stays selected with the clicked row ([selecting several
    rows](2026-11-07-select-several-design.md), "Starting to select").
  - **While the card's tag field, repeat popover or date selector is open, a click in the list
    outside it only closes it (owner, 2026-11-18),** as for the menus below: the card stays open,
    and a click with Cmd or Shift held starts no selection. Focus goes back to the button that
    opened it. A press while a menu shows over the field or popover closes only the menu. The tag
    field is desktop's: on a phone or tablet the tag button opens a sheet instead ([filtering by
    tag](2026-11-07-tag-filter-design.md), "The card").
  - **While one of the view's menus is open, a click in the list only closes it (owner,
    2026-11-17),** as a click outside an open card only closes the card: it opens, ticks, selects
    and drags nothing, and an open card stays open. That covers the right-click menus, the card's ⋯,
    the selection bar's menus and the menus in the notes, a card's or the list's. A right-click
    still opens its own menu, and a click on the selection bar, the floating "+" or outside the view
    acts as before, except on the bar button whose menu shows, which only closes it **(owner,
    2026-11-17)**. A list inside another note keeps its own menus as they are.
  - **Escape closes the card (owner, 2026-11-06),** as Enter in a title does. With a menu open in
    the card, one press closes the menu and the card together (#301).
  - **On desktop the card opens with the caret at the end of its title (owner, 2026-11-17),** so
    typing edits the title straight away, from a click on the row or from the Schedule. On mobile,
    phones and tablets, a tap opens it with no caret, so the on-screen keyboard stays down. With the
    caret in the title, Shift+Up/Down select its text and Cmd+Z steps only through the title's own
    history; Escape first closes the card, and the keys then reach the list.
  - **Android's Back doesn't close the card (owner, 2026-11-14):** Obsidian documents no way for a
    plugin to hear Back, as for ending a selection ([selecting several
    rows](2026-11-07-select-several-design.md), "Risks to check during the build"). Back closes a
    menu in the card; with only the card open it shows Obsidian's "Press back again to exit.", and a
    tap outside the card closes it.
- **No "+" in the pane's header (owner, 2026-11-15, #423):** the floating "+" below and Cmd+Enter
  add an item, so a second "+" in the header was removed with its setting.
- **The floating "+" button (owner)** sits at the bottom right of the list pane, under the thumb.
  It is a neutral elevated circle (`--background-secondary`, `--text-normal`, `--background-modifier-border`
  hairline and `--shadow-s`, **(owner, 2026-12-03)**) so it stays readable over scrolled rows without
  standing out as bright solid accent. It stays put while the list scrolls. Its name and tooltip are "New item" with its key on
  desktop: "New item (Cmd+Enter)" on macOS and "New item (Ctrl+Enter)" on Windows and Linux, and
  "New item" alone on mobile, which usually has no keyboard **(owner, 2026-11-05)**. It shows on
  desktop and mobile by default, and the "Add button" setting can keep it to one of them
  or turn it off **(owner, 2026-11-05)**. While selecting, the selection's bar takes its place
  ([selecting several rows](2026-11-07-select-several-design.md), "The bar").
  - **On mobile it hides while editing (owner, 2026-11-17):** while a card is open, and while a
    text field in the list view has focus, such as an item's title or notes, a heading's rename
    field, the list's title or note, the filter field or a tag field, so it isn't in the
    way of typing. It comes back once the card closes and no field has focus. Focus moving from one
    field to another keeps it hidden, and so does an item or heading being added until its card or
    field opens, while the file is written, so ending selecting or leaving a field just before an
    add doesn't show it for that moment. The room it leaves below the last row stays, so the list
    doesn't move. Mobile is `Platform.isMobile`, a tablet included, as for the "Add button"
    setting. Desktop keeps it in view, and a list inside another note keeps its own New item button
    as it is.
  - **Cmd+Enter does what "+" does on desktop** (step two), anywhere in a list that has focus, a
    card's fields included. While selecting, it adds the new item where the selection's New item
    below does instead ([selecting several rows](2026-11-07-select-several-design.md), "While
    selecting"). An empty list shows a gray hint saying how to add an item.
  - **Dragged onto the list, it adds the item where it drops (owner, 2026-11-18, #466),** and the
    new item's card opens with the cursor in its title, as a click's does. While dragging on both
    desktop and mobile (Pointer Events, owner, 2026-12-08), the "+" itself lifts directly under the
    pointer with an accent border and shadow while rows and gallery tiles smoothly shuffle apart to
    open a gray landing-slot highlight. A muted "×" cancel target appears in the bottom-right "+"
    spot so dropping there (as well as off the list or pressing Escape) cancels without adding
    anything. A list that shows no rows takes it first, wherever it drops inside the list. A click
    or tap still adds as above. Starting the drag closes the card, as a row's drag does, and the
    list scrolls at its edges once the pointer leaves the bottom edge zone.
    On mobile, it drags as soon as the finger moves past the tolerance, with `touch-action: none`
    and `touchmove` stopped so no swipe of Obsidian's starts.
  - **It's a circle on every platform (owner, 2026-11-18):** Obsidian's buttons take its corner
    shape, a superellipse on macOS, so the "+" sets `corner-shape: round`.
  - **Hold or right-click opens a speed-dial stack above "+" (owner, 2026-12-05):** holding the
    floating "+" still for 500 ms (desktop or mobile, canceling if the pointer moves past the
    touch tolerance so drag-to-place still starts immediately) or right-clicking it on desktop
    opens floating pill buttons stacked above "+" in order from top to bottom: New list, New
    heading, New text (omitted when the list has no items and no headings, where a paragraph would
    be the list note), and New item closest to "+". When an item is selected, New heading and New
    text insert below it; otherwise New item and New heading go first and New text goes at the
    topmost valid position (directly after the first loose item, or under the first heading).
    Clicking or tapping "+" while open closes the stack (its icon rotates 45° to "×"),
    and tapping outside, pressing Escape, pressing Tab, starting selection, or hiding "+" on mobile
    (such as when the on-screen keyboard opens) dismisses it. New item, New text, and New heading
    can also be dragged from the stack straight onto the list (Pointer Events with live shuffling
    and edge scrolling on both desktop and mobile) to insert wherever dropped, lifting the dragged
    pill while hiding the other pills; New list is not draggable. Each pill stretches to the widest
    button's width, uses Obsidian's theme variables, keeps at least 44 px height on mobile (tablets
    and phones), and exposes menu roles with ArrowUp/ArrowDown on a focused "+" to open the stack,
    ArrowUp/ArrowDown/Home/End navigation inside it, and Escape focus restoration for keyboard and
    screen reader users.
- **On desktop, a click on the empty space below the last row adds an item (owner, 2026-12-22,
  #812)** at the end of the last section, as New item in the background's menu does there, and
  opens its card with the cursor in its title. An item left empty goes when its card is closed in
  the view; closing the list or switching files keeps it, as for any new item. In an empty list, the
  hint's area counts as that space.
  - A click that closes a card, a text's editor, a menu or a popover, takes focus from a text field
    or ends selecting only does that, and one in a pane that isn't active only makes it active
    **(call)**.
  - The space beside and between rows adds nothing, so a near miss on a row doesn't either **(call)**.
  - Not on mobile, where a tap on empty space is how a card or the keyboard is put away **(call)**. A
    list inside another note keeps its own New item button.
- **Where a new item goes (call):** directly below the selected item. When nothing is selected, it
  becomes the first item of the list, before the first heading. On mobile, where "+" shows only
  while no card is open, nothing is selected when it's tapped, so it always adds the first item; a
  phone adds an item below another by holding it to select it, then More → New item below
  **(owner, 2026-11-17)**.
  - The new item opens with the cursor in its title.
  - **Enter in a title closes the card (owner, 2026-10-27),** as Escape does, so typing a new
    item's name and pressing Enter finishes it. Shift+Enter adds another item below it instead, so
    a run of items can still be typed in one go. On mobile, where "+" hides while a card is open,
    a run of items is a title, Enter, then "+" for each next one, which adds it first in the list,
    above the one before **(owner, 2026-11-17)**.
  - In a new item whose title is still empty, Shift+Enter closes the card instead, which removes the
    item, so a second Shift+Enter ends a run of new items. "+" on desktop and Cmd+Enter keep it,
    with the cursor back in its title. Delete item closes the card, which removes the item as a
    cancel, with no Undo **(call)**.
  - A new item is removed again if you close its card while its title is still empty and it has
    no notes **(call)**. Removing it restores the text from before it was added, so an empty line
    the insert wrote goes too. If the file changed outside the view while the card was open, the
    item is deleted from the current text instead, without a message **(call)**. If even that would
    change how the rest reads, the empty item stays and the view says so. Closing means Escape, a
    click elsewhere, Enter, starting a drag, a menu choice that adds an item, Delete item on it, or
    Cmd+Z with focus outside its fields.
    Closing the list, switching files or a change from outside never removes an item, and an item
    that existed before the card opened is never removed this way.
- **An empty list note (call)** shows as a gray "Notes" placeholder under the title, in any list,
  so a note can be added from the view. In any list without items, new or not, pressing Enter in
  the title saves the name and starts the first item.
- **Hidden archived items don't count for positions (call):**
  - New items, drops and new headings go directly after the visible row above them, before any
    hidden rows that follow it.
  - The exception is a heading added after a whole section: it goes after that section's hidden
    rows, so they stay in their section.
  - A drag never moves a hidden row.

### Item actions (owner)

- **On desktop, right-click an item** for New item below, New text below, New heading below and
  Delete item **(call)**, Duplicate, which copies it with its notes right below itself as a
  selection's Duplicate does **(owner, 2026-11-17)**, and Select, which starts selecting with it
  **(owner, 2026-11-11)** ([selecting several rows](2026-11-07-select-several-design.md), "Starting
  to select"). Delete item removes the item and its notes, and its name says what goes **(owner,
  2026-10-29)**. Step two adds Edit in Markdown.
- **The right-clicked row or heading is marked while its own menu shows (owner, 2026-11-17),** with
  the background Obsidian gives a hovered file, `--nav-item-background-hover`, so it is clear which
  row the menu acts on. The mark goes when the menu closes; Select selects the row instead. It is
  lighter than a selected row's highlight, since a selected row opens the selection's menu, and a
  row outside the selection would otherwise look added to it. A selected row and the open card
  aren't marked.
- **A row's right-click menu also does what the item's card does (owner, 2026-10-29),** so an item
  needn't be opened for it: Tick or Untick, Tag…, which opens the tag popover against the row, as a
  heading's Tag… does, with no card **(owner, 2026-12-02)**, Add star or Remove star, Repeat…,
  which opens the card with its repeat popover
  ([repeating items](2026-11-13-repeating-items-design.md), "Setting a repeat"), then Set date…,
  Remove date when it has one, and Remove time while its line has a `⏰` PrinceLists reads. Each entry says
  what the item holds when the menu opens, and does just that: Tick on an item ticked meanwhile does
  nothing. This replaces keeping the star on the card alone **(owner, 2026-10-27)**.
  - **Set date… opens the card with its date selector** (calendar reminders' design, "Setting
    it"), as Repeat… opens its repeat popover. On desktop the card's buttons are scrolled into view
    with it, since long notes can push them off-screen **(owner, 2026-11-17)**.
  - **The card's ⋯ menu, and a right-click on the open card, hold Move to…, Cut, Copy and Duplicate
    (hidden while the item is an unsaved new empty item), then Edit in Markdown and Delete item
    (owner, 2026-12-10).** The card shows the box and buttons for its tags, date, repeat and star
    (step two's design, "When and the Schedule view"). See
    [move actions and clipboard](2026-12-10-move-and-clipboard-design.md).
  - **The words are the plugin's own (call):** ticking, as the README and the box say, rather than
    Tasks' "done" or Obsidian's "checkbox status"; the star entries' "Add star" and "Remove star";
    and "Remove", as in Remove image.
- **The order (owner, 2026-12-10):** Select first, then Edit in Markdown and Delete each in a group
  of its own at the end, so a near miss reaches neither. A row's menu groups Select; Tick, Tag…,
  the star, Repeat… and Set date… (with Remove date/time when set); New item below, New text below
  and New heading below; Move to…, Cut,
  Copy, Paste below and Duplicate; Edit in Markdown; Delete item. The card's ⋯ has Move to…, Cut,
  Copy and Duplicate (unless new and empty), then Edit in Markdown and Delete item. The
  heading menu groups Select; New item, New text, New heading below, Rename heading and Tag…; Move section to list…, Cut section, Copy section, Paste and Duplicate section; Edit in Markdown; Collapse or Expand all
  headings **(call)**; Delete heading. That is more groups than the three or so in Apple's
  [Context menus](https://developer.apple.com/design/human-interface-guidelines/context-menus),
  which also puts the most-used entries first and destructive ones last.
- **Right-clicking a selected row opens the selection's menu (owner, 2026-11-07),** one selected row
  included **(owner, 2026-11-11)**, instead: Move to heading…, Move to list…, Tick and Untick, Tag…,
  Add star and Remove star, the four date entries, New item below, New text below and New heading
  below, Cut, Copy, Paste below and Duplicate, and Delete, naming what goes. Each change acts on
  every selected item at once and shows an Undo message; New item below, New text below, New heading
  below and Paste below act under the selection's last row and end selecting, and
  a right-click on a row outside the selection opens that row's own menu ([selecting several
  rows](2026-11-07-select-several-design.md), "The actions";
  [move actions and clipboard](2026-12-10-move-and-clipboard-design.md)).
- **Right-click a heading (call)** for the heading menu: New item, New text, New heading below,
  Rename heading, Tag…, Move section to list…, Cut section, Copy section, Paste, Duplicate section
  and Delete heading, and Select **(owner, 2026-12-10)**. Step two adds
  Edit in Markdown, Collapse all headings and Expand all headings, and a menu on the list's
  background (step two's design, "Right-click menus"; Paste also appears in the background and list
  pane menus).
  - New item adds one as the first item under the heading. In a section without items, it goes
    after the section's content **(call)**: directly under the heading, a paragraph there would
    join the item as a lazy line, and a setext heading spans more than one line.
  - **Rename heading (owner, 2026-10-20)** edits the heading text in place. It keeps the
    heading's level, pressing Enter or leaving the field saves, Escape cancels, and an empty name
    keeps the old one **(call)**. Switching to another window or app doesn't leave the field
    **(call)**. A name that wouldn't come back as this heading, at its level and with exactly that
    text, isn't written, and a message says so **(call)**: for example one starting with `- [ ]`
    under a `===` underline, an underline such as `===` itself, or one ending in ` #`.
  - Deleting a heading keeps its items, which join the section above. That's safer than losing
    them. A heading between two runs of blank lines takes the run after it, as a deleted item
    does, so no double blank line is left **(call)**.
- **On both desktop and mobile,** the open card has a ⋯ button with Edit in Markdown and Delete
  item. On mobile this is the only way to reach them **(owner)**. Selecting rows with a hold reaches
  the selection's actions through its bar: Move to, Date and Delete, and the rest in its More menu
  ([selecting several rows](2026-11-07-select-several-design.md), "The bar"). The button's
  accessible name is "Item actions" **(call)**.
- **On mobile, tapping a heading opens the heading menu:** New item, New text, New heading below,
  Rename heading, Tag…, Move section to list…, Cut section, Copy section, Paste, Duplicate section
  and Delete heading **(owner, 2026-12-10)**, and Select, as on desktop **(call)**. Step two
  adds Edit in Markdown, Collapse all headings and Expand all headings. It's a tap, not a
  long-press, so there is still no long-press menu. With a card open, the tap only closes the card
  ("Selecting and adding"). While selecting, the tap selects the heading instead, and the
  selection's actions sit in a bar at the bottom ([selecting several
  rows](2026-11-07-select-several-design.md), "While selecting").
- **New heading below (owner, 2026-10-20)** adds an empty heading at that point and opens the
  same field as Rename heading, with the cursor in it. Escape, or an empty name, removes the
  heading again.
  - **Accepted cost (owner, 2026-10-22):** a field left open while the user is in another app
    keeps its name until they come back. If its pane is closed meanwhile, nothing is written, since
    closing never writes, so an empty new heading stays in the file, as it does when the pane is
    closed with the field open.
- **A new heading inserted below an item takes the items after it (call).** This is the same as
  typing that heading into the raw file at that point.
- **Undoing a delete (call):** after Delete item or Delete heading, a message with an **Undo** button
  shows for a few seconds. Removing an empty new item or heading is a cancel, with no Undo.
  Obsidian's File recovery core plugin, when enabled, is the backstop.
  - **Undo sits where Obsidian puts its own notices' actions (owner, 2026-11-12),** in the accent
    color with no button background: below the message, or at its right edge on a phone. The
    notice lays it out, so its place doesn't depend on the message's length. `Notice.addButton`
    does this but isn't in the API, so the button is the plugin's, added after the message.
- **Delete shows in the same color as the other entries and buttons (owner, 2026-11-17),** in every
  menu and in the selection bar. Its name says what goes, and it sits last in each menu, in a group
  of its own where the menu has others. This replaces Delete item and Delete heading in red
  **(owner, 2026-10-20)**.

### Dragging (owner)

- **Mouse, trackpad and desktop pen (1a):** drag items with a mouse or trackpad on desktop or
  mobile (tablets), and with a pen on desktop, within and between sections, using Pointer Events. An
  item's notes move with it. In step two, headings drag too, each with its whole section (step two's
  design, "Dragging a heading").
  - A press held still as long as a touch hold selects the row and starts selecting once that time
    passes **(owner, 2026-11-11)** ([selecting several rows](2026-11-07-select-several-design.md),
    "Starting to select").
  - Once the pointer moves past the drag tolerance, the row lifts directly under the pointer with an
    accent outline and shadow, closes any open card first (as a click elsewhere does **(call)**),
    and removes an empty new item (ending the drag if that was the dragged row). Pressing Escape or
    dragging past the list's horizontal margin cancels the drag with nothing written.
  - **The lifted row stays under the pointer (owner, 2026-11-02),** as with a touch lift: when a
    taller card above it closes, the list scrolls back by the card's shift, as far as it can.
  - **Live shuffling (owner, 2026-12-08):** as the lifted row moves across other rows, surrounding
    rows smoothly slide out of the way (using CSS transforms, skipped under
    `prefers-reduced-motion: reduce`) so the dragged row's original slot closes and a matching
    landing gap opens where it will drop, highlighted by a muted dashed box. Carried section rows (on
    a heading drag) and other carried selected rows hide into the lifted row so the landing gap stays
    clear. In gallery view, tiles, multi-selection stacks, headings and texts shuffle in 2D
    (including into empty sections) with the same muted dashed landing box. Nothing writes to the
    Markdown file until release.
  - **The list scrolls at its edges while dragging,** on desktop as on mobile.
  - **Dragging items across open list panes (#713):** on desktop (or with a mouse/trackpad on a
    tablet), dragging an item or a multi-selected group of items outside its pane into another open
    list pane in the same window (showing a different list that is not view-sorted) floats a ghost
    clone across the pane boundary, live-shuffles a landing gap (or highlights an empty list) in the
    target pane with edge-scrolling, and moves the items on drop using the same destination-first
    write, rollback, and two-file Undo notice as **Move to list…**. Dragging back into the source
    pane clears the ghost and resumes same-pane reordering. Headings and text blocks stay within
    their own pane.
  - **Dragging items onto a list in the Files panel (owner, 2026-12-22):** with a mouse or trackpad,
    an item or the selected items can also be dropped on a list in Obsidian's own Files panel, in the
    same window.
    - They go to the top of that list, above its first heading, where "+" adds with nothing selected.
      The write, rollback and Undo are **Move to list…**'s.
    - The list under the pointer is highlighted, and the dragged row hangs below the pointer so the
      name stays in sight. Folders, notes that aren't lists and the item's own list take no drop, and
      releasing there moves nothing.
    - **It relies on something undocumented.** The API has no way to tell which file is under the
      pointer, so the plugin finds the panel by its view type, `file-explorer`, and reads the row's
      `data-path`. It changes nothing there but the highlight's class. If Obsidian changes either,
      the drop stops working and the item stays where it was.
    - Not taken: a sidebar tab of the plugin's own that names every list. It needs nothing
      undocumented, but it is a second place for what the Files panel already shows.
    - The panel doesn't scroll by itself at its edges or open a folder under the pointer. The wheel
      scrolls it during a drag, and the drop goes to the list under the pointer on release.
    - Over the panel a drag no longer reorders its own list, even within the margin beside the list
      where a reorder otherwise carries on.
    - A touch drag stays in its list, and the keyboard and screen readers have **Move to list…**.
  - **A link or picture in a title drags as itself (call),** as in any note, not the row.
  - **A drag of a selected row moves every selected row,** as one block with one Undo, and a drag
    with a mouse and no hold, of a row outside the selection, drags it alone and clears the
    selection ([selecting several rows](2026-11-07-select-several-design.md), "Dragging the
    selection").
- **Mobile touch and pen (1b, owner):**
  - Hold an item with a finger or a pen (such as Apple Pencil or a stylus on an iPad or Android
    tablet) and then move to drag it. Pens on mobile use the hold-then-move gesture so swiping with
    a pen still scrolls the list, while a mouse or trackpad on a tablet drags immediately as on
    desktop (#126).
  - Holding an item row never opens a menu. The hold selects the row and starts selecting, and the
    row lifts once the finger moves it
    ([selecting several rows](2026-11-07-select-several-design.md), "Starting to select"). A
    release without moving writes nothing.
  - **A drag of a selected row moves every selected row,** as on desktop, and selecting goes on.
    Once the held row moves, it shows how many rows it carries, and the other carried rows hide into
    it while the surrounding rows live-shuffle around the landing gap. The hold that starts a drag
    selects its row first, so it carries the selection
    ([selecting several rows](2026-11-07-select-several-design.md), "Dragging the selection").
  - A swipe without a hold scrolls the list.
  - **Live shuffling works as on desktop.** A move drops where the open gap (or fallback drop line)
    shows, and an item dropped over its own place stays as it is in the file.
  - **A hold anywhere on an item row drags it (call),** its checkbox and any link in its title
    included, but not the open card. A tap on a link still opens it. A hold closes any open card
    first, as on desktop.
  - **The list scrolls at its edges while dragging (call),** so an item can go further than one
    screen. It starts only once the finger has moved more than 5 px since the lift, so a row
    held still at an edge doesn't scroll the list **(owner, 2026-10-27)**.
  - **A redraw while dragging ends the drag (call),** with nothing written, since the row the
    finger holds is gone: an outside change, or the removal of an empty item that closing the card
    started. The release that follows is swallowed too.
- **The floating "+" drags too,** adding a new item where it drops ("The floating "+" button").

### Done and archived (owner)

- **The delay is a setting, 1 day by default (owner, 2026-11-04):** "Hide ticked items after" in
  the settings offers at once, 1 hour, 12 hours, 1 day, 2 days and 1 week, with no "never", so
  ticked items always archive in the end. Step two's "Settings" has how it's built. A mark more
  than 24 hours ahead still counts as done long ago, whatever the delay: that limit guards
  against a wrong clock, not how long items stay.
- **At once hides an item as it's ticked (owner, 2026-11-04).** The tick redraws the list instead
  of graying the row in place, so the item goes then, not at the next redraw. Rows below move up,
  and the next tap lands where the ticked item was. A mistaken tick comes back with Show archived
  items, or Cmd+Z on desktop. A list block and the Schedule redraw after every tick already. With
  Show archived items on, it stays in place, blue, as it does with any delay. An item ticked in its
  open card stays there, blue, and goes when the card closes.
- **A ticked item's checkbox is the accent color at half strength (owner, 2026-11-17),** set
  through Obsidian's documented `--checkbox-color`, so a list with many done items reads calmly.
  This replaces the full accent color. Its edge matches its fill, with no darker ring where the
  border would overlap it. Its tick is the text color, through `--checkbox-marker-color`, since
  Obsidian's tick, the background color, has too little contrast against the paler fill
  **(call)**. An archived item keeps Obsidian's tick against its blue. A web view without CSS
  `color-mix` keeps the full accent and Obsidian's tick.
- **"Archived" is worked out, never written down.** It is computed from `✔` plus the delay.
  Nothing in the file changes when an item becomes archived.
- **"Show archived items" in the pane's ⋯ menu (owner, 2026-11-05; archived is the owner's word)**
  shows archived items again, gray, in place. The name says what it shows, since the ⋯ menu also
  holds Obsidian's and other plugins' items, where "Show archived" alone was unclear.
  - **It's also a ticked-checkbox toggle at the end of the find field's row (owner, 2026-11-06),**
    which the filter icon in the pane's header opens (step two, "Cmd+F"), because the ⋯ menu alone
    is hard to find on mobile. The header holds the filter icon in its place, so a phone, where
    Cmd+F needs a keyboard, can reach the find field; showing archived items there takes two taps,
    which the owner accepted. The icon is the same shape as the list's own checkboxes, so it reads
    as done items; an eye was tried first and read as unrelated to them. It toggles what the menu
    item toggles, and is blue while archived items show, as their checkboxes are. A press on it
    doesn't take focus from the field, as the format bar's buttons don't, so a phone's keyboard
    stays up, and Tab reaches it as it does any button **(call)**. Closing the field hides
    archived items again, as it clears its text, since the toggle is part of it; that includes
    ones shown from the ⋯ menu or with Cmd+Shift+A while it was closed (owner, 2026-11-06).
  - **Cmd+Shift+A toggles it too (owner, 2026-11-03),** Ctrl+Shift+A on Windows and Linux, while a
    list has focus, its fields included. It's registered on the view's own `scope`, as
    Cmd+Enter is, so it isn't a default hotkey, and there's no command for it. The toggle's tooltip
    names the key: "Show archived items (Cmd+Shift+A)" or "Hide archived items (Cmd+Shift+A)",
    with Ctrl on Windows and Linux. Mobile, which usually has no keyboard, shows no key **(owner,
    2026-11-03)**.
  - **An archived item's checkbox is blue (owner, 2026-10-27),** Obsidian's `--color-blue`, so
    it stands apart from a ticked item not yet archived.
  - **It isn't remembered (owner, 2026-10-20).** It's off each time a list opens, and holds only
    while that view is open. Nothing is stored: not in the file, not in the view's state, and not
    in the app's local storage.
- **The view works out what's archived** when the list opens or redraws. It runs no timer
  **(call)**.

## Creating, renaming, moving and deleting lists

**Creating a list has three routes (owner):**

- Right-click a folder in the file explorer and choose New list (`workspace.on('file-menu')`),
  named as Obsidian's own entries there are, such as New note and New canvas, and among them at
  the top of the menu **(owner, 2026-10-29)**: `MenuItem.setSection('action-primary')`, the
  section ID those entries carry in the menu's `data-section`. The list is created in that folder.
  On mobile this is a long-press on the folder, confirmed on an iPhone in the 1a checks; Android
  isn't checked.
- The "Create new list" command, named as Obsidian's own are, such as "Create new canvas"
  **(owner, 2026-10-27)**. It's in the command palette on desktop and mobile, and you can give
  it a hotkey under Settings → Hotkeys. The plugin sets no default hotkey, because Obsidian's
  plugin guidelines advise against it.
- The "Create new list" icon in the ribbon (`addRibbonIcon`).

**Where a new list goes (call):**

- From the command or the ribbon, a list goes in the "Folder for new lists" from PrinceLists'
  settings (owner, 2026-11-04), made if it isn't there (call), since the setting says where the
  user wants lists. Left empty, as it is at first, a list goes where Obsidian puts new notes:
  `fileManager.getNewFileParent(<active file path>)`, which follows the "Default location for new
  notes" setting.
- The new file is called `Untitled list.md`, with a number added if that name is taken, compared
  without regard to case as macOS and iOS disks compare names. It holds only the marker.
- It opens in a new tab, as Obsidian's own New note does (observed in 1.14.4), straight into the
  list view with its title selected, so typing replaces it.
- Asked for again while a list is still being made, each request makes its own list, in turn,
  and only the newest opens **(owner, 2026-11-04)**. They run one at a time: two at once pick the
  same name, and `vault.create`, documented to throw on an existing file, returned the first file
  to the second call instead (observed in 1.15.0), giving one list in two tabs. Obsidian's own New
  note does the same.

**An existing note becomes a list** with "Turn into list" (step two), which adds the marker to it.

**Renaming, moving and deleting** are done with Obsidian's own file explorer. Moving a list to
another folder changes its area. An open list view follows a rename or move made elsewhere
**(call)**.

**Moving a list in from another app, by hand, in step one:**

1. Copy the items in the other app.
2. Open the list as Markdown.
3. Paste them as `- [ ]` lines.

What another app puts on the clipboard, titles only or notes too, varies and hasn't been checked.

**Finding lists:** bookmarking the lists you use often is the simplest way to reach them. This
needs no code.

## Saving, outside changes, sync conflicts, undo

- **Saving (call):**
  - Typing saves through `requestSave`, which waits 2 seconds.
  - One-off actions write at once with `vault.process`: tick, drag, delete, new item, new heading,
    rename heading, undo and redo, and a repeating item coming back, which nobody makes
    ([repeating items](2026-11-13-repeating-items-design.md), "Coming back"). Obsidian's docs
    recommend `vault.process` "to avoid unintentional loss of data".
  - Before a one-off action writes, the view first saves pending typing (`TextFileView.save`), so
    the file already holds the typing and the guard doesn't refuse the write.
  - Typing that lands while an action waits to write makes it write nothing, since it was worked
    out without that typing **(call)**. The action then runs once more on the new text: a tick, a
    drag, a delete, a new item or heading, or a heading's name. The removal of an empty new item
    deletes it from the current text instead. An undo or redo isn't run again: it does nothing, and
    the typing is the newest step **(call)**.
    - If typing refuses it a second time, the action is dropped with no message **(call)**: the
      tick or move simply didn't happen, which the list shows, and a message mid-typing would only
      interrupt.
  - The write is guarded: it is applied only if the file's text is still what the view expects.
  - A write that fails shows "Couldn't save the change to this list." and isn't tried again. A view
    that still holds the change, with nothing typed since, reads the file again, as after an outside
    change, so it shows what the file holds. Typing since then stays in the view, and its own save
    writes it with the change, so the change can still reach the file.
- **The file is the only copy of the truth.** When the file changes from outside (Sync or an agent),
  the view redraws from it.
  - An editor that has focus isn't torn down.
  - A redraw moves the rows and headings that show the same, the list note and the card into place
    **(call)**, so pictures and embeds aren't loaded again. A title renders again only when its row
    changes, so a link drawn before its note existed keeps that look until then.
  - An outside change to an item's notes or the list note while they're typed in shows in their
    editor ([notes in one editor](2026-10-29-notes-in-one-editor-design.md), "Saving").
  - Text being typed in an open card is part of what the view reports to Obsidian, so Obsidian's
    own merge covers it.
- **Sync conflicts can't be fully prevented.** If both devices edit the same list while offline,
  Sync merges the Markdown with Google's diff-match-patch algorithm (Obsidian Help, "Troubleshoot
  Obsidian Sync"). Simulating that merge on 2026-10-20 gave odd but recoverable results:

  | Device A | Device B | Merged result |
  |---|---|---|
  | ticks an item | ticks the same item | two `✔` marks |
  | ticks an item | renames it | the item appears twice |
  | drags an item | adds a note to it | the note lands under a neighboring item |

  - The parser tolerates all of this.
  - Edits to the same list on two devices within one Sync cycle (about 10 s) can lose a change.
    Sync's merge reads a write made from an older copy as a deletion, and applies it. Obsidian's
    own editor loses text in the same way. Typing in an open card is covered by "Copy text" (see
    "Saving and outside changes"); a change made in the list itself is not.
  - The first row was checked on two devices in the 1a checks, with Sync paused on both: both
    marks were kept, with no conflict file, the view showed one done item, and the next untick
    removed both marks.
  - Since Obsidian 1.9.7, Sync's Conflict resolution setting can create a conflict file instead of
    merging. The setting is per device (same help page).
  - Conflict files show up as extra lists.
  - File recovery is the backstop.
- **Undo (1b, call):**
  - Cmd+Z and Cmd+Shift+Z step through the plugin's own edits, using the same guarded write.
  - They're keys only, with no Undo or Redo command **(owner, 2026-10-22)**, so without a keyboard
    the list's undo on mobile is the Undo button after a delete, any action from the selection's
    bar, or a drag of the selection ([selecting several rows](2026-11-07-select-several-design.md),
    "The actions"). A card's notes have no Undo or Redo button either **(owner, 2026-11-05)** (step
    two, "Formatting in a card").
  - The history is cleared when the file changes from outside, so undo never throws away someone
    else's change, and when a repeating item comes back, which is no step of its own.
  - Typing in a field makes one step for each time the field has focus, and so does each visit to
    a card's notes or the list note ([notes in one
    editor](2026-10-29-notes-in-one-editor-design.md), "Undo (call)"). A write of the view's own or an undo between keystrokes starts a new step, and
    typing that ends where it began leaves none.
  - A new item's first edit, such as its title, or a new heading's name, with nothing between,
    joins the step that added it: one Cmd+Z takes the item or heading away, and Cmd+Shift+Z brings
    it back as it was. A new item or heading undone while still empty can't be redone, since it
    would come back empty.
  - Closing an empty new item or heading is a cancel, which leaves no step. A cancel that can't take
    its insert back exactly, such as after another edit to the list, clears the history, so neither
    an undo nor a redo brings back an empty item or heading with nothing left to close it.
  - Cmd+Z on an empty new item's open card, with focus outside its fields, closes the card, which
    removes the item.
  - The Undo button after a delete and Cmd+Z take the same step back, and Cmd+Shift+Z deletes again.
    Once Cmd+Z has taken the delete back, the button does nothing while the list is as Cmd+Z left
    it.
  - In a card's title and notes, Cmd+Z and Cmd+Shift+Z step through that field's own history, not
    the list's **(owner, 2026-10-27)**. The notes and the list note use their editor's ([notes in
    one editor](2026-10-29-notes-in-one-editor-design.md), "Undo (call)"). The browser drops a
    field's undo once a script changes its text, as Cmd+B does, so the title keeps its own while it
    has focus: a run of typing in one place is one step, and each change the plugin makes is
    another. Once the title has nothing left to undo, Cmd+Z does nothing. Leaving the title, or the
    window, closes it and ends its history; Cmd+Z after that steps through the list's history, as
    before.
  - Other fields, such as the list's title, keep the browser's text undo, except an empty tag input
    in a card ([filtering by tag](2026-11-07-tag-filter-design.md), "The card"). It changes only
    the field with focus. The browser keeps one text history for the whole page, so once the field
    has nothing left to undo, Cmd+Z does nothing rather than reach typing in another field, which
    nothing would save.
  - The list's history and a card title's each hold 100 steps, and only text: undoing a picture's
    link leaves the picture's file.
  - In 1a, the only undo is the Undo button shown after a delete.

## Technical approach

From here on the document is for the builder.

- **TypeScript,** starting from `obsidianmd/obsidian-sample-plugin` (esbuild). The plugin ID is
  `princelists` and its name is "PrinceLists" **(owner)**.
- **No UI framework (call).** Build the UI with Obsidian's DOM helpers (`createEl` and friends),
  because every dependency is maintenance (anti-goal 1). One small drag library is allowed if touch
  dragging needs it.
- **Parsing (call):** use `commonmark` (commonmark.js 0.31.2, BSD-2-Clause, three small
  dependencies) for the block structure and its source line positions. Don't write CommonMark's
  list rules by hand.
  - It is the parser the review tested against.
  - Its line positions map onto the original text, which the edit model keeps.
  - Obsidian-only syntax (`%%`, `$$`) has to be found before parsing.
  - If that gets awkward, the builder may hand-write a scanner that passes the same fixtures.
- **A pure TypeScript core with no Obsidian imports** holds the parsing, the edits and the
  archived rule. Fixture tests cover:
  - the round trip with no edit; CRLF; no final newline; trailing whitespace; space-indented
    notes; NFD text
  - notes holding bullets, headings, pictures, `---`, callouts and `$$`
  - the title-becomes-heading case; lazy lines
  - fences, HTML, `%%` and `$$` containing checkbox lines
  - marker and checkbox-character variants
  - where `✔` goes when the line has Tasks fields, tags or a block ID
  - tick and untick; doubled marks; ticking 🔁 as the repeating items design's tests list
  - every row of the archived table
- **Styling (call):** use only Obsidian's CSS variables and its built-in Lucide icons (`setIcon`),
  so the view follows light and dark mode and any theme. Obsidian's plugin guidelines warn that
  hard-coded styling stops themes and snippets from changing a plugin's look.
- **Accessible names (call):** only the icon buttons and the card's date field carry
  `aria-label`, since Obsidian shows every `aria-label` as a hover tooltip. A text field takes its
  name from a gray placeholder ("Title", "Heading", "Notes"), seen only while it's empty, and a
  checkbox from a hidden copy of its item's title.
- **Minimum Obsidian version:** set `minAppVersion` from the newest API used, going by each API's
  `@since` tag in `obsidian.d.ts`, and from the CodeMirror and Lezer packages the bundled code
  takes from Obsidian at runtime. Every device must run at least that version, mobile included.
  Step one needed 1.5.7, for `getFrontMatterInfo`; the notes editor raised it to 1.13.4
  **(owner, 2026-10-29)**, as its design's risk 1 says. The filter raised it to 1.15.0
  **(owner, 2026-11-27)**: `prepareSimpleSearch` ignores accents only from 1.15.0 on (Obsidian's
  changelog), and step two's filter promises that "e" finds "é". `manifest.json` holds the
  current value.
- **Installing:** copy `main.js`, `manifest.json` and `styles.css` into
  `<vault>/.obsidian/plugins/princelists/`. The folder name must match the ID, or
  `onExternalSettingsChange` and similar methods aren't called (Manifest docs). Obsidian Sync takes
  the plugin to the other devices if that vault syncs installed community plugins.

## Implementation notes

### Opening and switching views

- **Don't call `registerExtensions(['md'])`.** It throws, because `md` is already registered
  (observed).
- **Leave `canAcceptExtension` at its default of `false` (observed).** Returning `true` would open
  every note clicked from a list pane in the list view.
- **Don't reuse the names Obsidian's view classes use at runtime** for a field or method of the
  view: a field initializer runs after `super()` and replaces Obsidian's own member. A field named
  `titleEl` broke opening a list. These are undocumented, read from the 1.14.4 app bundle:
  - `Component`: `_loaded`, `_events`, `_children` and `registerScopeEvent`
  - `View`: `onHeaderMenu`, `getSideTooltipPlacement`, `handleCut`, `handleCopy` and
    `handlePaste`
  - `ItemView`: `headerEl`, `titleEl`, `titleContainerEl`, `titleParentEl`, `actionsEl`,
    `backButtonEl`, `forwardButtonEl`, `moreOptionsButtonEl`, `leftSidebarToggleEl`,
    `canDropAnywhere`, `onMoreOptions`, `onMoreOptionsMenu`, `onGroupChange` and `onTabMenu`
  - `FileView`: `syncState`, `receiveSyncState`, `renderBreadcrumbs`, `createBreadcrumb` and
    `onDelete`
  - `EditableFileView`: `fileBeingRenamed`, `saveTitle`, `onTitleFocus`, `onTitleChange`,
    `onTitlePaste` and `onTitleKeydown`
  - `TextFileView`: `dirty`, `isPlaintext`, `lastSavedData`, `saving`, `saveAgain` and
    `loadFileInternal`
  - and the methods `loadFile`, `setData`, `saveImmediately`, `onModify`, `updateNavButtons`,
    `handleDrop` and `onTitleBlur`
- **The view implements** `getViewType`, `getViewData`, `setViewData` and `clear`.
- **Switching on `file-open` and `active-leaf-change` (call),** through one guarded check:
  - Take `workspace.getActiveViewOfType(MarkdownView)`. On `file-open(file)`, require
    `view.file === file`: the event also fires for embeds, canvas nodes and keyboard navigation in
    the file explorer (its doc: "The file could be in a new leaf, an existing leaf, or an embed").
  - Skip the note if the user chose Markdown for it in this pane **(owner, 2026-10-21)**: a
    `WeakMap<WorkspaceLeaf, WeakSet<TFile>>` from each pane to the files it was told to open as
    Markdown. "Open as Markdown" adds the file, and "Open as list" removes it.
    - The choice survives a rename or move because it's keyed by the file object, not its path:
      the vault's `rename` event (0.9.7) passes that same file with its new path.
  - Wait until the view's text has loaded: `TextFileView.data` is unset until then (observed).
  - Skip the note if a switch to it is already under way in this pane: both events can find the
    Markdown view before `setViewState` replaces it (see "Why both events").
  - Detect the marker from the editor's text, `getViewData()`, with `getFrontMatterInfo` and
    `parseYaml`.
    - Not from `data`: it waits for the save, up to 2 seconds after an edit, so it would still hold
      a marker the user just deleted.
    - Not from `getFileCache`: it returns `null` for a file that isn't cached yet, such as one Sync
      or an agent just wrote.
  - Then call `leaf.setViewState({ type: <list view type>, state: { file: file.path } })`.
- **Why both events:**
  - **Documented:** `file-open` is "Triggered when the active file changes", `active-leaf-change`
    is "Triggered when the active leaf changes", `TextFileView.data` is the view's "In-memory
    data", and `getViewData` "Gets the data from the editor".
  - **Observed in 1.14.4:** a switch made while the leaf is still loading its note is ignored. A
    note opening in the same tab has its text loaded when `file-open` fires. A new tab doesn't: it
    fires `active-leaf-change` once before its text loads and once after. So the first event that
    finds the text loaded switches. Reading the file instead, with `vault.cachedRead`, doesn't
    help, because the switch would still run during the load.
  - **Observed in 1.15.1:** a list opening in a tab that already shows a Markdown note fires
    `active-leaf-change` and then `file-open`, both with its text loaded. The first starts the
    switch, and the second still finds the Markdown view, since `setViewState` hasn't replaced it
    yet. So a note with a switch under way in its pane is skipped, and the switch runs once. The
    skip is keyed by the note as well as the pane, so it never holds back a different note.
- **`active-leaf-change` fires on every file load in the active leaf (observed).** Without that
  record, it would push a pane straight back after "Open as Markdown". After the pane switches
  to Markdown by itself because the marker was removed, the marker is gone, so nothing switches it
  back.
- **Back history:**
  - `setViewState` records a history entry when the view type changes, so Back would land on the
    same note as Markdown (observed).
  - In the list view's `setState`, call super and then set `result.history = false` on view-type
    switches (and `true` when navigating directly from another note or list via a link).
    `ViewStateResult.history` is documented as something the view fills in. That `false` keeps
    the entry out is observed, not documented: spike 1's check 4 confirmed it in 1.14.4, and an
    Obsidian that recorded the entry anyway would cost only one extra Back stop.
  - Kanban passes an undocumented `popstate` flag instead. That's not allowed here.
- **A new list opens with `setViewState({ type: <list view type> })`,** never with `openFile`.
- **If the marker is gone in `setViewData` (owner, 2026-10-21):**
  - **On a reload** (`clear` is `false`, as when the file changes on disk), switch the pane to
    Markdown with `leaf.setViewState`, not `openAsMarkdown`: the user didn't choose Markdown.
  - **On a load** (`clear` is `true`: opening, Back, Forward, a restore), don't switch. Show the
    note's name, "This note isn't a list" and an "Open as Markdown" button that calls
    `openAsMarkdown`, since that is the user's choice.
  - **Why the split:**
    - A `setViewState` from inside the leaf's own load doesn't take effect (observed).
    - Every list-to-Markdown switch records a Back entry for the list view (observed). Only the view
      switched to can clear `ViewStateResult.history`, and that's Obsidian's `MarkdownView`.
    - No documented API avoids either. So a switch on load, from there or later, would record the
      entry that Back just left, and Back would loop on the note.
  - **The accepted cost:** after a switch on reload, Back stops once on the note, which shows the
    message. One more Back reaches the previous note.
  - **What's documented:** `clear` means "a different file is being opened". That a reload passes
    `false` and every load passes `true` is observed.
- **On restart, background tabs may be deferred views.** Check `instanceof` before calling into
  the view.
  - After the plugin reloads, as an update makes it do, Obsidian gives a background tab that was
    loaded the view type as its title and a ghost icon, until it's opened. The plugin loads those
    tabs with `loadIfDeferred()`; other deferred tabs stay deferred.
- **Pane menu:** add the list view's own items by overriding `onPaneMenu`. Use `file-menu` only for
  "Open as list" among the view's own items, filtered on `leaf?.view instanceof MarkdownView`.
  - The `file-menu` item also requires `view.file === file`, because `file-menu` also fires for
    link menus, where the file is the link's target **(call)**.
- **Switching to Markdown uses the view type `'markdown'`,** which obsidian.d.ts names in the doc
  comment of `WorkspaceLeaf.isDeferred` ("like MarkdownView for the `markdown` type").

### Saving and outside changes

Most of this is undocumented behavior seen in 1.14.4, so pin it with tests and a spike.

- **`TextFileView` saves when it closes.** That much is documented: "by default, this view only
  saves when it's closing." It writes `getViewData()` when that differs from what was last
  saved. This is why edits must never rebuild the file.
- **It has its own `vault.on('modify')` listener (observed).** On an outside change it calls
  `setViewData(text, false)`. If a save is pending, it first merges the last-saved text,
  `getViewData()` and the disk text, and shows a notice. Don't add a second listener.
- **`save()` doesn't re-read the disk (observed).** It writes `getViewData()` with `vault.modify`,
  and its modify handler is skipped while a save runs. An outside write that lands mid-save can
  be overwritten. That's one more reason one-off actions use a guarded `vault.process`.
- **The save before a one-off action has the same window (call).** It writes only when there is
  unsaved typing (observed), and an outside write that lands during it can be lost, as with any
  save. This is accepted: it is one short write, the same as every `TextFileView` save.
- **The view's own `vault.process` writes come back through `setViewData`.** Recognize them by
  comparing with the text last written.
- **`setViewData(_, false)` updates the model** without rebuilding an editor that has focus.
- **An outside change that edits lines both above and below the item being typed in (call)** loses
  track of the item, since the line mapping finds a single changed run. The card says the list
  changed elsewhere and closes once it loses focus. What was typed until then is usually in the
  file. When it isn't, the notice instead offers "Copy text", which copies the field's text, and
  stays until dismissed (owner, 2026-10-22). Typed notes count as in the file only as whole lines,
  and a typed title only as an item's title **(call)**. A `#tag` or Tasks field typed at the end of
  a title, which the file reads as the item's tail, counts as part of that title.

### Rendering notes in the card

- **Call `MarkdownRenderer.render(app, markdown, el, <list path>, component)`** with one child
  `Component` per rendered block: `addChild` it, then `removeChild` it on re-render or close.
  Without a Component, embeds don't load and Obsidian logs a memory leak (observed).
- **The rendered output does nothing on click.**
  - Delegate `a.internal-link` clicks, once on the view for every rendered block, to open a cached
    list straight in the list view (`setViewState` on `workspace.getLeaf(Keymap.isModEvent(evt))`)
    and fall back to `workspace.openLinkText(linktext, file.path, Keymap.isModEvent(evt))` for
    everything else. Like Kanban, read `linktext` from the link's `data-href`,
    or its `href` when it has none: a Markdown-style link's `href` can be URL-encoded.
  - No page previews on hover **(owner, 2026-10-20)**. They would need the `hover-link` event,
    and Obsidian documents no payload for it, so they wait until it does (see "Not in step one").
  - On desktop (`Platform.isDesktop`), handle `contextmenu` on `a.internal-link`: create a `Menu`,
    let `workspace.handleLinkContextMenu(menu, linktext, file.path)` fill it, and show it with
    `menu.showAtMouseEvent(evt)`. The method returns a `boolean` whose meaning isn't documented,
    so don't depend on it.
- **Disable `.task-list-item-checkbox` in rendered notes.** Otherwise it ticks on screen but saves
  nothing. Step two enables a card's boxes and the list note's: the notes' editor ticks a box's own
  line, and a box inside a block Obsidian's renderer draws stays disabled ([notes in one
  editor](2026-10-29-notes-in-one-editor-design.md), "Checkboxes").

### Touch on mobile

- **iOS WebKit fires no `contextmenu` event** (MDN compat data). Obsidian makes one itself on iOS
  after a still hold, 800 ms by its code, with its haptic. On an iPhone it came 825 and 835 ms after
  the finger went down (2026-11-18, #489). On an Android emulator a dispatched `contextmenu` on a block's row or
  the list's background opens no menu; a real hold on Android isn't checked.
  - Because holding starts selecting and dragging, item rows must not open a menu, and a heading
    opens its menu on a tap. So on mobile, cancel `contextmenu` on rows and headings, in the capture
    phase.
  - On an iPhone, a hold opens no menu and selects no text, and the tap that ends it is swallowed
    ([1a checks](../notes/2026-10-22-1a-checks.md)).
  - After a canceled hold, the next click is swallowed, as spike 2 does after a lift: WebKit still
    sends one when the finger lifts. The next `pointerdown` clears the flag, so a mouse's
    right-click, which sends no touch, can't eat a later click.
  - Obsidian's own haptic on a hold can't be turned off (no documented API), and it is accepted.
- **Dragging uses Pointer Events with a hold timer,** canceled if the finger moves more than 5 px
  first, as Kanban does. Spike 2 confirmed the hold on an iPhone, with the rows'
  `-webkit-user-select: none` and `-webkit-touch-callout: none`
  (`docs/superpowers/notes/2026-10-21-spike-touch.md`).
  - **The hold is 800 ms (owner, 2026-11-18, #489),** close to Obsidian's own, so on iOS the row
    selects as Obsidian's haptic comes, not about a third of a second before it. A mouse's hold is as
    long on desktop and mobile alike, as a hold selects the same way by touch, pen or mouse.
  - Once a row is lifted, a non-passive `touchmove` handler calls `preventDefault` to stop
    scrolling.
  - A lift selects its row, and takes the selection it carries once the finger has moved more
    than 5 px.
  - **The edge scroll (call)** starts 56 px from the top of the list or from where it stops being
    visible, and speeds up linearly to 12 px a frame at the edge and beyond. While selecting, the
    list stops being visible at the top of the selection's bar.
  - Kanban's `src/dnd/managers/DragManager.ts` is the reference.
  - Obsidian's own drag manager isn't public.
- **A long-press on a folder in the mobile file explorer reaches `file-menu`,** with source
  `file-explorer-context-menu`, so it offers "New list" (confirmed on the device in the 1a
  checks).
- **The list scrolls in an element of its own,** inside the view's `contentEl`, so nothing relies on
  Obsidian's undocumented `overflow` on `.view-content`. It fills `contentEl`.
- **The list is laid out as a Markdown view is (owner, 2026-10-27):** the scrolling element takes
  the documented `--file-margins` as its padding, and what it holds sits centered at the documented
  `--file-line-width`, so titles and rows line up with a note's. That's always the readable line
  width: no documented API reads Obsidian's "Readable line length" setting, so with it off a
  note fills the pane while a list doesn't.
- **On a phone, a list's sides line up with the view header's buttons instead (owner,
  2026-11-05):** the side padding is `--size-4-3`, the header's inset in 1.15.0's `app.css`
  (undocumented), half a note's, so a list uses more of a narrow screen. A tablet keeps a note's
  margins.
- **Put the floating "+" outside the scrolling element,** and check it against the mobile navbar
  and keyboard, and desktop's status bar.
  - It sits on the view's `containerEl`, which the plugin's own class makes `position: relative`.
  - It keeps above mobile's floating navbar with Obsidian's `--view-bottom-spacing`, as Bases
    does **(call)**. The same room stays below a list's last row on mobile when the settings turn
    the "+" off. The variable is undocumented, read from 1.14.4's `app.css`, and unset on
    desktop. If Obsidian drops it, the "+" and the selection's bar sit lower on mobile, under the
    floating navbar, and the edge scroll takes the bottom of the view for the bottom of what is
    visible, so dragging toward the navbar scrolls late.
  - **The selection's bar sits as the "+" does (call)**, which it replaces while selecting, with the
    same room kept below the last row ([selecting several
    rows](2026-11-07-select-several-design.md), "The bar").
  - On desktop the "+" sits `--size-4-8` higher, clear of the status bar over the window's bottom
    right **(owner, 2026-11-05)**, and the selection's bar follows it **(call)**. Obsidian documents
    no height for the status bar, and 1.15 leaves the documented `--status-bar-scroll-padding`
    unset, so that is the default theme's status bar, 31px, rounded up. A theme with a taller status
    bar covers their bottom edge again.

### Where `✔` goes

1. Set aside trailing whitespace: Tasks trims the line before it strips the block link.
2. Strip a trailing block ID (` ^id`).
3. Strip trailing Tasks fields and `#tags`, using Tasks' full set of signifiers:
   🔺⏫🔼🔽⏬🛫➕⏳⌛📅📆🗓✅❌🔁🏁🆔⛔.
   Like Tasks, accept an optional U+FE0F after each signifier.
4. Insert ` ✔ YYYY-MM-DD HH:mm` there, then put back what was stripped, except a `✅` field (Completion).

- **Obsidian's own block-ID writer** puts ` ^id` after an item's last block. For an item with
  notes, that's the last notes line, so the notes editor keeps a trailing `^id` on that line.
- **How Tasks reads a line:** it strips the block link first, skips trailing `#tags`, needs no
  space before an emoji, and gives up after about 21 passes.
- **Accept an optional U+FE0F after `✔` (U+2714).** Write `✔` without it.

### Hide-time edge cases

- **The delay is elapsed time.** Across a daylight-saving change, the hide time moves
  by an hour on the clock. Accepted.
- **`✔` carries no time zone.** After traveling, two devices may disagree by a few hours. Accepted.
- **A time the clock skipped can be read (call).** When summer time starts, `✔ 2026-03-29 02:30`
  names a time that never showed on a clock in Stockholm. It counts as the moment the clock showed
  then, 03:30, so the item hides the delay later, not at once as "a time that can't be read" would.

### Frontmatter

- **`getFrontMatterInfo` (since 1.5.7) gives the content start.** Pass it to the pure core.
- **Frontmatter only counts at byte 0.**
- **Test the marker with `=== true`.**
- **Never re-serialize the YAML.**

### Notes outside the vault

- **What the API says:** such a note is a `TExternalFile`, a `TFile` subclass (since 1.14.4) that
  "can be used with the vault API just like any other file". Nothing more is documented, so each
  point below is checked on desktop before it is relied on: opening in plan Task 2's spike,
  writing and opening from a second vault in Task 8, and rendering and renaming in Task 9.
- **The result:** every check passed in 1.14.4, including another app's edit showing in the view,
  so none of the fallbacks below was needed.
- **The installer:** opening a file from outside the vault "requires the latest installer" (1.14
  changelog). Check that first, so an old installer isn't mistaken for a failure of the plugin.
- **A fallback below is a proposal.** When a check fails, the builder records it with its
  proposed fallback, and the owner decides at the checkpoint of the task where it failed. Nothing
  falls back without the owner's decision.
- **The marker (call):** it is read from the note's text, as for every list ("Opening and
  switching views"). So it doesn't matter whether the metadata cache covers outside notes.
- **Opening (call):** the same switch on `file-open` and `active-leaf-change`, and `setViewState`
  with `file.path`. The check is that it opens the note in the list view and restores it after a
  restart. Proposed fallback: outside notes open as Markdown, like ordinary notes.
- **Rendering (call):** `MarkdownRenderer.render` with the note's `file.path`, as for any list.
  Obsidian resolves an outside note's picture embeds and links from the note's own folder (1.14
  changelog). The check is that the same happens in a card. Proposed fallback: outside notes open
  as Markdown.
- **Writing (call):** `vault.process` and `TextFileView.save`, as for any list. The check is that
  ticking writes the file and that an edit made in another app while the note is open shows in
  the view. If Obsidian doesn't notice such an edit, typing in the view can overwrite it. Proposed
  fallback for either: outside notes open as Markdown.
- **Renaming from the list title (call):** the same `fileManager.renameFile`, to the new name in
  the note's own folder. The check is that the file is renamed where it is and stays outside the
  vault. Proposed fallback: an outside note's title can't be edited, and it's renamed outside
  Obsidian.
  - Seen in 1.14.4: the file is renamed in its own folder, and then its tab closes. Obsidian's own
    Markdown view does the same when an outside note is renamed.
- **Telling an outside note apart (call):** the fallbacks would need it, and the picture refusal
  does.
  - `vault.getAbstractFileByPath(file.path)` can't do it. Its doc says it finds a file "inside the
    vault" (since 0.11.11), but spike 1 found that it returns the outside note too (observed in
    1.14.4).
  - The only documented way is `file instanceof TExternalFile`, `@since 1.14.4`, which
    `minAppVersion` covers. The `obsidianmd/no-unsupported-api` lint rule doesn't check
    `instanceof` (tested with `eslint-plugin-obsidianmd` 0.4.2 on 2026-10-20), so it wouldn't flag
    a class newer than `minAppVersion` there, where `instanceof` throws a `TypeError`.
  - The picture refusal tells them apart by `file.parent === null`, observed in 1.14.4 as the
    rename check does **(call)**.
- **Outside notes don't raise `minAppVersion`:** nothing here uses an API newer than it.

## Testing and owner checkpoints

- **Manual testing uses a test vault on desktop and mobile,** so far macOS, an iPhone (step one),
  an Android emulator (step two) and Windows. Linux, a real Android device and the iPad aren't
  checked yet.
- **Many manual checks run scripted:** through Obsidian's CLI on desktop, and through the mobile
  browser engine's web inspector (Safari's for the iPhone, Chrome's DevTools protocol for the
  Android emulator), with synthetic touch. The owner checks by hand what needs a finger or an
  eye, such as holds, scrolling, the keyboard and the flash.
- **Spikes come first, and each one stops for the owner:**
  1. The flash when a list opens.
  2. Hold-to-drag on mobile: it must not break scrolling or trigger Obsidian's long-press
     menu. The owner sets the pass bar.
- **Then 1a, then 1b.**
- **Before installing in a vault with real notes,** test once in the test vault with Tasks and
  Kanban installed. Kanban patches how notes open, so check that the two plugins don't fight.
- **Check a Sync conflict once:** edit the same list on both devices while offline, then compare
  the result with the table above.
- **The last two ran in the 1a checks** ([notes](../notes/2026-10-22-1a-checks.md)). Their results
  are under risk 5 below and under the Sync conflict table above.

## Risks to check during the build

Each has a result from 1a's spikes and checks, and 1b's for the `✔` glyph on an iPhone.

1. **The flash** when a list opens.
   - **Result:** about 10 ms, which the owner couldn't see on macOS or an iPhone.
2. **Back history:** whether `result.history = false` really keeps the extra entry out.
   - **Result:** it does, in 1.14.4, with one stop after the pane switches to Markdown by itself.
3. **The mobile gesture:** hold-to-drag, scrolling, and Obsidian's long-press menu all start the
   same way.
   - **Result:** a hold opens no menu and selects no text, and its tap is swallowed. Spike 2's
     drag kept scrolling working. Obsidian's haptic stays (see "Touch on mobile").
4. **Obsidian's parser vs. CommonMark** for the tested cases, in reading view: the title becoming
   a heading, lazy lines, and the odd markers.
   - **Result:** in all ten fixtures, reading view shows as many items as the plugin parses, on
     macOS and an iPhone, with notes inside their items. The title that becomes a heading renders as
     CommonMark has it.
5. **Kanban's patch** interfering with the plugin's switch to the list view.
   - **Result:** with Tasks and Kanban on, lists still open as lists from every route tried, and
     Back still works.
6. **The `✔` glyph** may show as an emoji on some systems. That's harmless, but check it reads
   well.
   - **Result:** on macOS it reads as a text check mark in reading view. On an iPhone it shows as
     Apple's gray check mark, which reads well (1b checks).
7. **Notes outside the vault:** whether opening, rendering, writing and renaming work for them.
   - **Result:** on macOS, all of them work, and so do links.

## Left to the builder

- **Display:** how existing dates and tags show in step one.
- **Editing:** keyboard navigation and row shortcuts in the list view are now governed by
  [keyboard navigation](2026-12-06-keyboard-navigation-design.md).
- **Parsing:** whether to keep commonmark.js if pre-masking `%%` and `$$` gets awkward.

## Verified facts

Checked 2026-10-20.

- **Obsidian API** (`obsidian.d.ts`, obsidian-api 1.14.4):
  - views: `ItemView`, `FileView.canAcceptExtension`, `TextFileView` ("by default, this view only
    saves when it's closing"; `requestSave` waits 2 seconds), `View.onPaneMenu`, `ViewStateResult`
    ("Set this to `true` … recorded in the navigation history")
  - keys: `View.scope` (1.5.7), "to register hotkeys for when the view is in focus", and
    `Scope.register`, where `Mod` "translates to `Meta` on macOS" and a handler may "return `false`
    to automatically preventDefault" (checked 2026-10-27)
  - menus and events: `Menu.showAtMouseEvent`; `Workspace.on('file-menu' | 'file-open')`, where
    `file-open` "could be in a new leaf, an existing leaf, or an embed"; `Plugin.addRibbonIcon`;
    `Workspace.openLinkText`; `MenuItem.setSection` (0.15.3), whose section IDs are read from the
    menu's `data-section` attributes; `Workspace.handleLinkContextMenu` (0.12.10), which adds "a
    context menu to internal file links"
  - rendering and metadata: `MarkdownRenderer.render`, `CachedMetadata.listItems`,
    `getFrontMatterInfo` (1.5.7), `parseYaml`, and `getFileCache` (returns null when not cached)
  - files:
    - `FileManager.renameFile`, which updates links "depending on the user's preferences"
    - `FileManager.getNewFileParent` (1.1.13) and `FileManager.getAvailablePathForAttachment`
      (1.5.7)
    - `FileManager.generateMarkdownLink` (0.12.0), which generates a link "based on the user's
      preferences" (checked 2026-10-22)
    - `Vault.createBinary`, `Vault.readBinary` (0.9.7), `Vault.process` (1.1.0) and
      `Vault.on('modify')`
    - `MetadataCache.getFirstLinkpathDest` (0.12.5)
    - `FileManager.promptForDeletion` (0.15.0), which resolves "true if the prompt was confirmed";
      confirmed, it also moves the file to the trash (observed in 1.14.5)
    - `TExternalFile` (1.14.4): "Represents a file that is outside the Vault. Can be used with the
      vault API just like any other file."
    - `Vault.getAbstractFileByPath` (0.11.11), which gets "a file or folder inside the vault",
      though it returns a note from outside the vault too (observed in 1.14.4)
  - settings: `getSettingDefinitions` and `PluginSettingTab.setControlValue` (1.13.0),
    `onExternalSettingsChange` (1.5.7), `Events` (0.9.7)
  - the minimum version: `minAppVersion` in `manifest.json`, set as "Minimum Obsidian version"
    says. `npm run lint`'s `obsidianmd/no-unsupported-api` rule flags a call to an API newer than
    it, but not an overridden method or an `instanceof` check (a copy at 1.12.0 flagged the
    `super.setControlValue` call and neither override, 2026-11-04). Nothing has been tried on an
    Obsidian older than 1.14.4.
  - extensions: `registerBasesView` (1.10.0), `registerEditorExtension` (0.12.8),
    `registerMarkdownCodeBlockProcessor`, `registerMarkdownPostProcessor`,
    `registerObsidianProtocolHandler`, `Plugin.registerCliHandler` (1.12.2)
  - look and feel: `setIcon` (Lucide icons); `addStatusBarItem` ("Not available on mobile");
    `Platform`
  - absent: an API for adding actions to the New tab screen, any notification API beyond
    `Notice`, and a payload type for the `hover-link` event, which only the docs of
    `registerHoverLinkSource` (1.1.0) and `HoverLinkSource` name. Step one uses neither the event
    nor that method.
- **Obsidian docs:**
  - custom views (docs.obsidian.md, Views)
  - mobile limits (Mobile development)
  - "avoid setting a default hotkey" (Plugin guidelines)
  - "Always prefer `Vault.process()`" (Vault)
  - the manifest `id` uses only lowercase letters and hyphens, can't end with `plugin`, can't
    contain `obsidian`, and should match the folder name during development (Manifest)
  - "supports CommonMark, GitHub Flavored Markdown, and LaTeX" (obsidian.md/help, Obsidian
    Flavored Markdown)
  - Bases works on whole notes and their properties (obsidian.md/help, Bases)
  - Sync merges Markdown with Google's diff-match-patch algorithm, and since 1.9.7 a per-device
    Conflict resolution setting can create a conflict file instead (obsidian.md/help,
    Troubleshoot Obsidian Sync)
  - since 1.14, the desktop app opens individual Markdown files from outside the vault, in the
    current window, and "opening Markdown files requires the latest installer"
    (obsidian.md/changelog, "Obsidian 1.14 Desktop (Public)"). "Obsidian 1.14 Mobile (Public)"
    doesn't name it, though it "includes all new features" up to desktop 1.14.4.
  - the app and installer versions show under Settings → General, with a notice when a newer
    installer is available (obsidian.md/help, Update Obsidian)
  - the app's iPhone widgets and Capture shortcuts (obsidian.md/changelog, "Obsidian 1.11 Mobile
    (Public)") and Quick Capture on iOS 26 ("Obsidian 1.14 Mobile (Public)")
  - the Obsidian CLI needs the 1.12 installer and the app running (obsidian.md/help, Obsidian
    CLI)
  - with Settings → Appearance → Native menus on, menus "will not be affected by your theme"
    (obsidian.md/help, Settings)
- **Seen in Obsidian 1.14.4, not documented** (pin each with a spike before relying on it):
  - `registerExtensions(['md'])` throwing
  - `canAcceptExtension` defaulting to `false`
  - when `file-open` and `active-leaf-change` fire
  - a `setViewState` made while a leaf is still loading its note being ignored
  - `Vault.getAbstractFileByPath` returning a note from outside the vault
  - `setViewState` history entries
  - `TextFileView` reloading and merging on outside changes
  - `MarkdownRenderer` needing a Component
  - `file.parent` being `null` for a note outside the vault
  - the `--view-bottom-spacing` CSS variable, set on an iPhone and unset on macOS
  - iOS (1.14.5) showing a drag's types only as `Files` until the drop
  - iOS 18.7 (1.14.5) delivering a drop from Photos with `types` `['Files']` and no files or items
  - Obsidian's own `dragover` listener making a drop a move unless the view sets `dropEffect`
  - the browser not counting the plugin's `setRangeText` insert as typing for its undo
- **Seen in Obsidian 1.15.1, not documented:** a list opened in a tab showing a Markdown note
  firing `active-leaf-change` and `file-open` before `setViewState` replaces the Markdown view
- **Not yet measured on a device:** the 800 ms of the iOS `contextmenu` hold; 1a confirmed the
  event itself. 1a also confirmed a folder long-press on an iPhone reaching `file-menu`, and, on
  macOS, how a note from outside the vault behaves (opening, rendering, writing, renaming, and
  edits from another app).
- **`eslint-plugin-obsidianmd`** 0.4.2, tested 2026-10-20: `no-unsupported-api` reads the
  project's own `obsidian.d.ts` and flags a member whose `@since` is newer than `minAppVersion`,
  unless a `requireApiVersion` check guards it. It doesn't check `instanceof`.
- **Tasks plugin** (`obsidian-tasks-group/obsidian-tasks`, release 8.6.0 on 2026-10-16):
  - query views tick and edit tasks, and since 8.4.0 a columns view drags tasks between columns
    to edit some fields, such as dates and priority (Tasks docs, "Views"). Results follow
    `sort by` instructions, with no way to reorder them in the view; `sort by path` then
    `sort by function task.lineNumber` gives file order ("Sorting").
  - date fields: 📅 due, ⏳ scheduled, 🛫 start, ✅ done
  - the date format is date-only and can't be configured
  - fields are read from the end of the line (`src/TaskSerializer/DefaultTaskSerializer.ts`)
  - `[x]` with no ✅ still counts as done
  - a Tasks global filter, if set, makes Tasks ignore items without it
- **Kanban plugin** (`mgmeyers/obsidian-kanban`, `src/main.ts`): it patches `WorkspaceLeaf.prototype`
  with `monkey-around` to open its notes in its own view.
- **CommonMark reference parser** (`commonmark` 0.31.2): it confirmed the notes cases and the
  title-becomes-heading case. The second goes away with the blank line between title and notes.

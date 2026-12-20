---
status: live
verified: 2026-12-02
governs: [src/core/parse.ts, src/core/display.ts, src/core/drop.ts, src/core/edit-items.ts, src/core/edit-texts.ts, src/core/reorder.ts, src/core/text-actions.ts, src/core/text-lines.ts, src/core/notes-visit.ts, src/core/editing.ts, src/core/line-following.ts, src/core/list-actions.ts, src/core/group-actions.ts, src/core/group-menu.ts, src/core/duplicate.ts, src/core/edit-headings.ts, src/view/select.ts, src/view/render-list.ts, src/view/list-block.ts, src/view/move.ts, src/view/drag-mouse.ts, src/view/drag-touch.ts, src/view/list-find.ts, src/view/text-editor.ts, src/view/notes-source.ts, src/view/notes-editor.ts, src/view/events.ts, src/view/redraw.ts, src/view/menus.ts, src/view/section-menus.ts, src/view/selection-menu.ts, src/view/heading-field.ts, src/view/delete.ts, styles.css]
---

# PrinceLists for Obsidian: text between items

A paragraph between a list's items shows today as gray raw text that can't be edited or moved in
the view ([step one](2026-10-20-prince-lists-design.md), "Content the plugin leaves alone"). Such a
paragraph is useful in two ways **(owner, 2026-12-02)**:

- **A heading's text:** a paragraph right under a heading that applies to every item in it, such
  as when or where to do them.
- **A separator:** a paragraph between items that splits one section into smaller groups, so a long
  section reads as several short lists.

This design makes such a paragraph a **text** that can be added, edited, deleted and dragged in the
view like an item, but light: it owns no items. It replaces
[#525](https://github.com/princelundgren/prince-lists-obsidian-plugin/issues/525), which asked for
editable text under a heading only.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the owner decided it on 2026-12-02; **(call)** means the designer did, and a
builder may revisit it. Step one's rules still hold: an edit replaces only the lines it concerns,
nothing is written in the background, and only documented Obsidian APIs are used.

```
## Groceries #shop
   Market on Saturday           ← a heading's text
 ☐ Milk
 ☐ Bread
   Frozen, pick up last         ← a separator
 ☐ Ice cream
```

## At a glance

- **A text is one paragraph** between items, under a heading or at the end of a section **(owner)**.
  Only paragraphs; every other block stays gray, as today.
- **It draws formatted,** as Obsidian renders a paragraph. A press and drag anywhere on it moves it;
  a click turns it into an editor, as a click on an item opens its card **(owner)**.
- **It moves alone and owns nothing (owner).** Items around it don't move with it, and it doesn't
  change which section, tags or collapse its neighbors belong to.
- **An item lands on the side of a text it's dropped on** **(owner)**.
- **Menus say "text" (owner):** New text below, New text, Delete text. "Note" already names a
  card's Notes, and Obsidian's New note makes a file.
- **Under a filter a text acts like an item:** shown if it matches, hidden if not **(owner)**.

## What a text is

- **Exactly a top-level `paragraph` in CommonMark's parse of the file** (`src/core/parse.ts`), which
  is untouched content today. An item's own notes, indented under it, are not a text, nor is a line
  with no empty line above it that CommonMark adds to the item above, nor a paragraph indented 4
  spaces, which is code. CommonMark has no tables, so it reads a table as a paragraph; one with a
  table's delimiter row with a pipe, such as `| - |` or `--- | ---`, on any line after its first
  holds a table and stays untouched, since a table may start right under a line of text.
- **One paragraph (owner).** Two paragraphs with an empty line between are two texts, each moved on
  its own. The reason: Markdown can't tell a heading's text from a separator, so if a run of
  paragraphs were one text, deleting the items between a heading's text and a separator would fuse
  them into one for good.
- **Only paragraphs (owner).** Comments (`%%`), math (`$$`), HTML, fenced and indented code, tables,
  quotes and callouts, plain bullets and link reference definitions stay gray untouched content as
  today, and can't be edited or moved in the view. A comment or math that opens and closes on one
  line, such as `%% note %%`, is one too, though CommonMark reads it as a paragraph. Comments and link definitions render as nothing,
  so there would be no row to grab, and moving an open fence or comment could swallow the items
  below it.
- **Obsidian's own syntax in a paragraph (call):** a paragraph that is only a block ID (`^id`)
  stays untouched, since it names the block above it and moving it would break links to that block.
  A paragraph that is only an embed (`![[…]]`) is a text, drawn as Obsidian draws the embed.
  Footnote definitions (`[^1]: …`) are link reference definitions to CommonMark, so they stay
  untouched as above.
- **Where one can be:** anywhere in a section after its heading, among its items or after the last
  one. In the part before the first heading, a paragraph above the first item is the list note
  (step one, "The list note"), never a text.
- **A paragraph that opens with link reference definitions** stays untouched (call): its
  definitions resolve links elsewhere in the file, and step one's setext rule already treats it
  specially.

## How it looks

- **Formatted (call),** through Obsidian's `MarkdownRenderer.render`, with a `Component` the row
  keeps for cleanup as an item's row does. Links, tags and formatting show as in a note. The color
  is the normal text color, not the gray of untouched content, so a text reads as part of the list.
- **No checkbox, star or date.** The text starts where an item's title starts, so a column of items
  and texts lines up.
- **A redraw keeps a drawn text that reads the same (call),** as it keeps an item's row, by what it
  shows and not its line, so an edit above it doesn't render it, or its embeds, again. Two texts that
  read alike are interchangeable.
- **Collapse hides it,** with the rest of its section, as today.
- **The Schedule and a compact nested list** (inside another list's notes) leave texts out (call),
  as they leave out untouched content today: neither has an editor. Top-level embedded lists draw,
  edit, drag and right-click texts as the list view does
  ([embedded list cards](2026-12-06-embedded-list-cards-design.md), "Popovers, menus and Open in
  list").

## Editing

- **A click on a text** opens an editor in its place: the
  [notes editor](2026-10-29-notes-in-one-editor-design.md), holding the paragraph's lines, with its
  format bar and checks. The caret goes to the end (call): placing it where the click landed needs
  the click-to-caret lookup the notes design dropped.
- **One editor at a time (call).** Opening a text closes an open card and any other text's editor,
  as opening a card closes another card. Clicking elsewhere in the view or Escape closes it, as they
  close a card. Focus leaving the view keeps it open, as moving to another window keeps the list
  note's visit: Add link's search box takes focus and gives it back to put the link in.
- **A link in a text** opens on click, as a link in an item's title does, and doesn't start editing.
- **Saving** replaces only the paragraph's lines, through the same checks as the list note.
- **No unclosed block (call).** The list note may leave a fence, `%%`, `$$` or HTML block open,
  hiding the items below, with a warning (step one, "The list note"). A text may not: it sits among
  items, so a save that leaves a block open is refused as any unsafe edit is, with the same notice.
- **Typing that changes what it is (call):** an empty line in the middle makes two texts when it
  saves; a line typed as `- [ ] …` or `# …` becomes an item or a heading. The editor warns first, as
  the list note does (step one, "The list note"): while the lines as saved read as anything but one
  text, content the plugin leaves alone such as a lone `^id` included.
- **A text left empty** when its editor closes is deleted, with the empty lines around it, as
  deleting a text is (Dragging, "Empty lines"). While the editor is open, emptying it keeps those
  empty lines, so what is typed next stays a text. Closing the view or showing another file closes
  the editor without deleting anything, since nothing is written then.
- **An outside change while the editor is open** is handled as for the list note: the editor keeps
  the lines it holds, as its last save left them (step one, "The list note"), and closes if they're
  gone (call). A save that turns the paragraph into two texts, an item or a heading leaves the
  editor open on those lines; the rows redraw when it closes (call). Its lines follow edits elsewhere
  by their range, as the list note's visit does, not by their text, since two texts can read alike
  (call).
- **Undo:** inside the open editor, Cmd+Z is the editor's; outside it, the list's Undo takes back a
  visit to the text as one step, as for the list note (notes design, "Undo").

## Adding and deleting

- **New text below** sits next to **New item below** wherever that appears: an item's right-click
  menu, a text's, and on mobile the selection's More menu (call). It goes after the item and its
  notes, or after the text.
- **New text** in a heading's menu, next to New item, puts the text directly under the heading,
  above any text and items already there (call). Under a collapsed heading it opens the section
  first, as New item does (call).
- **New text in the list's menu (owner, 2026-12-02),** the right-click on its background, follows
  New item and goes at the end of the section the click is in: after its last row, an item or a
  text, or under its heading when it has none, and opens a collapsed section first, as New item
  does. Before the first heading, while there are no items, it doesn't show: a paragraph there is
  the list note.
- **A text's right-click menu has an item's entries that fit a text (owner, 2026-12-10):** New item
  below, New text below and New heading below, then Cut, Copy, Paste below and Duplicate
  ([move actions and clipboard](2026-12-10-move-and-clipboard-design.md)), then Edit in Markdown,
  then Delete text. Each new row goes after the text. Duplicate copies the text right below itself,
  dropping its block id as an item's copy does, and shows an Undo message ("Text duplicated.").
  Select and the item's tick, star and date entries don't apply to a text.
- **A new text writes nothing until something is typed (call).** The editor opens on an empty row
  the view draws, showing a gray "Text"; closing it empty leaves the file as it was. Spaces and
  empty lines alone are nothing, and are dropped as typed. Its first save writes the paragraph with
  the empty lines it needs (below).
- **Delete text** in a text's right-click menu deletes it and shows an Undo message, as deleting an
  item does ("Text deleted.").

## Dragging

- **A text drags like an item:** a press and move with the mouse, a hold and move on touch, with the
  same drop line, from anywhere on it: a link or picture in it doesn't drag as itself, as one in a
  title does. A press that doesn't move is a click. A hold on a text lifts it without selecting
  it, and, as on a row, selects no word and opens no menu, since either would cancel the drag. A text
  dropped directly under a collapsed heading opens that section, as an item does (call).
- **Where a text can drop:** anywhere an item can, in any section. The drop line doesn't offer the
  gap above the first item of the part before the first heading, since a paragraph there joins the
  list note. Moving or deleting every item above a text there makes it the list note, as Markdown
  reads it (call): the view shows it in the list note's place.
- **An item lands on the side of a text it's dropped on (owner).** Dragging D just under B in A, B,
  *text*, C, D gives A, B, D, *text*, C. The drop reads a text as a row (`src/core/drop.ts`,
  `dropAbove`), and a move between texts goes as Approaches' first option says
  (`src/core/edit-items.ts`, `moveItemWithLineMap`). Above a text means above the empty lines
  over it, so the item closes up with the items above (call).
- **Empty lines an item leaves (call):** its empty lines stay where they were, as in its own section
  today, so a text keeps the ones around it, also when the items above it leave and it then sits
  under the heading. Only an empty line it would leave at the end of the file goes. An item between
  two empty lines takes the one below it along, so neither place ends up with two in a row: it goes
  on the side of the new place that has none.
- **Several selected items** drag the same way; texts can't be selected (call), as untouched content
  can't today. Everything that walks or counts items skips texts, as it skips untouched content
  today: Shift+arrow and Shift+click ranges, counts, and whether a section has items.
- **Dragging a heading** still moves its whole section, texts included, as today.
- **The drop line's gaps:** one gap between a text and the row next to it, as between two items. An
  item can drop between two texts, among the texts of a section with no items, and directly under a
  heading above its text, which then becomes a separator (call).
- **An item that crosses a text stays in its section,** so its tags, collapse and archive don't
  change; only its place does.
- **Empty lines (call):** a text has one empty line above and below it, except at the end of the
  file, where the file's last line keeps its ending (step one, "Never rewrite a list file"). A text
  needs the one above it, or Markdown makes it part of the item above; the one below keeps it
  readable in Markdown. A drop or a new text writes them. Moving or deleting a text takes it out
  with the empty lines around it, and keeps one only beside another text, which has its own, or
  where the rows on either side need it to read as they did, so items that were tight close up
  again (right to left below):

  ```
  - [ ] Milk               - [ ] Milk
  - [ ] Bread              - [ ] Bread
  - [ ] Ice cream   ──►
                           Frozen, pick up last

                           - [ ] Ice cream
  ```

  Every edit still goes through step one's rule that it leaves every block parsing as it did; an
  edit no empty line can make safe is refused, as today.

## Filters

A text acts like an item under a filter **(owner)**: shown if it matches, hidden if not. The open
text's editor stays shown while it's open, as the open card's item does.

- **Find:** it matches the paragraph's Markdown, as Find matches an item's (call). The words it
  finds are colored in the drawn text, as in a title
  ([find highlight](2026-11-27-find-highlight-design.md)): a match only in what doesn't show, such
  as a link's target, shows the text with nothing colored.
- **Show starred only:** hides every text, since a text has no star.
- **Tags:** a text matches a lit tag written in it, or one it inherits from its heading or the list,
  as an item does ([inherited tags](2026-11-15-inherited-tags-design.md)). A tag written only in a
  text shows in the list's tag strip, so it can be lit. **No tag** matches a text that carries no
  tag from anywhere, its own or inherited, as it does an item. A tag in a text never passes to
  items: a heading's tags are the ones on its line (inherited tags, "Its own tags"), so a heading's
  text tags nothing.

The accepted cost **(owner)**: under Find or Show starred only, separators and a heading's text
mostly hide, while you look at a subset.

## Approaches

1. **A text splits its section into groups for moving (chosen, owner).** Sections stay as they are
   for tags, collapse and dragging a heading. For moving an item, the texts in a section split it
   into groups: within a group, items trade slots with today's code; to another group, the item
   moves as it moves to another section today, with that code's empty-line handling, except that
   the item's empty line never moves to the end of its own section (call). Moving a text
   is new: lift the paragraph out and put it at the drop line. A list with no texts moves exactly as
   today, and the new risk sits only where texts are.
2. **Every move by line position.** One model: items, texts and gaps are runs of lines that go
   exactly where dropped. Simpler to reason about, but it rewrites every item move, selection drags
   included, and the edge cases their tests pin down (gaps, the last line, files without a final
   newline).
3. **An always-open editor per text, dragged by a grip.** Like the list note: click anywhere to
   type. Rejected **(owner)** for drawing formatted and editing on click: pressing and dragging on
   live text selects it instead of moving it, and a list with many texts would run an editor for
   each.

No product does this on a plain Markdown file. Things' headings inside a project are the closest:
light separators in a list. But "when you move a heading, any to-dos under it will be moved as
well" ([Things support](https://culturedcode.com/things/support/articles/2803577/)), and a text here
moves alone **(owner)**.

## Changes to other designs

- **Step one, "Content the plugin leaves alone":** a paragraph between items is no longer left
  alone; the rest of that section holds for every other block. Its "never silently reordered" still
  holds: only a drag or a menu moves a text.
- **Notes in one editor:** a third kind of notes beside a card's and the list note's.
- **Step one's menus, step two's list menu, and selecting several's More menu:** New text below
  follows New item below, and the heading menu's and the list menu's New text follows New item.
- **Step one, dragging:** the drop line includes texts, and an item lands on its side of one.
- **The filter, find highlight and inherited tags designs:** texts count as above.

## Left to the builder

- The code's name for a text is `text` (`TEXT_CLASS`, `text-editor.ts`): `text-menu.ts` already names
  the right-click menu on selected text.
- Hands-on checks on desktop and a phone: a drag that starts on a link, a hold that should drag
  rather than select a word, and a long list with many texts.

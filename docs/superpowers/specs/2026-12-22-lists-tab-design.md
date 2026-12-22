---
status: live
verified: 2026-12-22
governs: [src/constants.ts, src/core/paste.ts, src/main.ts, src/obsidian/all-lists.ts, src/obsidian/move-to-list.ts, src/obsidian/open-lists.ts, src/obsidian/settings.ts, src/view/cross-pane-drag.ts, src/view/drag-host.ts, src/view/drag-mouse.ts, src/view/list-path.ts, src/view/lists-view.ts, src/view/name-drop.ts, styles.css]
---

# PrinceLists for Obsidian: a Lists tab to drop items on

Dragging an item between list panes reaches only a list that is open in a visible pane
of the same window. This design adds a **Lists** tab in the sidebar that names every list in the
vault, so an item can be dropped on any of them (#811).

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the maintainer decided it on 2026-12-22; **(call)** means the designer did, and a
builder may revisit it. Step one's rules still hold.

## Approaches

- **A tab of the plugin's own (owner, chosen).** Uses only documented APIs, and every list is in
  reach. It is a second place that names the lists, beside the file explorer.
- **Dropping on the file explorer.** `obsidian.d.ts` has no way to tell which file is under the
  pointer, so it would mean reading Obsidian's own DOM, which step one's anti-goals rule out.
- **A panel of names that shows only during a drag.** Smaller, but awkward with many lists, and of
  no use the rest of the time.
- **A Bases view type (call, not taken).** Someone would first have to make and place a base before
  they could drop anything.

## The tab

- **An `ItemView` in the left sidebar (call),** opened with `getLeftLeaf(false)`. Its view type is
  `princelists-lists` and its name "Lists". It is static (`navigation` false), as the sidebar
  Schedule is, so a list opens in the main area.
- **It opens when asked (call):** from the command "Open lists" (`open-lists`) and from an "Add to
  sidebar" button in the settings, named "Lists in sidebar". Both show a tab that is
  already open instead of adding another. Turning the plugin on doesn't add it.
- **It names every note with the list marker,** in the order and with the folder names for
  duplicates that Move to list… uses. A vault without lists says "No lists yet."
- **Clicking a name opens that list,** with Cmd or Ctrl in a new tab. The active list is marked.
- **It follows the vault** through the metadata cache's `changed` event and the vault's `rename` and
  `delete`, and the active list through the workspace's `active-leaf-change` and `file-open`. The
  cache's first `resolved` fills a tab restored at startup before the notes were indexed. It draws
  again only when what it shows changes, and keeps keyboard focus on its name. It never writes when
  it opens or updates.

## Dropping

- **An item, or the selected items, dropped on a name move to the end of that list (owner):** after
  the last item of its last section. Headings and texts stay in their own list, as when dragging
  across panes.
- **The move is Move to list…'s own** ([move and clipboard](2026-12-10-move-and-clipboard-design.md)):
  destination first, rollback, and one Undo message for both files. The list's end is found in the
  text being written.
- **The name under the pointer is highlighted,** and the dragged row hangs below the pointer there, so
  the name stays in sight. The list the item comes from is not a target. The tab scrolls at its edges.
  Releasing on no name, or Escape, moves nothing.
- **A sorted list takes a drop (call),** unlike a sorted pane, since the drop aims at no row.
- **Same window only,** as dragging across panes. An embedded list's items can't be dragged
  onto the tab.

## Devices

- **Desktop, and a mouse or trackpad on a tablet:** all of the above.
- **Touch, phones included:** the tab opens lists, with rows at least 44 px tall. A touch drag
  doesn't leave its list, so moving there stays with Move to list….
- **Keyboard and screen readers:** the names are buttons in a list, the active one with
  `aria-current`. Move to list… is the keyboard's way to move an item.

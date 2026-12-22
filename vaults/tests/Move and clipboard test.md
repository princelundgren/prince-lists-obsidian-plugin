---
princelists: true
tags: [test, clipboard]
---
Test single-item **Move to…**, cross-list **Move to list…**, **Move section to list…**, **Duplicate section**, and **Cut / Copy / Paste** (`Cmd+X`, `Cmd+C`, `Cmd+V`, context menus, card menu, and selection bar). Also test desktop cross-list drag, onto an open list and onto a list in the Files panel, and two-file Undo.

- [ ] Top-of-list item (before any heading, tests "Top of the list" target)

## Inbox
- [ ] Single item with notes to move or cut ⭐ ⏳ 2026-10-29 #move

	Short note and checklist to verify notes move and copy verbatim.

	- [x] Pack charger
	- [ ] Check adapters
- [ ] Item with IDs to copy and paste (verify `^id`, `🆔`, and internal `⛔ clip1` strip on paste while external `⛔ clip0` stays) 🆔 clip1 ^clip-block

	- [ ] Subtask with internal and external dependencies 🆔 clip2 ⛔ clip1,clip0 ^clip-child
- [x] Recently ticked item (Paste keeps ticked state; Duplicate unticks) ✔ 2026-10-28 09:00

Editable text block — test Cut, Copy, and Paste below on a text row.

## Later
- [ ] First Later section item
- [ ] Test Duplicate section, Copy section, Cut section, and Move section to list… from this heading

## Later
- [ ] Second Later section item (checks duplicate heading disambiguation in Move to…)

## Paste sandbox

Copy plain lines, bullets, or a whole section and paste here via `Cmd+V`, heading menu **Paste**, list pane **Paste**, or **Paste below**.

- [ ] Sample paste target item (try Paste below here)

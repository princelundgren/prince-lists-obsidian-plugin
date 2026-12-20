---
princelists: true
tags: [test, table-editor]
---
Test the inline GFM table editor in the list note and item cards: cell editing, Tab/Shift+Tab, Enter (desktop move down / phone add row), Shift+Enter (`<br>`), Backspace on an empty row, `+` row/column buttons, handle menus and drag-and-drop, alignment, A–Z / Z–A sorting, format bar Table button, and **Edit table in Markdown**.

| Area | Check |
| --- | --- |
| List note | Edit a cell, add a row with `+`, and drag a row handle |
| Escape hatch | Run **Edit table in Markdown** from the command palette |

## Basic editing, alignment, and sorting
- [ ] Aligned table with inline Markdown, links, line breaks, and escaped pipes

	| Item | Status | Count | Notes |
	| :--- | :---: | ---: | --- |
	| Zucchini | **Ready** | 12 | Line one<br>Line two |
	| Apples | *Pending* | 3 | See [[Start here (Tests)\|index]] |
	| Cherries | `a\|b` | 25 |  |
	| Bananas | Done | 4 | Escaped pipe: x\|y |

- [ ] Insert a 2x2 table from the format bar

	Click here, press the **Table** button in the format bar, and verify focus lands in cell (0, 0). Test Enter on the last empty row and Backspace at position 0 of an empty row.

## Edge cases and horizontal scroll
- [ ] Wide table (tests horizontal scroll inside the card)

	| Column 1 | Column 2 | Column 3 | Column 4 | Column 5 | Column 6 |
	| --- | --- | --- | --- | --- | --- |
	| North warehouse | Pallet A-14 | Ready for dispatch | Verified weight | Standard crate | Zone 3 |
	| South warehouse | Pallet B-09 | Awaiting inspection | Needs recount | Cold storage | Zone 7 |

- [ ] Header-only, pipe-optional, and short-row tables

	| Only header A | Only header B |
	| --- | --- |

	Alpha | Beta
	--- | ---
	One
	Two | Second | Extra untouched cell

- [ ] Indented table inside a bullet list

	- Nested list item carrying a table:

	  | Key | Value |
	  | --- | --- |
	  | Indent | Two spaces |
	  | Status | Kept on edit |

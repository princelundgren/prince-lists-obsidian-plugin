---
princelists: true
tags: [test, share]
---
Test **Share** from the list pane menu, list background menu, heading menu (**Share section**), closed item menu, open card menu, selection bar **More** menu, top-level embedded `princelists` blocks, and the Schedule (title-row share button and pane menu, **Group by list** vs. **Sort by date**, and selected day). Verify frontmatter, done timestamps (`✔`, `✅`, `❌`), Tasks IDs (`🆔`, `⛔`), and block IDs (`^id`) are stripped while titles, stars, dates, reminders, repeats, priorities, tags, headings, texts, and notes stay.

## Shopping #groceries

Pick up before dinner.

- [ ] Buy fresh basil and olive oil ⭐ ⏫ ⏰ 2026-10-28 17:30 ⏳ 2026-10-28 #market

	First paragraph of item notes (indented by two spaces when shared).

	Second paragraph to verify blank lines inside notes stay intact.

	- [x] Check pantry first
	- [ ] Pick cold-pressed bottle
- [ ] Refill coffee beans 🔚 2026-11-30 🔁 every 2 weeks ⏳ 2026-10-29 🛫 2026-10-28 📅 2026-11-01 🆔 share1 ^coffee-id
- [x] Grind beans for morning pot ✔ 2026-10-28 08:15 ✅ 2026-10-28 ⛔ share1
- [x] Pick up sparkling water ✔ 2026-10-28 08:20 ❌ 2026-10-28

## Collapsed section test
- [ ] Collapse this heading, then share the list or section (collapsed items still share) #share
- [ ] Filter by `#market` or Starred to confirm empty sections are omitted

## Archived items (hidden until Show archived items is on)
- [x] Archived receipt check (omitted from Share unless Show archived items is on) ✔ 2026-10-20 11:00

---
princelists: true
tags: [test, sort]
---
Test the filter row **Sort** pill and pane/background **Sort…** menu: **Default order**, **By date**, **Starred first**, **Alphabetical (A–Z)**, and **Unticked before ticked**. Verify the file stays unchanged, drag and `Alt+Arrow` are blocked while sorted, and closing the filter row restores file order.

## Mixed dates, times, stars, and states
- [ ] Zebra — undated and unstarred
- [x] Delta — recently ticked today ✔ 2026-10-28 08:15
- [ ] Mango — upcoming next week ⭐ ⏳ 2026-11-04
- [ ] Charlie — today afternoon (16:00) ⏰ 2026-10-28 16:00 ⏳ 2026-10-28
- [ ] Bravo — today all-day (no reminder) ⏳ 2026-10-28
- [ ] Alpha — today morning (08:30) ⭐ ⏰ 2026-10-28 08:30 ⏳ 2026-10-28
- [ ] Echo — overdue by 3 days ⏳ 2026-10-25
- [ ] Apricot — today date-only reminder (uses default reminder time) ⏰ 2026-10-28 ⏳ 2026-10-28
- [x] Archived item (turn on Show archived items to see it sort in this run) ⭐ ✔ 2026-10-18 10:00

## Contiguous runs (text and untouched blocks stay in place)
- [ ] Run 1: Zulu
- [ ] Run 1: Alpha ⭐

Text separator — items above and below sort in separate runs.

- [ ] Run 2: Yankee ⏳ 2026-11-02
- [ ] Run 2: Baker ⏳ 2026-10-29

> [!note] Untouched block
> Stays visible and in place while a sort is active.

- [ ] Run 3: Oscar
- [ ] Run 3: Charlie ⭐

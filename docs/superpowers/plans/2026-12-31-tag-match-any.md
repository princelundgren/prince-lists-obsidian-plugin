# Match any lit tag Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A button in the tag strip switches between items carrying all lit tags and items carrying any of them.

**Architecture:** The choice is one more field of `LitTags`, so `meetsLitTags` decides it for lists and the Schedule, and everything that clears the lit tags with `NO_LIT_TAGS` also returns it to "all". The strip draws one more button and hands its press through `stripClick`.

**Tech Stack:** TypeScript, Obsidian API, vitest with jsdom.

**Spec:** [the design](../specs/2026-12-31-tag-match-any-design.md)

## Global Constraints

- The button reads exactly "Match all" or "Match any", the current choice. Its text is its accessible name, so no `aria-pressed` and no tooltip.
- It shows only with two or more lit tags. No tag doesn't count.
- "All" is the default and the choice is never saved.
- Only Obsidian CSS variables. No `:has()`. Sentence case. No new dependency.
- One pull request, about 300 changed lines at most.

## Review Focus

- A collapsed strip that moves lit tags up, then expands: the tags go back before "Match all", not after it.
- Putting out the last lit tag by pressing it, not with "Clear tags": the next two tags start on "all".
- Turning one of two tags off and lighting another: still "any".
- "Any" with No tag lit: untagged items show along with items carrying a lit tag.
- "Any" with a parent tag lit: `shop` still finds `shop/frozen`.

---

### Task 1: The Match all / Match any button

**Files:**
- Modify: `src/core/tags.ts`, `src/view/tag-strip.ts`, `src/view/filter.ts` (`FILTER_TOGGLE_SELECTOR`), `styles.css`
- Modify (docs): `docs/superpowers/specs/2026-12-31-tag-match-any-design.md`, `docs/superpowers/specs/2026-11-07-tag-filter-design.md`, `README.md`, `AGENTS.md`, `vaults/tests/Tags and inherited tags test.md`
- Test: `tests/core/tags.test.ts`, `tests/view/tag-strip.test.ts`

**Interfaces:**
- Produces: `LitTags.any: boolean` (required; `NO_LIT_TAGS.any` is `false`), and `MATCH_TOGGLE_CLASS = 'princelists-strip-match'` exported from `src/view/tag-strip.ts`.

- [ ] **Step 1: Write the failing core tests**

Add `any: false` to the `LitTags` literals in both test files, then in `tests/core/tags.test.ts`:

```ts
describe('meetsLitTags with any', () => {
	test('meets an item carrying at least one lit tag', () => {
		const either = { tags: ['frozen', 'bulk'], untagged: false, any: true };
		expect(meetsLitTags(['bulk'], either)).toBe(true);
		expect(meetsLitTags(['pantry'], either)).toBe(false);
		expect(meetsLitTags([], either)).toBe(false);
	});

	test('with No tag lit, also meets an item with no tag', () => {
		const lit = { tags: ['frozen', 'bulk'], untagged: true, any: true };
		expect(meetsLitTags([], lit)).toBe(true);
		expect(meetsLitTags(['frozen'], lit)).toBe(true);
		expect(meetsLitTags(['pantry'], lit)).toBe(false);
	});

	test('finds a nested tag under a lit parent', () => {
		expect(meetsLitTags(['shop/frozen'], { tags: ['shop', 'bulk'], untagged: false, any: true })).toBe(true);
	});

	test('meets every item once no tag is lit', () => {
		expect(meetsLitTags(['pantry'], { tags: [], untagged: false, any: true })).toBe(true);
	});
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run tests/core/tags.test.ts`
Expected: FAIL, "meets an item carrying at least one lit tag" gets `false`.

- [ ] **Step 3: Add `any` to `LitTags` and use it in `meetsLitTags`** in `src/core/tags.ts`

"Any" is `carriesTags(tags, [litTag])` for some lit tag. Keep the case of no lit tag meeting every item. Update the doc comments of `LitTags.tags` and `meetsLitTags`.

- [ ] **Step 4: Run all tests and the build**

Add `any: false` to every other `LitTags` literal or type the build names, in tests too.

Run: `npm test && npm run build`
Expected: PASS

- [ ] **Step 5: Set the design to building, and commit**

In the new design's header set `status: building` and add `governs: [src/core/tags.ts, src/view/tag-strip.ts, src/view/filter.ts, styles.css]`.

```bash
git add src/core/tags.ts tests docs/superpowers/specs/2026-12-31-tag-match-any-design.md
git commit -m "Let lit tags match any of them"
```

- [ ] **Step 6: Write the failing strip tests** in `tests/view/tag-strip.test.ts`

Import `MATCH_TOGGLE_CLASS`. The press tests use the view stub of the existing "+N more" `stripClick` test, pressing buttons it looks up again after each render.

```ts
const two: LitTags = { tags: ['a', 'b'], untagged: false, any: false };

test('offers the match button only with two lit tags', () => {
	expect(makeStrip(['a', 'b'], { tags: ['a'], untagged: true, any: false }).querySelector(`.${MATCH_TOGGLE_CLASS}`)).toBeNull();
	const match = makeStrip(['a', 'b'], two).querySelector(`.${MATCH_TOGGLE_CLASS}`);
	expect(match?.textContent).toBe('Match all');
	expect(match?.nextElementSibling?.classList.contains(CLEAR_TAGS_CLASS)).toBe(true);
});
```

And, by name:

- `a press on the match button switches between all and any`: from `two`, focus the button and press it: `view.litTags.any === true`, the text is "Match any" and the new button has focus; a second press gives `false` and "Match all", focus kept.
- `keeps any while one tag is turned off and another lit`: from `{ ...two, any: true }` with tags `a`, `b`, `c`, press `#b` then `#c`; `any` is `true`.
- `returns to all once the last tag is pressed out`: from `{ tags: ['a'], untagged: false, any: true }`, press `#a`; `view.litTags` equals `NO_LIT_TAGS`.
- `puts promoted tags back before the match button`: tags `a` to `h`, `g` and `h` lit, 3 per row; `clampTagStrip(strip, false)` then `clampTagStrip(strip, true)`; the tag labels read `#a` to `#h` and the last three buttons are "Show less", "Match all" and Clear tags.
- `counts the match button toward the two rows`: tags `a` to `h`, `a` and `b` lit, 3 per row, collapsed; the visible buttons sit on two rows and the order ends "+N more", "Match all", Clear tags.

- [ ] **Step 7: Run them and see them fail**

Run: `npx vitest run tests/view/tag-strip.test.ts`
Expected: FAIL, no export `MATCH_TOGGLE_CLASS`.

- [ ] **Step 8: Implement the button** in `src/view/tag-strip.ts`

- `buildTagStrip` draws it before "Clear tags" when `lit.tags.length >= 2`.
- `StripPress` gains `{ kind: 'match' }`, which flips `any`; `focusStrip` returns focus to the button.
- `litAfter` returns `NO_LIT_TAGS` when its result has nothing lit.
- `restoreOrder` and `insertToggle` use the match button, else "Clear tags", as the node to insert before.
- Add the class to `FILTER_TOGGLE_SELECTOR` in `src/view/filter.ts`, so a press keeps focus.
- Keep the file under about 300 lines: if it goes over, move the two-row clamp to `src/view/tag-strip-clamp.ts`, and add that file to the design's `governs`.

- [ ] **Step 9: Style it** in `styles.css`

Add `button.princelists-strip-match` beside `button.princelists-strip-toggle` in all three of its selectors: no shadow, the pill rule and the hover rule.

- [ ] **Step 10: Update the docs**

- New design: `status: live`, `verified:` the day's date.
- Tag filter design, "Tags combine" and "Tapping a second tag": all is the default; link the new design for "any". Bump its `verified`.
- README, the "Filter by tag" feature bullet, on its one line: two or more tags can match all or any of them.
- `AGENTS.md`, "Read before working": link the new design and this plan.
- Test list: an item to light `#alpha` and `#beta`, then press "Match all" and see items with either.

- [ ] **Step 11: Run everything**

Run: `npm test && npm run lint && npm run build && node scripts/check-docs.mjs`
Expected: all pass, with no lint warning.

- [ ] **Step 12: Commit**

```bash
git add src styles.css tests docs README.md AGENTS.md vaults/tests
git commit -m "Add a Match all or any button to the tag strip"
```

- [ ] **Step 13: Check by hand** in a test vault, never one with real notes

On desktop, tablet and phone, as many as can be reached: the button's look, its touch target, keyboard focus after a press, the phone keyboard staying up, and the Schedule. The pull request names what was checked and what is left.

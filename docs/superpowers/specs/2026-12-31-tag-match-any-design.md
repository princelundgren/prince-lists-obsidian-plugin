---
status: live
verified: 2026-12-31
governs: [src/core/tags.ts, src/view/tag-strip.ts, src/view/tag-strip-clamp.ts, src/view/filter.ts, styles.css]
---

# PrinceLists for Obsidian: showing items with any lit tag

A shopping list tagged by store is read by trip: at a mall, what you want is every item for any of
the stores there. The [tag strip](2026-11-07-tag-filter-design.md) shows only items that carry
every lit tag, so lighting two stores usually shows nothing. This adds a switch between the two.

**(owner)** marks what the owner decided on 2026-12-31; **(call)** what the designer did.

## Design

- **A switch in the strip (owner),** between "any" and "all". Any is the default, so lighting a second
  tag adds its items.
- **It shows once two or more tags are lit (owner).** No tag doesn't count, since it already adds
  its items to the others **(call)**.
- **No tag goes with "Any tag" only (owner):** pressing "All tags" puts No tag out, and lighting No
  tag picks "Any tag", so "All tags" shows only items carrying every lit tag.
- **A two-part switch, "Any tag" and "All tags" (owner),** both visible, the current one filled gray.
  A press picks that one. A single button naming only the current choice was unclear **(owner)**.
- **It stands with "Clear tags" at the strip's right end, apart from the tags (owner),** and the two
  wrap as one. The accent color marks only lit filters: mixed in among the tags, a lit choice in
  that color read as one more tag **(call)**.
- **Words, not "AND" and "OR" (owner):** "and" reads as both stores' items, which is the other one.
- **The halves share one outline (call),** so they don't read as tags, and wrap as one.
- **With "Any tag",** an item shows if it carries at least one lit tag, or no tag while No tag is
  lit. Inherited and nested tags count as they do today, and typed text and "Show starred only"
  still narrow the result.
- **It isn't saved (call),** as lit tags aren't: a view opens on "any", and "Clear tags", or
  anything else that puts out every tag, returns to it. Turning a tag off keeps the choice.
- **Lists and the Schedule (call),** wherever the strip is.
- **Devices (call):** the same on desktop, tablet and phone. Its halves are buttons in a group named
  "Items with", so the keyboard and screen readers reach them as they do the strip's others, a press keeps focus where it was, so a
  phone's keyboard stays up, and its touch target is spaced as the tags' are.

## Not in this design

- **Hiding a tag (call):** it was the first idea, and doesn't give a mall trip its list without
  hiding every other store by hand.
- **Saved sets of tags,** such as one per mall **(call)**.

## Approaches

- **An any/all switch (picked, owner):** both readings, for one more control.
- **Always "any":** no new control, but two tags could no longer narrow a list.
- **No code, a `#mall` tag on the items:** works today, but every new item needs the extra tag.

## Left to the builder

The class names and how the choice is held beside the lit tags in `src/core/tags.ts`.

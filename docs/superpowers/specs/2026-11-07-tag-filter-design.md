---
status: live
verified: 2026-12-31
governs: [src/**, styles.css]
tracking: ["#325", "#340", "#383"]
---

# PrinceLists for Obsidian: filtering by tag

Some lists group their items two ways at once. A grocery list has headings by kind of food
(Protein, Vegetables, Carbs), while the shop is walked by area: pantry, frozen, fridge. Sub-headings
can't hold both: Pantry and Frozen would repeat under every heading. Tags hold the second grouping
in the file (`- [ ] Fries #frozen`), but today a row hides a tag written at the end of an item, and
nothing filters by one (#325). This design shows an item's tags and filters a list, or the
Schedule, by them. It isn't only for groceries: a to-do or packing list narrows the same way
**(owner)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the owner decided it on 2026-11-07, and **(owner, #340)** what the owner asked
for in #340 or decided while it was built, and **(owner, #383)** the same for #383; **(call)**
means the designer did, and a builder may revisit it. Step one's rules still hold: an edit replaces
only the lines it concerns, nothing is written in the background, and only documented Obsidian APIs
are used.

## At a glance

- **A strip of the list's tags** sits between the list note and the rows. Tapping a tag shows only
  the items that carry it **(owner)**.
- **Tags combine:** with two tags lit, only items carrying both show **(owner)**, unless "Any tag"
  is chosen ([match any](2026-12-31-tag-match-any-design.md)).
- **No tag,** first in the strip, shows the items without a tag, alone or added to lit tags
  **(owner, #383)**.
- **A setting** shows the strip always, the default, or only while the filter field is open
  **(owner)**.
- **Rows show their tags as labels,** and the open card adds and removes them **(owner)**.
- **The Schedule has the strip too (owner).**
- **Not in this design (call):** a tag strip in a list inside another note; tags in an item's
  notes. Tags on a list or a heading, which its items inherit, are
  [their own design](2026-11-15-inherited-tags-design.md).

## An item's tags

- **An item's tags are the tags on its own line (call):** in its title, as in `- [ ] #frozen
  Fries`, and in the hidden part after it, as in `- [ ] Fries #frozen`, which the parser reads as
  the line's tail, with Tasks' fields (`src/core/item-line.ts`). Tags in its notes don't count.
  An item also counts the tags of its list and its heading as its own in every filter, though its
  row and card show only its own ([inherited tags](2026-11-15-inherited-tags-design.md)).
- **A tag is what Obsidian reads as one (owner, 2026-12-08):** any run of characters after `#`
  stopping at whitespace, ASCII punctuation other than `_`, `-` and `/`, or the Unicode General
  and Supplemental Punctuation blocks (`U+2000`–`U+206F`, `U+2E00`–`U+2E7F`), with at least one
  character that isn't an ASCII digit (so `#1984` isn't a tag, while `#col·lecció`,
  `#スター・ウォーズ` and `#١٢٣` are, and a zero-width joiner `U+200D` inside `#🏳️‍🌈` ends the tag at
  `#🏳️`, as Obsidian's Tags pane shows).
- **Core has one tag rule (call),** shared by the item reader and the `Tag` parser
  (`src/core/obsidian-markdown.ts`), which reads a title's tags and is also what Clear formatting
  uses (the notes editor itself reads no tags), so a row, the strip and Clear formatting agree on
  what a tag is. That parser accepted `#1984` and stopped at an emoji; it now follows Obsidian's
  format, and Clear formatting follows.
- **The tail keeps Tasks' rule for what it holds,** which accepts `#1984` (`item-line.ts`). A
  tail `#1984` stays hidden on the row, as today, and isn't a tag here.
- **A tail field such as `#frozen;` stays a Tasks field (call),** hidden, and isn't a tag here,
  though Obsidian reads `#frozen` in it: the tail's fields are Tasks' and are read whole.
- **Obsidian's metadata cache isn't used for this (call),** although it indexes tags
  (`CachedMetadata.tags`, `getAllTags`): core has no Obsidian imports, the cache catches up only
  after the view's own writes, and it also counts tags in the notes, headings and frontmatter, which
  are not all an item's.
- **Case doesn't matter (call),** as in Obsidian, where `#Frozen` and `#frozen` are one tag
  (Obsidian Help, "Tags"). The strip shows the casing that comes first in the file, or, in the
  Schedule, first in its order.
- **A nested tag counts under its parent (call),** as Obsidian's search does: `#shop` finds
  `#shop/frozen` too (Obsidian Help, "Nested tags"). The strip lists each tag as written.

## The tag strip

- **Where it sits (owner):** between the list note and the rows. With the filter field open, the
  strip is below the field **(call)**, so it is always directly above the rows.
- **What's in it:** each tag the list's items and texts carry, once **(owner)**, their heading's included but
  not the list's own ([inherited tags](2026-11-15-inherited-tags-design.md)), sorted alphabetically,
  ignoring case **(call)**. Archived items' tags are in it only while "Show archived items" is on
  **(call)**, since their items show only then. A list with no tags shows no strip **(owner)**.
- **It wraps onto at most two rows by default** when the tags don't fit across the pane **(owner,
  2026-12-08)**, and a tag wider than the pane wraps inside its pill **(call)**. When more tags
  remain, a `+N more` button at the end of the second row (before the clear button while anything is
  lit) expands the strip to every tag with a `Show less` button; lit tags that would fall past two
  rows move up after No tag while collapsed so active filters stay visible **(owner, 2026-12-08)**.
  Whether a strip is expanded is view-only state and resets when the view closes or switches file.
- **Each tag is a toggle button,** with `aria-pressed` as the field's toggles have, the size of a
  tag Obsidian draws in a note, as every tag pill in the view is **(owner, 2026-12-02)**. It meets
  WCAG 2.2's "Target Size (Minimum)" through its spacing: lines of tags are 8 pixels apart, so each
  tag's 24-pixel circle stays off the next line's **(call)**. It has a tag's
  shape and size from Obsidian's tag CSS variables, but is an outline, muted text in a hairline of
  the theme's border color with no fill, and a lit tag takes the accent color **(owner,
  2026-12-02)**. Obsidian's tag colors made a list with many tags purple all over; a gray fill in
  normal text drew the eye on a desktop and vanished on a pure black phone theme.
- **A press keeps focus where it was (call),** as a press on the field's toggles does, so a phone's
  keyboard stays up while the field is open.
- **The strip keeps every tag while filtering (owner),** not only those of the items still shown,
  so what is lit can always be seen and turned off. A lit tag whose last item lost it stays in the
  strip, lit, until it's turned off **(call)**, so the filter never changes under you.
- **A clear button at the strip's right end (owner)** turns off every lit tag, and No tag. It shows only
  while one of them is lit, and clears only tags: typed text and "Show starred only" keep their own
  ways out **(owner)**. It is an icon button with the tooltip "Clear tags" **(call)**. It adds no
  height to its row, so the rows below stay where they are when it fits on the strip's last row
  **(owner, 2026-12-31)**.

## Filtering

A text between items is filtered as an item is, here and under No tag
([text between items](2026-12-02-text-in-lists-design.md), "Filters").

- **Tapping a tag lights it,** and only items carrying it show. Tapping a lit tag turns it off
  **(owner)**.
- **Tapping a second tag adds it (owner):** only items carrying every lit tag show, the default of
  [match any](2026-12-31-tag-match-any-design.md). In the shop
  that means turning #frozen off before turning #pantry on, which the owner accepted, since
  narrowing (#pantry with #bulk) is the common case outside groceries.
- **It filters as typed text does** (step two, "Cmd+F"): the same rules decide which headings,
  Schedule groups and content the plugin leaves alone show, and what shows when nothing matches.
  This design doesn't restate them, so it follows any change to them.
- **With text or "Show starred only" too,** an item shows only if it matches all of them
  **(owner)**, as starred and text combine today.
- **Everything else works while filtering,** as with typed text: ticking, cards, dragging and
  adding. A new item isn't given the lit tags; like one that doesn't match typed text, it shows
  while its card is open and hides once it closes **(call)**.
- **Lit tags aren't remembered (owner):** a list opens with none lit, as with typed text and "Show
  starred only".
- **Escape and the filter icon end typed text and "Show starred only",** as today. With the strip
  set to "Always" they leave lit tags lit **(call)**, since the strip isn't part of the field, so
  they no longer always show every row. With "While filtering", closing the field turns lit tags
  off too **(owner)**, as it turns off "Show starred only".
- **The matching is core's:** the view passes the lit tags to core, as it passes the text matcher
  **(call)**.

## No tag (owner, #383)

The untagged items of a long list are hard to find by scrolling. No tag shows them, to tag them
together ([tagging a selection](2026-11-12-select-tags-design.md)), or to see what is left once
every tagged part of a list is done, such as what is left to buy.

- **A toggle button first in the strip,** before the tags, labeled "No tag", without a `#`. It
  has a strip tag's shape and size with a dashed border in place of its solid one, so it doesn't read
  as a tag named `#notag` **(call)**; lit, it takes the accent color as a lit tag does.
- **It is in every strip,** a list's and the Schedule's, so a list with no tags, which has no
  strip, has no No tag. It stays when every item has a tag; lit, it then finds nothing.
- **An item has no tag** when neither its own line nor its list or heading carries one, by the
  rule in "An item's tags": a tag in its notes doesn't count.
- **Alone, it shows only the items with no tag.** With tags lit, it adds them to the items matching the lit
  tags: `#frozen` and No tag show the `#frozen` items and the untagged ones, and hide the
  `#pantry` ones.
- **Typed text and "Show starred only" still narrow** what it shows, as they narrow lit tags.
- **Otherwise it is a lit tag (call):** the clear button turns it off, it isn't remembered, and
  Escape, the filter icon and the setting treat it as they treat lit tags. Once the strip has no
  tag left, such as when the last tagged item loses its tag, No tag goes out with the strip, so
  nothing unseen filters the rows.
- **Tagging rows it shows hides them,** since they no longer match, so they leave the selection,
  and once none is left selecting ends, as it does when any selected row hides **(owner, #383)**.
  Undo brings them back.
- **The matching is core's,** with the lit tags **(call)**.

## The setting

- **"Tag strip" (owner),** on PrinceLists' settings page (step two, "Settings"): a dropdown with
  "Always" and "While filtering". The default is "Always" **(owner)**, which shows the strip on
  every list with tags. Step two's settings keep the plugin as it was before the page existed; this
  default is an exception the owner chose, as the floating "+"'s is.
- **"While filtering"** shows the strip only while the filter field is open, under the field. The
  list then looks as it does today until the filter icon, Cmd+F or "Filter list" opens it.
- **A change shows at once** in open lists and the Schedule, and a stored value that isn't one of
  the two reads as "Always" **(call)**.
- **A change that hides the strip turns lit tags off (call),** such as "While filtering" with the
  field closed, so no hidden tag filters the rows.

## Rows

- **A row shows its tags as labels (owner),** like its star and day: tapping one does what tapping
  the row does, which opens its card. Only the strip filters **(owner)**.
- **A row's tags are outlines (owner, 2026-12-02),** muted text in a hairline of the theme's border
  color, as the strip's are, so a list with many tags reads calmly and they still show on a pure
  black background. A tag typed in a row's title, in a list or the Schedule, or in a heading is
  outlined too **(owner, 2026-12-02)**: the view sets Obsidian's documented `--tag-*` variables
  there, so the renderer draws it that way. The border takes the place of the tag's padding, so a
  pill keeps a tag's size. Under the default `None` **Tag color**, the open card's chips, the mobile
  tag sheet's chips and the tag popovers keep Obsidian's tag colors with a hairline outline in
  `--background-modifier-border` **(owner, 2026-12-03)**, so added tags stand out clearly when an
  item is open while the list stays calm. Appearance's **Tag color** setting defaults to `None` and
  lets the user switch tags to Obsidian's own tag style or any of Obsidian's eight theme colors
  **(owner, 2026-12-03)**; every settings dropdown marks its default option with `(default)`. Tags
  inside rendered notes (card notes, list notes and texts) keep Obsidian's tag colors with a
  hairline outline in `--background-modifier-border` **(owner, 2026-12-03)**, so their edge stays
  clear across themes and accent colors.
- **The row's chips are the tags in its tail,** read with the rule above **(call)**. A tag in the
  title already shows inside the title, which Obsidian's renderer draws, so it gets no second chip.
  Tags rendered inside a heading or a row's title are plain labels, not clickable links **(owner,
  2026-12-03)**: they show no hover state or pointer cursor, and clicks pass through to the row or
  heading.
- **The tags follow the title's last word at every width (owner, 2026-11-17),** a space after it,
  and wrap onto the next line as words do. With the tags beside the title's box, a title that
  wrapped took the row's width, which left its tags in a column at the right, apart from the title.
  This replaces the tags following the title's box (owner, 2026-11-07).
  - **The title and its tags are one run of text (call):** the title, which Obsidian's renderer
    draws, is laid out inline with the paragraph it draws, and the chips follow it in the same box,
    so the renderer's output stays as it drew it. Each chip keeps its pill whole on one line,
    unless the tag alone is wider than the row, when it breaks within its text **(call)**.
  - **Lines of chips that wrap keep 4 pixels between them (owner, 2026-11-17),** so they don't
    touch. The space is under every chip, so a tagged row is a few pixels taller than a row without
    tags, and its checkbox and title stay where they are when its card opens (step one, "Layout").
  - **In a wider pane,** the star and the day follow the title and its tags on their first line,
    so they end that line once the title and tags wrap.
  - **In a view 480 pixels wide or narrower,** the star and the day go to the row's right edge, as
    in a row without tags (`styles.css`, the 480-pixel container query).
  - **In a list inside another note, an open title field takes the place of the title and its
    tags (owner, 2026-11-18),** which share one box, and hides the tags as every title field does
    (step one, "Editing"), rather than showing them on a line under the field; the star and the day
    stay at the line's end.
- **The reading order is title, tags, star, day at every width (call),** so a screen reader reads
  a row the same way on a phone and a desktop.
- **A done item's chips on its row take its title's gray text (call).**
- **Rows in the Schedule and in a list inside another note show their tags too (call),** as they
  show the star (in a narrow Schedule pane of 480 px or less, tags move with metadata and the list
  name onto a secondary line below the title; see
  [step two's design](2026-10-27-prince-lists-step-2-design.md)).

## The card

- **A tag button first in the card's buttons, under the notes (owner, 2026-11-17),** so they read
  tag, star, repeat, day, ⋯ (step two, "When"). This replaces a tag button left of the star in the
  card's head (owner). Its icon is a tag from Obsidian's built-in Lucide set **(owner,
  2026-11-17)**, and its tooltip is "Add tag".
- **The item's tags sit in the row under the notes, just before its buttons (owner, 2026-11-17),**
  each with an × that takes it off, so the title has its line to itself and the chips sit by the
  button that adds them. This replaces the tags following the title, as on a closed row **(owner,
  #340)**, with the title field as wide as its text. These are the tags in its tail; a tag in the
  title stays in the title field, where it's edited as text **(call)**. Today the card hides the
  tail while you edit (step one, "Editing"), so a tag typed there can't be seen again in the view;
  showing them fixes that.
- **The tag button opens a field after the item's tags, in place of the button (owner,
  2026-12-02),** as the tag button in the Things to-do app does: a text field with the tag icon at
  its start. The field covers nothing. This replaces the small popover over the buttons from #340.
  - **Where it opens (owner, 2026-12-02):** after the item's tags, just before the star while they
    fit beside the buttons, with the tag button hidden.
  - **The tags and the field move together; the buttons never do (owner, 2026-12-02).** The star,
    repeat, When and ⋯ keep the row's last line, at its end. Where the tags and the field don't fit
    beside them, the two go on lines of their own above the buttons, from the line's start, the
    field after the tags. This replaces the buttons moving to the line under the field. Where they
    fit, they stay packed against the buttons at the row's end **(owner, 2026-12-02)**.
  - **Its width:** set, not the row's free room, at 8.5em **(owner, 2026-12-02)**: room for a short
    tag after the icon, and no wider than the card.
  - **The field (owner, 2026-12-02):** the tag icon at its start, inside its border, then the
    placeholder "Tags". The rest is **(call)**: it is the buttons' height, so its line keeps its
    height; the tag button hides while the field shows, so it carries no `aria-expanded`; a press on
    the icon or the field's padding keeps focus in the text, as the selection's popover keeps it.
  - **No animation (owner, 2026-12-02):** the field shows at once, and goes at once with the tag
    button back. Focus moves to the text in the press itself, since on iOS a field brings up the
    keyboard only then. Focusing scrolls it into view as any field's focus does.
  - **Its suggestions are Obsidian's `AbstractInputSuggest` (owner, 2026-12-02)** (`@since`
    1.4.10, older than `minAppVersion`), at the width and with the highlight Obsidian gives them.
    A list as wide as the field would be the plugin's own, with its own keys, scrolling and roles,
    since the plugin doesn't style Obsidian's elements. Each suggestion, `New tag: #<tag>`
    included, shows the tag icon before its text, in an element of the plugin's own inside the one
    Obsidian renders it into **(call)**. It suggests this list's tags **(call)**, the same set the
    strip shows with no tag lit, less the item's own and those it inherits, and `New tag: #<tag>`
    for anything else. Other lists' tags aren't offered: the metadata cache would hold them, but
    with their notes' tags, which this design doesn't count. A leading `#` is optional, and text
    that isn't a tag (a space, only ASCII digits) isn't offered **(call)**. Obsidian adds its
    suggestions to the page's body at z-index 60, above the card (checked in 1.15).
  - **It closes on a pick, on Escape, or on a press outside it (owner, #340).** A press in the list
    outside it only closes it: the card stays open, and the press does nothing else **(owner,
    2026-11-18)**. That holds for the card's own chips and buttons too, so a press on a chip's × or
    on the star while the field is open only closes the field **(call)**. A press outside is focus
    leaving the field for another part of the window; switching to another app leaves it open, as it
    leaves the list's title field **(call)**. When the card closes, the field goes with it.
  - **While Obsidian's suggestions show, the first Escape closes only them (owner, #340),** as in
    Obsidian's own fields: their keys are Obsidian's while they show, and an Escape it takes never
    reaches the plugin (checked in 1.15). The next Escape closes the field.
  - **After a pick, Escape or a press in the list outside the field, focus goes back to the tag
    button (call),** so another tag is one more press. A second Escape closes the card. When focus
    left for another part of the window, it stays there.
  - **A screen reader (call):** the field's label is "Add tag", not only its placeholder, given as
    the plugin's other fields' labels are, so it shows no tooltip. Obsidian's suggestions carry no
    roles (checked in 1.15), and the plugin doesn't add any to Obsidian's elements, so a screen
    reader isn't told what's suggested; Enter adds the highlighted one, the first unless the arrows
    move it.
- **On a phone or tablet the tag button opens a sheet, not the field (owner, 2026-12-02),** an
  Obsidian `Modal`, as the repeat form is on mobile (below) and the selection's Set date is on
  phones. Mobile is `Platform.isMobile`, a tablet included, as for the repeat modal. Obsidian draws
  a modal full screen on a phone, and on a tablet as it draws its other modals there. This replaces
  the field there only; desktop keeps it. In the maintainer's check on an iPhone, the keyboard took
  the bottom half, the field sat half-width above the buttons, and Obsidian's suggestions had no
  room.
  - **What it shows (owner, 2026-12-02):** the item's tags, each with its ×, then a Tags field, the
    shared tag field's icon and placeholder, then the list's other tags as a list to tap, filtered
    as you type, with `New tag: #<tag>` for anything typed that isn't there. The tags are the
    field's set: this list's, less the item's own and those it inherits. It shows no Obsidian
    suggestion dropdown.
  - **It stays open after a pick (owner, 2026-12-02),** so several tags go on in a row. It closes as
    Obsidian's modals close: its ×, Back, and a swipe down on a phone. Each add or remove is its own
    write and its own Undo, and the sheet draws again from the line after each.
  - **No field takes focus as it opens (call),** as the repeat modal's: the keyboard would cover
    the list of tags at once. A tap in the field raises it.
  - **Enter in the field adds the first match, or the typed tag as new, and clears the field
    (call).** An empty field, or text that isn't a tag, adds nothing.
  - **Closing it sends focus to the tag button when focus is nowhere (call),** so the card keeps it.
  - **Every tag, ×, and the field is at least 44 px high (call),** as other touch targets are.
  - **An outside change that takes the item closes it with the notice (call),** as for the repeat
    modal.
  - **The card stays open behind it (call).** When the sheet closes with focus nowhere, focus goes
    back to the card's tag button.
  - **A screen reader (call):** the sheet's title is "Tags"; its field is labeled "Add tag", as the
    desktop field is; each × is "Remove tag", as on the card's tags; and each tag to tap is a
    button named by its text.
- **The card's repeat popover is the plugin's own element in its buttons row (call),** with its end
  edge at the end of their row, and no wider than the card **(owner, 2026-11-17)**. It uses the card's
  border, radius and shadow variables, at `--layer-popover` (30 in Obsidian 1.15). Of what Obsidian
  documents, a `Menu` can't hold a field, a `Modal` can't sit at a button, `HoverPopover` is a hover
  preview, shown after a wait, and `PopoverSuggest` is the base of a suggestion list. On mobile the
  repeat form is a `Modal` instead (repeating items' design, "On mobile, Obsidian's `Modal` instead"),
  so the rules below are desktop's.
  - **Opening it never scrolls the list (owner, 2026-12-01).** It floats over the pane, as
    Obsidian's menus float over the window: above the buttons where it fits, else below them, kept
    inside the pane and clear of the status bar and the floating "+". Where neither side has room
    it covers part of the card **(owner, 2026-12-01)**, at the pane's edge on the roomier side
    **(call)**. Where it's taller than the pane, it's cut to the pane's height and scrolls inside,
    so none of it is out of reach, where a long desktop menu cuts off its last entries **(call)**.
    Opening it from a row's Repeat… first scrolls the buttons into view **(owner, 2026-11-17)**;
    that scroll brings its anchor into view, and the popover adds none. Focus goes into it without
    scrolling, since until it's placed it still hangs in the card.
  - **It floats over the list's pane, not the whole window (owner, 2026-12-01),** because Obsidian
    gives each pane, `.workspace-leaf`, `contain: strict` (checked in 1.15.1). That clips everything
    inside it to the pane and makes the pane the containing block of a fixed element, so nothing in
    the view can draw past its pane. Only an element moved out of the view could, which would lose
    the view's delegated listeners and its checks of what's in the card, or the browser's top layer,
    which would draw over Obsidian's menus, such as a right-click menu opened while it shows. The
    pane takes in the view's header, so the popover can cover it. The popover is `position: fixed`,
    so the list's scroller, which isn't in its containing block chain, doesn't clip it, and
    `card-float.ts` places it from the buttons' `getBoundingClientRect()`, taking its containing
    block's origin from where it is.
  - **While it's open it follows its buttons (call).** As the list scrolls, by wheel or trackpad, or
    redraws, it moves with them and keeps the side it opened on, as it did inside the card, so a
    nudge of the wheel doesn't lose a half-filled repeat form. Where they leave the pane it stops at
    the pane's edge, within the same bounds it opened in, and comes back with them **(call)**. When
    the pane resizes, or the popover does, as the repeat form does when a choice shows more fields,
    it's placed afresh by the rule it opened by, so it may move to the other side where only that
    side has room now **(call)**: a form that grew over its own buttons would hide them. A
    `ResizeObserver` watches it, ended when it closes or the view unloads. The selection's popover
    follows its anchor too, but chooses its side again on each scroll.
- **The selection's, a heading's, a row's and the list's tag popovers stay popovers (owner,
  2026-12-02):** Tag… in the selection bar's More menu, a heading's or a row's Tag…, and the list's
  Tag list… and its title's tag button open the field in a popover, where it adds a tag to every
  selected item or heading or takes one off them all ([tagging a
  selection](2026-11-12-select-tags-design.md)), or to the heading, the item or the list ([tag from
  menus](2026-11-16-tag-from-menus-design.md)). None of them opens
  from a card's buttons. It's the plugin's own element at `--layer-popover`, under Obsidian's
  suggestions; the HTML `popover` attribute would draw it in the browser's top layer, above them.
  Its field has the card's tag icon and "Tags" placeholder **(owner, 2026-12-02)**, and its
  suggestions the card's icons **(call)**, so every tag field looks alike.
- **Typing a tag at the end of the title keeps working (owner):** the file reads it as the tail, as
  it does today, and it then shows in the card with the others.
- **Adding or removing a tag changes only the item's line (call),** like setting a When:
  - A new tag goes in the tail, before a block ID (` ^id`) and trailing whitespace, as a new When
    does (step two, "When (owner)" under "What's written in the file"), and Tasks still reads
    every field. Where among the tail's fields it goes is the builder's.
  - Adding a tag the item already has, in any case, writes nothing.
  - Removing a tag takes the tag and the space before it only when that space is the tail's: on a
    line with no title, such as `- [ ] #errand` or `- [ ]  ⭐ #errand`, the space after `]` stays,
    so the line is still an item, as step two's star rule keeps it (step two, "Star (owner)").
  - Cmd+Z undoes it, as it does the plugin's other edits (step one, the "Undo" rule under "Saving,
    outside changes, sync conflicts, undo"), from the tag button once the field closes. In the
    field, Cmd+Z and Cmd+Shift+Z step through the list's history while it's empty and
    undo the typing once it has text, as in other fields **(call)**.

## The Schedule

- **The Schedule has the same strip (owner),** under its description, or under its filter field
  while that's open, with the same setting. Unlike a list's strip, it keeps the lists' own tags.
- **Its tags are those of the items the Schedule gathers (call),** from every list, not every tag
  in those lists: a tag on no dated item would find nothing there. They include the tags its
  items inherit from their list and heading.
- **Lit tags combine and clear as in a list.**

## What the build changes in the other designs

Each in the pull request that makes it untrue:

- **Step one, "Not in step one":** tags and tag filters are no longer only wanted later.
- **Step one, "Layout (owner)":** a row shows its tags as well as its checkbox, title, star and
  When.
- **Step one, "Editing":** the card shows the tail's tags, though the title field still hides them.
- **Step one, "Editing" (#340):** the card's tags follow the title instead of sitting under it.
- **Step two, "When and the Schedule view":** a Schedule row shows its tags too.
- **Step two, "Cmd+F":** the filter icon and Escape show every row only once no tag is lit, or with
  "While filtering".
- **Step two, "Settings":** "Tag strip" joins the defaults that are an exception.
- **AGENTS.md, "Read before working":** this design, once approved.

## Risks to check during the build

1. **A tag edit, byte for byte:** adding and removing a tag on lines with a star, a `✔` mark, Tasks
   fields, a When, a block ID, no title with the tag first, no title with a star, CRLF endings and
   no final newline leaves every other byte, and Tasks still reads the same fields. Core tests,
   written first.
2. **Which tags count:** a tag in the title, in the tail, in the notes (not counted), nested, in
   another case, with an emoji, and a lookalike (`#1984`, a `#` inside a link or inline code), the
   same in Clear formatting (which keeps a tag whole) and the item reader. Core
   tests.
3. **A tag in a title, tapped:** what Obsidian's renderer draws for it and what a tap does there, on
   desktop and on a phone. If it opens nothing useful, the owner decides what it does.
4. **A long strip on a phone or narrow sidebar:** a list or the Schedule with many tags caps at two
   rows with `+N more` / `Show less` so rows stay visible on the first screen **(owner,
   2026-12-08)**.
5. **Tap targets:** on a phone, the clear button is at least 24 by 24 CSS pixels, and strip tags
   and the × of the card's and the tag popovers' chips meet WCAG 2.2's spacing exception.
6. **A pick by click or tap:** if a press on one of Obsidian's suggestions takes focus from the
   field before the pick lands, closing on focus loss would drop the pick. Checked on macOS and on
   Android before that rule is kept; if it fails, the owner decides how the field closes.
7. **The repeat popover near the list's end:** opened on the last row, it floats inside the pane.
   Checked on macOS.
8. **The title field's width and height:** an empty, a short and a wrapping title, typing that
   wraps or unwraps it, a done item, and a narrow pane, with the field's height still fitting its
   text.
9. **The tag field in its button's place:** with no chips, with chips that fit beside the buttons
   and with chips that don't, in a narrow pane, the field opens after the chips, in place of the
   tag button. Where they don't fit beside the buttons, the chips and the field move together to the line
   above, from its start, and the star, repeat, day and ⋯ keep the last line; Obsidian's
   suggestions open against the field. Checked on macOS.
10. **The tag sheet on a phone and a tablet:** it opens with the keyboard down, full screen on a
    phone, a tap in the field raises the keyboard without hiding the tags to tap, a tapped tag goes
    on and leaves the sheet open, and its × closes it, as does a swipe down on a phone.

## Order (call)

1. Core: the one tag rule, an item's tags, matching lit tags, and adding and removing a tag, with
   tests.
2. Rows show their tags.
3. The strip, filtering and the clear button in a list, with the setting.
4. The card's tag button, chips and type-ahead.
5. The Schedule's strip.
6. The card's tag popover (#340), replaced by 8.
7. The card's tags after the title (#340).
8. The card's tag field in its button's place.
9. The card's tag sheet on a phone or tablet.

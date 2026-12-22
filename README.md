<h1 align="center">PrinceLists</h1>

<p align="center"><b>Clean, touch-friendly todo lists for Obsidian — with drag-and-drop, rich notes, a Schedule calendar and calendar sync.</b></p>

![Obsidian with the Groceries list open, the items' tags above the list, two items ticked and fresh basil's notes open with a link and a checklist, beside the Schedule, which shows a month calendar above overdue and today's dated items from several lists](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/overview.webp)

Turn any Obsidian note into a fast, visual todo list — for daily tasks, groceries, project checklists or recipe and packing boards — with zero lock-in.

- **Dedicated task-app feel inside Obsidian:** drag-and-drop cards, sections, gallery view and smooth touch controls on desktop, tablet and phone.
- **Real device alerts even while Obsidian is closed:** optional Google Calendar, Apple iCloud, Fastmail, Nextcloud or CalDAV sync puts dated items in your calendar app.
- **Surgical plain-Markdown edits:** only the lines you change are touched — frontmatter, formatting and untouched lines stay byte-for-byte as you wrote them.
- **Works alongside the Tasks plugin:** uses Tasks' `⏳` scheduled dates and leaves other Tasks fields intact with no migration needed.

## Quick start

1. **Install** PrinceLists from Settings → Community plugins → Browse, and enable it. It's [listed in Obsidian's community directory](https://community.obsidian.md/plugins/princelists).
2. **Make a list** from the ribbon, a folder or a note you already have.
3. **Add items** with the **+**. Click one to add notes, a star or a date.

| Click the list icon in the ribbon | Right-click a folder in the sidebar | Right-click a note to turn it into a list |
| --- | --- | --- |
| <img src="https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/new-list-ribbon.webp" alt="The pointer on the list icon in Obsidian's ribbon, with its tooltip Create new list" width="220"> | <img src="https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/new-list-folder.webp" alt="A folder's right-click menu in the file explorer, with New list highlighted" width="220"> | <img src="https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/turn-into-list.webp" alt="A note's right-click menu in the file explorer, with Turn into list highlighted" width="220"> |

Already have a note with checkboxes? Right-click it and choose **Turn into list**. Items already ticked hide at once, and **Show archived items** shows them.

<details>
<summary>Install by hand instead</summary>

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/princelundgren/prince-lists-obsidian-plugin/releases/latest).
2. Put them in `<vault>/.obsidian/plugins/princelists/`, where `<vault>` is your vault's folder.
3. In Settings → Community plugins, turn on community plugins if Restricted mode is on, and enable PrinceLists under Installed plugins.

</details>

## A quick tour

### Lists

Tick, drag and add items right where they go.

![In a todo list in Obsidian, two items are ticked and one is dragged up, then the floating + is dragged into the list, and the item it adds there gets a title, a day, a star and notes with a short list](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/list-desktop.gif)

### Sections and text

Hold or right-click **+** to add headings and text anywhere in a list, then drag them into place.

![In a todo list, holding the floating + opens the add menu to create a Weekend heading, which is dragged up below Work, then New text is dragged under Weekend for a short note, and + is dragged twice to add two items under it](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/sections-and-text.gif)

### Gallery view

Switch any list to a picture gallery, with each tile showing the first photo or video from its notes.

![The Weeknight dinners list in gallery view beside the file explorer, showing recipe photo tiles under This week and Ideas headings with dates, stars, tags and a placeholder card](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/gallery.webp)

### Find and sort

Filter a list by text, with the words it finds colored, bring back ticked items, or sort the view without changing the file.

![In a todo list, an item is ticked and grays out, then the filter icon in the pane's header opens a field, its toggle brings back three items ticked days ago with blue checkboxes, and typing book leaves the three items that mention it, with the word colored in each, until the filter icon closes the field again](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/filter.gif)

### Tags

Tag items, then click a tag to see only those.

![In a grocery list, lemons is opened and gets the curry tag from the tag button, picked from the suggestions, then #curry in the strip of tags above the list leaves the five items for the curry, under their headings](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/tags.gif)

### Select several

Hold an item, add others, and act on them all at once.

![In a todo list, a row is held until it is selected and two more are Cmd-clicked to join it, then dragging one takes all three under the Admin heading, and Add star in the More menu of the bar at the bottom stars them](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/select-several.gif)

### Notes

Every item has rich Markdown notes — with checklists, inline-editable tables, resizable pictures and a format toolbar.

<img src="https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/notes.webp" alt="An open item whose notes hold bold text, a link, a checklist, a table and a picture, with the format bar under the notes" width="520">

### Schedule

Dated items from all your lists — in the sidebar or as a note you can bookmark.

![The Schedule in the right sidebar shows a month calendar above dated items from several lists and scrolls through them, grouped by list, under Overdue, Today and Upcoming](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/schedule.gif)

### Calendar sync

Connect Google Calendar, Apple iCloud, Fastmail, Nextcloud or a custom CalDAV account so your calendar app alerts you on every device — even while Obsidian is closed.

![Obsidian's settings open on PrinceLists' Calendar sync section, showing the default reminder time, the calendar service selector and the guided setup fields for connecting an account](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/calendar-sync.webp)

### On your phone

Made for touch, with the same lists.

<img src="https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/tick-and-drag.gif" alt="On a phone, in a grocery list with sections, an item is ticked, then the floating add button adds an item with a short note, which is held and dragged into the Bakery section" width="300">

### Lists inside notes

Embed a list in any note — tick, reorder and edit full item cards right in place.

````markdown
```princelists
[[Hardware store]]
```
````

![In an ordinary note, a princelists block naming Hardware store is typed between two paragraphs, with the link picked from Obsidian's suggestions, and once the cursor leaves the block the list shows in its place, with its checkboxes, a star and a + button](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/embedded-list.gif)

### Make it yours

Pick colors for overdue, today's and upcoming dates, for the star and for tags, and see them in the settings' preview as you go.

![Over a todo list, the gear opens Obsidian's settings, and in PrinceLists' Appearance section the overdue color is set to Red, today's to Blue, upcoming to Purple and the star's to Orange, the preview above taking each at once, then closing the settings shows the list's dates and stars in those colors](https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin/main/docs/images/settings.gif)

## Full feature list

**Lists**

- **Any note can be a list:** make one, or turn a note with checkboxes into one. Links to lists open straight in the list view.
- **Back to Markdown** with **Open as Markdown**, or for good with **Turn into note**.
- **Sections** come from headings: drag them, collapse one or all, or duplicate, cut, copy and move a whole section to another list.
- **A note for the list** sits under its title.
- **Texts between items:** a paragraph among the items, such as a separator or a reminder, shows as text. Click it to edit it, drag it like an item, or add one with **New text below**.
- **Gallery view:** switch any list between rows and a picture gallery from its pane menu or **Toggle gallery view** (saved in frontmatter as `princelists-view: gallery` so it syncs across devices); each tile shows the first photo or video from its notes and opens the full card in a dialog.
- **Share** a list, section, selection, item or the Schedule as clean plain text (keeping stars, dates, reminders, repeats and tags while stripping frontmatter and internal IDs) via the system share sheet on iOS and iPadOS, or the clipboard on desktop and Android.

**Items**

- **Add** with the floating **+**, drag the **+** to where the item goes, or hold or right-click **+** for a menu to add an item, text, heading or new list.
- **Drag** to reorder within a list. On desktop, also drag across open list panes, or onto a name in the Lists tab to move to the end of that list.
- **Move and clipboard:** use **Move to…** to move an item to another section, **Move to list…** to send it to another list, or **Cut**, **Copy** and **Paste** across lists.
- **Star** an item and give it a date. Once the date has passed, an item you haven't ticked shows it's late.
- **A time on its date:** choose **Add time** from the date on an item's card, then set the time; rows and the Schedule show the time after the date, and the Schedule lists a day's items by time. With Calendar sync on, timed items alert at that time and date-only items alert at your default reminder time. **Remove time** in the right-click menus takes it off.
- **Repeat** every few days, weeks, months or years; a ticked item comes back open once its date has come and you next open its list or the Schedule.
- **Tags** on an item, from its card or right-click menu; a tag in a heading (`## Office #work`) counts for its section, and one in the list's `tags` property for every item.
- **Select several** by holding an item, or with Cmd+click and Shift+click, to move, date, tick, tag, star, duplicate or delete them at once.
- **Tick and forget:** ticked items hide after a day, or the time you choose.
- **Find and sort:** filter items by title, notes or date with matches colored, show only starred or archived items, or use **Sort** to view a list by date, starred first, A–Z or unticked first without rewriting the file.
- **Filter by tag** from the strip above the list, or show the items with **No tag**. Long strips fold to two rows with **+N more**.
- **Duplicate** an item with its notes.
- **Undo** on deletes, moves and bulk actions.

**Notes on an item**

- **Edited like a note,** with Markdown shown only where the cursor is.
- **Any Markdown:** links, checklists and code, with a format toolbar.
- **Inline table editor:** insert tables from the toolbar's Table button, edit cells in place, add rows or columns with plus buttons, drag handles to reorder, sort columns or run **Edit table in Markdown**.
- **Paste from the web** as Markdown.
- **Pictures:** paste or drop them in, click to select and zoom full-screen in a lightbox, drag the corner handle to resize (`|width`), click the code button to edit the link, or right-click to **Reset size** or **Swap file…**.

**Across lists**

- **The Schedule** pairs a month calendar with dated items from all your lists (grouped under Overdue, Today and Upcoming, by list or with **Sort by date**). Open it in the sidebar from the ribbon, or as a vault note with `princelists: schedule` in frontmatter (**Create schedule note** or Settings).
- **Calendar sync (optional):** connect Google Calendar, Apple iCloud, Fastmail, Nextcloud or a custom CalDAV account under Settings → PrinceLists → Calendar sync to keep dated items in a dedicated PrinceLists calendar so your calendar app alerts you on every device, even while Obsidian is closed. You can also run **Sync all reminders now** from the command palette. Off until you connect an account.
- **The Lists tab** names every list in the left sidebar; click one to open it, with Cmd or Ctrl in a new tab. Add it with **Open lists** or under Settings → PrinceLists.
- **A list inside another note** can be inserted with the **Insert embedded list** command, ticked, reordered, selected in groups, and edited in place with full item cards (notes, tags, stars, dates, reminders and repeats).
- **Works with Tasks:** dates use the Tasks plugin's format.

**Keys and devices**

- **Shortcuts:** Arrow keys, Home and End move between rows, Enter opens or edits, Space ticks or collapses a heading, Shift+F10 opens the row menu, Alt+Up/Down reorders, Backspace/Delete deletes, Cmd+A selects all, Cmd+D duplicates, Cmd+Enter adds an item, Cmd+F filters, Cmd+Shift+A shows or hides archived items, and Cmd+Z undoes. Use Ctrl on Windows and Linux (Option for Alt on macOS).
- **Right-click menus** on items, headings, texts, pictures and the list.
- **Desktop, tablet and phone:** finger-sized touch targets, hold to select or drag on phones and tablets, and pen, mouse or trackpad dragging on tablets.
- **Fits your theme,** light or dark.
- **Settings:** organized into Lists, Schedule, Calendar sync and Appearance sections with a live color preview and each dropdown's default marked — covering new-list folder, archive timing, overdue labels, date/star/tag colors, card animations, tag strip layout, floating **+** placement, the Lists tab, Schedule buttons, default reminder time and optional calendar sync.

## How a list is stored

```markdown
---
princelists: true
---
Stuff for the new apartment.

## Kitchen
- [ ] cutting board
- [ ] freezer storage boxes ⏳ 2026-10-21 📅 2026-10-30

	Buy 6:
	- one for the freezer
	- five for the pantry
- [x] glass jars 1 l ✔ 2026-10-20 23:55
```

- **`princelists: true`** makes a note a list.
- **`tags`** is the list's tags, as in `tags: [home, errands]`, set with **Tag list…** in the list's menu, in Obsidian's file properties sidebar (**Show file properties**) while the list is open, or with **Edit in Markdown**. Write the tags without a `#`, or quote it: an unquoted `tags: #home` is a YAML comment and gives the list no tag. Every item counts them.
- **Headings** are sections, **checkboxes** are items, lines indented under an item are its notes, and a paragraph between items is a text.
- **An item's date** is the [Tasks](https://github.com/obsidian-tasks-group/obsidian-tasks) plugin's scheduled date, ⏳. Other Tasks fields, such as 📅, stay as they are, except that a repeating item's 📅 and 🛫 move with its ⏳ when it comes back. Only the ⏳ date makes an item overdue, not 📅.
- **`✔` with a time** marks when you ticked an item. Tasks still sees it as done.
- **`⏰` with a time** is the item's reminder. Tasks has no such field, so it shows `⏰` and its time as part of the item's text.
- **Only the lines you edit change.** The rest of the note stays as you wrote it. The one exception is a repeating item coming back, which changes its own line and unticks the checklist in its notes.

The full format is in the [design](docs/superpowers/specs/2026-10-20-prince-lists-design.md#file-format).

## Good to know

- **Private:** PrinceLists works only on notes Obsidian opens (your vault's, and on desktop a note you open from outside it), with no telemetry, no analytics, and no network requests by default. A picture linked from the web loads through Obsidian's renderer as in any note.
  - **CalDAV sync (optional):** when connected, sends your vault name (for the calendar name) and dated item titles, times and `obsidian://` list links (including vault name and note path) over HTTPS to the server you choose (and the calendar-home hosts it directs to), using a revocable app password stored per device in Obsidian's secret store (shared across plugins in the same vault; never in `data.json`).
  - **Google Calendar sync (optional):** sign-in opens Google's OAuth consent screen (`accounts.google.com`) requesting only `calendar.app.created` (read/write on PrinceLists' own calendar only) and `calendar.calendarlist.readonly` (read-only at sign-in to locate PrinceLists' calendar), exchanges the authorization code and refresh token through the stateless PrinceLists OAuth proxy at `princelists-auth.princeworks.app` (source in `infra/proxy/`, stores no tokens, logs no requests, with Cloud Run ingress request logs excluded), stores the OAuth refresh token per device in Obsidian's secret store (shared across plugins in the same vault; never in `data.json`), revokes tokens via `oauth2.googleapis.com` when you delete the calendar, and sends your vault name (for the calendar name) and dated item titles, times and `obsidian://` list links (including vault name and note path) directly from Obsidian to `https://www.googleapis.com/calendar/v3/...` (never through the proxy).
  - **Vault enumeration:** to find your lists, the Schedule goes through your vault's list of notes, and reads only the lists; the Lists tab goes through the same list and reads no note.
  - **Clipboard access:** only when you ask. Copy image, Copy text, Cut, Copy and Share (where the platform has no system share sheet) write to it. Paste and Paste as plain text in the right-click menu read it, and what you paste with Cmd+V is read from your paste. On iOS and iPadOS, **Share** hands the plain text to the system share sheet instead, with no network request from the plugin. PrinceLists never reads the clipboard by itself.
- **Calendar sync:** disconnect **Calendar sync** in Settings (and delete its calendar if you no longer want notifications) before turning off or uninstalling PrinceLists, and tick repeating items with a time in PrinceLists rather than in the Tasks plugin so the next repeat's reminder is scheduled. Disconnecting removes all calendar sign-in details from the device, whether you choose **Keep calendar** or **Delete calendar**. With Google Calendar, **Keep calendar** disconnects only the current device (you can revoke all devices in your Google Account settings), while **Delete calendar** deletes the calendar and revokes Google access across all devices.
- **Obsidian Sync:** turn on Sync's "Active community plugin list" and "Installed community plugin list" to get PrinceLists on your other devices. If two devices edit a list within seconds, Sync can drop one change, as in any note. Sync's "Create conflict file" setting keeps both, as extra lists.
- **A repeating item** stays ticked in the file until it comes back, so until then Tasks queries and other apps show it done.
- **Renamed a list?** Update the blocks that show it in other notes.
- **On iOS,** a picture dropped from Photos may not reach Obsidian; paste it instead.
- **On iOS and iPadOS before 17.2,** Find colors the words it finds only in a card's notes text, not in titles or in the notes' tables, callouts, code blocks and embeds. It finds them all the same.
- **Made for** Obsidian on desktops, tablets and phones: macOS, Windows, Linux, iOS, iPadOS and Android. Each change is designed for all of them. So far it has been tried by hand on macOS and Windows, and on iOS and Android phones. If something looks wrong on yours, [open an issue](https://github.com/princelundgren/prince-lists-obsidian-plugin/issues).

## Contributing

Bug reports, ideas and pull requests are welcome.

- Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [rules in AGENTS.md](AGENTS.md#rules-that-are-never-broken).
- Be kind: see the [code of conduct](CODE_OF_CONDUCT.md).
- The designs listed in [AGENTS.md](AGENTS.md#project-overview) say what the plugin does and why.
- To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The built `main.js` includes commonmark.js, entities, mdurl, `@codemirror/lang-markdown`, `@lezer/markdown`, `ical.js` and `tsdav` (with `debug`, `ms`, `xml-js` and `sax`), and adapts the Tasks plugin's field patterns, under their own licenses: see [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).

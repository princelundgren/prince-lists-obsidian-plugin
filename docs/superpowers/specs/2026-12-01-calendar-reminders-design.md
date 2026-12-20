---
status: live
governs: [src/**, styles.css]
verified: 2026-12-04
tracking: ["#321", "#322"]
---

# PrinceLists for Obsidian: calendar reminders

An item's date shows in the Schedule, but nothing tells you when the day comes unless you open
Obsidian and look (#321). Obsidian gives plugins no system notification that works while
Obsidian is closed, and none at all on a phone, so the [step one design](2026-10-20-prince-lists-design.md)
left reminders out of scope. A calendar can raise the alert instead. PrinceLists puts the items
with a date into a calendar of their own, and your calendar app alerts you on every
device, with Obsidian closed **(owner, 2026-12-01)**. It's for everyone who installs PrinceLists,
not only the maintainer **(owner, 2026-11-27)**.

**How decisions are marked:** as in the step one design. **(owner)** means the owner decided it
on 2026-12-01 unless a date says otherwise; **(call)** means the designer did, and a builder may
revisit it. Step one's rules still hold: only documented Obsidian APIs, Obsidian's CSS variables
and icons, no `:has()`, and nothing from Node.js or Electron.

## At a glance

- **Every item with a date alerts on it (owner, 2026-12-01),** at the morning hour set in
  Settings. An item without a date or a `⏰` never reaches the calendar. Each item alerts on its
  own, so ten items on one day give ten alerts at that hour **(call)**. This replaces opting in
  item by item.
- **"Add time" gives an item's alert a time of its own (owner, 2026-12-01),** in the item's date
  selector, as Things' When popover adds a reminder. It's written in the line as
  `⏰ 2026-12-04 18:00`, the item's date and the time, in the format of the
  [Reminder plugin](https://github.com/uphy/obsidian-reminder) **(owner)**.
- **The reminder's time works without the calendar (owner).** Adding a time, the time on rows and
  the Schedule's order by time work whether or not the calendar is turned on; turning it on only adds
  the alerts. That answers most of #322; "Reminder times elsewhere" says what it leaves.
- **CalDAV calendars at launch (owner):** iCloud, Fastmail, Nextcloud and other servers that speak
  CalDAV, signed in with an app password. Google and Outlook later; the calendar code sits behind
  one interface so another provider can be added **(call)**.
- **Built into PrinceLists, off until turned on (owner).** Someone who never turns the calendar on
  gets no network requests.
- **The list is the truth; the calendar is a copy (owner).** PrinceLists owns one calendar per
  vault and keeps it in step with the vault's dated items, in one direction. An event edited or
  deleted in the calendar app is put back as the list says when its item next changes, or at once
  with "Sync all reminders now" (or "Manual sync" in Settings) **(owner, 2026-12-01)**.
- **It catches up when Obsidian opens, and covers every edge case (owner).** Each device sends only
  the changes made on it or brought to it **(owner, 2026-12-01)**. Below, "Keeping the calendar in
  step" and "Edge cases".

## Approaches

**How alerts reach the user:**

1. **Built into PrinceLists, off until turned on (chosen, owner).** One plugin to install, release
   and keep listed, and reminder times and the calendar ship together. The plugin now has network code,
   which the README discloses and which stays silent unless the user turns it on.
2. **A companion plugin.** PrinceLists would only write `⏰`, and a second plugin would talk to the
   calendar. PrinceLists would stay free of network code, but there would be two listings,
   releases and reviews to keep up, the list parsing would be shared or copied, and an "Add time"
   that does nothing without the other plugin is confusing. Rejected for the upkeep.
3. **Only write `⏰` and leave alerts to the Reminder plugin.** That plugin notifies only on desktop
   (its README: mobile system notification isn't available). Rejected: the phone, the main place
   an alert matters, would get nothing.
4. **A calendar file (.ics) to import or subscribe to,** as
   [iCal Plugin Pro](https://github.com/liuh886/obsidian-ical-plugin-pro) offers. No network use
   and no sign-in, but a subscribed feed refreshes slowly (Google about every 12 to 24 hours) and
   Google, Outlook and Apple's subscribe flow drop or strip its alerts. Rejected as a weak way to
   get reminders.
5. **A CalDAV plugin already in the community directory** (checked 2026-12-01). None fits:
   - [CalDAV Bridge](https://github.com/tonisantosbcn/obsidian-caldav-bridge) sends events with
     alerts through `requestUrl`, on mobile too, but only when a script calls it through
     `app.plugins`, which `obsidian.d.ts` doesn't document, so PrinceLists can't call it.
   - [Tasks CalDAV sync](https://github.com/josecoelho/obsidian-tasks-caldav) and
     [CalDAV sync](https://github.com/speze88/obsidian-caldav-sync) send Tasks lines or tagged
     lines as to-dos (`VTODO`), which "Events, not to-dos" below rules out, and sync both ways,
     writing list lines from the server. Neither reads PrinceLists' ticks (`✔`), archive or repeats.
   - [Notelert](https://github.com/joaquim-frances/obsidian-notelert-plugin) delivers through its
     own account and service, a third party the user's items would pass through.
6. **A separate app that reads the notes,** the other route #321 names. Rejected: a second product
   to build, release and keep working on every platform, for a job a calendar already does.

**How the calendar code is built (call):**

1. **[tsdav](https://github.com/natelindev/tsdav) for CalDAV and
   [ical.js](https://github.com/kewisch/ical.js) for iCalendar (chosen).** tsdav (MIT; depends on
   `debug` and `xml-js`) handles discovery, `PROPFIND`, `REPORT` and `MKCALENDAR`, and takes a
   `fetch` of the caller's choosing, which here wraps Obsidian's `requestUrl`. ical.js (MPL-2.0)
   parses and writes iCalendar, with its escaping and line folding. Both run in a browser, so
   neither needs Node.js.
2. **Hand-written CalDAV and iCalendar.** No new dependencies, but escaping, folding, multistatus
   parsing and the servers' quirks are exactly where hand-written clients break.
3. **ical-generator** writes iCalendar (MIT) but doesn't parse it, and the check has to read the
   events back to compare them.

`fetch` itself can't be used: a plugin's `fetch` is held to CORS on desktop and phones alike, and
CalDAV servers don't send CORS headers, so only `requestUrl` reaches them. If tsdav can't run over
a `requestUrl`-backed `fetch` (risk 1), the fallback is option 2 for CalDAV, keeping ical.js.
AGENTS.md's dependency rule: this design names both packages, and the plan's task adds them.

**How the date selector's calendar is built (call; compared 2026-12-01):**

1. **A month grid of PrinceLists' own, on `Intl` (chosen).** One month, a few rows and one
   dropdown need little code and no dependency. It styles with Obsidian's CSS variables, its
   listeners go with the view's, and nothing new reaches the directory's bundle scan. The cost is
   week start, month ends and the grid's keys and names being ours to get right and test.
2. **[cally](https://github.com/WickyNilliams/cally)** (MIT, maintained, about 10 KB): accessible
   and small, but built on the Atomico web-component runtime, which AGENTS.md's "no UI framework"
   rules out, and it registers global custom elements.
3. **[vanilla-calendar-pro](https://github.com/uvarov-frontend/vanilla-calendar-pro)** (MIT,
   maintained, about 25 KB, no dependencies): ranges, time and holidays the selector doesn't need,
   at more than twice cally's size.
4. **flatpickr, Pikaday and Duet's date picker:** flatpickr's last release was 2022, Pikaday's and
   Duet's repositories are archived, and flatpickr and Pikaday hard-code their colors.

## The reminder in the line

- **Format (owner):** `⏰ YYYY-MM-DD HH:mm`, 24-hour, local time, with the optional U+FE0F after `⏰`
  that every Tasks field accepts. A date with no time (`⏰ 2026-12-04`) reminds at the default hour
  **(call)**; PrinceLists always writes a time, except that a move of the When keeps a hand-written
  date-only `⏰` date-only. A `⏰` whose date or time doesn't exist
  (`2026-02-30`, `25:99`) is no time of its own: the card shows no time for it, and the item alerts
  as one with only a date, or not at all without a When **(call)**.
- **Where it goes (call):** after the title, its `🔚` and its `✔` marks, at the start of the
  trailing fields:
  `- [x] Water 🔚 3x ✔ 2026-12-01 08:10 ⏰ 2026-12-02 09:00 🔁 every day ⏳ 2026-12-02`.
  - The Tasks plugin reads fields from the end of the line and stops at the first it doesn't know,
    so every Tasks field must sit right of `⏰`, and Tasks reads `⏰ …` as part of the description.
  - `🔚` stays the title's last run, which `endOf` needs, and the `✔` marks stay right before the
    trailing fields, where `parseItemLine` reads them.
  - The Reminder plugin reads the field only with its setting "Distinguish between reminder date
    and due date" on, and only when nothing stands between `⏰` and the `📅` after it. Keeping Tasks
    readable comes first, so the Reminder plugin reads PrinceLists' `⏰` only on lines like that.
- **A hand-written `⏰` elsewhere in the trailing fields** is still read as the reminder, and stays
  where it is until a change of its date or time rewrites it in its place **(call)**. Tasks may
  then read less of that line than PrinceLists does; that's the line as the person wrote it.
- **Parsing:** `src/core` learns the field. The title shown in rows, cards and the Schedule leaves
  it out, and an edit that changes it replaces only that field. Every byte elsewhere in the line
  stays (AGENTS.md, "Never rewrite a list file").
- **One reminder per item (call).** Only the first `⏰` field counts; a second is ignored.

## Setting it

- **The date selector (owner, 2026-12-01).** Tapping the When in the open card opens a date
  selector of PrinceLists' own, as the repeat button opens its popover. It holds, top to bottom:
  - "Today" (`calendar-check`) and "Tomorrow" (`calendar-plus`), the item menu's icons, alone in
    their row **(owner, 2026-12-01)**, which they share half and half **(owner, 2026-12-02)**;
  - a month grid PrinceLists draws: the month and year between ‹ and › buttons, named "Previous
    month" and "Next month", the weekdays' short names, and the month's days. It opens on the month
    of the item's date, else today's. Today is marked, and the item's day is shown chosen. Choosing
    a day sets the date, and the selector stays open, so a time can follow **(owner, 2026-12-01)**.
    The grid shows six weeks in every month, so paging never changes the selector's height, and
    fills the cells around the month with the last and next months' days, dimmed, so no empty week
    sits above the time. Choosing one of those sets it and shows its month **(owner, 2026-12-02)**.
    The month and year are a button that shows the year's twelve months in the days' place, the
    same size, with ‹ and › stepping a year, named "Previous year" and "Next year". The month the
    days showed is marked. Choosing a month shows its days on the same day of the month, or the
    month's last day when it's shorter, and chooses nothing; the title again goes back to the days
    **(owner, 2026-12-02)**. The grid goes no further back than January 0001 or forward than
    December 9999, the years the format's four digits hold **(call)**;
  - the time, one row: a "Time" label, then one box with the look of Obsidian's text fields, as
    high as a field, and at least 44 px on a phone or tablet. It is one height whatever it holds, so
    adding or removing a time never resizes the selector **(owner, 2026-12-01)**. While the item has
    no `⏰`, the box is an "Add time" button that reads like an empty field, in muted text. On an
    item with no date it sets today first. Then it writes `⏰` with the item's date and the default
    hour, and the box holds the time, named by the label, with an × at its end that removes the
    `⏰` **(owner, 2026-12-01)**:
    - **On desktop, a text field (owner, 2026-12-01)** that shows the time as a row's time label
      does, in the language's clock. It reads loose typing: `18:30`, `1830`, `18.30`, `9`, `930`,
      `6:30pm`, `6pm`, `6:30 PM`, `6:30 p.m.`, and whatever it shows itself. It writes on Enter and
      when focus leaves it, never on a keystroke; text it can't read, an empty field included,
      writes nothing and shows the line's time again.
    - **On a phone and a tablet (`Platform.isMobile`), the platform's `<input type="time">`
      (owner, 2026-12-01),** which opens the platform's own wheel or picker. Its change writes the
      time. Chromium empties it while a part of it is retyped, so an empty one writes nothing, and
      shows the line's time again once focus leaves it. A tablet takes it as a phone does, though
      it has the popover and may have a keyboard, so touch has one control **(call)**.

    A `⏰` on an item with no When shows no time controls, and stays as
    written: the row keeps its place, empty, since an Add time there would change the written `⏰`
    on a click **(call)**;
  - "Clear", a full-width button that looks like Obsidian's other buttons, always shown and
    disabled while the item has no date, so it never resizes the selector **(owner, 2026-12-01)**.
    Under the pointer it changes a shade, as Obsidian's buttons do except on macOS, where they
    don't change **(owner, 2026-12-02)**. It removes the date and the time, and the grid takes its
    focus. The item's menu and a selection's keep their "Remove date" **(owner, 2026-12-01)**.
- **The date input goes (owner, 2026-12-01).** The date selector uses no `<input type="date">`,
  and on desktop no `<input type="time">`: they look different on each platform and like a bare
  form field on desktop, iOS writes today into an empty date input as its picker opens, and
  Obsidian's Android WebView opens no picker from code. On a phone and a tablet the time input
  stays (above). This replaces:
  - the When opening the platform's picker (the step two design, owner, 2026-10-27);
  - the picker's own Clear or Reset removing the When (the step two design, owner, 2026-10-27):
    "Clear" in the selector and "Remove date" in the menus are the controls for it;
  - the date picker closing alone and leaving the date selector open (the step one design, owner,
    2026-11-18), with the `:open` check it needed;
  - typing a date on desktop (the select-several design, "Set date…", call): the arrow keys on the
    grid take its place.
- **One month grid on every device (owner, 2026-12-01),** opened where it suits the screen:
  - **Desktop** (macOS, Windows, Linux): a popover under the When.
  - **Tablet** (iPadOS, an Android tablet; Obsidian's `Platform.isTablet`): the same popover. The
    repeat popover stays a modal on a tablet until it follows **(owner, 2026-12-01)**.
  - **Phone** (iOS, Android; `Platform.isPhone`): Obsidian's `Modal`, as the repeat popover.
  - **Touch targets (call):** on a phone or tablet each day and button is at least 44 by 44 px,
    the default control size in Apple's guidelines for iOS and iPadOS. The days sit edge to edge,
    so Android's 48 dp with 8 between, which the selection bar keeps (the select-several design),
    would need 384 px, wider than a 360 px phone. On a screen too narrow for seven 44 px days and
    the modal's padding, such as a 320 px phone, the days go below 44 px and share the width that
    is left.
  - **The on-screen keyboard:** tapping the When lowers it, as on a phone now (the step two design,
    "Setting a When"). On a phone or tablet nothing in the selector takes text, so it stays down,
    and the time input shows the platform's own picker; on desktop the time's text field takes text.
  - **The month** changes with ‹ and ›, not a swipe, which could clash with Obsidian's sidebar
    swipes **(call)**.
  - **Right to left (call):** in a right-to-left language the week runs right to left, ‹ and ›
    keep their meaning, previous and next, and their arrows mirror, and the Left and Right keys move
    the way they point.
- **The month grid's words follow the language (owner, 2026-12-01).** Weekday and month names and
  the times' clock come from `Intl.DateTimeFormat` in the language PrinceLists' date labels already
  use (`getLanguage()`). The grid's month, year and day formats pass `calendar: 'gregory'`
  (owner, 2026-12-08) so the title, month buttons and cell labels name the Gregorian month the grid
  shows, in the language's own words; date labels outside the grid stay as they are.
- **The week starts on the device's region's first day (owner, 2026-12-01).** `getLanguage()`
  carries a region for only a few languages, such as English (GB), so in plain English it would
  start every user's week on Sunday. The region comes from `navigator.language`,
  and its `Intl.Locale`'s week info gives the first day: `getWeekInfo()`, or the older `weekInfo`
  in WebViews that predate the method, typed in the plugin since the repo's `lib` is ES2021.
  Monday, ISO 8601's first day, where the device names no region or neither exists **(call)**.
- **Keys and screen readers (call),** following the WAI-ARIA date picker dialog example: the days
  are a `grid` with one tab stop; the arrow keys move by a day or a week, Home and End to the
  week's ends, Page Up and Page Down by a month, Shift with them by a year, and Enter or Space
  chooses. A month without the day moves to its last day. Each day's name is its full date, each
  weekday heading has its full name for screen readers, and the chosen day is `aria-selected`.
  Today is also `aria-current="date"`, which the example doesn't use. The Tab order is Today,
  Tomorrow, ‹, the month and year, ›, the grid, the time's controls and Clear **(owner,
  2026-12-01)**; while it shows the months, the months take the grid's place. On
  desktop focus goes to the chosen day, else today, as it opens, and stays on a day once chosen;
  on a phone or tablet nothing takes focus as it opens. Escape closes the popover and puts focus
  back on the When.
- **Closing:** the popover closes on a click or tap outside it, as the step one design's clicks
  outside a popover say, or on Escape; on a tablet a touch outside that starts a scroll begins with
  that press, so it closes the popover too **(call)**; on desktop also once focus moves outside it, but not when the window
  loses focus. A modal closes as a modal does. Each change writes at once, as the When does now
  **(call)**.
- **No title (owner, 2026-12-01):** the selector has none, on desktop or a phone, since what it
  holds says what it is; a screen reader hears the popover named "Date".
- **The item's menu (owner, 2026-12-01):** "Set date…" opens the card with the date selector, and
  "Remove time" follows "Remove date" while the item has a `⏰` PrinceLists reads. **A selection's
  menu** gains "Remove time" while any selected item has one **(owner, 2026-12-01)**.
- **A selection's "Set date…" opens the same month grid (owner, 2026-12-01),** with Today and
  Tomorrow, in its "Set date" modal (the select-several design, "Set date…"), and the date
  selector's time row under it, without Clear **(owner, 2026-12-02)**. Choosing a day sets it on
  every selected item, keeping each item's time, and the modal stays open, so a time can follow,
  as in the date selector **(owner, 2026-12-02)**; Escape or its close button closes it. Each
  choice is one write on all the items, which one Undo takes back **(owner, 2026-12-02)**. The grid
  shows the items' date chosen when they all have the same one, and else today's month with no day
  chosen **(owner, 2026-12-02)**. The time row, read from the selected items with a date
  **(owner, 2026-12-02)**:
  - shows Add time while none has a `⏰` PrinceLists reads, which gives every selected item the
    default time, and today too to an item with no date, as Add time does on one item;
  - shows the time and its × when every one has a `⏰` at the same time, a date-only one counting
    at the default time;
  - is an empty field with "Mixed" as its placeholder, and its ×, when their times differ. A phone's
    or tablet's time input shows no placeholder, so there "Mixed" sits between the row's label and
    the field **(call)**.

  A time typed or picked there goes on every selected item, today too to one with no date, and ×
  removes every selected item's time **(owner, 2026-12-02)**. An item with no date doesn't count
  toward the row, so it can show a time that such an item lacks until one is set **(call)**. The
  selection's menu keeps Remove date in place of Clear **(owner, 2026-12-01)**. The time row and
  the modal staying open replace the 2026-12-01 decision that the selection sets no times and
  closes on the day chosen.
- **A list from outside the vault,** which a desktop can open (the step one design): the selector
  still sets the field, and while the calendar is on, the card of an item with a date says such a
  list's items don't reach the calendar **(call)**: its path is a full path on the computer, which
  would go into every event, and no vault event follows it.
- **On the row, in the Schedule and on the card's When,** an item with a `⏰` shows its time after
  the date label, such as `Thu 4 Dec 18:00`, with no icon: the date and time say enough, and a
  screen reader hears "Reminder" before the time **(owner, 2026-12-01)**. A hand-written `⏰` on another
  day than the When shows its day too, `Thu 4 Dec Wed 18:00`, and on a row an item with no When
  shows it alone, `Wed 18:00` **(call)**: the line as written is what alerts. The time is formatted
  with `Intl.DateTimeFormat` and `{ hour: 'numeric', minute: '2-digit' }` in the language
  PrinceLists' date labels already use (`getLanguage()`), so it follows that language's clock, not
  the device's 12- or 24-hour switch: `18:00` in German, `6:00 PM` in English **(call)**.
- **The Schedule sorts a day's items by their reminder's time (owner).** Within a day, or within a
  list's group when the Schedule groups by list, items with a `⏰` on that day come first, by its
  time; the rest follow in their present order **(call)**. The Schedule still places items by their
  When; an item with a `⏰` and no When isn't in it **(call)**.
- **A time in the past** is written, and while Calendar sync is on, the card says it won't alert.
  When Calendar sync is off, the card shows no Calendar sync prompt **(owner, 2026-12-06)** so
  users who set times without Calendar sync are not nagged.
- **Changing the When puts the `⏰` on the new date, keeping its time (owner, 2026-12-01),** from
  the card, the item's menu or a selection. Removing the When removes the `⏰` too
  **(owner, 2026-12-01)**.
- **Repeating items:** when an item comes back (the
  [repeating items design](2026-11-13-repeating-items-design.md), "Coming back"), its `⏰` goes to
  the When it comes back with, keeping its time; on a line with no `⏳`, it moves by as many days
  as the line's other dates **(call)**. That write is the one the coming back already makes.
- **The next repeat's reminder goes out while the item is still ticked (call).** An item comes back
  only when a list is shown on or after its next date, so a reminder that waited for that write
  would almost never alert with Obsidian closed. The check reads each line "Coming back" would
  bring back as asking for one reminder: the alert it would ask for once back on its next date, at
  the time of the `⏰` it would get or else the default hour, worked out with the same date logic
  from the line's text alone, without writing the file. Every device reads the same line the same
  way, whatever its date, and the line goes on asking for that one event until it comes back,
  which writes it. When it comes back on its next date, its own line asks for the same time, and
  the event is updated, not doubled.
- **A repeating item alerts once per repeat (call).** Once its next date comes, the item is due
  again and alerts like any open item: once. The repeat after that is asked for when it's ticked
  again, so a daily item that stays unticked alerts on its next day and not on the days after. An
  open item that alerts again each day it stays undone would be a nag, which the Non-goals leave
  out.

## Reminder times elsewhere

- **Find** matches the `⏰` field as written, as it matches dates as written (#307) **(call)**.
  Nothing is colored for such a match, as for the When in the
  [find highlight design](2026-11-27-find-highlight-design.md): the title hides `⏰`, so the
  written text isn't shown.
- **Overdue still counts by the day (call),** as now (#163): an item is overdue the day after its
  When, whatever its reminder's time.
- **#322 stays open for** a time on the When itself, if one is still wanted once reminder times
  show **(call)**.

## The calendar

- **Settings, in a "Calendar sync" section (owner, 2026-12-04):** **Default time** (09:00, **call**;
  alias "Default reminder time") sits at the top of the section. Below it, progressive disclosure
  replaces an on/off toggle: while disconnected, one **Calendar sync** row shows a **Connect
  calendar** button; clicking it expands the guided setup — a **Calendar service** dropdown
  **(owner, 2026-12-03)** with five choices (**Apple iCloud Calendar** default, **Google Calendar**,
  **Fastmail**, **Nextcloud**, **Custom CalDAV server**; hiding and auto-filling preset URLs for
  iCloud and Fastmail, showing `Server URL` for Nextcloud and Custom, and using the OAuth flow in
  the [Google Calendar design](2026-12-04-google-calendar-design.md) for Google). For CalDAV
  services, it also shows the user name field, a write-only `<input type="password">` backed per
  service by `app.secretStorage` (`princelists-caldav-<provider>`, never read back into the DOM and
  never using `SettingSecretControl`'s manual ID picker; **owner, 2026-12-04**),
  and a **Cancel / Test / Save** footer. A password typed but not yet saved stays in
  its field, masked, through **Test** and a failed **Save** **(call)**. When the server refuses the
  sign-in, both say it was rejected and name the user name and app password; iCloud answers a wrong
  sign-in with 401 or 403 **(call)**. Once connected, credentials collapse behind one
  **Calendar sync** row (`Connected to <provider>. Syncs automatically when lists change.`,
  omitting the calendar's cached display name so renames in Apple Calendar never go stale) with
  **Manual sync** (runs immediately with no confirmation modal) and **Disconnect** **(owner,
  2026-12-08; replaces Sync now and Edit account)**. Async actions (**Test**, **Save**, **Manual
  sync**, and **Disconnect**) disable their buttons and show live status text while in flight
  **(owner, 2026-12-08)**.
- **Where they're kept (call):** the default hour in `data.json`, as the other settings are, since
  every device should alert at the same hour. The enabled flag, the provider, the server, the user
  name, the chosen calendar, the record and the per-provider secret key are kept on each device with
  `app.saveLocalStorage` (1.8.7, per vault), so each device connects on its own and the user name
  stays out of the vault. **Disconnect** removes all of those local storage keys and empties every
  PrinceLists calendar secret on the device (every CalDAV service's password, Google's refresh
  token, and any legacy secret referenced by `princelists-calendar-password-secret`), for both
  **Keep calendar** and **Delete calendar** **(owner, 2026-12-08)**.
- **The password never goes in `data.json` (owner).** `data.json` lives in the vault and syncs and
  backs up with it. Obsidian's guide "Store secrets" says the secret store is "local storage, keyed
  to the specific vault", so each device signs in once. The guide also says secrets are shared
  across plugins by name, and a community report says they aren't encrypted at rest. The settings
  text says so plainly: use a revocable app password, stored in Obsidian's secret store and never
  shown back.
- **One calendar sync at a time (owner, 2026-12-04):** PrinceLists owns one calendar per vault,
  created with `MKCALENDAR` at a fixed address under the account's calendar home,
  `princelists-<random id>/`, with the display name `PrinceLists – <vault name>` and only events
  allowed in it (`supported-calendar-component-set` VEVENT). The `princelists-` prefix is how
  PrinceLists recognizes its calendars, since a display name can be renamed in any calendar app.
  The random id also goes into every event's ID.
- **Each device finds the calendar at sign-in (owner, 2026-12-08).** Sign-in lists the account's
  `princelists-` calendars: when 0 exist, PrinceLists creates one automatically and shows its name
  once in a **Calendar created** popup; when 1 or more already exist, the user chooses an existing
  calendar or creates a new calendar for this vault (showing **Calendar created** when created), so
  a second vault on the same account can get its own calendar instead of joining the first vault's.
  If sign-in fails or is aborted after creating a new calendar, PrinceLists restores any previous
  sync record and (unless the plugin is unloading) makes a best-effort attempt to delete the new
  calendar before rolling back credentials. Two devices signing in at the same moment can
  still make two calendars (edge 29).
- **Events, not to-dos (call).** A to-do (`VTODO`) lands in an app's task list or nowhere,
  depending on the app; the alert the user asked for is an event's.

### An event

- **Its parts:** a timed event at the alert's time, 15 minutes long, transparent
  (`TRANSP:TRANSPARENT`, so it never shows the user as busy), with one display alarm at its start
  whose description is the summary, as RFC 5545 requires one **(call)**. The summary is the item's
  title, without its star, as plain text, or "Untitled item" when it has none. The description
  holds an `obsidian://` link to the list, which names the vault as the sending device knows it; a
  renamed vault's links show the old name until their items change **(call)**.
- **Floating time (call):** the event carries no time zone, so 09:00 is 09:00 wherever the device
  is, and a laptop and a phone in different zones write the same event.
- **Its ID (call):** `pl1-` and a SHA-256 hash (Web Crypto, which works on mobile) of the
  calendar's random id, the list's path, the item's title as written in the line without its star,
  and the item's place among items in that file with the same title, ticked and archived ones included so a tick
  doesn't renumber the rest, joined with a separator that can't occur in them (a NUL). The `⏰`
  isn't part of it, so moving a reminder updates its event. The `pl1-` prefix names the scheme,
  including where the title ends, as `parseItemLine` reads it when this is built. A later version
  that reads titles differently still cuts the ID's title the `pl1-` way, so two devices on
  different versions give one item one event; a `pl2-` would need a design of its own for devices
  still writing `pl1-`. Each event is stored as its ID plus
  `.ics`, a convention that lets a device find an event by its ID with one `GET`.
- **What PrinceLists sets, and what it leaves:** it writes the summary, the start, the description
  and the trigger of its own alarm, which has a fixed `UID` (RFC 9074). It compares them by value:
  the start as a local date and time, the trigger as a duration. Every comparison, against the
  record, at first sign-in and in "Sync all reminders now" (or "Manual sync") as much as against an
  event read back, takes only the day of an alert at the default hour, so devices with different default hours
  leave each other's event as it is. The record notes which alerts were at the default hour, so
  "Add time" at that same hour still counts as a change **(call)**. An update keeps everything else
  a calendar app added, such as an alarm of the user's own. When an update moves the start or the
  trigger, it also drops the alarm's `ACKNOWLEDGED` and any snooze alarm related to it, so the
  moved reminder alerts once, at its new time.

### Requests

- **Through `requestUrl` only,** the documented route that works on desktop and mobile, with
  `throw: false`, so a check can read 401, 404 and 412 replies instead of catching them.
  `requestUrl` takes no timeout, so each request races a 30-second timer; one that loses abandons
  the check **(call)**. An abandoned request can't be stopped; the record keeps its event in doubt
  ("Keeping the calendar in step").
- **A failed check retries (call)** after 1, 5 and 15 minutes, then every 15 minutes while it keeps
  failing, so a reminder set during a network blip still goes out on a desktop left open. A check
  that leaves any event in doubt counts as failed. This runs only after a failure and stops at the
  first success; it isn't a periodic scan. A 401, missing stored credentials, a deleted calendar
  or a refused calendar listing doesn't retry (edges 18 and 19, and below).
- **Many events at once:** turning the calendar on sends a create for every dated item, one request
  at a time. A 429 or 503 ends the check into the retries, waiting longer when its `Retry-After`
  asks for it, up to an hour **(call)**; the record holds what was sent, so the next check goes on
  from there.
- **Writes:** a create carries `If-None-Match: *`; a 412 means the event exists, and the create
  becomes an update. An update reads the event (a `GET` of its `.ics`), changes PrinceLists' parts,
  and writes it back with `If-Match`; a 412 means the event changed since it was read, by another
  device or a calendar app, and the update reads it again, at most three times in one check, after
  which the check fails into the retries.
- **A missing event or calendar:** a 404 or 409 on an event, or a 404 on a `REPORT`, first checks
  the calendar itself (a `PROPFIND` of depth 0). If the calendar is gone, that's edge 19, and the
  record stays as it is. If it's there, the event is missing: a delete is done, and an update
  becomes a create.
- **Any other 4xx refusal of one event** (400, 403, 413, 415 and the like): the check goes on with
  the file's other events, one notice names the item, and the record holds that event as refused,
  so it isn't sent again until its item changes **(call)**. For a refused delete, the check goes
  on, one notice names the item (or says a reminder couldn't be removed when deleting an unrecorded
  event), and the record drops the event so the delete isn't retried on every check **(owner,
  2026-12-08)**.
- **Any other 4xx refusal of a calendar listing** (such as a 403 to `REPORT` or a 400 or 403 from an events
  list request; 408 Request Timeout stays transient and retries): checks stop, one notice reports
  the refusal with the HTTP status when present, and sync does not retry automatically until the
  user reconnects or runs Manual sync **(call)**.
- **Hosts:** the server the user entered, and the hosts it names for that account's calendars
  during discovery, such as iCloud's own calendar-home host. Every URL a check requests is
  `https://`, including discovered ones. XML-discovered hosts on the entered server are trusted
  automatically without a sign-in confirmation popup **(owner, 2026-12-04)**. Risk 1 found that
  desktop `requestUrl` follows an HTTP 302 redirect across hosts and forwards `Authorization` to the
  redirect target, with no `redirect` option in `RequestUrlParam`. Accepted as an Obsidian platform
  limitation **(owner, 2026-12-03)**: PrinceLists initiates only `https://` requests, and
  `SECURITY.md` notes that the entered server is trusted not to redirect credentials elsewhere.
- **Text into iCalendar and XML** goes through ical.js and tsdav, which escape it, never by string
  building.

## Keeping the calendar in step

**Each device sends only what changed on it (owner, 2026-12-01).** A device keeps a record
(`app.saveLocalStorage`, per vault, for the chosen calendar) of the events it last sent for each
list file: each event's ID, summary, start and alarm. A **check** of a list works out what the file
asks for now, compares it with the record, and sends only the difference: a create for an event
that's new, an update for one that changed, a delete for one the file no longer asks for. When
the file asks for what the record holds, the check sends nothing.

- **What a file asks for:** an event for every open item with a valid `⏰`, at its time (or the
  default hour for a date alone), or else with a When, on its day at the default hour; and for
  every line "Coming back" would bring back, its next reminder, from the vault's lists only. An
  item that doesn't repeat stops asking when it's ticked or archived; any item stops when it's
  deleted or moved, or its list stops being a list.
- **Past reminders (call):** a create is skipped for a reminder more than two days past by this
  device's clock; one just past is sent, so a device in a later time zone still alerts. An event
  already in the record stays and follows its item. A device that has no record of an event never
  deletes it.
- **Why a device with older files doesn't undo a newer one's work for long:** an older copy asks
  for what the device's record already holds, so it sends nothing. A copy in between, such as a
  tick Sync brings after the user already undid it on the other device, can undo that work only
  until Sync brings the newest copy, whose difference the check then sends.
- **The record is written ahead (call).** Before a check sends any write, it marks that event in
  the record as in doubt. An event in doubt counts as different from whatever the file asks for:
  the next check reads it (`GET`) and sends what the file asks for, or deletes it. An event stays in
  doubt until a reply settles it; no reply settles it while an earlier request for it is still
  unanswered, and a request that answers after its check was abandoned leaves it in doubt and
  starts the retries for its file. A record write that fails, such as on a full local storage,
  stops the check before it sends anything. So a
  check cut off partway, by a phone put away or the timer, leaves a record the next check finishes
  from. Only one check runs at a time; files that change during a check each get a check after it
  **(call)**. The record keeps an empty entry for a file with no events, so an empty record isn't
  taken for a lost one.
- **A device's first sign-in to a calendar that already holds events** reads the calendar once (the
  `REPORT` below) and compares it with what this device's files ask for. If they match, the record becomes
  what the files ask for. If they differ, sign-in says how many reminders differ and asks: send
  this device's reminders, which sends the difference and sets the record to what it sent; or keep
  the calendar's, which is right when this device's files are older than another device's, and sets
  the record to what this device's files ask for, sending nothing, so the check that turning the
  calendar on runs finds no difference **(call)**. A brand-new calendar gets everything the vault asks for. A lost
  record (Obsidian's local storage cleared) is treated like a first sign-in.
- **"Sync all reminders now"** is a command, and **"Manual sync"** is the button in Settings, for
  when the calendar and the lists disagree: after the user deleted or edited events in the calendar
  app, or on a device whose lists are the only up-to-date copy. The action waits for a running
  check, reads the whole calendar in one `calendar-query` `REPORT`, sends only the events whose
  PrinceLists parts differ from what this device's lists ask for, deletes every `pl1-` event they
  don't ask for, and sets the record to what the lists ask for. It runs immediately with no
  confirmation modal **(owner, 2026-12-08)** (see "The calendar"). The command is hidden from the
  command palette while Calendar sync is off.

| What changed | What notices it | What it checks |
|---|---|---|
| A reminder, item or list changed in PrinceLists' view | the view's own write | that file, at once |
| A list's text changed while Obsidian is open: edited in Markdown, or brought in by Obsidian Sync, iCloud Drive, Syncthing and the like | the metadata cache's `changed`, which comes once the file is indexed, with its text (whether other sync tools' writes reach it: risk 3) | that file |
| A list made, restored, renamed, moved or deleted, or turned into a note or back, or a folder of lists renamed | Vault `create`, `rename` and `delete`, registered in `onLayoutReady` so loading the vault doesn't fire `create` for every file, and `changed` for the frontmatter | that file; for a folder, every list in it at the new path and every path in the record under the old one |
| Anything changed while Obsidian was closed | `onLayoutReady` | every list in the vault and in the record; a file the metadata cache hasn't indexed yet waits for its `changed` |
| A phone app coming back from the background, or a desktop window restored | `visibilitychange` with `visibilityState` `visible`, plus `window` `focus` and `pageshow` sharing one debounced catch-up (on iOS `visibilitychange` didn't fire on Home-screen background and return; `focus` and `pageshow` on iOS return are unverified), through `registerDomEvent` | every list, as at start |
| Another calendar chosen at sign-in | the setting | a first sign-in to that calendar |
| The default hour changed in Settings | the setting | every list, as edge 24 says |

- **No timer (owner asked; call).** Every change either fires one of the events above or happens
  while Obsidian is closed, which the start check covers. A periodic scan would add network use and
  nothing the events miss. The only waits are the retries after a failed check.
- **A check never writes a file.** The rule "no background writes" still holds; a check writes only
  to the calendar, which the agreed network use allows.

## Edge cases

Each one gets a test in the plan.

1. **Two devices send the same change:** same ID, same event; the second's create gets a 412,
   becomes an update and finds nothing to change.
2. **Two items in one file with the same title:** their place among those items is part of the ID.
3. **Two vaults on one account, or a copied vault:** one calendar each, and the calendar's id is in
   every event's ID, so neither touches the other's events, even on a server that wants IDs unique
   across the account.
4. **Devices in different time zones:** floating time, and a ticked repeat's next reminder comes
   from its line alone, so they write the same event.
5. **A reminder in the past:** sent while less than two days past, so a later time zone still
   alerts; the event stays until its item stops asking for it.
6. **Ticked, archived, deleted or moved items, or a list that stops being a list:** the device
   where that happened deletes their events.
7. **Unticking an item, or Undo:** the file asks for the event again, and the check creates it.
8. **A repeating item ticked, with Obsidian closed past its next date:** that reminder is already in
   the calendar, and alerts once.
9. **A repeating item comes back:** its `⏰` moves with it; on its next date that's the event
   already sent, and later it's an update.
10. **The When moves:** the `⏰` moves to the new date, and the event follows.
11. **Ticked on A, B starts with an older copy:** B's copy asks for what B's record holds, so B
    sends nothing; when Sync brings A's copy, B's delete finds the event already gone.
12. **A list deleted on A while B is closed, or a new list made on A before Sync brings it to B:** B
    sends nothing for it until Sync brings the change, and then only the difference.
13. **A list deleted in a file manager or by git while Obsidian is closed:** it's in the record
    and gone from the vault, so the next start check deletes its events.
14. **A list renamed and renamed back, or restored from `.trash` or a backup:** the file at that path
    asks for events the record doesn't hold, so the check creates them.
15. **A check cut off partway, a request that answers late, a delete or rename made offline:** the
    record holds those events in doubt, so the next check reads them and finishes the job.
16. **A device offline** sends nothing; its changes go out from it once it reaches the calendar, or
    from another device once Sync brings them there. A device that never signed in, or that signed
    out after signing in, has no record, so its changes go out from another device, or from it at
    its next sign-in when the user chooses to send its reminders. **Accepted (call):** an item
    ticked on such a device still alerts until then.
17. **Accepted (owner, 2026-12-01): a change made on a copy Sync hasn't caught up yet.** If B moves
    the reminder of an item A has already ticked, B's update brings the event back. It goes again
    when Sync merges the two copies and B's check sees the tick. The same holds for any change two
    devices make to one item before Sync joins them.
18. **The password is rejected (401), or stored credentials are missing:** one notice asks the user
    to disconnect and reconnect in the settings, and no more tries until the sign-in changes.
19. **The calendar was deleted in the calendar app:** checks stop, and one notice asks the user to
    disconnect and reconnect in the settings **(call)**. Creating it again unasked could give
    two devices two calendars.
20. **No network, a 429, any 5xx (507 included), or a request that hangs:** nothing is lost; the check retries
    (Requests). One notice per outage, not one per try.
21. **Accepted (owner, 2026-12-01): an event edited or deleted in the calendar app** is put back
    when its item next changes, or at once with "Sync all reminders now" (or "Manual sync" in
    Settings). A change to another item in the list doesn't put it back, since each device sends
    only the difference from its record.
22. **An alert dismissed or snoozed:** the calendar app writes into the event, and the next update
    keeps what it wrote, unless that update moves the reminder (An event).
23. **Two devices with different default hours,** while Sync brings the setting: an alert at the
    default hour is sent at the hour of the device that sends it first; another device's update
    finds the same day and leaves the time.
24. **The default hour changes:** the device where it's changed checks every list, and moves each
    event its record holds at the default hour to the new hour, comparing their times in full this
    once **(call)**; other devices leave them, by edge case 23.
25. **Turning the calendar off:** PrinceLists offers to delete its calendar, and that request runs
    before the disconnect takes effect; after it, no request is made. If the delete fails, Calendar
    sync stays on with all sign-in details intact and a notice says so, so the user can try again or
    disconnect keeping the calendar. Once the disconnect succeeds, PrinceLists removes all calendar
    local storage keys and empties every PrinceLists calendar secret on the device, for both **Keep
    calendar** and **Delete calendar**, as if newly installed **(owner, 2026-12-08)**. The offer
    says the calendar is this vault's on every device, and that declining keeps it, its events going
    on alerting, ticked items included, which is accepted **(call)**. Connecting again after **Keep
    calendar** is a first sign-in to a calendar that already exists **(owner, 2026-12-08)**.
26. **PrinceLists turned off or uninstalled with the calendar on:** it can't tell this from Obsidian
    quitting, so the calendar stays and its events go on alerting. Accepted **(call)**: the README
    says to turn the calendar off first.
27. **A sync conflict copy,** such as Syncthing's `.sync-conflict-` files or iCloud's "Groceries 2":
    a list like any other, so its reminders alert twice until the user removes the copy. Accepted
    **(call)**: the conflict is the user's to settle, and PrinceLists can't know which copy is right.
28. **A hand-written `⏰` after the Tasks fields:** read as the reminder, and left where it is.
29. **Two devices turn the calendar on:** the second finds the first's calendar at sign-in.
    **Accepted (call):** signing in on both at the same moment can make two calendars, whose
    reminders alert twice.
30. **Two plugin versions:** the `pl1-` ID cuts the title the same way in both (An event), so they
    write the same events.
31. **A repeating item ticked through the Tasks plugin:** Tasks reads `⏰` as part of the description,
    so the next line it writes keeps the old, past `⏰`, and that repeat doesn't alert. Accepted
    **(call)**: the README's Good to know says to tick repeating items that have a time in
    PrinceLists.
32. **A list from outside the vault:** asks for nothing, and its card says so.
33. **A title with commas, semicolons, line breaks or emoji:** escaped and folded by ical.js.

## Privacy and security

- **The network use this design agrees to (owner, 2026-12-01):** while the
  calendar is turned on, PrinceLists talks to the CalDAV server the user entered and the hosts it
  names for that account, and sends:
  - for each item that alerts (every open item with a date or a `⏰`, and a ticked repeating
    item's next repeat): its title, its alert's time and a link to its list, which names the vault
    and the list's path;
  - the vault's name, in the calendar's name;
  - only if risk 2 or 4 fails on floating time: the device's time zone, on the calendar.

  Every request carries the user name and app password. At sign-in it lists the names of the
  account's calendars, to find its own. After that it reads,
  writes and deletes only in the calendar the user chose. That is all it sends, and it sends
  nothing to any other server. The README discloses it, as Obsidian's developer policies require,
  and a comment on #321 records this agreement before any code that sends is built, as the step
  one design's privacy rule asks.
- **Docs updated for this feature:**
  - the README: its "Private" line, the network disclosure, that calendar alerts need a CalDAV
    account (the developer policies' "Disclosures"), and "disconnect Calendar sync before turning
    off or uninstalling PrinceLists" and "tick repeating items with a time in PrinceLists" in Good
    to know;
  - `SECURITY.md`: notes optional HTTPS CalDAV traffic, per-device `secretStorage` passwords, and
    the `requestUrl` redirect trust model (the entered server is trusted not to redirect
    credentials elsewhere);
  - AGENTS.md's list of runtime dependencies;
  - the step one design's "At a glance", reminders and privacy passages; its "Editing", where the
    date selector sets the When and its Clear removes it; its clicks outside a popover,
    which the date selector joins and where the date picker and its `:open` check go; and
    its "Item actions", whose menu gains "Remove time" and whose "Set date…" opens the date
    selector;
  - the select-several design's menu, which gains "Remove time", and its date actions, which move
    or remove `⏰`, and its "Set date…", whose date input, Cancel and Set give way to the month grid;
  - the step two design: the card's When, which opens the date selector, and the picker's Clear,
    which goes ("Setting a When" and its risk 5, `<input type="date">`); the order of fields on a
    line, which gains `⏰`; the Schedule's order within a group, which now sorts by reminder time; and Find, which matches `⏰`
    as written;
  - the repeating items design's "Coming back", which moves `⏰`; "A popover", whose reason names
    the card's date input; "Setting a repeat", where "Remove
    time" comes between Remove date and "Repeat…"; and "The order on a line with everything", which
    gains `⏰` between the `✔` marks and the Tasks fields;
  - the `list-desktop` picture scene, which glides to the date input, and the README picture it
    takes, which shows the date selector;
  - the find highlight design's "Not the When", which gains the `⏰` field.

## Non-goals

- Google Calendar and Outlook at launch; each needs its own sign-in (OAuth for Google, with
  Google's review of a public app; Microsoft Graph for Outlook).
- Changes made in the calendar flowing back to the list.
- More than one reminder per item, alerts that repeat until the item is ticked, or alerts inside
  Obsidian.

## Anti-goals

A duplicate alert, a missing alert for a reminder the vault holds, an alert for an item ticked on a
device that reaches the calendar, the password in the vault, or any request while the calendar is
off. Any of these is a failure even if the rest works, apart from the cases the edge cases accept:
5, 16, 17, 21, 25, 26, 27, 29 and 31, and the failures a notice reports: a rejected password or
missing stored credentials (18), a deleted calendar (19), a refused event and a refused calendar
listing (Requests).

## Risks to check before building

1. **Phones and the build.** tsdav over a `requestUrl`-backed `fetch`, doing `PROPFIND`, `REPORT`,
   `MKCALENDAR`, `GET`, `PUT` and `DELETE` to iCloud, on desktop Obsidian, an iPhone and the
   Android emulator. Plain `requestUrl` has done `PROPFIND` and `PUT` from desktop Obsidian, not
   yet from a phone. Also:
   - iCloud honors `If-Match` and `If-None-Match: *`, and keeps the calendar at the address
     `MKCALENDAR` chose;
   - whether `requestUrl` follows redirects, and if so whether it sends the `Authorization` header
     to another host or over plain `http://`, which `obsidian.d.ts` doesn't say;
   - whether a build with tsdav bundled (its `debug` reads `localStorage`, and `xml-js`'s `sax`
     asks for Node's `stream`) passes `npm run lint` and the directory's scanner, and loads on both
     phones;
   - the date selector on an iPhone, an iPad and Android: whether the time input's wheel or
     list fires a `change`, and so a write, on every tick or once; whether the modal and the popover
     stay open while it shows; and whether `navigator.language` names the device's region on each
     platform, desktops included, with `getWeekInfo()` or `weekInfo` there.

   **Checked (2026-12-03):**
   - **Build and scanner:** a bundle with `tsdav@^2.5.2` and `ical.js@^2.2.1` (648 KB) passed
     `npm run lint`, `npm run build`, `npm test`, CodeQL and the Obsidian directory scanner with 0
     errors and 0 new warnings (0 Node built-in `require()` calls in `main.js`; 1 `localStorage`
     reference inside `debug`). It loaded cleanly on macOS, iOS and an Android 16 emulator.
   - **iCloud CalDAV through tsdav over `requestUrl`:** all 13 spike checks passed on macOS desktop
     (33 requests, slowest 494 ms) and iPhone iOS (33 requests, slowest 546 ms). Discovery named
     `caldav.icloud.com` and `*-caldav.icloud.com`. `MKCALENDAR` returned `201` and stayed at its
     chosen URL with `VEVENT` only; `If-None-Match: *` returned `201` with `ETag`, then `412` on a
     duplicate; `If-Match` update returned `204`, then `412` with the stale `ETag`; `REPORT`
     (`useMultiGet: false`), `DELETE` (`204` then `404`), and >75-octet folded Unicode/escaped
     summaries all passed. Check 11 (deleted event): `PUT` with `If-Match` returned `412` and
     `DELETE` returned `404`. Check 12 (after `DELETE` calendar `204`): depth-0 `PROPFIND` `404`,
     `PUT` `404`, `REPORT` `404`, `DELETE` `204`. Check 13 (SHA-256 `crypto.subtle.digest`) gave
     the same hex on macOS, iOS and Android 16. Authenticated iCloud requests on Android were not
     checked (no credentials on the emulator).
   - **Redirects:** one plain-`http://` cross-host `302` on macOS desktop (`127.0.0.1` to
     `localhost`) showed `requestUrl` following the redirect and forwarding `Authorization` (`200`
     with `Authorization` present). An `https://` to `http://` check via `httpbin.org` returned
     `404` (not checked); mobile redirect checks were not run. Accepted as an Obsidian platform
     limitation **(owner, 2026-12-03)**.
   - **Date selector and locale:** `navigator.language` carried a region and `getWeekInfo()` existed
     on macOS (`en-GB`, `firstDay=1`), iOS (`en-GB`, `firstDay=1`) and Android 16 (`en-US`,
     `firstDay=7`). The `DropdownComponent` fired one `change` per pick on macOS and iOS. iPad,
     Windows and Linux were not checked.
2. **iCloud's storage:** whether it keeps a floating-time event and alerts at local time on the
   phone, and whether Apple's apps keep the alarm's `UID` when the user dismisses or snoozes it.

   **Checked (2026-12-03):** `GET` after create on macOS and iOS confirmed iCloud keeps floating
   `DTSTART` (no `TZID`, no `Z`), `TRANSP:TRANSPARENT`, and the `VALARM` `UID`. Live cross-zone
   alert delivery, snooze, dismiss and move on an iPhone were not checked yet (deferred to testing
   the built feature in a test vault; **owner, 2026-12-03**).
3. **Changes written outside Obsidian:** whether iCloud Drive or Syncthing changes reach the
   metadata cache's `changed` while Obsidian is open, on desktop and on a phone.

   **Checked (2026-12-03):** on macOS desktop, an edit written outside Obsidian fired
   `metadataCache.changed` within seconds; long-idle desktop, iCloud Drive and Syncthing were not
   checked. On iOS, Obsidian Sync deletes fired `vault.delete`, while `visibilitychange` did not
   fire on Home-screen background and return (on Android 16 `visibilitychange` fired `hidden` then
   `visible`, and on macOS it fired `hidden`). Plan 3 adds `window` `focus` and `pageshow`
   alongside `visibilitychange` for resume catch-up.
4. **Other servers:** Fastmail and Nextcloud accept `MKCALENDAR` at a chosen address, floating
   times and conditional requests.

   **Checked (2026-12-03):** not checked yet (no local Docker daemon running for Nextcloud and no
   Fastmail test account at hand); Plan 3 covers CalDAV protocol behavior with an in-memory mock
   CalDAV server in Vitest, with live Nextcloud and Fastmail checks deferred until a container or
   test account is at hand.
5. **Paths in two Unicode forms:** whether a list whose name has an accented letter reaches the
   vault in the same form on macOS, iOS, Android and Windows through Sync. The path is in every ID,
   and AGENTS.md forbids `String.prototype.normalize` in `src/`, so two forms would give two sets
   of events that never delete each other's.

   **Checked (2026-12-03):** passed on macOS and iOS through Obsidian Sync. Both a composed file
   (`Café.md`, `U+00E9`) and a decomposed file (`Crème.md`, `e` + `U+0300`) were exposed by
   Obsidian's `file.path` in NFC (`é=U+00E9`, `è=U+00E8`) identically on macOS and iOS. Android and
   Windows were not checked.

**The risk checks come first, before any task that depends on them (call).** The tasks that touch
neither the network nor a phone's time input (reading and showing `⏰`, the Schedule's order,
moving it with the When, the default hour and "Remove time") may be built beside them; the date selector
waits for risk 1's results on it. The builder prepares each check; risk 1 runs on an iPhone and the
emulator, its date selector part also on an iPad, and risk 4 on a Nextcloud the builder runs
locally and on Fastmail where an account is at hand.

- **Risk 1 fails for tsdav:** CalDAV is written by hand over `requestUrl`. **Fails for
  `requestUrl` itself on a phone over `https://`:** the design stops and goes back to the owner.
  Desktop cross-host redirect forwarding was accepted as an Obsidian platform limitation **(owner,
  2026-12-03)**; mobile and `https://`-to-`http://` redirects were not checked.
- **Risk 1 finds no region in `navigator.language` on a platform:** the week starts on Monday
  there, as for a device that names none **(call)**.
- **Risk 2 or 4 fails on floating time:** each event carries the time zone the calendar was created
  with, stored on the calendar itself (`calendar-timezone`), not in `data.json`, so every device
  writes the same one **(call)**.
- **Risk 4 fails on `MKCALENDAR`:** sign-in on that server offers only an existing calendar and
  says plainly that PrinceLists will manage everything in it, so the user gives it one of its own
  **(call)**.
- **Risk 2 fails on the alarm's `UID`, risk 3 fails on a desktop, or risk 5 finds two forms:** the
  design comes back to the owner. For risk 3 the start and phone checks don't cover a desktop that
  stays open for days; for risk 5 the fix is an exception to the `normalize` rule for IDs only,
  which is the owner's.

## Left to the builder

The date selector's layout, the notices' wording, the record's format, and how the code
splits across `src/core`, `src/obsidian` and `src/view`, with the parsing, the ID, what a file asks
for and the difference a check sends in `src/core` and unit-tested.

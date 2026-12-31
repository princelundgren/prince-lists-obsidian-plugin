# PrinceLists: instructions for coding agents

These instructions are for any coding agent working in this repository (Claude Code, Codex, Copilot,
Cursor and others), and they hold for human contributors too. They adapt the `AGENTS.md` that ships
with [obsidianmd/obsidian-sample-plugin](https://github.com/obsidianmd/obsidian-sample-plugin) to
this project.

## Project overview

- **An Obsidian community plugin** that shows plain Markdown notes as todo lists. It's written in
  TypeScript and bundled to `main.js`, which Obsidian loads.
- **Targets:** Obsidian on desktops (macOS, Windows, Linux), tablets (iPadOS, Android) and phones
  (iOS, Android). `isDesktopOnly` is `false`.
- **Release artifacts:** `main.js`, `manifest.json` and `styles.css`.
- **Read before working:**
  - [The design](docs/superpowers/specs/2026-10-20-prince-lists-design.md) says what the plugin does
    and why, and [step two's design](docs/superpowers/specs/2026-10-27-prince-lists-step-2-design.md)
    adds what step two builds. [Notes in one editor](docs/superpowers/specs/2026-10-29-notes-in-one-editor-design.md)
    replaced step two's block-at-a-time notes. [Filtering by tag](docs/superpowers/specs/2026-11-07-tag-filter-design.md)
    shows items' tags on rows and cards, and filters a list and the Schedule by them,
    [match any](docs/superpowers/specs/2026-12-31-tag-match-any-design.md) shows the items with any
    of the lit tags, and
    [inherited tags](docs/superpowers/specs/2026-11-15-inherited-tags-design.md) makes a list's and a
    heading's tags count for their items, and [tag from menus](docs/superpowers/specs/2026-11-16-tag-from-menus-design.md)
    sets them from the heading's and the list's menus and beside the list's title. [Selecting several rows](docs/superpowers/specs/2026-11-07-select-several-design.md)
    acts on many items and headings at once, and [tagging a selection](docs/superpowers/specs/2026-11-12-select-tags-design.md)
    adds and removes a tag on all of them. [Repeating items](docs/superpowers/specs/2026-11-13-repeating-items-design.md)
    are done until their next date, then come back. [Highlighting what Find finds](docs/superpowers/specs/2026-11-27-find-highlight-design.md)
    colors the words Find matches. [Text between items](docs/superpowers/specs/2026-12-02-text-in-lists-design.md)
    makes a paragraph among the items a text that can be edited and dragged.
    [Calendar reminders](docs/superpowers/specs/2026-12-01-calendar-reminders-design.md) put the
    items with a date in a CalDAV calendar that alerts you,
    [Google Calendar sync](docs/superpowers/specs/2026-12-04-google-calendar-design.md) adds
    OAuth-backed Google Calendar support behind the same interface,
    [Schedule calendar](docs/superpowers/specs/2026-12-06-schedule-calendar-design.md) adds a
    month calendar above the Schedule list and groups it into Overdue, Today and Upcoming,
    [Keyboard navigation](docs/superpowers/specs/2026-12-06-keyboard-navigation-design.md) adds
    roving focus, arrow navigation and row shortcuts to the list view,
    [Embedded list cards](docs/superpowers/specs/2026-12-06-embedded-list-cards-design.md) brings
    full item cards, the desktop right-click menu and the Insert embedded list command to
    `princelists` code blocks,
    [Gallery view](docs/superpowers/specs/2026-12-07-gallery-view-design.md) adds a
    frontmatter-persisted picture gallery toggle to lists,
    [Card animations](docs/superpowers/specs/2026-12-09-card-animations-design.md) adds
    smooth open and close animations to inline cards and the gallery modal,
    [Move actions and clipboard](docs/superpowers/specs/2026-12-10-move-and-clipboard-design.md)
    adds single-item Move to…, cross-list Move to list…, and Cut/Copy/Paste across the
    list view, top-level embedded blocks and mobile,
    [View-only sort](docs/superpowers/specs/2026-12-10-view-sort-design.md) adds a view-only Sort
    control to the list view's filter row,
    [Schedule note](docs/superpowers/specs/2026-12-10-schedule-note-design.md) opens the
    Schedule from a vault note with `princelists: schedule` in its frontmatter,
    [Share](docs/superpowers/specs/2026-12-10-share-design.md) shares a list, section, selection,
    item or the Schedule as clean plain text via the system share sheet or clipboard, and
    [Table editor](docs/superpowers/specs/2026-12-10-table-editor-design.md) edits GFM tables
    inline in the notes with cells, plus buttons, drag handles and menus.
    - Decisions marked **(owner)** are the maintainer's. Don't change one without an issue the
      maintainer agrees to.
    - Decisions marked **(call)** are open to a better argument.
  - The plans in `docs/superpowers/plans/` give the tasks, with exact interfaces and tests. The
    latest ones for the plugin are
    [the card's tag popover](docs/superpowers/plans/2026-11-12-card-tag-popover.md),
    [tagging a selection](docs/superpowers/plans/2026-11-12-select-tags.md),
    [repeating items](docs/superpowers/plans/2026-11-13-repeating-items.md),
    [repeating items coming back](docs/superpowers/plans/2026-11-14-repeating-items-come-back.md),
    [inherited tags](docs/superpowers/plans/2026-11-16-inherited-tags.md),
    [tag from menus](docs/superpowers/plans/2026-11-16-tag-from-menus.md),
    [overdue dates](docs/superpowers/plans/2026-11-26-overdue-dates.md),
    [date colors](docs/superpowers/plans/2026-11-27-date-colors.md),
    [star color](docs/superpowers/plans/2026-11-27-star-color.md),
    [settings sections](docs/superpowers/plans/2026-11-27-settings-sections.md),
    [upcoming color](docs/superpowers/plans/2026-11-27-upcoming-color.md),
    [find highlight](docs/superpowers/plans/2026-11-27-find-highlight.md),
    [text between items](docs/superpowers/plans/2026-12-02-text-in-lists.md),
    [the reminder field](docs/superpowers/plans/2026-12-01-reminder-field.md),
    [the date selector's month grid](docs/superpowers/plans/2026-12-01-date-selector-grid.md),
    [calendar risk checks](docs/superpowers/plans/2026-12-01-calendar-risk-checks.md) (a spike
    that never merges and whose tasks don't each open a pull request),
    [calendar sync and alerts](docs/superpowers/plans/2026-12-03-calendar-sync.md),
    [Google Calendar sync](docs/superpowers/plans/2026-12-04-google-calendar.md) and
    [table editor](docs/superpowers/plans/2026-12-10-table-editor.md) and
    [match any lit tag](docs/superpowers/plans/2026-12-31-tag-match-any.md), and
    [picture tooling](docs/superpowers/plans/2026-10-30-picture-tooling.md) covers the
    README's and the listing's pictures. Implement a task as written, one task per pull request.
  - [CONTRIBUTING.md](CONTRIBUTING.md) covers the pull request process.

## Rules that are never broken

- **Everything here is public:** files, commit messages, and pull request and issue text. State
  the requirement and its reason. Never write personal details, yours or the maintainer's
  (vaults, notes, machines, accounts, other projects, history), or anything from an employer's
  work.
- **Documented Obsidian APIs only.**
  - Check `node_modules/obsidian/obsidian.d.ts` and [docs.obsidian.md](https://docs.obsidian.md)
    before using an API.
  - No monkey-patching, no private APIs (`(app as any)…`), and no reaching into Obsidian's own DOM.
    The one exception is a drag over the Files panel: `src/view/files-drop.ts` reads which file a row
    is for, and highlights the row ("Dragging items onto a list in the Files panel" in the design).
  - If no documented route exists, stop and raise it in the issue or the pull request. Don't
    work around it.
- **Never rewrite a list file.**
  - An edit replaces only the lines it concerns. Every byte outside those lines stays as it was.
  - It keeps the file's line endings and whether it ends with a newline. A line that moves off
    the end takes the file's usual ending, and the new last line takes the old last line's ending.
    In a file without a final newline, empty lines an edit would leave at the end go.
  - Never call `String.prototype.normalize` in `src/`. Tests may, to build NFD input.
  - Never re-serialize the frontmatter: no `fileManager.processFrontMatter`.
- **No background writes.** Write a file only in response to a user action: in the view, or a
  command, ribbon icon or menu item such as New list. Never write on open, close or a timer, except
  that a repeating item comes back on its next date (the repeating items design, "Coming back").
- **No telemetry of any kind, and no network requests** unless one is agreed on in an issue first
  (the design's privacy rule). Obsidian's developer policies require any network use to be
  disclosed in the README. A picture linked from the web in a rendered note loads through
  Obsidian's renderer, as in any note; that is decided and disclosed in the README (the design's
  privacy rule).
- **It must work on mobile:** no Node.js or Electron APIs in `src/`.
- **Every device, in design and in testing.** Each target above is a device a user has.
  - A design says how its change looks and works on a desktop, a tablet and a phone: where it
    opens, its touch targets, the keyboard, the on-screen keyboard and screen readers. A design
    that leaves a device out says why.
  - Check a change a user can see or use by hand on as many targets as you can reach, each OS and
    each of desktop, tablet and phone; a simulator or emulator counts. The pull request names the
    ones checked and the ones left, and the maintainer checks the rest before it merges. A change
    with nothing to see or use, such as docs, tests or CI, needs no device check.
- **Styling:** use only Obsidian's CSS variables and its built-in icons (`setIcon`, Lucide). Never
  hard-code colors. No `:has()`: the directory's review warns it's slow. Mark the element with a
  class instead (#164, #302). A test checks.
- **Listeners:**
  - Workspace, vault, metadata cache, `window` and `document` listeners go through
    `registerEvent` or `registerDomEvent`, so the plugin unloads cleanly.
  - The view's own elements use one delegated listener per container.
- **Interface text** is in sentence case.
- **README.md keeps each paragraph and list item on one line.** Obsidian's plugin browser shows
  every line break in it, so a wrapped paragraph breaks mid-sentence there. The docs check flags
  one.
- **Stable IDs:** never change the plugin `id` (`princelists`), command IDs or the view type once
  they're released.
- **No default hotkeys** on commands (Obsidian's plugin guidelines).
- **Dependencies:** no UI framework. The runtime dependencies are `commonmark`,
  `@codemirror/lang-markdown` and `@lezer/markdown` for the notes editor, and `ical.js` and
  `tsdav` for calendar reminders. Adding one needs an issue
  or a plan task that names it. The design allows one small drag library if touch dragging needs it.
  A bump of either editor package reruns the notes design's risk 1: the packages they need from
  Obsidian must ship with Obsidian at `minAppVersion`.
- **`minAppVersion`:** using an API whose `@since` is newer than `minAppVersion` in
  `manifest.json` means raising it. Say so in the pull request.
- **Code style:** follow `.editorconfig`: tabs and single quotes in code. Snippets in the plan
  show the logic, not the formatting.

## Commands

The docs check needs only Node.js 26 or later, and CI runs it:

| Command | What it does |
|---|---|
| `node scripts/check-docs.mjs` | Check the docs for British spellings, the letters a-ring, a-umlaut and o-umlaut, home-directory paths, broken links, README paragraphs split over lines, and `THIRD_PARTY_NOTICES` package versions |
| `node scripts/check-docs.mjs --pr-title="<title>" --pr-body-file <file>` | Also check a pull request's title, and its description saved in `<file>`: the template's five parts, 400 words at most |
| `node --test scripts/check-docs.test.mjs` | Run the docs check's tests |

The project's npm commands:

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Build in watch mode |
| `npm run build` | Type-check and build `main.js` for production |
| `npm test` | Run the unit tests (vitest) |
| `npm run lint` | ESLint with `eslint-plugin-obsidianmd`, Obsidian's own lint rules for plugins. Any warning fails it |
| `npm run install-vault -- <path>` | Copy the build into a vault's `.obsidian/plugins/princelists/` |

The README's pictures and the community listing's screenshots are taken in a copy of the demo
vault, `vaults/demo/`. Never open `vaults/demo/` itself in Obsidian, which rewrites a vault's
workspace files when it opens it. These need Node.js 26 or later too:

| Command | What it does |
|---|---|
| `node scripts/pictures/demo-vault.mjs <folder> [--theme dark\|light] [--today YYYY-MM-DD]` | Copy `vaults/demo/` into `<folder>`, its dates moved from the day they were written for to today. It writes only into a folder with no notes or an earlier copy, never through a linked `.obsidian/`, and keeps `.obsidian/plugins/` |
| `node scripts/pictures/demo-vault.mjs <vault> --into-vault [--today YYYY-MM-DD]` | Refresh `PrinceListsDemo/` (from `vaults/demo/`, without `.obsidian/`) and `PrinceListsTests/` (from `vaults/tests/`) inside an existing test vault, leaving its other files and settings untouched |
| `node --test "scripts/pictures/*.test.mjs"` | Run the picture scripts' tests. Quote the glob so Node expands it in every shell |
| `node scripts/pictures/shoot.mjs --port <port> --out <folder> <scene>...` | Take the named scenes in `scripts/pictures/scenes/` from a demo vault that Obsidian has open with a DevTools port, writing each as `<scene>.webp` or `<scene>.gif` in `<folder>`, and `list-desktop` also as a WebM, which isn't committed. It needs `cwebp` and `ffmpeg` (with `libvpx-vp9` for the WebM), and stops unless the vault is a copy in the scene's theme with "Native menus" off |
| `node scripts/pictures/shoot.mjs --port <port> --out <folder> --desktop` | Take every scene that isn't a phone's, in name order, the same way |
| `node scripts/pictures/push-vault.mjs --port <port> <folder>` | Write the copy in `<folder>` and the build into the vault Obsidian has open on an emulator, after removing everything in it but its plugins. It stops if the open vault has notes and isn't a copy |
| `node scripts/pictures/run-in-obsidian.mjs --port <port> <file.js> [<argument>]` | Run `<file.js>` as the body of an async function in the Obsidian page on a DevTools port, with `ARG` set to `<argument>`, and print what it returns: a string as it is, anything else as JSON, and nothing when it returns nothing. It's for checks by hand in a copy of the demo vault. The file must call only what `obsidian.d.ts` documents (Layout, `scripts/`). Obsidian must answer within 15 seconds |

To make a demo vault: close an earlier copy in Obsidian if it's open, run the copy script, then
`npm run build` and `npm run install-vault -- <folder>`. The first time, open the folder in
Obsidian with "Open folder as vault", trust it and turn on PrinceLists. After that,
`obsidian://open?path=<absolute path to the folder's Groceries.md, URI-encoded>` opens it.

To take pictures, quit Obsidian, then start it with a DevTools port: on macOS
`open -a Obsidian --args --remote-debugging-port=<port>`, on Windows and Linux Obsidian's
executable with the same flag. A DevTools port lets any program on the machine control Obsidian,
with Node.js access, so open only the demo vault while it's on, in Obsidian's only window, and quit
Obsidian when the pictures are done.

The phone pictures, `tick-and-drag` and the `phone-` scenes, run on an Android emulator with Obsidian
installed. The first time, make a new vault in Obsidian there and turn on community plugins. Then
each time, with `adb`:

1. Forward the port: `adb shell pidof md.obsidian`, then
   `adb forward tcp:<port> localabstract:webview_devtools_remote_<pid>`.
2. Make a dark copy, the theme of every phone scene, and run `push-vault.mjs` on it.
3. Restart Obsidian, so it reads the files: `adb shell am force-stop md.obsidian`, then
   `adb shell am start -n md.obsidian/.MainActivity`. After the first push, trust the vault there.
4. For `tick-and-drag`, which types, turn off the on-screen keyboard, which would shrink the page:
   `adb shell ime disable <id>` for each keyboard `adb shell ime list -s` names.
5. Forward the port again, since the pid changed, and run `shoot.mjs` on it.
6. Turn the keyboards back on: `adb shell ime enable <id>` for each, then `adb shell ime set <id>`
   for the one that was in use.

The forward gives any program on the machine the same control as a DevTools port, so keep only the
demo vault on the emulator and end it with `adb forward --remove tcp:<port>`.

## Layout

- **`src/main.ts`:** the plugin lifecycle only (load, unload, registering things).
- **`src/core/`:** pure TypeScript with no Obsidian imports: the line model, item lines, the
  archived rule, parsing and edits. Every change here comes with unit tests.
- **`src/obsidian/` and `src/view/`:** the Obsidian glue and the user interface.
- **`tests/`:** vitest tests and Markdown fixtures. They run in Node; a test file that needs a DOM
  starts with `// @vitest-environment jsdom`, and stands in for what jsdom lacks, such as Obsidian's
  `el.win` and the CSS Custom Highlight API.
- **`vaults/demo/` and `vaults/tests/`:** `vaults/demo/` is the demo vault the pictures are taken
  in (made-up lists, notes and pictures); `vaults/tests/` holds focused manual test lists for each
  feature. The docs check reads their notes like any other doc.
- **`docs/listing/`:** the community listing's screenshots, which the release step regenerates on UI
  or design changes and the maintainer uploads from. The listing takes at most five desktop and five
  phone shots.
- **`scripts/`:** Node scripts that aren't part of the plugin, such as the docs check. Its
  `node:test` tests sit beside it, outside `tests/`, because vitest collects the test files there.
  `scripts/pictures/` copies the demo vault and takes the README's stills and GIFs, a WebM of
  `list-desktop`, and the listing's screenshots, one scene module per picture in `scenes/`. A scene
  that changes a note or PrinceLists' settings puts them back when it ends. The scripts reach
  Obsidian through its `app` global, calling only what `obsidian.d.ts` documents. They read the page
  only to find elements, where they are, which folders are open and whether it's a phone's, act
  through DevTools input events, and add only what screenshots leave out, the drawn pointer and the
  picture a mouse drag carries (`pointer.mjs`) and the window's buttons on a Mac
  (`window-buttons.mjs`), and a listing shot's caption (`caption.mjs`). The folder also holds `run-in-obsidian.mjs`, which runs a check by
  hand as page JavaScript. A check file calls only what `obsidian.d.ts` documents, and reads only
  PrinceLists' own view, never Obsidian's.
- **File size:** keep each file under about 300 lines; split by responsibility.

## Working on a change

- **Start from an issue or a plan task,** except for small fixes, and read the design section it
  touches.
- **In `src/core/`, write the failing test first,** then the code.
- **Before opening a pull request:**
  - `npm run lint`, `npm run build` and `npm test` pass.
  - The Obsidian review check, the community directory's own scanner, passes, and a warning it
    puts on a changed line is fixed where it can be.
  - The docs check passes, on the docs and on the title and description (see Commands).
  - The template's five parts are filled in, in 400 words or fewer.
  - Each commit does one thing, with a message that says what and why. A commit over about 300
    changed lines is one mechanical change, or no part of it could pass lint, build and tests
    alone, and the description says why. `package-lock.json`, `.snap` files and a merge of the base
    branch don't count, and a deleted file counts as one line.
- **Keep the design true.** If a change makes the design describe something that's no longer so,
  update the design in the same pull request. If the code looks wrong against the design, raise it
  instead of rewriting the design.
- **Keep the rest of `docs/` true too.** A change that makes a doc there untrue updates it in the
  same pull request.
- **Manual checks run in a test vault,** never in a vault with real notes.
- **Never commit** `main.js`, `node_modules/` or secrets.

## Releases

Only the maintainer releases.

1. **Check the pictures and the README, in the pull request that bumps the version.**
   - If any pull request since the last tag changed the UI or design, regenerate **all** README
     pictures, GIFs and `docs/listing/` shots (both `--desktop` and the phone scenes) with the
     scripts rather than picking scenes by hand, since subtle UI changes are easy to miss across
     scenes. The README loads its pictures from `main`, so a retake shows there once it merges.
   - Compare each retaken GIF's last frame with its alt text in the README. A GIF that scrolls
     a fixed distance can stop short of what the alt text says once the demo vault grows.
   - Compare the README's text (Full feature list, Good to know, Quick start) with the pull requests
     merged since the last tag.
2. **Bump the version in a pull request.** Set `minAppVersion` in `manifest.json` if it changes,
   then run `npm version patch|minor|major --no-git-tag-version`. That updates `package.json`,
   `package-lock.json`, `manifest.json` and `versions.json`.
   - Write the release notes before it merges. From the merge until the release is published, the
     directory finds no release for `manifest.json`'s version and shows an error, so merge, tag and
     publish follow each other.
3. **Tag after the merge.** Tag that commit on `main` with exactly the version (`x.y.z`, no `v`)
   and push the tag. The release workflow waits for the maintainer's approval in the `release`
   environment, stops if the tag isn't `manifest.json`'s version, then builds a draft release with
   an attestation.
4. **Publish.** The maintainer adds the release notes to the draft, reviews it and publishes it,
   then uploads any changed `docs/listing/` shot to the listing.
5. **Read the directory's review.** The directory checks for new releases periodically and
   reviews each one. To see the review now, the maintainer signs in at
   [community.obsidian.md](https://community.obsidian.md), opens PrinceLists, selects **Check for
   new releases** in its **...** menu, then reads the results. An error is fixed in a patch
   release, from step 1, and a warning where it can be. A recommendation the README's "Good to
   know" already discloses stays.

Agents never push to `main`, push tags or publish releases. An agent merges a pull request only
when the maintainer asks it to, once its checks pass and the automated review is read.

### Release notes

The notes live only in the GitHub release, and are written for people using the plugin. Leave out a
section with nothing in it, and any change they wouldn't notice, such as docs, tests or tooling.

```markdown
One sentence on what this release gives you.

**Before you update:** only when something needs it, such as a new minimum Obsidian version.

### New
- What you can now do (#123)

### Improved
- What works better (#123)

### Fixed
- What no longer goes wrong (#123)
- What's gone, and why (#123)

**Install:** in Obsidian, go to Settings → Community plugins → Browse and search for PrinceLists, or open its [listing](https://community.obsidian.md/plugins/princelists).

**Install by hand instead:** put `main.js`, `manifest.json` and `styles.css` in `<vault>/.obsidian/plugins/princelists/`, replacing any old files, then reload Obsidian or turn PrinceLists off and on.

The files carry a build attestation: `gh attestation verify main.js --repo princelundgren/prince-lists-obsidian-plugin`
```

## References

- [Obsidian plugin docs](https://docs.obsidian.md/Plugins/Getting+started/Build+a+plugin)
- [Plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines)
- [Developer policies](https://docs.obsidian.md/community-directory/developer-policies)
- [Obsidian's ESLint plugin](https://github.com/obsidianmd/eslint-plugin)

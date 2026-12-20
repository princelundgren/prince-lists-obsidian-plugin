import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { TAG_COLORS } from '../src/core/tag-color';
import { THEME_COLORS } from '../src/core/theme-color';
import { findHardCodedColors, stripCssCommentsAndStrings } from './styles-check';

const styles = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test('styles.css has no :has(), which the community directory review warns against', () => {
	expect(stripCssCommentsAndStrings(styles)).not.toMatch(/:has\(/i);
});

test('styles.css has no hard-coded colors', () => {
	expect(findHardCodedColors(styles)).toEqual([]);
});

test.each(THEME_COLORS)('styles.css gives the star a color for %s', (color) => {
	expect(styles).toContain(`.princelists-star-color-${color} {`);
});

test.each(TAG_COLORS)('styles.css gives tags a style for %s', (color) => {
	expect(styles).toContain(`\n.princelists-tag-color-${color} {`);
});

test('styles.css keeps Obsidian\'s tag colors with a hairline outline on card and popover chips by default', () => {
	const rule = styles.match(/\.princelists-tag-color-none \.princelists-card-tag,\n\.princelists-tag-color-none \.princelists-selection-tag \{([^}]*)\}/)?.[1];
	expect(rule).toContain('color: var(--tag-color);');
	expect(rule).toContain('background-color: var(--tag-background);');
	expect(rule).toContain('border: var(--border-width) solid var(--background-modifier-border);');
});

test('styles.css lays the settings preview out under its name', () => {
	expect(styles).toContain('.princelists-settings-preview {');
});

test('styles.css stretches the settings preview across the row when Obsidian stacks it', () => {
	const rule = styles.match(/\.princelists-settings-preview > \.princelists-settings-preview-rows \{([^}]*)\}/)?.[1];
	expect(rule).toContain('align-self: stretch;');
});

test('styles.css colors what Find matches with the theme\'s highlight', () => {
	const rule = styles.match(/::highlight\(princelists-find\) \{([^}]*)\}/)?.[1];
	expect(rule).toContain('background-color: var(--highlight-background);');
});

test('styles.css colors what Find matches in the notes editor with the same highlight', () => {
	const rule = styles.match(/\.princelists-find-match \{([^}]*)\}/)?.[1];
	expect(rule).toContain('background-color: var(--highlight-background);');
});

test('styles.css lets a strip tag wider than the strip wrap, past Obsidian\'s nowrap on buttons', () => {
	const rule = styles.match(/\nbutton\.princelists-strip-tag \{([^}]*)\}/)?.[1];
	expect(rule).toContain('white-space: normal;');
	expect(rule).toContain('overflow-wrap: anywhere;');
});

test('styles.css keeps a desktop card\'s buttons, and the popover floating from them, clear of the floating "+"', () => {
	const rule = styles.match(/\.princelists-has-floating-add:not\(\.princelists-is-mobile\) \.princelists-card-tools \{([^}]*)\}/);
	expect(rule?.[1]).toContain('scroll-margin-bottom: calc(var(--size-4-4) + var(--size-4-12) + var(--view-bottom-spacing, 0px) + var(--princelists-status-bar-room, 0px));');
});

test('styles.css keeps every icon button\'s own padding on a tablet, past Obsidian\'s padding for a tablet\'s buttons', () => {
	const icons = styles.match(/\/\* Icon buttons on the view's own background[^*]*\*\/\n([^{]*)\{/)?.[1] ?? '';
	const buttons = [...icons.matchAll(/^button\.[\w-]+/gm)].map(([selector]) => selector);
	const tablet = styles.match(/\n((?:\.princelists-is-mobile button\.[\w-]+(?:,\n| ))+)\{\n\tpadding: var\(--size-2-2\);/)?.[1] ?? '';
	expect(buttons.length).toBeGreaterThan(0);
	for (const button of [...buttons, 'button.princelists-block-trash']) expect(tablet).toContain(`.princelists-is-mobile ${button}`);
	const card = styles.match(/\.princelists-is-mobile \.princelists-card-buttons button,\n\.princelists-is-mobile \.princelists-format-bar button \{([^}]*)\}/)?.[1];
	expect(card).toContain('padding: var(--size-2-3);');
});

test('styles.css draws a text and its editor in the normal color, starting where an item\'s title starts', () => {
	const rule = styles.match(/\.princelists-text,\n\.princelists-text-editor \{([^}]*)\}/)?.[1];
	expect(rule).toContain('color: var(--text-normal);');
	expect(rule).toContain('calc(var(--checkbox-size) + var(--size-4-2))');
});

// A phone's long press would select a word in a text, which cancels the drag a hold starts.
test('styles.css lets a hold on a text select nothing, as on a row', () => {
	const selectors = styles.match(/\n([^{}]*)\{\n\t-webkit-user-select: none;/)?.[1];
	expect(selectors?.split(',').map((selector) => selector.trim())).toContain('.princelists-text');
});

// Obsidian styles its editors and rendered blocks only inside its own views; without these a text's
// editor takes CodeMirror's monospace font and padding, and a table or code in a text is drawn bare.
test('styles.css gives a text\'s editor the notes editors\' look, and a text the notes\' tables and code', () => {
	const shared = (selector: string) => styles.match(new RegExp(`(?:^|\\n)([^{}]*\\.princelists-card-notes ${selector},\\n[^{]*)\\{`))?.[1] ?? '';
	for (const part of ['.cm-scroller', '.cm-content', '.cm-line', '.cm-focused', '.cm-placeholder']) {
		expect(shared(part)).toContain(`.princelists-text-editor ${part}`);
	}
	for (const part of ['table', 'th', 'code', 'pre', 'pre code']) {
		expect(shared(part)).toContain(`.princelists-text ${part}`);
		expect(shared(part)).toContain(`.princelists-text-editor ${part}`);
	}
});

test('styles.css zeroes the margin on a text\'s own paragraph without affecting embeds inside it', () => {
	const rule = styles.match(/(?:^|\n)\.princelists-text > p \{([^}]*)\}/)?.[1];
	expect(rule).toContain('margin: 0;');
	expect(styles).not.toMatch(/\.princelists-text\s+p\b/);
});

// On a pure black theme a tag's faint fill vanishes; its edge is what shows.
test('styles.css outlines every tag pill, the strip\'s and a title\'s tags by default and lets Tag color override them', () => {
	const edge = 'var(--princelists-tag-border-width, var(--border-width)) solid var(--princelists-tag-border-color, var(--background-modifier-border))';
	const pill = styles.match(/\n\.princelists-tag \{([^}]*)\}/)?.[1];
	const strip = styles.match(/\nbutton\.princelists-strip-tag \{([^}]*)\}/)?.[1];
	const title = styles.match(/\.princelists-heading,\n\.princelists-item-title \{([^}]*)\}/)?.[1];
	expect(pill).toContain('color: var(--princelists-tag-color, var(--text-muted));');
	expect(pill).toContain('background-color: var(--princelists-tag-bg, transparent);');
	expect(pill).toContain(`border: ${edge};`);
	expect(strip).toContain(`border: ${edge};`);
	expect(title).toContain('--tag-border-width: var(--princelists-tag-border-width, var(--border-width));');
	expect(title).toContain('--tag-border-color: var(--princelists-tag-border-color, var(--background-modifier-border));');
	expect(title).toContain('--tag-color-hover: var(--princelists-tag-color, var(--text-muted));');
	expect(title).toContain('--tag-background-hover: var(--princelists-tag-bg, transparent);');
	const renderedTag = styles.match(/\.princelists-heading a\.tag,\n\.princelists-item-title a\.tag \{([^}]*)\}/)?.[1];
	expect(renderedTag).toContain('pointer-events: none;');
	// The border takes the place of the padding, so a pill keeps a tag's size.
	const padding = 'padding: calc(var(--tag-padding-y) - var(--princelists-tag-border-width, var(--border-width))) calc(var(--tag-padding-x) - var(--princelists-tag-border-width, var(--border-width)));';
	expect(pill).toContain(padding);
	expect(strip).toContain(padding);
	expect(title).toContain('--tag-padding-x: calc(var(--princelists-tag-padding-x) - var(--princelists-tag-border-width, var(--border-width)));');
	// A list block in a note has no view around it, and an undefined padding would draw its tags with none.
	expect(styles).toMatch(/\n\.princelists-content,\n\.princelists-block,\n\.princelists-tag-sheet,\n\.princelists-selection-tag-popover,\n\.princelists-settings-preview-rows \{\n\t--princelists-tag-padding-x: var\(--tag-padding-x\);/);
});

// Obsidian draws a tag typed in a title or heading at line-height 1; a pill of ours at any other is a different size beside it.
test('styles.css gives a chip and a strip tag the line height of a tag Obsidian draws', () => {
	const chip = styles.match(/\n\.princelists-tag \{([^}]*)\}/)?.[1];
	const strip = styles.match(/\nbutton\.princelists-strip-tag \{([^}]*)\}/)?.[1];
	expect(chip).toContain('line-height: 1;');
	expect(strip).toContain('line-height: 1;');
});

// A chip's × is 14 pixels, so its 24-pixel circle needs 5 pixels clear on each side; the card's tools put 2 after the chip.
test('styles.css ends a chip 4 pixels after its ×', () => {
	const chip = styles.match(/\n\.princelists-card-tag,\n\.princelists-selection-tag \{([^}]*)\}/)?.[1];
	expect(chip).toContain('padding-inline-end: var(--size-2-2);');
});

// Rows and Schedule lines use an 8 px flex gap; a day and its reminder time sit 4 px apart, like
// the card's When button, so they read as one date-and-time.
test('styles.css keeps a reminder time 4 px after its day on rows and Schedule lines', () => {
	const rule = styles.match(/\.princelists-when \+ \.princelists-reminder \{([^}]*)\}/)?.[1];
	expect(rule).toContain('margin-inline-start: calc(var(--size-4-1) - var(--size-4-2));');
});

test('styles.css resets the reminder negative margin inside 4 px gallery badges', () => {
	const rule = styles.match(/\.princelists-gallery-badge \.princelists-when \+ \.princelists-reminder \{([^}]*)\}/)?.[1];
	expect(rule).toContain('margin-inline-start: 0;');
});

// A text-only date button in the card's footer must match the icon buttons' height instead of
// shrinking to its line height.
test('styles.css gives every card footer button the icon buttons\' min-height', () => {
	const rule = styles.match(/\n\.princelists-card-buttons button,\n\.princelists-format-bar button \{([^}]*)\}/)?.[1];
	expect(rule).toContain('min-height: calc(var(--icon-size) + 2 * var(--size-2-3));');
	expect(styles).not.toContain('.princelists-when-button.is-dated {\n\t\tpadding-block:');
});

test('styles.css draws the floating "+" as a neutral elevated circle with a border', () => {
	const rule = styles.match(/\nbutton\.princelists-new-item \{([^}]*)\}/)?.[1];
	expect(rule).toContain('background-color: var(--background-secondary);');
	expect(rule).toContain('color: var(--text-normal);');
	expect(rule).toContain('border: var(--border-width) solid var(--background-modifier-border);');
	expect(rule).toContain('box-shadow: var(--shadow-s);');
	const hover = styles.match(/button\.princelists-new-item:hover \{([^}]*)\}/)?.[1];
	expect(hover).toContain('background-color: var(--interactive-hover);');
});

test('styles.css outlines tags inside rendered notes in the theme\'s border color', () => {
	const rule = styles.match(/\.princelists-card-notes,\n\.princelists-list-note,\n\.princelists-text \{([^}]*)\}/)?.[1];
	expect(rule).toContain('--tag-border-width: var(--border-width);');
	expect(rule).toContain('--tag-border-color: var(--background-modifier-border);');
	expect(rule).toContain('--tag-border-color-hover: var(--background-modifier-border-hover);');
	expect(rule).toContain('--tag-padding-x: calc(var(--princelists-tag-padding-x) - var(--border-width));');
	expect(rule).toContain('--tag-padding-y: calc(var(--princelists-tag-padding-y) - var(--border-width));');
});

test('styles.css raises gallery modal above view overlays, clears mobile bottom bar, and uses logical close position', () => {
	expect(styles).toMatch(/\.princelists-content\.princelists-gallery-modal-open \{\n\tz-index: 3;\n\}/);
	const overlay = styles.match(/\.princelists-gallery-overlay \{([^}]*)\}/)?.[1];
	expect(overlay).toContain('padding-bottom: calc(var(--size-4-6) + var(--view-bottom-spacing, 0px));');
	const phoneOverlay = styles.match(/\.princelists-is-phone \.princelists-gallery-overlay \{([^}]*)\}/)?.[1];
	expect(phoneOverlay).toContain('padding-bottom: calc(var(--size-4-3) + var(--view-bottom-spacing, 0px));');
	const closeBtn = styles.match(/\nbutton\.princelists-gallery-overlay-close \{([^}]*)\}/)?.[1];
	expect(closeBtn).toContain('inset-inline-end: var(--size-4-4);');
	const lifted = styles.match(/\n\.princelists-lifted \{([^}]*)\}/)?.[1];
	expect(lifted).toContain('z-index: 3;');
});

test('styles.css keeps mobile image overlay buttons at zero padding past Obsidian tablet button padding', () => {
	const btn = styles.match(/\.princelists-is-mobile button\.princelists-notes-picture-btn \{([^}]*)\}/)?.[1];
	expect(btn).toContain('padding: 0;');
});

test('styles.css sizes an embedded list\'s mobile New item button at 44 px with zero padding past Obsidian tablet button padding', () => {
	const btn = styles.match(/\.princelists-is-mobile button\.princelists-block-new-item \{([^}]*)\}/)?.[1];
	expect(btn).toContain('width: 44px;');
	expect(btn).toContain('height: 44px;');
	expect(btn).toContain('padding: 0;');
});

test('styles.css clips animating cards, aligns closing rows, and animates gallery modal entry/exit with reduced-motion opt-out', () => {
	const animating = styles.match(/\.princelists-item\.princelists-card\.princelists-card-animating \{([^}]*)\}/)?.[1];
	expect(animating).toContain('box-sizing: border-box;');
	expect(animating).toContain('overflow: clip;');
	expect(styles).toContain('.princelists-item.princelists-card.princelists-card-holding,\n.princelists-block ul.princelists-items > li.princelists-item.princelists-card.princelists-card-holding {');
	expect(styles).toContain('.princelists-item.princelists-card.princelists-card-holding .princelists-card-notes,');
	const closing = styles.match(/\.princelists-item\.princelists-row-closing \{([^}]*)\}/)?.[1];
	expect(closing).toContain('--princelists-reach: var(--size-4-2);');
	expect(closing).toContain('overflow: clip;');
	expect(styles).toContain('@starting-style {\n\t.princelists-gallery-overlay {');
	expect(styles).toContain('@starting-style {\n\t.princelists-gallery-dialog {');
	expect(styles).toContain('.princelists-gallery-overlay[data-closing] {');
	expect(styles).toContain('.princelists-gallery-overlay[data-closing] .princelists-gallery-dialog {');
	const dialog = styles.match(/\n\.princelists-gallery-dialog \{([^}]*)\}/)?.[1];
	expect(dialog).toContain('transform: none;');
	expect(styles).toContain('.princelists-gallery-overlay.princelists-no-card-animations,\n.princelists-gallery-overlay.princelists-no-card-animations .princelists-gallery-dialog {\n\ttransition: none;\n}');
	expect(styles).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\n\t\.princelists-gallery-overlay,\n\t\.princelists-gallery-dialog \{\n\t\ttransition: none;\n\t\}\n\}/);
});

test('styles.css gives focused rows, headings, and texts side padding via --princelists-reach', () => {
	const focusVisible = styles.match(/\.princelists-item:not\(\.princelists-card\):focus-visible,\n\.princelists-heading:focus-visible,\n\.princelists-text:focus-visible \{([^}]*)\}/)?.[1];
	expect(focusVisible).toContain('--princelists-reach: var(--size-4-2);');
	const textReach = styles.match(/\n\.princelists-text \{\n\tmargin-inline: calc\(-1 \* var\(--princelists-reach, 0px\)\);([^}]*)\}/)?.[1];
	expect(textReach).toContain('padding-inline-start: calc(var(--princelists-reach, 0px) + var(--checkbox-size) + var(--size-4-2));');
	expect(textReach).toContain('padding-inline-end: var(--princelists-reach, 0px);');
});

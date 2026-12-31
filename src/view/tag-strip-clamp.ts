export const STRIP_TAG_CLASS = 'princelists-strip-tag';
export const NO_TAG_CLASS = 'princelists-strip-no-tag';
export const STRIP_CONTROLS_CLASS = 'princelists-strip-controls';
export const MATCH_SWITCH_CLASS = 'princelists-strip-match';
export const MATCH_OPTION_CLASS = 'princelists-strip-match-option';
export const CLEAR_TAGS_CLASS = 'princelists-clear-tags';
export const STRIP_TOGGLE_CLASS = 'princelists-strip-toggle';
export const TAG_HIDDEN_CLASS = 'princelists-tag-hidden';
const COLLAPSED_ROWS = 2;
const ROW_TOLERANCE_PX = 2;

const canonicalTags = new WeakMap<HTMLElement, HTMLElement[]>();
const reorderedStrips = new WeakSet<HTMLElement>();

/** Records the order of `strip`'s tag buttons, which `clampTagStrip` goes back to after moving lit ones up. */
export function keepTagOrder(strip: HTMLElement, buttons: HTMLElement[]): void {
	canonicalTags.set(strip, buttons);
}

/**
 * Caps a live tag strip at two rows when collapsed, promoting any overflowing lit tags so active
 * filters stay visible, and adding a "+N more" or "Show less" toggle when tags exceed two rows.
 */
export function clampTagStrip(strip: HTMLElement, expanded: boolean): void {
	strip.querySelector(`.${STRIP_TOGGLE_CLASS}`)?.remove();
	restoreOrder(strip);
	const tagButtons = Array.from(strip.querySelectorAll<HTMLElement>(`.${STRIP_TAG_CLASS}`));
	for (const button of tagButtons) button.removeClass(TAG_HIDDEN_CLASS);
	let tops = rowMidpoints(visibleButtons(strip));
	if (tops.length <= COLLAPSED_ROWS) return;
	const end = firstAfterTags(strip);
	if (expanded) {
		insertToggle(strip, end, 'Show less', true);
		return;
	}
	const firstCutoff = tops[COLLAPSED_ROWS - 1];
	if (firstCutoff === undefined) return;
	let maxMid = firstCutoff + ROW_TOLERANCE_PX;
	const hasUnlit = tagButtons.some((button) => !button.hasClass('is-lit'));
	const overflowingLit = hasUnlit
		? tagButtons.filter((button) => button.hasClass('is-lit') && midpointOf(button) > maxMid)
		: [];
	if (overflowingLit.length > 0) {
		promoteAfterNoTag(strip, overflowingLit);
		tops = rowMidpoints(visibleButtons(strip));
		const nextCutoff = tops[COLLAPSED_ROWS - 1];
		if (tops.length <= COLLAPSED_ROWS || nextCutoff === undefined) {
			restoreOrder(strip);
		} else {
			maxMid = nextCutoff + ROW_TOLERANCE_PX;
		}
	}
	const unlit = Array.from(strip.querySelectorAll<HTMLElement>(`.${STRIP_TAG_CLASS}:not(.is-lit)`));
	const overflowIndex = unlit.findIndex((button) => midpointOf(button) > maxMid);
	const visibleUnlit = overflowIndex === -1 ? [...unlit] : unlit.slice(0, overflowIndex);
	let hiddenCount = 0;
	if (overflowIndex !== -1) {
		for (const button of unlit.slice(overflowIndex)) {
			button.addClass(TAG_HIDDEN_CLASS);
			hiddenCount++;
		}
	}
	const toggle = insertToggle(strip, end, `+${hiddenCount} more`, false);
	while (visibleUnlit.length > 0 && rowMidpoints(visibleButtons(strip)).length > COLLAPSED_ROWS) {
		const last = visibleUnlit.pop();
		if (!last) break;
		last.addClass(TAG_HIDDEN_CLASS);
		hiddenCount++;
		toggle.textContent = `+${hiddenCount} more`;
	}
	if (hiddenCount === 0) {
		toggle.remove();
		restoreOrder(strip);
	}
}

// What closes the strip, so tags and the fold's toggle go before it.
function firstAfterTags(strip: HTMLElement): HTMLElement | null {
	return strip.querySelector<HTMLElement>(`.${STRIP_CONTROLS_CLASS}`);
}

function restoreOrder(strip: HTMLElement): void {
	if (!reorderedStrips.has(strip)) return;
	const buttons = canonicalTags.get(strip);
	const end = firstAfterTags(strip);
	if (buttons) {
		for (const button of buttons) strip.insertBefore(button, end);
	}
	reorderedStrips.delete(strip);
}

function promoteAfterNoTag(strip: HTMLElement, buttons: readonly HTMLElement[]): void {
	const noTag = strip.querySelector<HTMLElement>(`.${NO_TAG_CLASS}`);
	let anchor: Node | null = noTag ? noTag.nextSibling : strip.firstChild;
	for (const button of buttons) {
		strip.insertBefore(button, anchor);
		anchor = button.nextSibling;
	}
	reorderedStrips.add(strip);
}

function insertToggle(strip: HTMLElement, before: HTMLElement | null, text: string, expanded: boolean): HTMLElement {
	const toggle = strip.createEl('button', {
		cls: STRIP_TOGGLE_CLASS,
		text,
		attr: { 'aria-expanded': String(expanded) },
	});
	if (before) strip.insertBefore(toggle, before);
	return toggle;
}

function visibleButtons(strip: HTMLElement): HTMLElement[] {
	return Array.from(strip.querySelectorAll<HTMLElement>('button')).filter((button) => !button.hasClass(TAG_HIDDEN_CLASS));
}

function midpointOf(button: HTMLElement): number {
	return button.offsetTop + button.offsetHeight / 2;
}

function rowMidpoints(buttons: readonly HTMLElement[]): number[] {
	const mids: number[] = [];
	for (const button of buttons) {
		const mid = midpointOf(button);
		if (mids.every((existing) => Math.abs(existing - mid) > ROW_TOLERANCE_PX)) mids.push(mid);
	}
	return mids.sort((a, b) => a - b);
}

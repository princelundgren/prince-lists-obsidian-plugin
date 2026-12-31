import { setIcon, setTooltip } from 'obsidian';
import { isAnyLit, NO_LIT_TAGS, sameTag, toggleTag, type LitTags } from '../core/tags';
import { addHiddenLabel } from './dom';
import type { FilterHost } from './filter';
import {
	clampTagStrip,
	CLEAR_TAGS_CLASS,
	keepTagOrder,
	MATCH_OPTION_CLASS,
	MATCH_SWITCH_CLASS,
	NO_TAG_CLASS,
	STRIP_CONTROLS_CLASS,
	STRIP_TAG_CLASS,
	STRIP_TOGGLE_CLASS,
	TAG_HIDDEN_CLASS,
} from './tag-strip-clamp';

export const TAG_STRIP_CLASS = 'princelists-tag-strip';

export { clampTagStrip, CLEAR_TAGS_CLASS, MATCH_OPTION_CLASS, MATCH_SWITCH_CLASS, NO_TAG_CLASS, STRIP_CONTROLS_CLASS, STRIP_TAG_CLASS, STRIP_TOGGLE_CLASS };

const tagOfButton = new WeakMap<HTMLElement, string>();
const anyOfButton = new WeakMap<HTMLElement, boolean>();
const stripWatchers = new WeakMap<FilterHost, { strip: HTMLElement; observer: ResizeObserver; width: number }>();
const cleanupRegistered = new WeakSet<FilterHost>();

/** Whether `view` shows its tag strip: always, or only while its filter field is open, as the setting says. */
export function showsTagStrip(view: FilterHost): boolean {
	return view.tagStripMode() === 'always' || view.filter !== null;
}

/**
 * Draws `view` again after the "Tag strip" setting changes. A strip that no longer shows takes its lit
 * tags with it, as closing the field does with "While filtering", so no hidden tag filters the rows.
 */
export function followTagStripMode(view: FilterHost): void {
	if (!showsTagStrip(view)) {
		view.litTags = NO_LIT_TAGS;
		view.tagStripExpanded = false;
	}
	view.render();
}

/**
 * Adds the strip of `tags` to `parent`, or nothing for no tags: No tag, then a toggle button per tag,
 * each pressed while `lit` holds it, then, while anything is lit, the controls: "Any tag" beside
 * "All tags" while two tags are lit, and "Clear tags". The view's delegated
 * click listener hands a press on one to `stripClick`. Call `clampTagStripInView` once the strip is
 * in the page so long strips cap at two rows.
 */
export function buildTagStrip(parent: HTMLElement, tags: readonly string[], lit: LitTags): void {
	if (tags.length === 0) return;
	const strip = parent.createDiv({ cls: TAG_STRIP_CLASS, attr: { role: 'group' } });
	addHiddenLabel(strip, 'Tags');
	addToggle(strip, NO_TAG_CLASS, 'No tag', lit.untagged);
	const buttons: HTMLElement[] = [];
	for (const tag of tags) {
		const button = addToggle(strip, STRIP_TAG_CLASS, `#${tag}`, lit.tags.some((litTag) => sameTag(litTag, tag)));
		tagOfButton.set(button, tag);
		buttons.push(button);
	}
	keepTagOrder(strip, buttons);
	if (!isAnyLit(lit)) return;
	const controls = strip.createDiv({ cls: STRIP_CONTROLS_CLASS });
	if (lit.tags.length >= 2) addMatchSwitch(controls, lit.any);
	const clear = controls.createEl('button', { cls: CLEAR_TAGS_CLASS });
	setIcon(clear, 'x');
	setTooltip(clear, 'Clear tags');
}

/** Clamps the tag strip inside `view`, if one is drawn, to two rows while collapsed, and watches its width. */
export function clampTagStripInView(view: FilterHost): void {
	const strip = view.contentEl.querySelector<HTMLElement>(`.${TAG_STRIP_CLASS}`);
	if (!strip) {
		stopWatchingStrip(view);
		return;
	}
	clampTagStrip(strip, view.tagStripExpanded);
	watchStripWidth(view, strip);
}

function watchStripWidth(view: FilterHost, strip: HTMLElement): void {
	const existing = stripWatchers.get(view);
	if (existing?.strip === strip) {
		existing.width = strip.clientWidth;
		return;
	}
	stopWatchingStrip(view);
	const win = strip.win as (Window & { ResizeObserver?: typeof ResizeObserver }) | undefined;
	if (!win?.ResizeObserver) return;
	const state = { strip, width: strip.clientWidth, observer: null as unknown as ResizeObserver };
	state.observer = new win.ResizeObserver(() => {
		const width = strip.clientWidth;
		if (width === state.width) return;
		state.width = width;
		clampTagStrip(strip, view.tagStripExpanded);
	});
	state.observer.observe(strip);
	stripWatchers.set(view, state);
	if (!cleanupRegistered.has(view)) {
		cleanupRegistered.add(view);
		view.register?.(() => {
			stopWatchingStrip(view);
			cleanupRegistered.delete(view);
		});
	}
}

function stopWatchingStrip(view: FilterHost): void {
	stripWatchers.get(view)?.observer.disconnect();
	stripWatchers.delete(view);
}

function addMatchSwitch(controls: HTMLElement, any: boolean): void {
	const group = controls.createDiv({ cls: MATCH_SWITCH_CLASS, attr: { role: 'group' } });
	addHiddenLabel(group, 'Items with');
	anyOfButton.set(addToggle(group, MATCH_OPTION_CLASS, 'Any tag', any), true);
	anyOfButton.set(addToggle(group, MATCH_OPTION_CLASS, 'All tags', !any), false);
}

function addToggle(strip: HTMLElement, cls: string, text: string, isLit: boolean): HTMLElement {
	const button = strip.createEl('button', { cls, text, attr: { 'aria-pressed': String(isLit) } });
	button.toggleClass('is-lit', isLit);
	return button;
}

/** A press in the strip: on No tag, a tag, "Any tag" / "All tags", "Clear tags", or "+N more" / "Show less". */
type StripPress = { kind: 'untagged' } | { kind: 'tag'; tag: string } | { kind: 'match'; any: boolean } | { kind: 'clear' } | { kind: 'toggle' };

function pressOn(target: HTMLElement): { button: HTMLElement; press: StripPress } | null {
	const button = target.closest<HTMLElement>(`.${NO_TAG_CLASS}, .${STRIP_TAG_CLASS}, .${MATCH_OPTION_CLASS}, .${CLEAR_TAGS_CLASS}, .${STRIP_TOGGLE_CLASS}`);
	if (!button) return null;
	if (button.hasClass(NO_TAG_CLASS)) return { button, press: { kind: 'untagged' } };
	if (button.hasClass(MATCH_OPTION_CLASS)) return { button, press: { kind: 'match', any: anyOfButton.get(button) === true } };
	if (button.hasClass(CLEAR_TAGS_CLASS)) return { button, press: { kind: 'clear' } };
	if (button.hasClass(STRIP_TOGGLE_CLASS)) return { button, press: { kind: 'toggle' } };
	const tag = tagOfButton.get(button);
	return tag === undefined ? null : { button, press: { kind: 'tag', tag } };
}

function litAfter(lit: LitTags, press: Exclude<StripPress, { kind: 'toggle' }>): LitTags {
	switch (press.kind) {
		case 'untagged':
			// No tag adds items, so it goes with "Any tag" only.
			return { ...lit, untagged: !lit.untagged, any: lit.any || !lit.untagged };
		case 'tag':
			return { ...lit, tags: toggleTag(lit.tags, press.tag) };
		case 'match':
			return { ...lit, any: press.any, untagged: press.any && lit.untagged };
		case 'clear':
			return NO_LIT_TAGS;
	}
}

/**
 * Lights or puts out No tag or the strip tag `target` is on, picks any or all, clears
 * everything for "Clear tags", or
 * expands/collapses the strip, then draws `view` again. Returns whether `target` was on one of the
 * strip's buttons.
 */
export function stripClick(view: FilterHost, target: HTMLElement): boolean {
	const pressed = pressOn(target);
	if (!pressed) return false;
	const strip = pressed.button.closest(`.${TAG_STRIP_CLASS}`);
	const hadFocus = strip?.contains(pressed.button.doc.activeElement) ?? false;
	if (pressed.press.kind === 'toggle') {
		view.tagStripExpanded = !view.tagStripExpanded;
	} else {
		const lit = litAfter(view.litTags, pressed.press);
		// No tag alone leaves nothing to match all or any of.
		view.litTags = lit.tags.length > 0 ? lit : { ...lit, any: NO_LIT_TAGS.any };
	}
	view.render();
	if (hadFocus) focusStrip(view, pressed.press);
	return true;
}

// The pressed button was drawn again, so focus would fall to the page and the view's own keys would
// stop working: it goes to the same button, else the strip's first, else the view.
function focusStrip(view: FilterHost, press: StripPress): void {
	if (press.kind === 'toggle' || press.kind === 'match') {
		const selector = press.kind === 'toggle' ? `.${STRIP_TOGGLE_CLASS}` : `.${MATCH_OPTION_CLASS}.is-lit`;
		const button = view.contentEl.querySelector<HTMLElement>(selector);
		if (button) {
			button.focus();
			return;
		}
	}
	const buttons = Array.from(view.contentEl.querySelectorAll<HTMLElement>(`.${NO_TAG_CLASS}, .${STRIP_TAG_CLASS}`))
		.filter((button) => !button.hasClass(TAG_HIDDEN_CLASS));
	const same = buttons.find((button) => {
		if (press.kind === 'untagged') return button.hasClass(NO_TAG_CLASS);
		return press.kind === 'tag' && sameTag(tagOfButton.get(button) ?? '', press.tag);
	});
	const next = same ?? buttons[0];
	if (next) next.focus();
	else view.app.workspace.setActiveLeaf(view.leaf, { focus: true });
}

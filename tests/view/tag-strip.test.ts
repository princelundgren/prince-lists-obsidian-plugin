// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FILTER_TOGGLE_SELECTOR, type FilterHost } from '../../src/view/filter';
import { NO_LIT_TAGS, type LitTags } from '../../src/core/tags';
import { buildTagStrip, clampTagStrip, clampTagStripInView, CLEAR_TAGS_CLASS, MATCH_OPTION_CLASS, MATCH_SWITCH_CLASS, STRIP_CONTROLS_CLASS, STRIP_TAG_CLASS, STRIP_TOGGLE_CLASS, stripClick, TAG_STRIP_CLASS } from '../../src/view/tag-strip';
import './obsidian-dom';

vi.mock('obsidian', () => ({
	setIcon: (el: HTMLElement, icon: string) => { el.dataset.icon = icon; },
	setTooltip: (el: HTMLElement, tip: string) => { el.setAttribute('aria-label', tip); },
}));

// jsdom doesn't lay out flex rows: each visible button gets a synthetic row based on `perRow` visible
// buttons per line, so hiding a tag shifts later buttons up just as flex-wrap does.
function installRowLayout(strip: HTMLElement, perRow: number | (() => number)): void {
	const countPerRow = typeof perRow === 'function' ? perRow : () => perRow;
	const rowOf = (el: HTMLElement): number => {
		const buttons = Array.from(strip.querySelectorAll<HTMLElement>('button'))
			.filter((b) => !b.classList.contains('princelists-tag-hidden'));
		const idx = buttons.indexOf(el);
		return idx < 0 ? 0 : Math.floor(idx / countPerRow()) * 28;
	};
	const attach = (el: HTMLElement) => {
		Object.defineProperty(el, 'offsetTop', { configurable: true, get: () => rowOf(el) });
	};
	for (const button of strip.querySelectorAll<HTMLElement>('button')) attach(button);
	const origCreateEl = strip.createEl.bind(strip);
	strip.createEl = ((...args: Parameters<HTMLElement['createEl']>) => {
		const el = origCreateEl(...args);
		attach(el);
		return el;
	}) as HTMLElement['createEl'];
}

function makeStrip(tags: readonly string[], lit: LitTags = NO_LIT_TAGS, perRow = 3): HTMLElement {
	const host = document.body.appendChild(document.createElement('div'));
	buildTagStrip(host, tags, lit);
	const strip = host.querySelector<HTMLElement>(`.${TAG_STRIP_CLASS}`)!;
	installRowLayout(strip, perRow);
	return strip;
}

function visibleTagLabels(strip: HTMLElement): string[] {
	return Array.from(strip.querySelectorAll<HTMLElement>(`.${STRIP_TAG_CLASS}`))
		.filter((b) => !b.classList.contains('princelists-tag-hidden'))
		.map((b) => b.textContent ?? '');
}

afterEach(() => {
	document.body.replaceChildren();
});

describe('collapsible tag strip', () => {
	test('shows all tags with no toggle when they fit in two rows', () => {
		// No tag + 5 tags = 6 buttons = 2 rows at 3 per row.
		const strip = makeStrip(['a', 'b', 'c', 'd', 'e'], NO_LIT_TAGS, 3);
		clampTagStrip(strip, false);
		expect(visibleTagLabels(strip)).toEqual(['#a', '#b', '#c', '#d', '#e']);
		expect(strip.querySelector(`.${STRIP_TOGGLE_CLASS}`)).toBeNull();
	});

	test('caps at two rows when collapsed and shows +N more for hidden tags', () => {
		// No tag + 8 tags = 9 buttons (3 rows at 3/row). To fit 2 rows (6 slots) with No tag + toggle, 4 tags stay visible and 4 hide.
		const strip = makeStrip(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], NO_LIT_TAGS, 3);
		clampTagStrip(strip, false);
		expect(visibleTagLabels(strip)).toEqual(['#a', '#b', '#c', '#d']);
		const toggle = strip.querySelector<HTMLElement>(`.${STRIP_TOGGLE_CLASS}`);
		expect(toggle?.textContent).toBe('+4 more');
		expect(toggle?.getAttribute('aria-expanded')).toBe('false');
	});

	test('shows all tags and Show less before Clear tags when expanded', () => {
		const strip = makeStrip(['a', 'b', 'c', 'd', 'e', 'f', 'g'], { tags: ['a'], untagged: false, any: false }, 3);
		clampTagStrip(strip, true);
		expect(visibleTagLabels(strip)).toEqual(['#a', '#b', '#c', '#d', '#e', '#f', '#g']);
		const toggle = strip.querySelector<HTMLElement>(`.${STRIP_TOGGLE_CLASS}`);
		const clear = strip.querySelector<HTMLElement>(`.${CLEAR_TAGS_CLASS}`);
		expect(toggle?.textContent).toBe('Show less');
		expect(toggle?.getAttribute('aria-expanded')).toBe('true');
		expect(toggle?.nextElementSibling).toBe(clear?.parentElement);
	});

	test('keeps an overflowing lit tag visible while collapsed and restores order on expand', () => {
		// #h would fall on row 3; collapsing promotes it after No tag so the active filter stays visible.
		const strip = makeStrip(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], { tags: ['h'], untagged: false, any: false }, 3);
		clampTagStrip(strip, false);
		const visible = visibleTagLabels(strip);
		expect(visible[0]).toBe('#h');
		// 6 slots in 2 rows: No tag, #h, #a, #b, +5 more, Clear tags.
		expect(visible).toEqual(['#h', '#a', '#b']);
		expect(strip.querySelector(`.${STRIP_TOGGLE_CLASS}`)?.textContent).toBe('+5 more');

		clampTagStrip(strip, true);
		expect(visibleTagLabels(strip)).toEqual(['#a', '#b', '#c', '#d', '#e', '#f', '#g', '#h']);
		expect(strip.querySelector(`.${STRIP_TOGGLE_CLASS}`)?.textContent).toBe('Show less');
	});

	test('clicking +N more toggles tagStripExpanded and keeps focus on the toggle', () => {
		const host = document.body.appendChild(document.createElement('div'));
		const tags = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
		const view = {
			filter: null,
			filterField: null,
			starredOnly: false,
			litTags: NO_LIT_TAGS,
			tagStripExpanded: false,
			contentEl: host,
			tagStripMode: () => 'always',
			render() {
				host.replaceChildren();
				buildTagStrip(host, tags, view.litTags);
				const strip = host.querySelector<HTMLElement>(`.${TAG_STRIP_CLASS}`)!;
				installRowLayout(strip, 3);
				clampTagStrip(strip, view.tagStripExpanded);
			},
		} as unknown as FilterHost;

		view.render();
		const more = host.querySelector<HTMLElement>(`.${STRIP_TOGGLE_CLASS}`)!;
		more.focus();
		expect(stripClick(view, more)).toBe(true);
		expect(view.tagStripExpanded).toBe(true);
		const less = host.querySelector<HTMLElement>(`.${STRIP_TOGGLE_CLASS}`)!;
		expect(less.textContent).toBe('Show less');
		expect(document.activeElement).toBe(less);
	});

	test('keeps alphabetical order when every tag is lit across three rows', () => {
		const tags = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
		const strip = makeStrip(tags, { tags, untagged: false, any: false }, 3);
		clampTagStrip(strip, false);
		expect(visibleTagLabels(strip)).toEqual(['#a', '#b', '#c', '#d', '#e', '#f', '#g']);
		expect(strip.querySelector(`.${STRIP_TOGGLE_CLASS}`)).toBeNull();
	});

	test('clampTagStripInView re-clamps on width change and disconnects on unload', () => {
		let callback: (() => void) | undefined;
		const disconnect = vi.fn();
		const cleanups: Array<() => unknown> = [];
		const host = document.body.appendChild(document.createElement('div'));
		buildTagStrip(host, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], NO_LIT_TAGS);
		const strip = host.querySelector<HTMLElement>(`.${TAG_STRIP_CLASS}`)!;
		let width = 300;
		let perRow = 3;
		Object.defineProperty(strip, 'clientWidth', { configurable: true, get: () => width });
		Object.defineProperty(strip, 'win', {
			configurable: true,
			value: {
				ResizeObserver: class {
					constructor(cb: () => void) { callback = cb; }
					observe() {}
					disconnect = disconnect;
				},
			},
		});
		installRowLayout(strip, () => perRow);
		const view = {
			contentEl: host,
			tagStripExpanded: false,
			register: (cb: () => unknown) => cleanups.push(cb),
		} as unknown as FilterHost;

		clampTagStripInView(view);
		expect(strip.querySelector(`.${STRIP_TOGGLE_CLASS}`)?.textContent).toBe('+4 more');

		width = 600;
		perRow = 6;
		callback?.();
		expect(strip.querySelector(`.${STRIP_TOGGLE_CLASS}`)).toBeNull();

		for (const fn of cleanups) fn();
		expect(disconnect).toHaveBeenCalledTimes(1);
	});
});

describe('the Any tag / All tags switch', () => {
	const two: LitTags = { tags: ['a', 'b'], untagged: false, any: false };
	const eight = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

	function drawnView(tags: readonly string[], lit: LitTags) {
		const host = document.body.appendChild(document.createElement('div'));
		const view = {
			filter: null,
			litTags: lit,
			tagStripExpanded: false,
			contentEl: host,
			tagStripMode: () => 'always',
			render() {
				host.replaceChildren();
				buildTagStrip(host, tags, view.litTags);
			},
		};
		view.render();
		const press = (label: string) => {
			const button = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === label)!;
			stripClick(view as unknown as FilterHost, button);
		};
		const match = () => host.querySelector(`.${MATCH_OPTION_CLASS}[aria-pressed="true"]`)?.textContent;
		return { view, press, match };
	}

	const labels = (strip: HTMLElement): string[] =>
		Array.from(strip.querySelectorAll<HTMLElement>('button'))
			.filter((b) => !b.classList.contains('princelists-tag-hidden'))
			.map((b) => b.textContent || (b.classList.contains(CLEAR_TAGS_CLASS) ? 'clear' : ''));

	test('shows only with two lit tags, both choices before "Clear tags"', () => {
		expect(makeStrip(['a', 'b'], { tags: ['a'], untagged: true, any: false }).querySelector(`.${MATCH_SWITCH_CLASS}`)).toBeNull();
		expect(labels(makeStrip(['a', 'b'], two)).slice(-3)).toEqual(['Any tag', 'All tags', 'clear']);
	});

	test('groups the switch with "Clear tags" at the end of the strip', () => {
		const strip = makeStrip(['a', 'b'], two);
		const controls = strip.querySelector<HTMLElement>(`:scope > .${STRIP_CONTROLS_CLASS}`)!;
		expect(labels(controls)).toEqual(['Any tag', 'All tags', 'clear']);
	});

	test('keeps "Clear tags" at that end while there is no switch, and draws no group while nothing is lit', () => {
		expect(labels(makeStrip(['a', 'b'], { tags: ['a'], untagged: false, any: false }).querySelector<HTMLElement>(`.${STRIP_CONTROLS_CLASS}`)!)).toEqual(['clear']);
		expect(makeStrip(['a', 'b']).querySelector(`.${STRIP_CONTROLS_CLASS}`)).toBeNull();
	});

	test('lights the current choice', () => {
		const options = Array.from(makeStrip(['a', 'b'], two).querySelectorAll(`.${MATCH_OPTION_CLASS}`));
		expect(options.map((b) => [b.getAttribute('aria-pressed'), b.classList.contains('is-lit')])).toEqual([['false', false], ['true', true]]);
	});

	test('keeps focus where it was on a press, as the other strip buttons do', () => {
		expect(makeStrip(['a', 'b'], two).querySelector(`.${MATCH_OPTION_CLASS}`)?.matches(FILTER_TOGGLE_SELECTOR)).toBe(true);
	});

	test('a press picks that choice and keeps focus on it', () => {
		const { view, press, match } = drawnView(['a', 'b'], two);
		const lit = () => document.querySelector<HTMLElement>(`.${MATCH_OPTION_CLASS}.is-lit`)!;
		lit().focus();
		press('Any tag');
		expect(view.litTags.any).toBe(true);
		expect(match()).toBe('Any tag');
		expect(document.activeElement).toBe(lit());
		press('Any tag');
		expect(view.litTags.any).toBe(true);
		press('All tags');
		expect(view.litTags.any).toBe(false);
		expect(document.activeElement).toBe(lit());
	});

	test('keeps all while one tag is turned off and another lit', () => {
		const { press, match } = drawnView(['a', 'b', 'c'], two);
		press('#b');
		press('#c');
		expect(match()).toBe('All tags');
	});

	test('opens on Any tag once a second tag is lit', () => {
		const { press, match } = drawnView(['a', 'b'], NO_LIT_TAGS);
		press('#a');
		press('#b');
		expect(match()).toBe('Any tag');
	});

	test('returns to any once the last tag is pressed out', () => {
		const { view, press } = drawnView(['a'], { tags: ['a'], untagged: false, any: false });
		press('#a');
		expect(view.litTags).toEqual({ tags: [], untagged: false, any: true });
	});

	test('returns to any once the last tag is pressed out while No tag stays lit', () => {
		const { view, press } = drawnView(['a'], { tags: ['a'], untagged: true, any: false });
		press('#a');
		expect(view.litTags).toEqual({ tags: [], untagged: true, any: true });
	});

	test('"All tags" puts No tag out, so only items with all the tags show', () => {
		const { view, press } = drawnView(['a', 'b'], { tags: ['a', 'b'], untagged: true, any: true });
		press('All tags');
		expect(view.litTags).toEqual({ tags: ['a', 'b'], untagged: false, any: false });
	});

	test('lighting No tag picks "Any tag"', () => {
		const { view, press, match } = drawnView(['a', 'b'], two);
		press('No tag');
		expect(view.litTags).toEqual({ tags: ['a', 'b'], untagged: true, any: true });
		expect(match()).toBe('Any tag');
	});

	test('puts promoted tags back before the switch when the strip expands', () => {
		const strip = makeStrip(eight, { tags: ['g', 'h'], untagged: false, any: false });
		clampTagStrip(strip, false);
		clampTagStrip(strip, true);
		expect(labels(strip)).toEqual(['No tag', ...eight.map((t) => `#${t}`), 'Show less', 'Any tag', 'All tags', 'clear']);
	});

	test('counts toward the two rows of a collapsed strip', () => {
		const strip = makeStrip(eight, two);
		clampTagStrip(strip, false);
		expect(labels(strip)).toEqual(['No tag', '#a', '#b', '+6 more', 'Any tag', 'All tags', 'clear']);
	});
});

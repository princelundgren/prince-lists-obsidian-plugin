// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { FilterHost } from '../../src/view/filter';
import { NO_LIT_TAGS, type LitTags } from '../../src/core/tags';
import { buildTagStrip, clampTagStrip, clampTagStripInView, CLEAR_TAGS_CLASS, STRIP_TAG_CLASS, STRIP_TOGGLE_CLASS, stripClick, TAG_STRIP_CLASS } from '../../src/view/tag-strip';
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
		expect(toggle?.nextElementSibling).toBe(clear);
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

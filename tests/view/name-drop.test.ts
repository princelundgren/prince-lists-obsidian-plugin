// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CROSS_TARGET_CLASS, GHOST_CLASS, GHOST_SOURCE_CLASS, type CrossPaneTarget } from '../../src/view/cross-pane-drag';
import type { RowDragHost } from '../../src/view/drag-host';
import { LIST_NAME_BUTTON_CLASS, LIST_PATH_ATTR } from '../../src/view/list-path';
import { NAME_TARGET_CLASS, type NameTarget } from '../../src/view/name-drop';
import { stubReducedMotion } from './reduced-motion';

vi.mock('obsidian', () => ({
	Modal: class {},
	Platform: { isMobile: false, isDesktop: true, isPhone: false },
	setIcon: () => {},
}));
vi.mock('../../src/view/card', () => ({ CARD_CLASS: 'princelists-card' }));
vi.mock('../../src/view/collapse', () => ({ COLLAPSE_CLASS: 'princelists-collapse' }));
vi.mock('../../src/view/drag-host', () => ({
	carry: (host: RowDragHost, line: number) => {
		const carried = host.dragged(line);
		return carried ? carried.filter((other) => other !== line).map((other) => host.track(other)) : null;
	},
	COUNT_ATTR: 'data-princelists-count',
	liftInPlace: (_scroll: unknown, _row: unknown, before: () => void) => before(),
}));

const { enableMouseDrag } = await import('../../src/view/drag-mouse');

const cleanups: Array<() => void> = [];
let restoreMotion: (() => void) | null = null;

beforeEach(() => {
	restoreMotion = stubReducedMotion(true);
});

afterEach(() => {
	for (const cb of cleanups.splice(0)) cb();
	document.body.replaceChildren();
	restoreMotion?.();
	vi.useRealTimers();
	Reflect.deleteProperty(document, 'elementFromPoint');
});

function pointer(target: EventTarget, type: string, clientX: number, clientY: number): void {
	const evt = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY });
	Object.defineProperties(evt, { pointerType: { value: 'mouse' }, isPrimary: { value: true }, pointerId: { value: 1 } });
	target.dispatchEvent(evt);
}

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
	({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) });

function placed(parent: HTMLElement, cls: string, at: DOMRect): HTMLElement {
	const el = parent.appendChild(document.createElement('div'));
	el.classList.add(cls);
	el.getBoundingClientRect = () => at;
	return el;
}

// The dragged list is at x 0 to 300 and the Lists tab at x 400 to 600, with "Source" above "Dest".
function setUp(options: { dragged?: number[]; tabShown?: boolean; tabWin?: Window; pane?: boolean } = {}) {
	const rows = placed(document.body, 'rows', rect(0, 0, 300, 200));
	const row = placed(rows, 'princelists-item', rect(0, 0, 300, 40));
	row.setAttribute('data-princelists-line', '3');

	const tabEl = placed(document.body, 'tab', rect(400, 0, options.tabShown === false ? 0 : 200, 200));
	if (options.tabWin) Object.defineProperty(tabEl, 'win', { value: options.tabWin });
	const drawNames = (): HTMLElement[] => {
		tabEl.replaceChildren();
		return ['Source.md', 'Dest.md'].map((path, i) => {
			const el = placed(tabEl, LIST_NAME_BUTTON_CLASS, rect(400, i * 30, 200, 30));
			el.setAttribute(LIST_PATH_ATTR, path);
			return el;
		});
	};
	const [sourceName, destName] = drawNames();

	const paneEl = placed(document.body, 'pane', rect(700, 0, 300, 200));
	const paneDrop = vi.fn();
	const pane: CrossPaneTarget = { containerEl: paneEl, rowsEl: paneEl, scrollEl: paneEl, visibleBottom: () => 200, sorted: false, dropItems: paneDrop };
	const nameDrop = vi.fn<NameTarget['dropItems']>();
	const tab: NameTarget = { scrollEl: tabEl, sourcePath: 'Source.md', dropItems: nameDrop };

	const host = {
		component: {
			registerDomEvent: (el: EventTarget, type: string, listener: EventListener, opts?: AddEventListenerOptions) => {
				el.addEventListener(type, listener, opts);
				cleanups.push(() => el.removeEventListener(type, listener, opts));
			},
			register: (cb: () => void) => cleanups.push(cb),
		},
		rowsEl: rows,
		edgeScroll: null,
		liftScrollEl: null,
		dragsHeadings: true,
		swallowNextClick: false,
		beforeLift: () => {},
		dragged: () => options.dragged ?? null,
		endSelection: () => {},
		drop: vi.fn(),
		track: (line: number) => ({ line }),
		untrack: () => {},
		crossPane: {
			targets: () => (options.pane ? [pane] : []),
			nameTargets: () => [tab],
			canDragCrossPane: () => true,
		},
	};
	enableMouseDrag(host as unknown as RowDragHost);
	const drag = (x: number, y: number) => pointer(window, 'pointermove', x, y);
	pointer(row, 'pointerdown', 100, 20);
	return {
		row,
		tabEl,
		sourceName: sourceName as HTMLElement,
		destName: destName as HTMLElement,
		drawNames,
		nameDrop,
		paneDrop,
		host,
		drag,
		release: (x: number, y: number) => pointer(window, 'pointerup', x, y),
	};
}

const ghost = () => document.body.querySelector(`.${GHOST_CLASS}`);
const highlighted = () => document.body.querySelectorAll(`.${NAME_TARGET_CLASS}`);

describe('dropping on a name in the Lists tab', () => {
	test('highlights the name under the pointer, moves the item there and cleans up', () => {
		const t = setUp();

		t.drag(450, 45);
		expect(ghost()).not.toBeNull();
		expect(Array.from(highlighted())).toEqual([t.destName]);

		t.release(450, 45);
		expect(t.nameDrop.mock.calls).toEqual([[[3], 'Dest.md']]);
		expect(t.host.drop).not.toHaveBeenCalled();
		expect(highlighted()).toHaveLength(0);
		expect(ghost()).toBeNull();
		expect(t.row.classList.contains(GHOST_SOURCE_CLASS)).toBe(false);
	});

	test('hangs the dragged row below the pointer over the tab, clear of the name', () => {
		const t = setUp();

		t.drag(450, 45);
		const top = Number.parseFloat(document.querySelector<HTMLElement>(`.${GHOST_CLASS}`)?.style.getPropertyValue('--princelists-ghost-y') ?? '');
		expect(top).toBeGreaterThan(t.destName?.getBoundingClientRect().bottom ?? Number.NaN);

		t.drag(350, 45);
		expect(document.querySelector<HTMLElement>(`.${GHOST_CLASS}`)?.style.getPropertyValue('--princelists-ghost-y')).toBe('0px');
		t.release(350, 45);
	});

	test('moves a whole selection', () => {
		const t = setUp({ dragged: [3, 4] });

		t.drag(450, 45);
		t.release(450, 45);

		expect(t.nameDrop.mock.calls).toEqual([[[3, 4], 'Dest.md']]);
	});

	test.each([
		['on the list the item comes from', 450, 15],
		['below the names', 450, 150],
		['off the tab', 650, 45],
	])('moves nothing when released %s', (_name, x, y) => {
		const t = setUp();

		t.drag(450, 45);
		t.drag(x, y);
		expect(highlighted()).toHaveLength(0);
		t.release(x, y);

		expect(t.nameDrop).not.toHaveBeenCalled();
		expect(t.host.drop).not.toHaveBeenCalled();
		expect(ghost()).toBeNull();
	});

	test.each([
		['hidden', { tabShown: false }],
		['in another window', { tabWin: {} as Window }],
	])('takes no drop on a tab that is %s', (_name, options) => {
		const t = setUp(options);

		t.drag(450, 45);
		expect(ghost()).toBeNull();
		expect(highlighted()).toHaveLength(0);
		t.release(450, 45);

		expect(t.nameDrop).not.toHaveBeenCalled();
	});

	test('takes no drop on a tab with something over it', () => {
		const t = setUp();
		document.elementFromPoint = () => document.body;

		t.drag(450, 45);
		t.release(450, 45);

		expect(highlighted()).toHaveLength(0);
		expect(t.nameDrop).not.toHaveBeenCalled();
	});

	test('cancels on Escape, clearing the highlight', () => {
		const t = setUp();

		t.drag(450, 45);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

		expect(highlighted()).toHaveLength(0);
		expect(ghost()).toBeNull();
		t.release(450, 45);
		expect(t.nameDrop).not.toHaveBeenCalled();
	});

	test('clears the highlight when the dragged row leaves the document', () => {
		const t = setUp();

		t.drag(450, 45);
		t.row.remove();
		t.drag(450, 46);

		expect(highlighted()).toHaveLength(0);
		expect(ghost()).toBeNull();
	});

	test('moves nothing when the tab was drawn again under a still pointer', () => {
		const t = setUp();

		t.drag(450, 45);
		t.drawNames();
		t.release(450, 45);

		expect(t.nameDrop).not.toHaveBeenCalled();
	});

	test('drops on the redrawn name once the pointer moves', () => {
		const t = setUp();

		t.drag(450, 45);
		t.drawNames();
		t.drag(450, 46);
		t.release(450, 46);

		expect(t.nameDrop).toHaveBeenCalledTimes(1);
	});

	test('takes both a pane and a name in one drag', () => {
		const t = setUp({ pane: true });

		t.drag(800, 45);
		t.drag(450, 45);
		expect(document.body.querySelector(`.${CROSS_TARGET_CLASS}`)).toBeNull();
		t.drag(800, 45);
		expect(highlighted()).toHaveLength(0);
		t.release(800, 45);

		expect(t.paneDrop).toHaveBeenCalledTimes(1);
		expect(t.nameDrop).not.toHaveBeenCalled();
	});

	test('scrolls the tab while the pointer is at its edge', () => {
		vi.useFakeTimers();
		const t = setUp();
		let scrollTop = 0;
		Object.defineProperty(t.tabEl, 'scrollTop', { get: () => scrollTop, set: (value: number) => (scrollTop = value) });

		t.drag(450, 195);
		vi.advanceTimersByTime(50);

		expect(scrollTop).toBeGreaterThan(0);
	});
});

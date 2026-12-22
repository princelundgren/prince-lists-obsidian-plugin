// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ItemPlace } from '../../src/core/list-actions';
import { CROSS_TARGET_CLASS, GHOST_CLASS, GHOST_SOURCE_CLASS, type CrossPaneTarget } from '../../src/view/cross-pane-drag';
import type { RowDragHost } from '../../src/view/drag-host';
import { DROP_SLOT_CLASS } from '../../src/view/drag-shuffle-dom';
import { stubReducedMotion } from './reduced-motion';

vi.mock('obsidian', () => ({
	Modal: class {},
	Platform: { isMobile: false, isDesktop: true, isPhone: false },
	setIcon: () => {},
}));

vi.mock('../../src/view/card', () => ({ CARD_CLASS: 'princelists-card' }));
vi.mock('../../src/view/collapse', () => ({ COLLAPSE_CLASS: 'princelists-collapse' }));
vi.mock('../../src/view/drag-host', () => ({
	carry: (host: RowDragHost, line: number, rowEl: HTMLElement) => {
		const carried = host.dragged(line);
		if (!carried) return null;
		const others = carried.filter((other) => other !== line).map((other) => host.track(other));
		if (others.length > 0) rowEl.setAttribute('data-princelists-count', String(carried.length));
		return others;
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
	try {
		for (const cb of cleanups.splice(0)) cb();
	} finally {
		document.body.replaceChildren();
		restoreMotion?.();
		restoreMotion = null;
	}
});

function makePointer(type: string, clientX: number, clientY: number): Event {
	const evt = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY });
	Object.defineProperty(evt, 'pointerType', { value: 'mouse' });
	Object.defineProperty(evt, 'isPrimary', { value: true });
	Object.defineProperty(evt, 'pointerId', { value: 1 });
	return evt;
}

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
	return { left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) };
}

function makeRow(parent: HTMLElement, cls: string, line: number, left: number, top: number): HTMLElement {
	const el = parent.appendChild(document.createElement('div'));
	el.classList.add(cls);
	el.setAttribute('data-princelists-line', String(line));
	el.getBoundingClientRect = () => makeRect(left, top, 300, 40);
	return el;
}

function setUp(options: { destEmpty?: boolean; destSorted?: boolean; dragged?: number[] | null } = {}) {
	const sourceRows = document.body.appendChild(document.createElement('div'));
	sourceRows.getBoundingClientRect = () => makeRect(0, 0, 300, 200);
	const src0 = makeRow(sourceRows, 'princelists-item', 3, 0, 0);
	const src1 = makeRow(sourceRows, 'princelists-item', 4, 0, 40);
	const srcHeading = makeRow(sourceRows, 'princelists-heading', 5, 0, 80);

	const destRows = document.body.appendChild(document.createElement('div'));
	destRows.getBoundingClientRect = () => makeRect(320, 0, 300, 200);
	if (!options.destEmpty) {
		makeRow(destRows, 'princelists-item', 3, 320, 0);
		makeRow(destRows, 'princelists-item', 4, 320, 40);
	}

	const dropItems = vi.fn<(rows: readonly number[], place: ItemPlace) => void>();
	const target: CrossPaneTarget = {
		containerEl: destRows,
		rowsEl: destRows,
		scrollEl: destRows,
		visibleBottom: () => 200,
		sorted: Boolean(options.destSorted),
		dropItems,
	};

	const host = {
		component: {
			registerDomEvent: (el: EventTarget, type: string, listener: EventListener, opts?: AddEventListenerOptions) => {
				el.addEventListener(type, listener, opts);
				cleanups.push(() => el.removeEventListener(type, listener, opts));
			},
			register: (cb: () => void) => cleanups.push(cb),
		},
		rowsEl: sourceRows,
		edgeScroll: null,
		liftScrollEl: null,
		dragsHeadings: true,
		swallowNextClick: false,
		selectsOnHold: true,
		beforeLift: vi.fn(),
		dragged: vi.fn<() => readonly number[] | null>(() => options.dragged ?? null),
		endSelection: vi.fn(),
		drop: vi.fn(),
		track: (line: number) => ({ line }),
		untrack: vi.fn(),
		crossPane: {
			targets: () => [target],
			filesTargets: () => [],
			canDragCrossPane: (line: number, others: readonly { line: number | null }[] | null) => {
				const all = [line, ...(others ?? []).map((o) => o.line)];
				return all.every((l) => l === 3 || l === 4);
			},
		},
	};
	enableMouseDrag(host as unknown as RowDragHost);
	return { host, sourceRows, destRows, src0, src1, srcHeading, dropItems };
}

describe('cross-pane desktop drag', () => {
	test('drags a single item into another open list pane and commits at the aimed slot', () => {
		const { host, destRows, src0, dropItems } = setUp();
		src0.dispatchEvent(makePointer('pointerdown', 100, 20));
		window.dispatchEvent(makePointer('pointermove', 420, 35));

		expect(document.body.querySelector(`.${GHOST_CLASS}`)).not.toBeNull();
		expect(src0.classList.contains(GHOST_SOURCE_CLASS)).toBe(true);
		expect(destRows.querySelector(`.${DROP_SLOT_CLASS}.is-visible`)).not.toBeNull();

		window.dispatchEvent(makePointer('pointerup', 420, 35));
		expect(dropItems).toHaveBeenCalledTimes(1);
		expect(dropItems).toHaveBeenCalledWith([3], { after: 3 });
		expect(host.drop).not.toHaveBeenCalled();
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).toBeNull();
		expect(src0.classList.contains(GHOST_SOURCE_CLASS)).toBe(false);
	});

	test('drags a multi-selected item group across panes and passes all selected lines', () => {
		const { src0, dropItems } = setUp({ dragged: [3, 4] });
		src0.dispatchEvent(makePointer('pointerdown', 100, 20));
		window.dispatchEvent(makePointer('pointermove', 420, 10));

		const ghost = document.body.querySelector(`.${GHOST_CLASS}`);
		expect(ghost?.firstElementChild?.getAttribute('data-princelists-count')).toBe('2');

		window.dispatchEvent(makePointer('pointerup', 420, 10));
		expect(dropItems).toHaveBeenCalledWith([3, 4], 'first');
	});

	test('clears ghost and destination slot when dragged back into the source pane', () => {
		const { host, destRows, src0, dropItems } = setUp();
		src0.dispatchEvent(makePointer('pointerdown', 100, 20));
		window.dispatchEvent(makePointer('pointermove', 420, 20));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).not.toBeNull();

		window.dispatchEvent(makePointer('pointermove', 100, 75));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).toBeNull();
		expect(src0.classList.contains(GHOST_SOURCE_CLASS)).toBe(false);
		expect(destRows.querySelector(`.${DROP_SLOT_CLASS}`)).toBeNull();

		window.dispatchEvent(makePointer('pointerup', 100, 75));
		expect(dropItems).not.toHaveBeenCalled();
		expect(host.drop).toHaveBeenCalledTimes(1);
	});

	test('highlights an empty destination pane and drops at first', () => {
		const { destRows, src0, dropItems } = setUp({ destEmpty: true });
		src0.dispatchEvent(makePointer('pointerdown', 100, 20));
		window.dispatchEvent(makePointer('pointermove', 420, 50));

		expect(destRows.classList.contains(CROSS_TARGET_CLASS)).toBe(true);

		window.dispatchEvent(makePointer('pointerup', 420, 50));
		expect(dropItems).toHaveBeenCalledWith([3], 'first');
		expect(destRows.classList.contains(CROSS_TARGET_CLASS)).toBe(false);
	});

	test('ignores sorted destination panes and non-item drags', () => {
		const sortedEnv = setUp({ destSorted: true });
		sortedEnv.src0.dispatchEvent(makePointer('pointerdown', 100, 20));
		window.dispatchEvent(makePointer('pointermove', 420, 20));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).toBeNull();
		window.dispatchEvent(makePointer('pointerup', 420, 20));
		expect(sortedEnv.dropItems).not.toHaveBeenCalled();

		for (const cb of cleanups.splice(0)) cb();
		document.body.replaceChildren();

		const headingEnv = setUp();
		headingEnv.srcHeading.dispatchEvent(makePointer('pointerdown', 100, 100));
		window.dispatchEvent(makePointer('pointermove', 420, 20));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).toBeNull();
		window.dispatchEvent(makePointer('pointerup', 420, 20));
		expect(headingEnv.dropItems).not.toHaveBeenCalled();
	});

	test('cancels cleanly on Escape without calling dropItems', () => {
		const { destRows, src0, dropItems } = setUp();
		src0.dispatchEvent(makePointer('pointerdown', 100, 20));
		window.dispatchEvent(makePointer('pointermove', 420, 35));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).not.toBeNull();

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).toBeNull();
		expect(src0.classList.contains(GHOST_SOURCE_CLASS)).toBe(false);
		expect(destRows.querySelector(`.${DROP_SLOT_CLASS}`)).toBeNull();

		window.dispatchEvent(makePointer('pointerup', 420, 35));
		expect(dropItems).not.toHaveBeenCalled();
	});

	test('cancels cleanly on blur and on pointerup in the dead zone outside target panes', () => {
		const { destRows, src0, dropItems } = setUp();
		src0.dispatchEvent(makePointer('pointerdown', 100, 20));
		window.dispatchEvent(makePointer('pointermove', 420, 35));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).not.toBeNull();

		window.dispatchEvent(new Event('blur'));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).toBeNull();
		expect(src0.classList.contains(GHOST_SOURCE_CLASS)).toBe(false);
		expect(destRows.querySelector(`.${DROP_SLOT_CLASS}`)).toBeNull();
		expect(dropItems).not.toHaveBeenCalled();

		// Drag outside both panes (dead zone at x = 800) and release.
		src0.dispatchEvent(makePointer('pointerdown', 100, 20));
		window.dispatchEvent(makePointer('pointermove', 800, 35));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).not.toBeNull();
		window.dispatchEvent(makePointer('pointerup', 800, 35));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).toBeNull();
		expect(src0.classList.contains(GHOST_SOURCE_CLASS)).toBe(false);
		expect(dropItems).not.toHaveBeenCalled();
	});

	test('ignores hidden background list tabs with zero-size rects', () => {
		const { destRows, src0, dropItems } = setUp();
		destRows.getBoundingClientRect = () => makeRect(0, 0, 0, 0);
		src0.dispatchEvent(makePointer('pointerdown', 100, 20));
		window.dispatchEvent(makePointer('pointermove', 420, 35));
		expect(document.body.querySelector(`.${GHOST_CLASS}`)).toBeNull();
		window.dispatchEvent(makePointer('pointerup', 420, 35));
		expect(dropItems).not.toHaveBeenCalled();
	});

	test('ignores occluded destination panes when elementFromPoint returns an overlay outside the target', () => {
		const { destRows, src0, dropItems } = setUp();
		const overlay = document.body.appendChild(document.createElement('div'));
		const hadOwn = Object.prototype.hasOwnProperty.call(document, 'elementFromPoint');
		const prevDesc = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
		Object.defineProperty(document, 'elementFromPoint', { value: () => overlay, configurable: true, writable: true });
		try {
			src0.dispatchEvent(makePointer('pointerdown', 100, 20));
			window.dispatchEvent(makePointer('pointermove', 420, 35));
			expect(destRows.querySelector(`.${DROP_SLOT_CLASS}.is-visible`)).toBeNull();
			window.dispatchEvent(makePointer('pointerup', 420, 35));
			expect(dropItems).not.toHaveBeenCalled();
		} finally {
			if (hadOwn && prevDesc) Object.defineProperty(document, 'elementFromPoint', prevDesc);
			else Reflect.deleteProperty(document, 'elementFromPoint');
		}
	});

	test('edge-scrolls the destination pane when hovering near its bottom edge', () => {
		const { destRows, src0 } = setUp();
		const frames: FrameRequestCallback[] = [];
		const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
			frames.push(cb);
			return frames.length;
		});
		const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
		try {
			src0.dispatchEvent(makePointer('pointerdown', 100, 20));
			// Move near bottom edge of destRows (height 200, edge zone is last ~48px).
			window.dispatchEvent(makePointer('pointermove', 420, 195));
			expect(frames.length).toBeGreaterThan(0);
			const before = destRows.scrollTop;
			frames.shift()?.(16);
			expect(destRows.scrollTop).toBeGreaterThan(before);
			window.dispatchEvent(makePointer('pointerup', 420, 195));
		} finally {
			rafSpy.mockRestore();
			cancelSpy.mockRestore();
		}
	});
});

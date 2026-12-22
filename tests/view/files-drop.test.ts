// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CROSS_TARGET_CLASS, GHOST_CLASS, GHOST_SOURCE_CLASS, type CrossPaneTarget } from '../../src/view/cross-pane-drag';
import type { RowDragHost } from '../../src/view/drag-host';
import { FILES_ROW_TARGET_CLASS, type FilesTarget } from '../../src/view/files-drop';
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

// The dragged list is at x 0 to 300 and the Files panel at x 400 to 600, with the source list, another
// list, a note and a folder. jsdom has no layout, so the topmost element comes from the stubbed boxes.
function setUp(options: { dragged?: number[]; shown?: boolean; panelWin?: Window; pane?: boolean; covered?: boolean; panelLeft?: number; scrolls?: boolean } = {}) {
	const rows = placed(document.body, 'rows', rect(0, 0, 300, 200));
	const row = placed(rows, 'princelists-item', rect(0, 0, 300, 40));
	row.setAttribute('data-princelists-line', '3');

	const panelLeft = options.panelLeft ?? 400;
	const panelEl = placed(document.body, 'panel', rect(panelLeft, 0, options.shown === false ? 0 : 200, 200));
	if (options.panelWin) Object.defineProperty(panelEl, 'win', { value: options.panelWin });
	const drawFiles = (): HTMLElement[] => {
		panelEl.replaceChildren();
		return ['Source.md', 'Dest.md', 'Note.md', 'Folder'].map((path, i) => {
			const el = placed(panelEl, 'file', rect(panelLeft, i * 30, 200, 30));
			el.setAttribute('data-path', path);
			return el;
		});
	};
	const destRow = drawFiles()[1] as HTMLElement;
	// The name inside the row, which is what the pointer is really over.
	placed(destRow, 'file-name', rect(panelLeft + 10, 30, 100, 30));

	const shiftFiles = (by: number): void => {
		for (const el of Array.from(panelEl.querySelectorAll<HTMLElement>('*'))) {
			const at = el.getBoundingClientRect();
			el.getBoundingClientRect = () => rect(at.left, at.top - by, at.width, at.height);
		}
	};

	const paneEl = placed(document.body, 'pane', rect(700, 0, 300, 200));
	const paneDrop = vi.fn();
	const pane: CrossPaneTarget = { containerEl: paneEl, rowsEl: paneEl, scrollEl: paneEl, visibleBottom: () => 200, sorted: false, dropItems: paneDrop };
	const fileDrop = vi.fn<FilesTarget['dropItems']>();
	const files: FilesTarget = { containerEl: panelEl, takes: (path) => path === 'Dest.md', dropItems: fileDrop };

	document.elementFromPoint = (x, y) => {
		if (options.covered) return document.body;
		const hits = Array.from(document.querySelectorAll<HTMLElement>('.panel, .panel *, .pane')).filter((el) => {
			const box = el.getBoundingClientRect();
			return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
		});
		return hits[hits.length - 1] ?? document.body;
	};

	const host = {
		component: {
			registerDomEvent: (el: EventTarget, type: string, listener: EventListener, opts?: AddEventListenerOptions) => {
				el.addEventListener(type, listener, opts);
				cleanups.push(() => el.removeEventListener(type, listener, opts));
			},
			register: (cb: () => void) => cleanups.push(cb),
		},
		rowsEl: rows,
		edgeScroll: options.scrolls ? { scrollEl: rows, visibleBottomEl: placed(document.body, 'bottom', rect(0, 200, 300, 0)) } : null,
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
			filesTargets: () => [files],
			canDragCrossPane: () => true,
		},
	};
	enableMouseDrag(host as unknown as RowDragHost);
	const drag = (x: number, y: number) => pointer(window, 'pointermove', x, y);
	pointer(row, 'pointerdown', 100, 20);
	return {
		row,
		panelEl,
		destRow,
		drawFiles,
		shiftFiles,
		fileDrop,
		paneDrop,
		host,
		drag,
		release: (x: number, y: number) => pointer(window, 'pointerup', x, y),
	};
}

const ghost = () => document.body.querySelector(`.${GHOST_CLASS}`);
const highlighted = () => document.body.querySelectorAll(`.${FILES_ROW_TARGET_CLASS}`);

describe('dropping on a list in the Files panel', () => {
	test('highlights the list under the pointer, moves the item there and cleans up', () => {
		const t = setUp();

		t.drag(450, 45);
		expect(ghost()).not.toBeNull();
		expect(Array.from(highlighted())).toEqual([t.destRow]);

		t.release(450, 45);
		expect(t.fileDrop.mock.calls).toEqual([[[3], 'Dest.md']]);
		expect(t.host.drop).not.toHaveBeenCalled();
		expect(highlighted()).toHaveLength(0);
		expect(ghost()).toBeNull();
		expect(t.row.classList.contains(GHOST_SOURCE_CLASS)).toBe(false);
	});

	test('hangs the dragged row below the pointer over the panel, clear of the file', () => {
		const t = setUp();

		t.drag(450, 45);
		const top = Number.parseFloat(document.querySelector<HTMLElement>(`.${GHOST_CLASS}`)?.style.getPropertyValue('--princelists-ghost-y') ?? '');
		expect(top).toBeGreaterThan(t.destRow.getBoundingClientRect().bottom);

		t.drag(350, 45);
		expect(document.querySelector<HTMLElement>(`.${GHOST_CLASS}`)?.style.getPropertyValue('--princelists-ghost-y')).toBe('0px');
		t.release(350, 45);
	});

	test('moves a whole selection', () => {
		const t = setUp({ dragged: [3, 4] });

		t.drag(450, 45);
		t.release(450, 45);

		expect(t.fileDrop.mock.calls).toEqual([[[3, 4], 'Dest.md']]);
	});

	test.each([
		['on the list the item comes from', 450, 15],
		['on a note that is no list', 450, 75],
		['on a folder', 450, 105],
		['below the files', 450, 150],
		['off the panel', 650, 45],
	])('moves nothing when released %s', (_name, x, y) => {
		const t = setUp();

		t.drag(450, 45);
		t.drag(x, y);
		expect(highlighted()).toHaveLength(0);
		t.release(x, y);

		expect(t.fileDrop).not.toHaveBeenCalled();
		expect(t.host.drop).not.toHaveBeenCalled();
		expect(ghost()).toBeNull();
	});

	test.each([
		['hidden', { shown: false }],
		['in another window', { panelWin: {} as Window }],
	])('does not float the row for a panel that is %s', (_name, options) => {
		const t = setUp(options);

		t.drag(350, 45);

		expect(ghost()).toBeNull();
		t.release(350, 45);
	});

	test('takes no drop on a panel with something over it', () => {
		const t = setUp({ covered: true });

		t.drag(450, 45);
		t.release(450, 45);

		expect(highlighted()).toHaveLength(0);
		expect(t.fileDrop).not.toHaveBeenCalled();
	});

	test('cancels on Escape, clearing the highlight', () => {
		const t = setUp();

		t.drag(450, 45);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

		expect(highlighted()).toHaveLength(0);
		expect(ghost()).toBeNull();
		t.release(450, 45);
		expect(t.fileDrop).not.toHaveBeenCalled();
	});

	test('clears the highlight when the dragged row leaves the document', () => {
		const t = setUp();

		t.drag(450, 45);
		t.row.remove();
		t.drag(450, 46);

		expect(highlighted()).toHaveLength(0);
		expect(ghost()).toBeNull();
	});

	test('drops on the redrawn row of the same list under a still pointer', () => {
		const t = setUp();

		t.drag(450, 45);
		t.drawFiles();
		t.release(450, 45);

		expect(t.fileDrop.mock.calls).toEqual([[[3], 'Dest.md']]);
	});

	test('moves nothing when a note shifted under a still pointer', () => {
		const t = setUp();

		t.drag(450, 45);
		t.shiftFiles(30);
		t.release(450, 45);

		expect(t.fileDrop).not.toHaveBeenCalled();
		expect(ghost()).toBeNull();
	});

	test('drops on the list that shifted under a still pointer', () => {
		const t = setUp();

		t.drag(450, 15);
		t.shiftFiles(30);
		t.release(450, 15);

		expect(t.fileDrop.mock.calls).toEqual([[[3], 'Dest.md']]);
	});

	test.each([
		['in a scrolling list view', true],
		['in an embedded list', false],
	])('highlights the list now under the pointer as the panel scrolls, dragging %s', (_name, scrolls) => {
		const t = setUp({ scrolls });

		t.drag(450, 15);
		expect(highlighted()).toHaveLength(0);
		t.shiftFiles(30);
		t.panelEl.dispatchEvent(new Event('scroll'));

		expect(Array.from(highlighted())).toEqual([t.destRow]);
		t.release(450, 15);
	});

	test('takes over from reordering as soon as the pointer is on a panel beside the list', () => {
		const t = setUp({ panelLeft: 305 });

		t.drag(302, 45);
		expect(ghost()).toBeNull();
		t.drag(320, 45);
		expect(ghost()).not.toBeNull();
		t.release(320, 45);

		expect(t.fileDrop.mock.calls).toEqual([[[3], 'Dest.md']]);
	});

	test('moves nothing when the panel gave the row to another file under a still pointer', () => {
		const t = setUp();

		t.drag(450, 45);
		t.destRow.setAttribute('data-path', 'Other.md');
		t.release(450, 45);

		expect(t.fileDrop).not.toHaveBeenCalled();
	});

	test('moves and reorders nothing when released on a note in a panel beside the list', () => {
		const t = setUp({ panelLeft: 305 });

		t.drag(320, 75);
		expect(ghost()).not.toBeNull();
		t.release(320, 75);

		expect(t.fileDrop).not.toHaveBeenCalled();
		expect(t.host.drop).not.toHaveBeenCalled();
	});

	test('ignores a file path on an element around the panel', () => {
		const t = setUp();
		const around = document.body.appendChild(document.createElement('div'));
		around.setAttribute('data-path', 'Dest.md');
		around.appendChild(t.panelEl);

		t.drag(450, 150);
		expect(highlighted()).toHaveLength(0);
		t.release(450, 150);

		expect(t.fileDrop).not.toHaveBeenCalled();
	});

	test('takes both a pane and a file in one drag', () => {
		const t = setUp({ pane: true });

		t.drag(800, 45);
		t.drag(450, 45);
		expect(document.body.querySelector(`.${CROSS_TARGET_CLASS}`)).toBeNull();
		t.drag(800, 45);
		expect(highlighted()).toHaveLength(0);
		t.release(800, 45);

		expect(t.paneDrop).toHaveBeenCalledTimes(1);
		expect(t.fileDrop).not.toHaveBeenCalled();
	});
});

import { Platform } from 'obsidian';
import type { ShownRow } from '../core/drop';
import type { TrackedLine } from '../core/editing';
import { edgeStep, MOVE_TOLERANCE_PX } from '../core/touch-drag';
import { CARD_CLASS } from './card';
import { COLLAPSE_CLASS } from './collapse';
import { targetOf } from './dom';
import { createCrossPaneSession, entersCrossPane, type CrossPaneSession } from './cross-pane-drag';
import { carry, COUNT_ATTR, liftInPlace, type RowDragHost } from './drag-host';
import { createShuffleSession, hitOver, measureBoxes, type MeasuredBox, type ShuffleSession } from './drag-shuffle-dom';
import { GALLERY_IMG_CLASS } from './gallery-tile';
import { aimCarried, shownRows, type RowDrop } from './move';
import { isInNestedBlock, ownClosest } from './own-rows';
import { forgetDrawn, HEADING_CLASS, ITEM_CLASS, lineOf, TEXT_CLASS, TICK_SELECTOR } from './render-list';
import { onElementWindow } from './window-return';

const LIFTED_CLASS = 'princelists-lifted';
const LIFT_OFFSET = '--princelists-lift';
const LIFT_OFFSET_X = '--princelists-lift-x';
// Horizontal forgiveness past the list's edges before a drag cancels its landing spot.
const OFF_LIST_MARGIN_PX = 48;
// Interactive controls inside a row that handle their own clicks or drags.
const NOT_A_DRAG_ZONE = `${TICK_SELECTOR}, .${COLLAPSE_CLASS}, textarea, input, button`;

interface MouseLift {
	row: TrackedLine;
	others: TrackedLine[] | null;
	boxes: MeasuredBox[];
	shuffle: ShuffleSession;
	scrollAtLift: number;
	originTopAtLift: number;
	originLeftAtLift: number;
	shift: number;
	drop: RowDrop | null;
	crossPane: CrossPaneSession | null;
	frame: number | null;
	captured: boolean;
}

interface MousePress {
	pointerId: number;
	row: HTMLElement;
	kind: ShownRow['kind'];
	startX: number;
	startY: number;
	x: number;
	y: number;
	lift: MouseLift | null;
}

// Dragging rows, headings and texts with a mouse or trackpad on any platform, and with a pen on
// desktop, using Pointer Events (spec, "Dragging"). On mobile, pens use the hold-then-move touch
// drag so swiping still scrolls. The lifted row follows the pointer directly while surrounding rows
// shuffle smoothly to open the landing slot.
export function enableMouseDrag(host: RowDragHost): void {
	const { component, rowsEl, edgeScroll } = host;
	const scrollEl = edgeScroll?.scrollEl ?? null;
	const scrollTop = (): number => scrollEl?.scrollTop ?? 0;
	const originTop = (): number => (scrollEl ?? rowsEl).getBoundingClientRect().top;
	const originLeft = (): number => (scrollEl ?? rowsEl).getBoundingClientRect().left;
	let press: MousePress | null = null;
	let flushSettle: (() => void) | null = null;
	let cancelledPointerId: number | null = null;
	let swallowTimer: number | null = null;

	const cancelClickSwallowTimer = (): void => {
		if (swallowTimer === null) return;
		rowsEl.win.clearTimeout(swallowTimer);
		swallowTimer = null;
	};

	const releaseClickSwallow = (): void => {
		// Swallow only the click synthesized right after this pointer gesture, not later keyboard or programmatic clicks.
		cancelClickSwallowTimer();
		swallowTimer = rowsEl.win.setTimeout(() => {
			swallowTimer = null;
			host.swallowNextClick = false;
		}, 0);
	};

	const clearPendingSettle = (): void => {
		const run = flushSettle;
		flushSettle = null;
		run?.();
	};

	const releasePointer = (ending: MousePress, lift: MouseLift): void => {
		if (lift.frame !== null) rowsEl.win.cancelAnimationFrame(lift.frame);
		if (lift.captured && typeof rowsEl.releasePointerCapture === 'function') {
			try {
				if (rowsEl.hasPointerCapture(ending.pointerId)) rowsEl.releasePointerCapture(ending.pointerId);
			} catch {
				// Pointer capture already released.
			}
		}
	};

	const untrackLift = (lift: MouseLift): void => {
		host.untrack(lift.row);
		for (const other of lift.others ?? []) host.untrack(other);
	};

	const endLift = (ending: MousePress): void => {
		const lift = ending.lift;
		if (!lift) return;
		releasePointer(ending, lift);
		untrackLift(lift);
		ending.row.removeAttribute(COUNT_ATTR);
		lift.crossPane?.clear();
		lift.crossPane = null;
		lift.shuffle.clear();
		ending.row.removeClass(LIFTED_CLASS);
		ending.row.setCssProps({ [LIFT_OFFSET]: '', [LIFT_OFFSET_X]: '' });
		ending.lift = null;
	};

	const endPress = (): void => {
		clearPendingSettle();
		if (!press) return;
		endLift(press);
		press = null;
	};

	const isOutside = (current: MousePress): boolean => {
		const bounds = rowsEl.getBoundingClientRect();
		return (
			bounds.width > 0 &&
			(current.x < bounds.left - OFF_LIST_MARGIN_PX || current.x > bounds.right + OFF_LIST_MARGIN_PX)
		);
	};

	const update = (current: MousePress): void => {
		const lift = current.lift;
		if (!lift) return;
		if (!current.row.isConnected) {
			cancelledPointerId = current.pointerId;
			endPress();
			return;
		}
		const scrolled = scrollEl ? scrollTop() - lift.scrollAtLift : lift.originTopAtLift - originTop();
		const scrolledX = scrollEl ? 0 : lift.originLeftAtLift - originLeft();
		current.row.setCssProps({
			[LIFT_OFFSET]: `${current.y - current.startY + scrolled}px`,
			[LIFT_OFFSET_X]: `${current.x - current.startX + scrolledX}px`,
		});
		const line = lift.row.line;
		const outside = isOutside(current);
		const canCross =
			line !== null &&
			current.kind === 'item' &&
			(host.crossPane?.canDragCrossPane(line, lift.others) ?? false);
		if (canCross && host.crossPane) {
			if (!lift.crossPane && entersCrossPane(host.crossPane, rowsEl.win, outside, current.x, current.y)) {
				lift.crossPane = createCrossPaneSession(current.row, rowsEl, host.crossPane);
			}
			if (lift.crossPane) {
				const overCrossTarget = lift.crossPane.update(current.x, current.y);
				if (!outside && !overCrossTarget) {
					lift.crossPane.clear();
					lift.crossPane = null;
				}
			}
		} else if (lift.crossPane) {
			lift.crossPane.clear();
			lift.crossPane = null;
		}
		const inCross = Boolean(lift.crossPane);
		const y = current.y - lift.shift - originTop() + scrollTop();
		const over =
			line === null || outside || inCross
				? null
				: hitOver(lift.boxes, line, lift.others, current.x - originLeft(), y);
		lift.drop = line === null || !over ? null : aimCarried(shownRows(rowsEl), { line, kind: current.kind }, lift.others, over);
		lift.shuffle.update(line, lift.others, lift.drop, !outside && !inCross);
	};

	const step = (current: MousePress, scroll: NonNullable<RowDragHost['edgeScroll']>): number =>
		isOutside(current)
			? 0
			: edgeStep(current.y, scroll.scrollEl.getBoundingClientRect().top, scroll.visibleBottomEl.getBoundingClientRect().top);

	const keepScrolling = (current: MousePress): void => {
		const lift = current.lift;
		if (!lift || lift.frame !== null) return;
		if (lift.crossPane) {
			if (lift.crossPane.scrollStep(current.y) === 0) return;
			lift.frame = rowsEl.win.requestAnimationFrame(() => {
				lift.frame = null;
				if (current.lift !== lift) return;
				if (!lift.crossPane) {
					keepScrolling(current);
					return;
				}
				const by = lift.crossPane.scrollStep(current.y);
				if (by === 0) return;
				const moved = lift.crossPane.scrollBy(by);
				update(current);
				if (moved) keepScrolling(current);
			});
			return;
		}
		if (!edgeScroll || step(current, edgeScroll) === 0) return;
		lift.frame = rowsEl.win.requestAnimationFrame(() => {
			lift.frame = null;
			if (current.lift !== lift) return;
			if (lift.crossPane) {
				keepScrolling(current);
				return;
			}
			const by = step(current, edgeScroll);
			if (by === 0) return;
			const before = edgeScroll.scrollEl.scrollTop;
			edgeScroll.scrollEl.scrollTop += by;
			update(current);
			if (edgeScroll.scrollEl.scrollTop !== before) keepScrolling(current);
		});
	};

	const arm = (current: MousePress): void => {
		const initialLine = lineOf(current.row);
		if (initialLine === null || !current.row.isConnected) {
			endPress();
			return;
		}
		rowsEl.win.getSelection()?.removeAllRanges();
		const rowTop = current.row.getBoundingClientRect().top;
		const others = carry(host, initialLine, current.row);
		liftInPlace(host.liftScrollEl, current.row, () => {
			host.beforeLift();
			if (!others) host.endSelection();
		});
		const line = lineOf(current.row);
		if (!current.row.isConnected || line === null) {
			for (const other of others ?? []) host.untrack(other);
			current.row.removeAttribute(COUNT_ATTR);
			endPress();
			return;
		}
		const shift = rowTop - current.row.getBoundingClientRect().top;
		const boxes = measureBoxes(rowsEl, originLeft(), originTop(), scrollTop());
		const shuffle = createShuffleSession(rowsEl, current.row, boxes);
		let captured = false;
		if (typeof rowsEl.setPointerCapture === 'function') {
			try {
				rowsEl.setPointerCapture(current.pointerId);
				captured = true;
			} catch {
				captured = false;
			}
		}
		current.lift = {
			row: host.track(line),
			others,
			boxes,
			shuffle,
			scrollAtLift: scrollTop(),
			originTopAtLift: originTop(),
			originLeftAtLift: originLeft(),
			shift,
			drop: null,
			crossPane: null,
			frame: null,
			captured,
		};
		current.row.addClass(LIFTED_CLASS);
		forgetDrawn(current.row);
		cancelClickSwallowTimer();
		host.swallowNextClick = true;
	};

	component.registerDomEvent(rowsEl, 'pointerdown', (evt) => {
		const target = targetOf(evt);
		if (target && isInNestedBlock(rowsEl, target)) return;
		// A press anywhere on a text drags it (text design, "At a glance"), so a link or picture in it
		// stops being draggable before a drag can start. Touch and mobile pen need this too: Android's
		// WebView otherwise starts a native link or image drag on long press (dragstart -> pointercancel)
		// and aborts the touch drag. One in a row's title drags as itself.
		const text = target && ownClosest(rowsEl, target, `.${TEXT_CLASS}`);
		if (text) {
			for (let el = target.closest<HTMLElement>('a, img'); el && text.contains(el); el = el.parentElement?.closest<HTMLElement>('a, img') ?? null) {
				el.draggable = false;
			}
		}
		if (evt.pointerType === 'touch' || (Platform.isMobile && evt.pointerType === 'pen')) return;

		if (!evt.isPrimary || evt.button !== 0 || evt.shiftKey || evt.ctrlKey || evt.metaKey || evt.altKey) return;
		if (host.sorted) return;
		endPress();
		if (!target || target.closest(NOT_A_DRAG_ZONE)) return;
		const selector = host.dragsHeadings ? `.${ITEM_CLASS}, .${HEADING_CLASS}, .${TEXT_CLASS}` : `.${ITEM_CLASS}, .${TEXT_CLASS}`;
		const row = ownClosest(rowsEl, target, selector);
		if (!row || row.hasClass(CARD_CLASS)) return;
		const kind: ShownRow['kind'] = row.hasClass(HEADING_CLASS) ? 'heading' : row.hasClass(TEXT_CLASS) ? 'text' : 'item';
		const media = target.closest<HTMLElement>('a, img');
		if (kind !== 'text' && media && !media.hasClass(GALLERY_IMG_CLASS)) return;
		press = {
			pointerId: evt.pointerId,
			row,
			kind,
			startX: evt.clientX,
			startY: evt.clientY,
			x: evt.clientX,
			y: evt.clientY,
			lift: null,
		};
	});

	onElementWindow(component, rowsEl, (win) => {
		component.registerDomEvent(win, 'pointermove', (evt) => {
			if (rowsEl.win !== win || !press || press.pointerId !== evt.pointerId) return;
			press.x = evt.clientX;
			press.y = evt.clientY;
			if (!press.lift) {
				if (Math.hypot(press.x - press.startX, press.y - press.startY) <= MOVE_TOLERANCE_PX) return;
				arm(press);
			}
			if (press?.lift) {
				update(press);
				if (press?.lift) keepScrolling(press);
			}
		});
		component.registerDomEvent(win, 'pointerup', (evt) => {
			if (rowsEl.win !== win) return;
			if (evt.pointerId === cancelledPointerId) {
				cancelledPointerId = null;
				releaseClickSwallow();
			}
			if (!press || press.pointerId !== evt.pointerId) return;
			const ending = press;
			const lift = ending.lift;
			if (!lift) {
				press = null;
				return;
			}
			const line = lift.row.line;
			const drop = lift.drop;
			const crossPane = lift.crossPane;
			const stillThere = ending.row.isConnected;
			press = null;
			ending.lift = null;
			lift.crossPane = null;
			releasePointer(ending, lift);
			releaseClickSwallow();
			if (crossPane?.hasDrop() && line !== null && stillThere && !(lift.others?.some((other) => other.line === null))) {
				const carried = [line, ...(lift.others ?? []).map((other) => other.line as number)];
				untrackLift(lift);
				ending.row.removeAttribute(COUNT_ATTR);
				lift.shuffle.clear();
				ending.row.removeClass(LIFTED_CLASS);
				ending.row.setCssProps({ [LIFT_OFFSET]: '', [LIFT_OFFSET_X]: '' });
				clearPendingSettle();
				flushSettle = crossPane.commit(carried);
				return;
			}
			crossPane?.clear();
			const onDrop =
				line !== null && drop && stillThere
					? () => {
							if (!ending.row.isConnected || lift.row.line !== line) return;
							host.drop(line, drop);
						}
					: null;
			let cleaned = false;
			let flush: (() => void) | null = null;
			const cleanup = (): void => {
				cleaned = true;
				if (flush && flushSettle === flush) flushSettle = null;
				untrackLift(lift);
				ending.row.removeAttribute(COUNT_ATTR);
				ending.row.removeClass(LIFTED_CLASS);
				ending.row.setCssProps({ [LIFT_OFFSET]: '', [LIFT_OFFSET_X]: '' });
			};
			flush = lift.shuffle.settle(onDrop, cleanup);
			if (!cleaned) flushSettle = flush;
		});
		component.registerDomEvent(win, 'pointercancel', (evt) => {
			if (rowsEl.win !== win) return;
			if (evt.pointerId === cancelledPointerId) {
				cancelledPointerId = null;
				releaseClickSwallow();
			}
			if (!press || press.pointerId !== evt.pointerId) return;
			if (press.lift) releaseClickSwallow();
			endPress();
		});
		component.registerDomEvent(
			win,
			'keydown',
			(evt) => {
				if (rowsEl.win !== win || !press?.lift || evt.key !== 'Escape') return;
				evt.preventDefault();
				evt.stopPropagation();
				cancelledPointerId = press.pointerId;
				endPress();
			},
			{ capture: true },
		);
		const cancelOnWindowEvent = (): void => {
			if (rowsEl.win !== win) return;
			if (press?.lift || cancelledPointerId !== null) {
				cancelledPointerId = null;
				releaseClickSwallow();
			}
			endPress();
		};
		component.registerDomEvent(win, 'blur', cancelOnWindowEvent);
		component.registerDomEvent(win, 'resize', cancelOnWindowEvent);
		if (!scrollEl) {
			component.registerDomEvent(
				win.document,
				'scroll',
				() => {
					if (rowsEl.win === win && press?.lift) update(press);
				},
				{ capture: true, passive: true },
			);
		}
	});

	if (scrollEl) {
		component.registerDomEvent(
			scrollEl,
			'scroll',
			() => {
				if (press?.lift) update(press);
			},
			{ passive: true },
		);
	}

	component.registerDomEvent(rowsEl, 'lostpointercapture', (evt) => {
		if (press?.lift && press.pointerId === evt.pointerId) {
			releaseClickSwallow();
			endPress();
		}
	});

	component.register(() => {
		cancelClickSwallowTimer();
		endPress();
	});
}

import { LIST_NAME_BUTTON_CLASS, LIST_PATH_ATTR } from './list-path';

export const NAME_TARGET_CLASS = 'princelists-name-target';

/** A Lists tab that dragged items can be dropped on. */
export interface NameTarget {
	/** Holds the names, and scrolls them. */
	readonly scrollEl: HTMLElement;
	/** The list the dragged rows come from, whose name takes no drop. */
	readonly sourcePath: string;
	/** Moves the items on `rows` to the end of the list at `path`. */
	dropItems(rows: readonly number[], path: string): void;
}

function shownRect(target: NameTarget, sourceWin: Window): DOMRect | null {
	if (!target.scrollEl.isConnected || target.scrollEl.win !== sourceWin) return null;
	const rect = target.scrollEl.getBoundingClientRect();
	return rect.width > 0 && rect.height > 0 ? rect : null;
}

/** True when the tab is showing in `sourceWin`, not behind another tab or in a collapsed sidebar. */
export function isVisibleNameTarget(target: NameTarget, sourceWin: Window): boolean {
	return shownRect(target, sourceWin) !== null;
}

/** True when `(x, y)` is on the tab's showing area with nothing over it. */
export function isPointInNameTarget(target: NameTarget, sourceWin: Window, x: number, y: number): boolean {
	const rect = shownRect(target, sourceWin);
	if (!rect || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return false;
	const top = target.scrollEl.doc.elementFromPoint?.(x, y);
	return !top || target.scrollEl.contains(top);
}

/** The name at `(x, y)` that takes a drop, for a point `isPointInNameTarget` accepts. */
export function nameAt(target: NameTarget, x: number, y: number): HTMLElement | null {
	for (const el of target.scrollEl.querySelectorAll<HTMLElement>(`.${LIST_NAME_BUTTON_CLASS}`)) {
		const rect = el.getBoundingClientRect();
		if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
		return el.getAttribute(LIST_PATH_ATTR) === target.sourcePath ? null : el;
	}
	return null;
}

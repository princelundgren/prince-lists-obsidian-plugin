export const FILES_ROW_TARGET_CLASS = 'princelists-files-row-target';

// Undocumented: Obsidian's Files panel puts each file's vault path on its row. Read it only here, and
// never change more of the panel than the class above.
const FILE_PATH_ATTR = 'data-path';

/** Obsidian's Files panel, whose lists take dragged items. */
export interface FilesTarget {
	readonly containerEl: HTMLElement;
	/** Whether the file at `path` is a list the dragged items can move to. */
	takes(path: string): boolean;
	/** Moves the items on `rows` to the top of the list at `path`. */
	dropItems(rows: readonly number[], path: string): void;
}

/** A row in the Files panel that takes the drop. */
export interface FilesRow {
	readonly target: FilesTarget;
	readonly el: HTMLElement;
	readonly path: string;
}

/** True when the panel is showing in `sourceWin`, not behind another tab or in a collapsed sidebar. */
export function isVisibleFilesTarget(target: FilesTarget, sourceWin: Window): boolean {
	const rect = target.containerEl.getBoundingClientRect();
	return target.containerEl.win === sourceWin && rect.width > 0 && rect.height > 0;
}

/** What the pointer is over in the Files panel: `row` is null where no list takes the drop. */
export interface FilesHit {
	readonly row: FilesRow | null;
}

/** The hit at `(x, y)`, or null off the panels or where something covers them. */
export function filesHitAt(targets: readonly FilesTarget[], doc: Document, x: number, y: number): FilesHit | null {
	if (targets.length === 0) return null;
	const top = doc.elementFromPoint(x, y);
	const target = targets.find((candidate) => candidate.containerEl.contains(top));
	return target ? { row: filesRowFrom(target, top) } : null;
}

/** Moves the highlight from `previous` to `next`, touching neither when they are the same row. */
export function highlightFilesRow(previous: FilesRow | null, next: FilesRow | null): void {
	if (previous?.el === next?.el) return;
	previous?.el.removeClass(FILES_ROW_TARGET_CLASS);
	next?.el.addClass(FILES_ROW_TARGET_CLASS);
}

function filesRowFrom(target: FilesTarget, top: Element | null): FilesRow | null {
	const el = top?.closest<HTMLElement>(`[${FILE_PATH_ATTR}]`);
	const path = el?.getAttribute(FILE_PATH_ATTR);
	return el && path && target.containerEl.contains(el) && target.takes(path) ? { target, el, path } : null;
}

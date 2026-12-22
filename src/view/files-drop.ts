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

/** The panel at `(x, y)`, with nothing over it. */
export function filesTargetAt(targets: readonly FilesTarget[], doc: Document, x: number, y: number): FilesTarget | null {
	if (targets.length === 0) return null;
	const top = doc.elementFromPoint(x, y);
	return targets.find((target) => target.containerEl.contains(top)) ?? null;
}

/** The row at `(x, y)` in `target` when its file takes the drop. */
export function filesRowAt(target: FilesTarget, x: number, y: number): FilesRow | null {
	const el = target.containerEl.doc.elementFromPoint(x, y)?.closest<HTMLElement>(`[${FILE_PATH_ATTR}]`);
	const path = el?.getAttribute(FILE_PATH_ATTR);
	return el && path && target.takes(path) ? { target, el, path } : null;
}

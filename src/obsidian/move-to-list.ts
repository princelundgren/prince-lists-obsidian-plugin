import { FuzzySuggestModal, MarkdownView, Notice, type App, type FuzzyMatch, type TFile } from 'obsidian';
import { VIEW_TYPE_LIST, VIEW_TYPE_MARKDOWN } from '../constants';
import { sectionHeadingOf } from '../core/collapsed';
import { UnsafeEditError } from '../core/edit-check';
import type { OwnEdit } from '../core/follow';
import { isMarkerValue } from '../core/frontmatter';
import { countPhrase, headingChoices, planGroupDelete } from '../core/group-edits';
import { inverse } from '../core/history';
import { splitLines } from '../core/lines';
import { itemPlaceLine, type ItemPlace } from '../core/list-actions';
import { parseList } from '../core/parse';
import { extractMoveBlocks, planInsertMovedItems, type PastePlace } from '../core/paste';
import { closeCard } from '../view/card';
import { showUndoNotice } from '../view/delete';
import type { PrinceListView } from '../view/list-view';
import { clearSelection } from '../view/select';
import type { SelectionHost } from '../view/selection-host';
import { CHANGED_ELSEWHERE_NOTICE, SAVE_FAILED_NOTICE, UNSAFE_EDIT_NOTICE, writeAction } from '../view/write';
import { editListFile } from './file-edit';
import { contentStartLine, isListText } from './marker';

export interface MoveToListOptions {
	clearSelection?: boolean;
	expectedLine?: { line: number; text: string } | null;
	onFinish?: () => void;
}

/** True when the vault has at least one PrinceLists note other than `currentPath`. */
export function hasOtherLists(app: App, currentPath: string | null): boolean {
	if (!currentPath) return false;
	const files = app?.vault?.getMarkdownFiles?.();
	if (!files) return false;
	return files.some((file) => file.path !== currentPath && isMarkerValue(app.metadataCache?.getFileCache(file)?.frontmatter));
}

export function otherLists(app: App, currentPath: string): TFile[] {
	const files = app?.vault?.getMarkdownFiles?.() ?? [];
	return files
		.filter((file) => file.path !== currentPath && isMarkerValue(app.metadataCache?.getFileCache(file)?.frontmatter))
		.sort((a, b) => a.basename.localeCompare(b.basename) || a.path.localeCompare(b.path));
}

export function listLabels(lists: readonly TFile[]): (file: TFile) => string {
	const counts = new Map<string, number>();
	for (const file of lists) counts.set(file.basename, (counts.get(file.basename) ?? 0) + 1);
	const duplicateNames = new Set(Array.from(counts.entries()).filter(([, c]) => c > 1).map(([name]) => name));
	return (file: TFile) => {
		const folder = file.parent?.path;
		return duplicateNames.has(file.basename) && folder && folder !== '/' ? `${file.basename} (${folder})` : file.basename;
	};
}

export function createPickerModal<T>(
	app: App,
	placeholder: string,
	items: readonly T[],
	textOf: (item: T) => string,
	onPick: (item: T) => void,
	onDismiss: (chosen: boolean) => void,
): FuzzySuggestModal<T> {
	class PickerModal extends FuzzySuggestModal<T> {
		private chosen = false;

		constructor() {
			super(app);
			this.setPlaceholder(placeholder);
		}

		getItems(): T[] {
			return [...items];
		}

		getItemText(item: T): string {
			return textOf(item);
		}

		// SuggestModal.selectSuggestion closes the modal (calling onClose) before onChooseItem,
		// so mark chosen here to keep line tracking and openModals alive across the transition.
		override selectSuggestion(value: FuzzyMatch<T>, evt: MouseEvent | KeyboardEvent): void {
			this.chosen = true;
			super.selectSuggestion(value, evt);
		}

		onChooseItem(item: T): void {
			this.chosen = true;
			onPick(item);
		}

		onClose(): void {
			super.onClose();
			onDismiss(this.chosen);
		}
	}
	return new PickerModal();
}

/**
 * Opens a two-step picker (list, then heading if the destination has headings) and moves the items
 * on `rows` to the chosen list. Writes destination first, rolls back on source-delete refusal, and
 * offers a guarded two-file Undo notice without pushing a one-sided step onto single-file Cmd+Z.
 */
export function openMoveToList(view: SelectionHost, rows: readonly number[], options: MoveToListOptions = {}): void {
	const sourceFile = view.file;
	if (view.viewClosed || !sourceFile || rows.length === 0) {
		options.onFinish?.();
		return;
	}
	const lists = otherLists(view.app, sourceFile.path);
	if (lists.length === 0) {
		new Notice('No other lists in this vault.');
		options.onFinish?.();
		return;
	}
	const labelOf = listLabels(lists);

	const tracked = [...new Set(rows)].map((line) => view.editing.track(line));
	let finished = false;
	if (view.openModals !== undefined) view.openModals++;
	const finish = () => {
		if (finished) return;
		finished = true;
		for (const item of tracked) view.editing.untrack(item);
		if (!view.viewClosed && view.file === sourceFile) {
			if (view.openModals !== undefined) view.openModals = Math.max(0, view.openModals - 1);
			options.onFinish?.();
		}
	};

	const listModal = createPickerModal(
		view.app,
		'Move to list…',
		lists,
		labelOf,
		(destFile) => void pickHeadingAndMove(view, sourceFile, destFile, tracked, options, finish),
		(chosen) => {
			view.activeModals?.delete(listModal);
			if (!chosen) finish();
		},
	);
	view.activeModals?.add(listModal);
	listModal.open();
}

async function pickHeadingAndMove(
	view: SelectionHost,
	sourceFile: TFile,
	destFile: TFile,
	tracked: readonly { line: number | null }[],
	options: MoveToListOptions,
	finish: () => void,
): Promise<void> {
	if (view.viewClosed || view.file !== sourceFile) return finish();
	if (!(await flushOpenDestinationPanes(view.app, destFile))) return finish();
	if (view.viewClosed || view.file !== sourceFile) return finish();
	let destText: string;
	try {
		destText = await view.app.vault.read(destFile);
	} catch (error) {
		console.error(error);
		new Notice("Couldn't read the destination list.");
		return finish();
	}
	if (view.viewClosed || view.file !== sourceFile) return finish();
	if (!isListText(destText)) {
		new Notice(`${destFile.basename} is no longer a list.`);
		return finish();
	}
	const choices = headingChoices(destText, contentStartLine(destText));
	if (choices.length <= 1) {
		try {
			await runCrossListMove(view, sourceFile, destFile, { endOf: null }, null, tracked, options);
		} finally {
			finish();
		}
		return;
	}
	const destLines = splitLines(destText);
	const headingModal = createPickerModal(
		view.app,
		'Move to heading…',
		choices,
		(choice) => choice.label,
		(choice) => {
			const expectedText = choice.headingLine === null ? null : (destLines[choice.headingLine]?.text ?? null);
			const expectedLine = choice.headingLine !== null && expectedText !== null ? { line: choice.headingLine, text: expectedText } : null;
			void runCrossListMove(view, sourceFile, destFile, { endOf: choice.headingLine }, expectedLine, tracked, options).finally(finish);
		},
		(chosen) => {
			view.activeModals?.delete(headingModal);
			if (!chosen) finish();
		},
	);
	view.activeModals?.add(headingModal);
	headingModal.open();
}

/**
 * Moves the items on `rows` from `view` to an exact `ItemPlace` slot in `destFile` (used by
 * drag-and-drop). Shares the same destination-first write, rollback, and two-file Undo
 * notice as `openMoveToList`.
 */
export async function moveItemsToListAt(
	view: SelectionHost,
	destFile: TFile,
	place: ItemPlace,
	rows: readonly number[],
	options: MoveToListOptions = {},
): Promise<void> {
	const sourceFile = view.file;
	if (view.viewClosed || !sourceFile || sourceFile.path === destFile.path || rows.length === 0) {
		options.onFinish?.();
		return;
	}
	const tracked = [...new Set(rows)].map((line) => view.editing.track(line));
	try {
		await runCrossListMove(view, sourceFile, destFile, place, options.expectedLine ?? null, tracked, options);
	} finally {
		for (const item of tracked) view.editing.untrack(item);
		if (!view.viewClosed && view.file === sourceFile) options.onFinish?.();
	}
}

export async function flushOpenDestinationPanes(app: App, destFile: TFile): Promise<boolean> {
	try {
		for (const leaf of app.workspace.getLeavesOfType(VIEW_TYPE_LIST)) {
			const other = leaf.view as PrinceListView;
			if (other.file?.path === destFile.path) await other.save();
		}
		for (const leaf of app.workspace.getLeavesOfType(VIEW_TYPE_MARKDOWN)) {
			const md = leaf.view;
			if (md instanceof MarkdownView && md.file?.path === destFile.path) await md.save();
		}
		return true;
	} catch (error) {
		console.error(error);
		new Notice(SAVE_FAILED_NOTICE);
		return false;
	}
}

async function runCrossListMove(
	view: SelectionHost,
	sourceFile: TFile,
	destFile: TFile,
	place: PastePlace,
	expectedLine: { line: number; text: string } | null,
	tracked: readonly { line: number | null }[],
	options: MoveToListOptions,
): Promise<void> {
	await view.enqueue(async () => {
		if (view.viewClosed || view.file !== sourceFile) return;
		const currentRows = tracked.map((t) => t.line);
		if (currentRows.some((line) => line === null)) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		try {
			await view.save();
		} catch (error) {
			console.error(error);
			new Notice(SAVE_FAILED_NOTICE);
			return;
		}
		if (view.viewClosed || view.file !== sourceFile) return;
		const freshRows = tracked.map((t) => t.line);
		if (freshRows.some((line) => line === null)) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		const sourceBefore = view.text;
		if (!isListText(sourceBefore)) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		const blocks = extractMoveBlocks(sourceBefore, contentStartLine(sourceBefore), freshRows as number[]);
		if (!blocks || blocks.length === 0) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		if (!(await flushOpenDestinationPanes(view.app, destFile))) return;
		if (view.viewClosed || view.file !== sourceFile) return;
		if (view.text !== sourceBefore) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		let destBefore: string;
		try {
			destBefore = await view.app.vault.read(destFile);
		} catch (error) {
			console.error(error);
			new Notice("Couldn't read the destination list.");
			return;
		}
		if (view.viewClosed || view.file !== sourceFile) return;
		if (view.text !== sourceBefore) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		if (!isListText(destBefore)) {
			new Notice(`${destFile.basename} is no longer a list.`);
			return;
		}
		if (expectedLine !== null && splitLines(destBefore)[expectedLine.line]?.text !== expectedLine.text) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		let destPlan;
		let sourcePlan;
		try {
			destPlan = planInsertMovedItems(destBefore, contentStartLine(destBefore), place, blocks);
			sourcePlan = planGroupDelete(sourceBefore, contentStartLine(sourceBefore), freshRows as number[]);
		} catch (error) {
			if (error instanceof UnsafeEditError) {
				new Notice(UNSAFE_EDIT_NOTICE);
				return;
			}
			throw error;
		}
		if (!destPlan || !sourcePlan) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		const destResult = await editListFile(view.app, destFile, destBefore, destPlan.next);
		if (destResult !== 'written') return;
		if (!view.viewClosed && view.file === sourceFile && view.text === sourceBefore) {
			if (view.card && view.selected !== null && (freshRows as number[]).includes(view.selected)) closeCard(view);
		}
		const srcResult =
			view.viewClosed || view.file !== sourceFile
				? 'stale'
				: await writeAction(view, sourcePlan.next, sourceBefore, null, { ...sourcePlan.edit, history: 'clear' });
		if (srcResult !== 'written') {
			const rolled = await editListFile(view.app, destFile, destPlan.next, destBefore, null);
			if (rolled === 'written') {
				if (srcResult !== 'failed') new Notice(CHANGED_ELSEWHERE_NOTICE);
			} else {
				new Notice(`Moved to ${destFile.basename}, but this list changed so the original wasn't removed.`);
			}
			return;
		}
		view.onFileWritten?.(destFile.path);
		if (place !== 'first' && !('endOf' in place)) {
			const anchorLine = itemPlaceLine(place);
			const landing = anchorLine === null ? null : sectionHeadingOf(parseList(splitLines(destBefore), contentStartLine(destBefore)), anchorLine);
			if (landing !== null) {
				for (const leaf of view.app.workspace.getLeavesOfType(VIEW_TYPE_LIST)) {
					const other = leaf.view as PrinceListView;
					if (!other.viewClosed && other.file?.path === destFile.path && other.collapsed?.lines().has(landing)) {
						other.collapsed.expand(landing);
						other.render();
					}
				}
			}
		}
		if (view.viewClosed || view.file !== sourceFile) return;
		if (options.clearSelection) clearSelection(view);
		view.render();
		offerCrossListUndo(
			view,
			sourceFile,
			destFile,
			`${countPhrase(blocks.length, 0)} moved to ${destFile.basename}.`,
			sourceBefore,
			sourcePlan.next,
			sourcePlan.edit,
			destBefore,
			destPlan.next,
		);
	});
}

export function offerCrossListUndo(
	view: SelectionHost,
	sourceFile: TFile,
	destFile: TFile,
	message: string,
	sourceBefore: string,
	sourceAfter: string,
	sourceEdit: OwnEdit,
	destBefore: string,
	destAfter: string,
): void {
	const undoEdit = { ...inverse(sourceEdit, sourceAfter, sourceBefore), history: 'clear' as const };
	showUndoNotice(message, () => {
		void view.enqueue(async () => {
			if (view.viewClosed || view.file !== sourceFile) return;
			try {
				await view.save();
			} catch (error) {
				console.error(error);
				new Notice(SAVE_FAILED_NOTICE);
				return;
			}
			if (view.viewClosed || view.file !== sourceFile) return;
			if (view.text !== sourceAfter) {
				new Notice("A list changed since that move, so it can't be undone.");
				return;
			}
			if (!(await flushOpenDestinationPanes(view.app, destFile))) return;
			if (view.viewClosed || view.file !== sourceFile) return;
			let currentDest: string;
			try {
				currentDest = await view.app.vault.read(destFile);
			} catch (error) {
				console.error(error);
				new Notice("A list changed since that move, so it can't be undone.");
				return;
			}
			if (view.viewClosed || view.file !== sourceFile) return;
			if (view.text !== sourceAfter || currentDest !== destAfter) {
				new Notice("A list changed since that move, so it can't be undone.");
				return;
			}
			const restoredSource = await writeAction(view, sourceBefore, sourceAfter, null, undoEdit);
			if (restoredSource !== 'written') {
				if (restoredSource !== 'failed') new Notice("A list changed since that move, so it can't be undone.");
				return;
			}
			const restoredDest = await editListFile(view.app, destFile, destAfter, destBefore, null);
			if (restoredDest === 'written') view.onFileWritten?.(destFile.path);
			if (!view.viewClosed && view.file === sourceFile) view.render();
			if (restoredDest !== 'written') {
				new Notice(`Restored this list, but ${destFile.basename} changed so what was moved wasn't removed there.`);
			}
		});
	});
}

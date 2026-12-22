import { Notice, type TFile } from 'obsidian';
import { UnsafeEditError } from '../core/edit-check';
import { splitLines } from '../core/lines';
import { parseList } from '../core/parse';
import { extractSectionLines, planAppendSection, planSectionDelete } from '../core/section-actions';
import { closeCard } from '../view/card';
import type { SelectionHost } from '../view/selection-host';
import { CHANGED_ELSEWHERE_NOTICE, SAVE_FAILED_NOTICE, UNSAFE_EDIT_NOTICE, writeAction } from '../view/write';
import { listLabels } from './all-lists';
import { editListFile } from './file-edit';
import { contentStartLine, isListText } from './marker';
import {
	createPickerModal,
	flushOpenDestinationPanes,
	offerCrossListUndo,
	otherLists,
	type MoveToListOptions,
} from './move-to-list';

/**
 * Opens a list picker modal and moves the whole section starting at `headingLine` (heading, items,
 * text blocks, and untouched blocks) to the end of the chosen PrinceLists note. Writes destination
 * first, rolls back on source-delete refusal, and offers a guarded two-file Undo notice.
 */
export function openMoveSectionToList(view: SelectionHost, headingLine: number, options: MoveToListOptions = {}): void {
	const sourceFile = view.file;
	if (view.viewClosed || !sourceFile) {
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
	const tracked = view.editing.track(headingLine);
	let finished = false;
	if (view.openModals !== undefined) view.openModals++;
	const finish = () => {
		if (finished) return;
		finished = true;
		view.editing.untrack(tracked);
		if (!view.viewClosed && view.file === sourceFile) {
			if (view.openModals !== undefined) view.openModals = Math.max(0, view.openModals - 1);
			options.onFinish?.();
		}
	};

	const listModal = createPickerModal(
		view.app,
		'Move section to list…',
		lists,
		labelOf,
		(destFile) => void runMoveSectionToList(view, sourceFile, destFile, tracked).finally(finish),
		(chosen) => {
			view.activeModals?.delete(listModal);
			if (!chosen) finish();
		},
	);
	view.activeModals?.add(listModal);
	listModal.open();
}

async function runMoveSectionToList(
	view: SelectionHost,
	sourceFile: TFile,
	destFile: TFile,
	tracked: { line: number | null },
): Promise<void> {
	await view.enqueue(async () => {
		if (view.viewClosed || view.file !== sourceFile) return;
		if (tracked.line === null) {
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
		const currentHeading = tracked.line;
		if (currentHeading === null) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		const sourceBefore = view.text;
		if (!isListText(sourceBefore)) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		const sourceContentStart = contentStartLine(sourceBefore);
		const sectionLines = extractSectionLines(sourceBefore, sourceContentStart, currentHeading);
		if (!sectionLines || sectionLines.length === 0) {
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
		let destPlan;
		let sourcePlan;
		try {
			destPlan = planAppendSection(destBefore, contentStartLine(destBefore), sectionLines);
			sourcePlan = planSectionDelete(sourceBefore, sourceContentStart, currentHeading);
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
		if (!view.viewClosed && view.file === sourceFile && view.text === sourceBefore && view.card && view.selected !== null) {
			const section = parseList(splitLines(sourceBefore), sourceContentStart).sections.find(
				(candidate) => candidate.headingLine === currentHeading,
			);
			if (section && view.selected >= currentHeading && view.selected < section.endLine) closeCard(view);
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
		if (view.viewClosed || view.file !== sourceFile) return;
		view.render();
		offerCrossListUndo(
			view,
			sourceFile,
			destFile,
			`Section moved to ${destFile.basename}.`,
			sourceBefore,
			sourcePlan.next,
			sourcePlan.edit,
			destBefore,
			destPlan.next,
		);
	});
}

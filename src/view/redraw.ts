import { listStripTags } from '../core/display';
import { litForStrip, NO_LIT_TAGS } from '../core/tags';
import { emptyHint } from '../core/empty-hint';
import { isListText } from '../obsidian/marker';
import { hasNoItems, showsAddButton } from './add-button';
import { dismissCard, refreshCard } from './card';
import { followCardPopover } from './card-float';
import { fitHeight, replaceKeeping } from './dom';
import { buildListNote, buildListTitle, refreshListNote, TITLE_ROW_CLASS } from './fields';
import { addArchivedToggle, addStarredToggle, buildFilterField, NO_MATCH_CLASS, NO_MATCH_HINT } from './filter';
import { GALLERY_CLASS } from './gallery-tile';
import { ADD_KEY_NAME } from './keys';
import { captureRowFocus, restoreRowFocus } from './row-focus';
import { paintFind } from './list-find';
import { buildListTags, LIST_TAG_BUTTON_CLASS, LIST_TAGS_CLASS } from './list-tags';
import { addSortToggle } from './list-sort';
import type { PrinceListView } from './list-view';
import { drawnRows, EMPTY_HINT_CLASS, END_CLASS, OPEN_AS_MARKDOWN_CLASS, renderList, type CardPlace, type FieldPlace } from './render-list';
import { drawSelection, focusList } from './select';
import { buildTagStrip, clampTagStripInView, showsTagStrip } from './tag-strip';
import { dropTextEditor, placeTextEditor } from './text-editor';

// Draws everything again from the view's text, except the title, list note, card, heading field, text
// editor or title's tag button that holds focus, or is about to (`focusing`): those stay in place and update
// after blur. The list note, the card, and rows, headings and texts that show the same move into the
// new drawing, so what they render isn't loaded again.
export function redraw(view: PrinceListView, focusing: Element | null): void {
	const { contentEl, listScrollEl, listSizerEl } = view;
	const { scrollTop } = listScrollEl;
	const rowFocus = captureRowFocus(view);
	const kept = keptElement(view, focusing);
	const isEmpty = hasNoItems(view);
	const drawn = drawnRows(listSizerEl);
	const fresh = createDiv();
	let slot: HTMLElement | null = null;
	const titleRow = fresh.createDiv({ cls: TITLE_ROW_CLASS });
	if (kept && kept === view.listTitleEl) slot = titleRow.createDiv();
	else view.listTitleEl = buildListTitle(view, titleRow);
	if (isListText(view.text)) {
		slot = buildListTags(view, titleRow, kept) ?? slot;
		const { lines, model, inherited } = view.parse();
		if (kept && kept === view.listNoteEl) {
			slot = fresh.createDiv();
		} else if (view.listNoteEl) {
			fresh.append(view.listNoteEl);
			refreshListNote(view);
		} else {
			view.listNoteEl = buildListNote(view, fresh);
		}
		if (view.filter === null) {
			view.filterField = null;
		} else if (kept && kept === view.filterField?.rowEl) {
			slot = fresh.createDiv();
		} else if (view.filterField) {
			fresh.append(view.filterField.rowEl);
		} else {
			view.filterField = buildFilterField(view, fresh);
			addStarredToggle(view.filterField);
			addArchivedToggle(view.filterField);
			addSortToggle(view.filterField);
		}
		if (showsTagStrip(view)) {
			const shown = { showArchived: view.showArchived, archiveDelayMs: view.archiveDelay.ms };
			const strip = listStripTags(lines, model, new Date(), shown, view.litTags.tags, inherited);
			view.litTags = litForStrip(view.litTags, strip);
			buildTagStrip(fresh, strip, view.litTags);
		}
		const card = placeCard(view, kept);
		if (card?.keeps) slot = card.el;
		// Opening a text's editor takes focus from the heading field, which closes it, so one at most is open.
		const field = placeField(view, kept) ?? placeTextEditor(view, kept);
		if (field?.keeps) slot = field.el;
		const skip = view.editing.listNoteRange() ?? view.editing.textRange();
		const listDrawn = renderList(view, fresh, lines, model, card, view.blocks, skip, field, drawn);
		view.rowsHeldBack = listDrawn.heldBack;
		if (isEmpty) fresh.createDiv({ cls: EMPTY_HINT_CLASS, text: emptyHint(ADD_KEY_NAME, showsAddButton(view)) });
		if (listDrawn.foundNothing) fresh.createDiv({ cls: NO_MATCH_CLASS, text: NO_MATCH_HINT });
		// Room to scroll the last row clear of the floating "+".
		fresh.createDiv({ cls: END_CLASS });
	} else {
		dismissCard(view);
		dropTextEditor(view);
		view.endListNote();
		view.dropListNoteEditor();
		view.headingField = null;
		view.listNoteEl = null;
		view.filter = null;
		view.starredOnly = false;
		view.sortBy = 'none';
		view.litTags = NO_LIT_TAGS;
		view.tagStripExpanded = false;
		view.filterField = null;
		view.rowsHeldBack = false;
		fresh.createEl('p', { text: "This note isn't a list" });
		fresh.createEl('button', { text: 'Open as Markdown', cls: OPEN_AS_MARKDOWN_CLASS });
	}
	// The chips beside the title are drawn again, so focus they held moves to what is drawn there now.
	const titleTags = `.${LIST_TAGS_CLASS}, .${LIST_TAG_BUTTON_CLASS}`;
	const active = contentEl.doc.activeElement;
	const titleTagsHadFocus = active !== null && listSizerEl.contains(active) && active.matches(titleTags);
	replaceKeeping(listSizerEl, fresh, kept, slot);
	clampTagStripInView(view);
	if (titleTagsHadFocus && !listSizerEl.contains(active)) {
		const drawn = listSizerEl.querySelector<HTMLElement>(titleTags);
		if (drawn) drawn.focus();
		else focusList(view);
	}
	for (const el of Array.from(view.blocks.keys())) if (!listSizerEl.contains(el)) view.dropBlock(el);
	listSizerEl.toggleClass('princelists-is-empty', isEmpty);
	listSizerEl.toggleClass(GALLERY_CLASS, Boolean(view.isGallery?.()));
	if (view.card && kept === view.card.el) refreshCard(view, view.card);
	if (kept && kept === view.listNoteEl) refreshListNote(view);
	for (const field of contentEl.querySelectorAll('textarea')) fitHeight(field);
	listScrollEl.scrollTop = scrollTop;
	followCardPopover(view);
	drawSelection(view);
	restoreRowFocus(view, rowFocus);
	paintFind(view);
}

// Where a redraw puts the card: a slot for the card that keeps focus, or the card, updated.
function placeCard(view: PrinceListView, kept: HTMLElement | null): (CardPlace & { keeps: boolean }) | null {
	const card = view.card;
	if (!card) return null;
	const line = view.selected ?? card.lostAt;
	if (line === null) {
		dismissCard(view);
		return null;
	}
	if (card.overlay?.isConnected) {
		refreshCard(view, card);
		return null;
	}
	const keeps = kept === card.el;
	if (!keeps) refreshCard(view, card);
	return { el: keeps ? createEl('li') : card.el, line, replaces: view.selected !== null, keeps };
}

// Where a redraw puts the heading field: a slot for the field that keeps focus, or the field itself,
// in place of its heading. Its heading gone, it stays where it opened until it closes and says so.
function placeField(view: PrinceListView, kept: HTMLElement | null): (FieldPlace & { keeps: boolean }) | null {
	const field = view.headingField;
	if (!field) return null;
	const keeps = kept === field.el;
	return { el: keeps ? createDiv() : field.el, line: field.heading.line ?? field.openedAt, replaces: true, keeps };
}

function keptElement(view: PrinceListView, focusing: Element | null): HTMLElement | null {
	const focused = focusing ?? view.contentEl.doc.activeElement;
	if (!focused || !view.listSizerEl.contains(focused)) return null;
	// A link in the rendered note can hold focus too; only a field in the note keeps it.
	const note = view.listNote ? view.listNoteEl : null;
	// The tag button shows only while the title row holds focus, so a new one couldn't take it.
	const tagButton = view.listSizerEl.querySelector<HTMLElement>(`.${LIST_TAG_BUTTON_CLASS}`);
	return [view.listTitleEl, note, view.filterField?.rowEl, view.card?.el, view.headingField?.el, view.textEditor?.el, tagButton].find((el) => el?.contains(focused)) ?? null;
}

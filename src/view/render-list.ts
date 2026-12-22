import type { Component } from 'obsidian';
import { findsNothing, visibleSections, withoutRange, type ItemRow, type RowFilter, type SectionRows, type TextRow } from '../core/display';
import type { LineRange } from '../core/follow';
import type { Line } from '../core/lines';
import type { OverdueStyle } from '../core/overdue';
import type { ListModel } from '../core/parse';
import { dayOf } from '../core/when';
import { addCollapseArrow } from './collapse';
import { addHiddenLabel } from './dom';
import { findOf } from './filter';
import { buildGalleryTile, resolveItemThumbnail, type GalleryThumbnail } from './gallery-tile';
import type { PrinceListView } from './list-view';
import { renderInline, renderNotes, type MarkdownHost } from './notes';
import { addReminder, addRepeat, addStar, addTags, addWhen } from './row-marks';

import { CHECKBOX_CLASS, HEADING_CLASS, ITEM_CLASS, LINE_ATTR, TEXT_CLASS } from './row-classes';
export { CHECKBOX_CLASS, HEADING_CLASS, ITEM_CLASS, LINE_ATTR, TEXT_CLASS };

const TICK_ZONE_CLASS = 'princelists-tick-zone';
/** What a click lands on to tick a row: its checkbox, or the wider zone behind it. */
export const TICK_SELECTOR = `.${CHECKBOX_CLASS}, .${TICK_ZONE_CLASS}`;
export const ITEMS_CLASS = 'princelists-items';
/** The room after the last row, so it scrolls clear of the floating "+". */
export const END_CLASS = 'princelists-end';
export const EMPTY_HINT_CLASS = 'princelists-empty-hint';
export const OPEN_AS_MARKDOWN_CLASS = 'princelists-open-as-markdown';
/** A row's title and the chips of its tail's tags, laid out as one run of text. */
export const TITLE_AND_TAGS_CLASS = 'princelists-title-and-tags';
/** The element holding a row's title text, which Find colors. */
export const ITEM_TITLE_CLASS = 'princelists-item-title';
export const DRAGGING_CLASS = 'princelists-dragging';

// A view or block that draws rows.
export interface RowHost extends MarkdownHost {
	overdueStyle(): OverdueStyle;
}

export function lineOf(el: Element): number | null {
	const line = el.getAttr(LINE_ATTR);
	return line === null ? null : Number(line);
}

export function setLine(el: Element, line: number | null): void {
	el.setAttr(LINE_ATTR, line);
}

// What each row, heading and text renderList built shows, all but its line, so a later drawing can move it.
const drawnAs = new WeakMap<HTMLElement, string>();

/** The rows, headings and texts renderList drew under `el`, by what they show, for the next drawing to take. */
export type DrawnRows = Map<string, HTMLElement[]>;

/** Makes the next drawing build `rowEl` anew instead of moving it. */
export function forgetDrawn(rowEl: HTMLElement): void {
	drawnAs.delete(rowEl);
}

/** The rows, headings and texts renderList drew under `el` and can move, by what each shows. */
export function drawnRows(el: HTMLElement): DrawnRows {
	const drawn: DrawnRows = new Map();
	for (const rowEl of Array.from(el.querySelectorAll<HTMLElement>(`.${ITEM_CLASS}, .${HEADING_CLASS}, .${TEXT_CLASS}`))) {
		const key = drawnAs.get(rowEl);
		if (key === undefined) continue;
		const same = drawn.get(key);
		if (same) same.push(rowEl);
		else drawn.set(key, [rowEl]);
	}
	return drawn;
}

/**
 * Where the open card goes: in place of the row at `line`, or, when `replaces` is false, before the
 * first row after it.
 */
export interface CardPlace {
	el: HTMLElement;
	line: number;
	replaces: boolean;
}

/**
 * Where the open heading field or text's editor goes: in place of the heading at `line` when `replaces`
 * is true, else before the first row or heading at or after it.
 */
export interface FieldPlace {
	el: HTMLElement;
	line: number;
	replaces: boolean;
}

// Draws the sections under `el`. Each row, heading and text carries its first line in LINE_ATTR for
// the view's delegated listeners, so they get no listeners of their own. The view keeps every LINE_ATTR
// true to its text between redraws (applyOwnText in list-follow.ts). Rendered titles, headings and
// texts record their Component in `blocks`, keyed by their element. A row, heading or text in `drawn`
// that shows the same moves here with its Component, and only its line changes. Rows inside `skip`, the list note being
// typed, aren't drawn.
export function renderList(
	view: PrinceListView,
	el: HTMLElement,
	lines: readonly Line[],
	model: ListModel,
	card: CardPlace | null,
	blocks: Map<HTMLElement, Component>,
	skip: LineRange | null,
	field: FieldPlace | null,
	drawn: DrawnRows,
): ListDrawn {
	let placed = card === null;
	let fieldPlaced = field === null;
	let list: HTMLUListElement | null = null;
	const items = () => (list ??= el.createEl('ul', { cls: ITEMS_CLASS }));
	// The card sits in a list too, so a redraw that keeps it finds it at the same depth.
	const placeCard = (line: number, isItem: boolean): boolean => {
		if (placed || !card) return false;
		if (card.replaces) {
			if (!isItem || line !== card.line) return false;
			placed = true;
			items().append(card.el);
			return true;
		}
		if (line < card.line) return false;
		placed = true;
		items().append(card.el);
		return false;
	};
	// The heading field sits where a heading does, outside the lists.
	const placeField = (line: number, isHeading: boolean): boolean => {
		if (fieldPlaced || !field || line < field.line) return false;
		fieldPlaced = true;
		el.append(field.el);
		list = null;
		return isHeading && line === field.line && field.replaces;
	};
	const sourcePath = view.sourcePath;
	const today = dayOf(new Date());
	const gallery = Boolean(view.isGallery?.());
	// The open card's item shows whatever the filters say, as its card does. The open text's editor shows
	// anyway; keeping its line counts it as shown, so "No match" doesn't show beside it.
	const filter = rowFilter(view, view.selected ?? view.editing.textRange()?.start ?? null);
	const sections = visibleSections(lines, model, new Date(), filter, view.parse().inherited);
	const shown = withoutRange(sections, skip);
	for (const section of shown) {
		if (section.heading) {
			placeCard(section.heading.line, false);
			if (!placeField(section.heading.line, true)) {
				const { line, ...headingShown } = section.heading;
				const key = JSON.stringify(['heading', sourcePath, headingShown, section.collapsed]);
				let headingEl = drawn.get(key)?.shift();
				if (headingEl) {
					setLine(headingEl, line);
				} else {
					headingEl = buildHeading(view, sourcePath, section.heading, blocks);
					addCollapseArrow(headingEl, section.collapsed);
					drawnAs.set(headingEl, key);
				}
				el.append(headingEl);
			}
			list = null;
		}
		for (const row of section.rows) {
			placeField(row.kind === 'item' ? row.titleLine : row.start, false);
			if (row.kind === 'text') {
				placeCard(row.start, false);
				el.append(takeText(view, sourcePath, row, blocks, drawn));
				list = null;
				continue;
			}
			if (row.kind !== 'item') {
				placeCard(row.start, false);
				// Plain text, as content the plugin leaves alone (spec, "Content the plugin leaves
				// alone").
				el.createDiv({ cls: 'princelists-untouched', text: row.text, attr: { [LINE_ATTR]: row.start } });
				list = null;
				continue;
			}
			if (placeCard(row.titleLine, true)) continue;
			const thumbnail = gallery ? resolveItemThumbnail(view.app, sourcePath, lines, model, row.titleLine) : null;
			items().append(takeRow(view, sourcePath, row, blocks, drawn, today, gallery, thumbnail));
		}
	}
	if (!placed && card) items().append(card.el);
	if (!fieldPlaced && field) el.append(field.el);
	return { heldBack: drawnCount(shown) < drawnCount(sections), foundNothing: findsNothing(model, filter, sections) };
}

/** What renderList drew. */
export interface ListDrawn {
	/** Rows inside `skip` were left out. */
	heldBack: boolean;
	/** A filter is on in a list with items, and no item or text matches it. A list with none shows its own hint. */
	foundNothing: boolean;
}

// What hides rows in the view: archived items, Cmd+F's query, "Show starred only", lit tags and
// collapsed headings, with the item or text on `keepLine` shown regardless of all but the first.
export function rowFilter(view: PrinceListView, keepLine: number | null): RowFilter {
	return {
		showArchived: view.showArchived,
		starredOnly: view.starredOnly,
		lit: view.litTags,
		archiveDelayMs: view.archiveDelay.ms,
		find: findOf(view.filter ?? ''),
		keepLine,
		collapsed: view.collapsed.lines(),
		sort: view.sortBy,
		defaultReminderTime: view.overdueLook?.style.defaultReminderTime,
	};
}

export function buildHeading(
	host: RowHost,
	sourcePath: string,
	heading: { line: number; text: string },
	blocks: Map<HTMLElement, Component>,
): HTMLElement {
	const el = createDiv({ cls: HEADING_CLASS, attr: { role: 'heading', 'aria-level': 2, [LINE_ATTR]: heading.line } });
	record(blocks, el, renderInline(host, sourcePath, el, heading.text));
	return el;
}

/** Adds the zone around a row's checkbox that ticks it too, so a finger needn't hit the box itself. */
export function addTickZone(rowEl: HTMLElement): void {
	rowEl.createSpan({ cls: TICK_ZONE_CLASS, attr: { 'aria-hidden': 'true' } });
}

function drawnCount(sections: SectionRows[]): number {
	return sections.reduce((count, { heading, rows }) => count + (heading ? 1 : 0) + rows.length, 0);
}

export function buildRow(host: RowHost, sourcePath: string, row: ItemRow, blocks: Map<HTMLElement, Component>): HTMLLIElement {
	const rowEl = createEl('li', { cls: ITEM_CLASS, attr: { [LINE_ATTR]: row.titleLine } });
	addTickZone(rowEl);
	addHiddenLabel(rowEl.createEl('input', { cls: CHECKBOX_CLASS, type: 'checkbox' }), row.label);
	const titleAndTags = rowEl.createDiv({ cls: TITLE_AND_TAGS_CLASS });
	record(blocks, rowEl, renderInline(host, sourcePath, titleAndTags.createDiv({ cls: ITEM_TITLE_CLASS }), row.title));
	addTags(titleAndTags, row.tailTags);
	if (row.starred) addStar(rowEl);
	if (row.when !== null) addWhen(rowEl, row.when, dayOf(new Date()), row.done, host.overdueStyle());
	if (row.repeats) addRepeat(rowEl);
	if (row.reminder !== null) addReminder(rowEl, row.reminder, row.when, dayOf(new Date()), host.overdueStyle().defaultReminderTime);
	showDone(rowEl, row);
	return rowEl;
}

/**
 * A text as Obsidian renders a paragraph, its `Component` recorded in `blocks` as a row's title's is,
 * and dragging as a row does.
 */
export function buildText(host: RowHost, sourcePath: string, row: TextRow, blocks: Map<HTMLElement, Component>): HTMLElement {
	const el = createDiv({ cls: TEXT_CLASS, attr: { [LINE_ATTR]: row.start } });
	record(blocks, el, renderNotes(host, sourcePath, el, row.text));
	return el;
}

// Keyed on what it shows, not its line, as a row is, so an edit above it doesn't render it again.
function takeText(view: PrinceListView, sourcePath: string, row: TextRow, blocks: Map<HTMLElement, Component>, drawn: DrawnRows): HTMLElement {
	const key = JSON.stringify(['text', sourcePath, row.text]);
	const moved = drawn.get(key)?.shift();
	if (moved) {
		setLine(moved, row.start);
		return moved;
	}
	const el = buildText(view, sourcePath, row, blocks);
	drawnAs.set(el, key);
	return el;
}

// A tick in place leaves a row showing other than its key says, so a moved row shows its row's box again.
function takeRow(
	view: PrinceListView,
	sourcePath: string,
	row: ItemRow,
	blocks: Map<HTMLElement, Component>,
	drawn: DrawnRows,
	today: string,
	gallery: boolean,
	thumbnail: GalleryThumbnail | null,
): HTMLLIElement {
	const { titleLine, ...shown } = row;
	// Today and the overdue settings only change how a When or a reminder reads.
	const key = JSON.stringify(['item', sourcePath, gallery, thumbnail, shown.when === null && shown.reminder === null ? null : [today, view.overdueStyle()], shown]);
	const moved = drawn.get(key)?.shift();
	if (moved?.instanceOf(HTMLLIElement)) {
		setLine(moved, titleLine);
		showDone(moved, row);
		return moved;
	}
	const rowEl = gallery ? buildGalleryTile(view, sourcePath, row, thumbnail, blocks) : buildRow(view, sourcePath, row, blocks);
	drawnAs.set(rowEl, key);
	return rowEl;
}

// Also how the view shows its own tick: in place, so focus and the scroll position stay.
export function showDone(rowEl: HTMLElement, { done, archived }: ItemRow): void {
	rowEl.toggleClass('is-done', done);
	rowEl.toggleClass('is-archived', archived);
	(rowEl.querySelector(`.${CHECKBOX_CLASS}`) as HTMLInputElement).checked = done;
}

function record(blocks: Map<HTMLElement, Component>, el: HTMLElement, block: Component | null): void {
	if (block) blocks.set(el, block);
}

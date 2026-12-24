import { RepeatingItemError, toggleItem } from './edit-items';
import { headingText } from './display';
import { followLine, moveEdit } from './follow';
import type { PlannedGroupEdit } from './group-actions';
import { isDoneStatus, parseItemLine } from './item-line';
import { joinLines, splitLines } from './lines';
import { planHeadingDelete, planItemDelete } from './list-actions';
import { itemAt, parseList, type ListModel } from './parse';
import { reminderOf, timeOf } from './reminder';
import { removeWhen } from './repeat-line';
import { isStarred } from './star';
import { whenOf } from './when';

export interface PlannedGroupChange extends PlannedGroupEdit {
	/** The items whose line changed. */
	changed: number;
	/** The items a tick left as they were because they can't repeat. */
	skipped: number;
	/** The repeats removed alongside their last date by Remove date. */
	repeatsRemoved?: number;
}

/** What a selection holds, for a menu to offer only the actions that change something. */
export interface GroupState {
	items: number;
	headings: number;
	anyUnticked: boolean;
	anyTicked: boolean;
	anyUnstarred: boolean;
	anyStarred: boolean;
	anyDated: boolean;
	anyTimed: boolean;
}

/** The time the selected items with a date share: none has one, all have the same, or they differ. */
export type CommonTime = { kind: 'none' } | { kind: 'same'; time: string } | { kind: 'mixed' };

/** A place a group of rows can move to: under the heading on `headingLine`, or the top when null. */
export interface HeadingChoice {
	label: string;
	headingLine: number | null;
}

/**
 * The time of the items on `rows` that have a When, headings and undated items left out. A date-only
 * `⏰` counts at `defaultTime`, and a `⏰` that doesn't read as none.
 */
export function commonTime(text: string, contentStart: number, rows: readonly number[], defaultTime: string): CommonTime {
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const times = new Set<string | null>();
	for (const row of new Set(rows)) {
		const line = lines[row]?.text;
		if (line === undefined || isHeading(model, row) || !itemAt(model, row) || whenOf(line) === null) continue;
		const reminder = reminderOf(line);
		times.add(reminder === null ? null : timeOf(reminder, defaultTime));
	}
	const [only] = times;
	if (times.size > 1) return { kind: 'mixed' };
	return only === undefined || only === null ? { kind: 'none' } : { kind: 'same', time: only };
}

/** Counts the items and headings in `rows`; a row that is neither counts for nothing. */
export function groupState(text: string, contentStart: number, rows: readonly number[]): GroupState {
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const state: GroupState = {
		items: 0,
		headings: 0,
		anyUnticked: false,
		anyTicked: false,
		anyUnstarred: false,
		anyStarred: false,
		anyDated: false,
		anyTimed: false,
	};
	for (const row of new Set(rows)) {
		if (isHeading(model, row)) {
			state.headings++;
			continue;
		}
		const line = lines[row]?.text;
		const parts = line !== undefined && itemAt(model, row) ? parseItemLine(line) : null;
		if (line === undefined || !parts) continue;
		state.items++;
		if (isDoneStatus(parts.status)) state.anyTicked = true;
		else state.anyUnticked = true;
		if (isStarred(line)) state.anyStarred = true;
		else state.anyUnstarred = true;
		if (whenOf(line) !== null) state.anyDated = true;
		if (reminderOf(line) !== null) state.anyTimed = true;
	}
	return state;
}

/**
 * The When every item on `rows` has, headings left out; null when there is no item, or one has no
 * When or another one.
 */
export function commonWhen(text: string, contentStart: number, rows: readonly number[]): string | null {
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	let shared: string | null = null;
	for (const row of new Set(rows)) {
		if (isHeading(model, row) || !itemAt(model, row)) continue;
		const when = whenOf(lines[row]?.text ?? '');
		if (when === null || (shared !== null && when !== shared)) return null;
		shared = when;
	}
	return shared;
}

/**
 * Applies `change` to the title line of each item on `rows` in one write; headings are skipped. The
 * edit changes lines without adding or removing any. Returns null when a row is neither an item nor
 * a heading, or when no line changes.
 */
export function planGroupLineEdit(
	text: string,
	contentStart: number,
	rows: readonly number[],
	change: (line: string) => string,
): PlannedGroupChange | null {
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const ordered = [...new Set(rows)].sort((a, b) => a - b);
	const next = lines.slice();
	let changed = 0;
	let first = -1;
	for (const row of ordered) {
		const own = lines[row];
		if (own && isHeading(model, row)) continue;
		if (!own || !itemAt(model, row)) return null;
		const edited = change(own.text);
		if (edited === own.text) continue;
		next[row] = { text: edited, eol: own.eol };
		changed++;
		if (first === -1) first = row;
	}
	if (changed === 0) return null;
	return { next: joinLines(next), edit: { start: first, delta: 0, kind: 'change' }, changed, skipped: 0 };
}

/**
 * Removes each selected item's When (and its repeat when that leaves no date on the line) in one
 * write, counting how many repeats were removed with their date.
 */
export function planGroupRemoveDate(text: string, contentStart: number, rows: readonly number[]): PlannedGroupChange | null {
	let repeatsRemoved = 0;
	const planned = planGroupLineEdit(text, contentStart, rows, (line) => {
		const removed = removeWhen(line);
		if (removed.repeatRemoved && removed.line !== line) repeatsRemoved++;
		return removed.line;
	});
	return planned ? { ...planned, repeatsRemoved } : null;
}

/**
 * Ticks (`done`) or unticks the items on `rows` in one write; a repeating item ticks like any other,
 * as `toggleItem` does. An item that can't repeat is left as it is and counted in `skipped`;
 * throws the first one's RepeatingItemError when every item the tick would change was skipped. No
 * line count changes, so the rows keep their lines. Returns null when nothing changes.
 */
export function planGroupTick(text: string, contentStart: number, rows: readonly number[], done: boolean, now: Date): PlannedGroupChange | null {
	let lines = splitLines(text);
	const model = parseList(lines, contentStart);
	let changed = 0;
	let skipped = 0;
	let first = -1;
	let firstError: RepeatingItemError | null = null;
	for (const row of [...new Set(rows)].sort((a, b) => a - b)) {
		const own = lines[row];
		if (own && isHeading(model, row)) continue;
		const item = itemAt(model, row);
		if (!own || !item) return null;
		const parts = parseItemLine(own.text);
		if (!parts || isDoneStatus(parts.status) === done) continue;
		try {
			lines = toggleItem(lines, item, now).lines;
		} catch (error) {
			if (!(error instanceof RepeatingItemError)) throw error;
			firstError ??= error;
			skipped++;
			continue;
		}
		changed++;
		if (first === -1) first = row;
	}
	if (changed === 0) {
		if (firstError) throw firstError;
		return null;
	}
	return { next: joinLines(lines), edit: { start: first, delta: 0, kind: 'change' }, changed, skipped };
}

/**
 * Deletes the items and headings on `rows` in one write. A deleted heading's items join the section
 * above, as the single delete does them. The edit maps every line to where it went, or to null, so
 * history inverts it. Returns null when a row is gone.
 */
export function planGroupDelete(text: string, contentStart: number, rows: readonly number[]): PlannedGroupEdit | null {
	const ordered = [...new Set(rows)].sort((a, b) => b - a);
	if (ordered.length === 0) return null;
	let running = text;
	let where: (number | null)[] = splitLines(text).map((_, line) => line);
	// From the bottom up, so a delete leaves the rows above it where they are.
	for (const row of ordered) {
		const at = where[row] ?? null;
		if (at === null) return null;
		const step = planItemDelete(running, contentStart, at) ?? planHeadingDelete(running, contentStart, at);
		if (!step) return null;
		running = step.next;
		where = where.map((line) => (line === null ? null : followLine(line, step.edit)));
	}
	return { next: running, edit: moveEdit(where) };
}

/** The destinations for a move: the top of the list, then each heading, told apart when they read alike. */
export function headingChoices(text: string, contentStart: number): HeadingChoice[] {
	const lines = splitLines(text);
	const headings = parseList(lines, contentStart).sections.flatMap((section) =>
		section.headingLine === null ? [] : [{ line: section.headingLine, name: headingText(lines, section.headingLine) }],
	);
	const choices = headings.map(({ line, name }) => {
		const same = headings.filter((other) => other.name === name);
		const label = same.length > 1 ? `${name}, ${same.findIndex((other) => other.line === line) + 1} of ${same.length}` : name;
		return { label, headingLine: line };
	});
	return [{ label: 'Top of the list', headingLine: null }, ...choices];
}

/** "5 items", "4 items and 1 heading", "2 headings". */
export function countPhrase(items: number, headings: number): string {
	const part = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
	if (headings === 0) return part(items, 'item');
	return items === 0 ? part(headings, 'heading') : `${part(items, 'item')} and ${part(headings, 'heading')}`;
}

/** Whether a section's heading is on `line`. */
export function isHeading(model: ListModel, line: number): boolean {
	return model.sections.some((section) => section.headingLine === line);
}

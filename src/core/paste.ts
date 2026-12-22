import type { Node } from 'commonmark';
import { sanitizeItemLines, withoutBlockId } from './duplicate';
import { blockKey, blockKeys, modelBlockKeys, sameBlocks, UnsafeEditError } from './edit-check';
import { splitAtx } from './edit-headings';
import { isBlankAt } from './edit-lines';
import { ownEdit, type OwnEdit } from './follow';
import { BARE_BLOCK_ID, parseItemLine } from './item-line';
import { dominantEol, joinLines, spliceLines, splitLines, type Line } from './lines';
import { endOfSection, type ItemPlace } from './list-actions';
import { parseMarkdown } from './markdown';
import { columnOf, isBlank, itemAt, parseList, stripIndent, textBlockAt, type ListModel, type Section } from './parse';

export interface ExtractedCopy {
	text: string;
	count: number;
	kind: 'item' | 'text';
}

export interface PastedBlock {
	type: 'item' | 'heading';
	lines: Line[];
}

export interface PlannedPaste {
	next: string;
	edit: OwnEdit;
	inserted: number;
	headings: number;
	firstLine: number;
}

export type PastePlace = ItemPlace | { endOf: number | null };
/** Where moved items go: a paste's place, or the end of the last section. */
export type MovePlace = PastePlace | { endOf: 'last' };

const BULLET_PREFIX = /^[ \t]*(?:[-*+]|\d+[.)])(?:[ \t]+|$)/;
const QUOTE_PREFIX = /^[ \t]*>[ \t]?/;
const FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})/;
const TABLE_DELIMITER_ROW = /^ {0,3}\|?[ \t]*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/**
 * Extracts raw Markdown for one or more items (in file order) or a single text block, trimming
 * trailing blank separator lines. Returns null when any requested line is missing or mismatched.
 */
export function extractCopyText(
	text: string,
	contentStart: number,
	target: { items: readonly number[] } | { text: number },
): ExtractedCopy | null {
	const lines = splitLines(text);
	const eol = dominantEol(lines);
	if ('text' in target) {
		const model = parseList(lines, contentStart);
		const block = textBlockAt(model, target.text);
		if (!block) return null;
		const chunk = trimTrailingBlankLines(lines.slice(block.start, block.end));
		if (chunk.length === 0) return null;
		return { text: chunk.map((l) => l.text).join(eol), count: 1, kind: 'text' };
	}
	const blocks = extractMoveBlocks(text, contentStart, target.items);
	if (!blocks || blocks.length === 0) return null;
	return { text: blocks.map((b) => b.map((l) => l.text).join(eol)).join(eol), count: blocks.length, kind: 'item' };
}

/**
 * Extracts verbatim item line blocks in file order for cross-list moves (keeping ids and state,
 * trimming trailing blank separator lines). Returns null if any row is not an item or rows is empty.
 */
export function extractMoveBlocks(text: string, contentStart: number, rows: readonly number[]): Line[][] | null {
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const unique = [...new Set(rows)].sort((a, b) => a - b);
	if (unique.length === 0) return null;
	const blocks: Line[][] = [];
	for (const row of unique) {
		const item = itemAt(model, row);
		if (!item) return null;
		blocks.push(trimTrailingBlankLines(lines.slice(item.titleLine, item.endLine)));
	}
	return blocks;
}

/**
 * Parses clipboard text with CommonMark and emits valid item and heading blocks (sanitized of
 * duplicate block/Tasks ids while preserving ticked state, dates, tags, and Markdown headings).
 */
export function parsePastedBlocks(raw: string, eol: '\n' | '\r\n'): PastedBlock[] {
	const rawLines = dedentClipboard(splitLines(raw.replace(/\r\n|\r/g, '\n')).map((l) => l.text));
	if (rawLines.length === 0) return [];
	const doc = parseMarkdown(rawLines.join('\n'));
	const blocks: PastedBlock[] = [];
	for (let node = doc.firstChild; node; node = node.next) {
		blocks.push(...nodeToPastedBlocks(node, rawLines, eol));
	}
	return blocks;
}

/**
 * Convenience wrapper returning the line arrays of `parsePastedBlocks`.
 */
export function parsePastedItems(raw: string, eol: '\n' | '\r\n'): Line[][] {
	return parsePastedBlocks(raw, eol).map((block) => block.lines);
}

/**
 * Plans inserting clipboard `raw` as sanitized items and headings at `place`. Returns null if `raw`
 * yields no blocks or `place` is gone; throws UnsafeEditError if surrounding blocks would change.
 */
export function planPasteItems(text: string, contentStart: number, place: PastePlace, raw: string): PlannedPaste | null {
	const lines = splitLines(text);
	const eol = dominantEol(lines);
	const blocks = parsePastedBlocks(raw, eol);
	if (blocks.length === 0) return null;
	return insertPastedBlocks(lines, contentStart, place, blocks, eol);
}

/**
 * Plans inserting verbatim moved `itemBlocks` at `place` in a destination list, adjusting line
 * endings to the destination list's dominant EOL.
 */
export function planInsertMovedItems(
	text: string,
	contentStart: number,
	place: MovePlace,
	itemBlocks: readonly Line[][],
): PlannedPaste | null {
	if (itemBlocks.length === 0) return null;
	const lines = splitLines(text);
	const eol = dominantEol(lines);
	const normalized: PastedBlock[] = itemBlocks.map((block) => ({
		type: 'item',
		lines: block.map((line) => ({ text: line.text, eol })),
	}));
	return insertPastedBlocks(lines, contentStart, place, normalized, eol);
}

/**
 * Plans appending verbatim moved `itemBlocks` to the end of `headingLine`'s section (or the top
 * section for null), adjusting line endings to the destination list's dominant EOL.
 */
export function planAppendItems(
	text: string,
	contentStart: number,
	headingLine: number | null,
	itemBlocks: readonly Line[][],
): PlannedPaste | null {
	return planInsertMovedItems(text, contentStart, { endOf: headingLine }, itemBlocks);
}

function insertPastedBlocks(
	lines: readonly Line[],
	contentStart: number,
	place: MovePlace,
	blocks: readonly PastedBlock[],
	eol: '\n' | '\r\n',
): PlannedPaste | null {
	const model = parseList(lines, contentStart);
	const at = resolvePasteIndex(lines, model, place);
	if (at === null) return null;
	const blank: Line = { text: '', eol };
	const run: Line[] = [];
	for (let i = 0; i < blocks.length; i++) {
		const block = blocks[i] as PastedBlock;
		if (i > 0 && block.type === 'heading') run.push(blank);
		run.push(...block.lines);
	}
	const expected = [
		...modelBlockKeys(lines, model).map((b) => b.key),
		...blocks.map((block) => blockKey(block.type, block.lines.map((line) => line.text))),
	];
	const startsWithHeading = blocks[0]?.type === 'heading' && at > model.contentStart && !isBlankAt(lines, at - 1);
	// Try without extra blanks first (or leading blank before a heading), then other paddings so edit-check stays valid.
	const paddings: [Line[], Line[]][] = startsWithHeading
		? [
				[[blank], []],
				[[], []],
				[[blank], [blank]],
				[[], [blank]],
			]
		: [
				[[], []],
				[[], [blank]],
				[[blank], []],
				[[blank], [blank]],
			];
	const inserted = blocks.filter((b) => b.type === 'item').length;
	const headings = blocks.filter((b) => b.type === 'heading').length;
	for (const [lead, trail] of paddings) {
		const edited = spliceLines(lines, at, 0, [...lead, ...run, ...trail]);
		if (sameBlocks(blockKeys(edited, model.contentStart), expected)) {
			const before = joinLines(lines);
			const next = joinLines(edited);
			return {
				next,
				edit: ownEdit(at, before, next, 'insert'),
				inserted,
				headings,
				firstLine: at + lead.length,
			};
		}
	}
	throw new UnsafeEditError();
}

function sectionToEnd(model: ListModel, endOf: number | null | 'last'): Section | undefined {
	if (endOf === null) return model.sections[0];
	if (endOf === 'last') return model.sections[model.sections.length - 1];
	return model.sections.find((s) => s.headingLine === endOf);
}

function resolvePasteIndex(lines: readonly Line[], model: ListModel, place: MovePlace): number | null {
	if (place === 'first') return firstLineIn(lines, model, model.sections[0] as Section);
	if ('endOf' in place) {
		const section = sectionToEnd(model, place.endOf);
		if (!section) return null;
		return resolvePasteIndex(lines, model, endOfSection(section));
	}
	if ('after' in place) {
		const item = itemAt(model, place.after);
		return item ? item.endLine : null;
	}
	if ('firstUnder' in place) {
		const section = model.sections.find((s) => s.headingLine === place.firstUnder);
		return section ? firstLineIn(lines, model, section) : null;
	}
	if ('afterText' in place) {
		const block = textBlockAt(model, place.afterText);
		if (!block) return null;
		let at = block.end;
		while (at < lines.length && isBlank((lines[at] as Line).text)) at++;
		return at;
	}
	if ('beforeText' in place) {
		const block = textBlockAt(model, place.beforeText);
		if (!block) return null;
		let at = block.start;
		while (at > model.contentStart && isBlank((lines[at - 1] as Line).text)) at--;
		return at;
	}
	return null;
}

function firstLineIn(lines: readonly Line[], model: ListModel, section: Section): number {
	const first = section.items[0];
	if (first) return first.titleLine;
	if (section.headingLine !== null) return section.endLine;
	return model.sections[1]?.headingLine ?? lines.length;
}

function nodeToPastedBlocks(node: Node, rawLines: readonly string[], eol: '\n' | '\r\n'): PastedBlock[] {
	const [[startLine], [endLine]] = node.sourcepos;
	const slice = rawLines.slice(startLine - 1, endLine);
	switch (node.type) {
		case 'list': {
			const out: PastedBlock[] = [];
			for (let item = node.firstChild; item; item = item.next) {
				const [[iStart], [iEnd]] = item.sourcepos;
				const itemSlice = trimTrailingBlankStrings(rawLines.slice(iStart - 1, iEnd));
				if (itemSlice.length > 0) {
					const converted = convertListItem(itemSlice, eol);
					if (converted) out.push({ type: 'item', lines: converted });
				}
			}
			return out;
		}
		case 'paragraph': {
			if (slice.slice(1).some((line) => line.includes('|') && TABLE_DELIMITER_ROW.test(line))) {
				const cleaned = [...slice];
				while (cleaned.length > 1 && BARE_BLOCK_ID.test((cleaned[cleaned.length - 1] as string).trim())) cleaned.pop();
				const candidate: Line[] = [{ text: '- [ ] Table', eol }, ...cleaned.map((l) => ({ text: l === '' ? '' : `    ${l}`, eol }))];
				const item = parseList(candidate, 0).sections[0]?.items[0];
				return [{ type: 'item', lines: item ? sanitizeItemLines(candidate, item, eol, false) : candidate }];
			}
			return slice
				.filter((l) => !isBlank(l))
				.flatMap((l) => plainLineToItem(l.trim(), eol))
				.map((lines) => ({ type: 'item' as const, lines }));
		}
		case 'heading': {
			const heading = sanitizePastedHeading(node.level, slice, eol);
			return heading ? [{ type: 'heading', lines: heading }] : [];
		}
		case 'block_quote':
			return slice
				.map((l) => l.replace(QUOTE_PREFIX, '').trim())
				.filter((l) => l !== '')
				.flatMap((l) => plainLineToItem(l, eol))
				.map((lines) => ({ type: 'item' as const, lines }));
		case 'thematic_break':
			return [];
		case 'code_block':
		case 'html_block': {
			const isFenced = node.type === 'code_block' && FENCE_OPEN.test(slice[0] ?? '') && leadingColumns(slice[0] ?? '') <= 3;
			let body: readonly string[] = slice;
			if (isFenced) {
				const closed = closeUnclosedFence(slice, 3);
				const fenceIndent = leadingColumns(closed[0] ?? '');
				body = closed.map((l, idx) => {
					if (idx === 0 || idx === closed.length - 1) return l.trimStart();
					return isBlank(l) ? '' : stripIndent(l, Math.min(leadingColumns(l), fenceIndent));
				});
			}
			const notes = body.map((l) => ({ text: l === '' ? '' : `    ${l}`, eol }));
			const label = node.type === 'html_block' ? 'HTML' : 'Code';
			return [{ type: 'item', lines: [{ text: `- [ ] ${label}`, eol }, ...notes] }];
		}
		default:
			return [];
	}
}

function sanitizePastedHeading(level: number, slice: readonly string[], eol: '\n' | '\r\n'): Line[] | null {
	if (slice.length === 1) {
		const cleaned = withoutBlockId((slice[0] as string).trimStart()).trimEnd();
		const atx = splitAtx(cleaned);
		if (atx) return atx.content.trim() === '' ? null : [{ text: cleaned, eol }];
	}
	const content = slice
		.filter((line) => !isBlank(line) && !/^[ \t]*(?:=+|-+)[ \t]*$/.test(line))
		.map((line) => withoutBlockId(line).trim())
		.filter((line) => line !== '')
		.join(' ');
	if (content === '') return null;
	const hashes = '#'.repeat(Math.min(6, Math.max(1, level || 2)));
	return [{ text: `${hashes} ${content}`, eol }];
}

function plainLineToItem(text: string, eol: '\n' | '\r\n'): Line[][] {
	if (text === '') return [];
	const candidate: Line[] = [{ text: `- [ ] ${text}`, eol }];
	const parsed = parseList(candidate, 0);
	const item = parsed.sections[0]?.items[0];
	const sanitized = item ? sanitizeItemLines(candidate, item, eol, false) : candidate;
	const firstText = (sanitized[0] as Line).text.replace(/^- \[ \][ \t]*/, '').trim();
	return firstText === '' ? [] : [sanitized];
}

function convertListItem(rawSlice: readonly string[], eol: '\n' | '\r\n'): Line[] | null {
	const first = rawSlice[0] as string;
	const isTask = Boolean(parseItemLine(first));
	const normalizedFirst = isTask
		? first.replace(/^[ \t]*(?:[-*+]|\d+[.)])/, '-')
		: `- [ ] ${first.replace(BULLET_PREFIX, '').trim()}`;
	const firstIndent = leadingColumns(first);
	const shiftedBody =
		firstIndent > 0
			? rawSlice.slice(1).map((l) => (isBlank(l) ? '' : stripIndent(l, Math.min(leadingColumns(l), firstIndent))))
			: rawSlice.slice(1);
	const body = closeUnclosedFence(shiftedBody, 5);
	if (!isTask && normalizedFirst === '- [ ] ' && body.length === 0) return null;
	const candidate = [normalizedFirst, ...body].map((text) => ({ text, eol }));
	const parsed = parseList(candidate, 0);
	const item = parsed.sections[0]?.items[0];
	if (item && item.endLine === candidate.length) {
		const sanitized = sanitizeItemLines(candidate, item, eol, false);
		if (!isTask && body.length === 0 && (sanitized[0] as Line).text.replace(/^- \[ \][ \t]*/, '').trim() === '') return null;
		return sanitized;
	}
	// Fallback: indent continuation lines under the title so the whole block parses as one item.
	const indented = [normalizedFirst, ...body.map((l) => (isBlank(l) ? '' : `    ${l}`))].map((text) => ({ text, eol }));
	const reparsed = parseList(indented, 0);
	const reitem = reparsed.sections[0]?.items[0];
	const sanitized = reitem ? sanitizeItemLines(indented, reitem, eol, false) : indented;
	if (!isTask && body.length === 0 && (sanitized[0] as Line).text.replace(/^- \[ \][ \t]*/, '').trim() === '') return null;
	return sanitized;
}

// Closes any unclosed fenced code block so pasted notes can never swallow the rest of the list.
function closeUnclosedFence(lines: readonly string[], maxFenceIndent = 3): string[] {
	let openChar: string | null = null;
	let openLen = 0;
	let openIndent = '';
	for (const line of lines) {
		if (openChar === null) {
			if (leadingColumns(line) > maxFenceIndent) continue;
			const m = FENCE_OPEN.exec(line);
			if (m && m[1]) {
				const ch = m[1][0] as string;
				if (ch === '`' && line.slice(m[0].length).includes('`')) continue;
				openChar = ch;
				openLen = m[1].length;
				openIndent = line.slice(0, line.indexOf(m[1]));
			}
		} else {
			const closeRe = new RegExp(`^[ \\t]*${openChar}{${openLen},}[ \\t]*$`);
			if (leadingColumns(line) <= maxFenceIndent && closeRe.test(line)) openChar = null;
		}
	}
	return openChar === null ? [...lines] : [...lines, `${openIndent}${openChar.repeat(openLen)}`];
}

// Trims outer blank lines and dedents column-aligned leading indentation (and a 4+ indented first line).
function dedentClipboard(lines: readonly string[]): string[] {
	let start = 0;
	let end = lines.length;
	while (start < end && isBlank(lines[start] as string)) start++;
	while (end > start && isBlank(lines[end - 1] as string)) end--;
	const trimmed = lines.slice(start, end);
	if (trimmed.length === 0) return [];
	let minIndent = Infinity;
	for (const line of trimmed) {
		if (isBlank(line)) continue;
		const cols = leadingColumns(line);
		if (cols < minIndent) {
			minIndent = cols;
			if (minIndent === 0) break;
		}
	}
	const dedented = minIndent > 0 && minIndent !== Infinity ? trimmed.map((l) => (isBlank(l) ? '' : stripIndent(l, minIndent))) : [...trimmed];
	const first = dedented[0] as string;
	if (leadingColumns(first) >= 4) dedented[0] = first.trimStart();
	return dedented;
}

function leadingColumns(line: string): number {
	const match = /^[ \t]*/.exec(line);
	return match ? columnOf(match[0]) : 0;
}

function trimTrailingBlankLines(lines: readonly Line[]): Line[] {
	let end = lines.length;
	while (end > 1 && isBlank((lines[end - 1] as Line).text)) end--;
	return lines.slice(0, end);
}

function trimTrailingBlankStrings(lines: readonly string[]): string[] {
	let end = lines.length;
	while (end > 1 && isBlank(lines[end - 1] as string)) end--;
	return lines.slice(0, end);
}

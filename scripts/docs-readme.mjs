// README paragraph-wrapping check for the docs check.
import { ATX_HEADING, FENCE_CLOSER, FENCE_OPENER, LINE_BREAK, proseLines } from './docs-markdown.mjs';

// CommonMark §4.6 HTML blocks: types 1–5 end on their closing sequence; type 6 ends at a blank line.
const HTML_TYPE_1_OPEN = /^<(?:pre|script|style|textarea)(?:[ \t]|>|$)/i;
const HTML_TYPE_1_CLOSE = /<\/(?:pre|script|style|textarea)>/i;
const HTML_TYPE_6_TAGS = [
	'address', 'article', 'aside', 'base', 'basefont', 'blockquote', 'body', 'caption', 'center',
	'col', 'colgroup', 'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'fieldset', 'figcaption',
	'figure', 'footer', 'form', 'frame', 'frameset', 'h[1-6]', 'head', 'header', 'hr', 'html',
	'iframe', 'legend', 'li', 'link', 'main', 'menu', 'menuitem', 'nav', 'noframes', 'ol',
	'optgroup', 'option', 'p', 'param', 'search', 'section', 'summary', 'table', 'tbody', 'td',
	'tfoot', 'th', 'thead', 'title', 'tr', 'track', 'ul',
].join('|');
const HTML_TYPE_6 = new RegExp(String.raw`^<\/?(?:${HTML_TYPE_6_TAGS})(?:[ \t]|\/?>|$)`, 'i');
const UNTIL_BLANK = Symbol('blank');
const THEMATIC_BREAK = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const SETEXT_UNDERLINE = /^(?:=+|-+)[ \t]*$/;
const LIST_MARKER = /^([-*+]|(\d{1,9})[.)])(?:[ \t]+|$)/;

function matchHtmlBlock(rest) {
	if (HTML_TYPE_1_OPEN.test(rest)) {
		return HTML_TYPE_1_CLOSE;
	}
	if (rest.startsWith('<!--')) {
		return '-->';
	}
	if (rest.startsWith('<?')) {
		return '?>';
	}
	if (/^<![a-z]/i.test(rest)) {
		return '>';
	}
	if (rest.startsWith('<![CDATA[')) {
		return ']]>';
	}
	return HTML_TYPE_6.test(rest) ? UNTIL_BLANK : null;
}

const endsHtmlBlock = (end, text) => typeof end === 'string' ? text.includes(end) : end.test(text);

function measureIndent(line) {
	let cols = 0;
	let pos = 0;
	while (pos < line.length && (line[pos] === ' ' || line[pos] === '\t')) {
		cols = line[pos] === '\t' ? cols + 4 - (cols % 4) : cols + 1;
		pos++;
	}
	return { cols, pos };
}

function parseListMarker(line, cols, pos) {
	const match = LIST_MARKER.exec(line.slice(pos));
	if (!match) {
		return null;
	}
	const markerLen = match[1].length;
	const afterSpaces = pos + match[0].length;
	const isEmpty = afterSpaces === line.length;
	let spaceCols = 0;
	for (let i = pos + markerLen; i < afterSpaces; i++) {
		spaceCols += line[i] === '\t' ? 4 - ((cols + markerLen + spaceCols) % 4) : 1;
	}
	// CommonMark §5.2: an empty item or >= 5 spaces of padding uses a content indent of marker + 1.
	const startsCode = !isEmpty && spaceCols >= 5;
	const padding = isEmpty || startsCode ? 1 : spaceCols;
	return {
		ordered: match[2] !== undefined,
		number: match[2] !== undefined ? Number(match[2]) : null,
		isEmpty,
		startsCode,
		contentCol: cols + markerLen + padding,
		contentPos: afterSpaces,
	};
}

function minSkippedFenceIndent(rawLines, from, to) {
	let minCols = Infinity;
	let fence = null;
	for (let i = from; i < to; i++) {
		const line = rawLines[i];
		if (fence) {
			const closer = FENCE_CLOSER.exec(line)?.[1];
			if (closer && closer[0] === fence[0] && closer.length >= fence.length) {
				fence = null;
			}
			continue;
		}
		const opener = FENCE_OPENER.exec(line);
		if (opener) {
			fence = opener[1] ?? opener[2];
			minCols = Math.min(minCols, measureIndent(line).cols);
		}
	}
	return minCols;
}

// Obsidian's plugin browser keeps each line break in a README, so a wrapped paragraph breaks
// mid-sentence there.
export function checkReadmeParagraphs(text, path) {
	const findings = [];
	const rawLines = text.split(LINE_BREAK);
	const listIndents = [];
	let htmlBlock = null;
	let above = null;
	for (const [index, line] of proseLines(text)) {
		if (above !== null && index > above.index + 1) {
			const fenceCols = minSkippedFenceIndent(rawLines, above.index + 1, index);
			if (htmlBlock !== null && fenceCols < htmlBlock.indent) {
				htmlBlock = null;
			}
			while (listIndents.length > 0 && fenceCols < listIndents.at(-1).col) {
				listIndents.pop();
			}
			for (const item of listIndents) {
				item.empty = false;
			}
		}
		const { cols, pos } = measureIndent(line);
		if (pos === line.length) {
			if (htmlBlock?.end === UNTIL_BLANK) {
				htmlBlock = null;
			}
			while (listIndents.length > 0 && listIndents.at(-1).empty) {
				listIndents.pop();
			}
			above = { index, endsBlock: true, inQuote: false };
			continue;
		}
		if (htmlBlock !== null) {
			if (cols < htmlBlock.indent) {
				htmlBlock = null;
			} else {
				if (htmlBlock.end !== UNTIL_BLANK && endsHtmlBlock(htmlBlock.end, line)) {
					htmlBlock = null;
				}
				above = { index, endsBlock: true, inQuote: false };
				continue;
			}
		}
		const runsOn = above?.index === index - 1 && !above.endsBlock;
		let nextIndents = listIndents.length;
		while (nextIndents > 0 && cols < listIndents[nextIndents - 1].col) {
			nextIndents--;
		}
		const closedList = nextIndents < listIndents.length;
		let curCols = cols;
		let curPos = pos;
		let curParentCol = nextIndents > 0 ? listIndents[nextIndents - 1].col : 0;
		let curRunsOn = runsOn;
		let curClosedList = closedList;
		const newItems = [];
		let endsBlock = false;
		let startsBlock = false;
		let inQuote = false;
		let htmlEnd = null;
		let rest = '';

		while (true) {
			const indented = curCols - curParentCol >= 4;
			rest = line.slice(curPos);
			const isCode = !curRunsOn && indented;
			const isRule = !indented && (
				THEMATIC_BREAK.test(rest)
				|| (curRunsOn && !curClosedList && !above.inQuote && SETEXT_UNDERLINE.test(rest))
			);
			const isHeading = !indented && ATX_HEADING.test(rest);
			const isTable = !indented && rest[0] === '|';
			htmlEnd = !indented && !isRule && !isHeading && !isTable ? matchHtmlBlock(rest) : null;
			const isHtml = htmlEnd !== null;
			const isQuote = !indented && rest[0] === '>';
			const marker = !indented && !isRule && !isHeading && !isTable && !isHtml && !isQuote
				? parseListMarker(line, curCols, curPos)
				: null;
			// CommonMark §5.2: only a non-empty bullet or 1./1) item can interrupt a paragraph.
			const startsList = marker !== null && (
				!curRunsOn
				|| curClosedList
				|| (!marker.isEmpty && (!marker.ordered || marker.number === 1))
			);
			if (startsList) {
				startsBlock = true;
				newItems.push({ col: marker.contentCol, empty: marker.isEmpty });
				if (marker.isEmpty || marker.startsCode) {
					endsBlock = true;
					break;
				}
				curCols = marker.contentCol;
				curParentCol = marker.contentCol;
				curPos = marker.contentPos;
				curRunsOn = false;
				curClosedList = false;
				continue;
			}
			endsBlock = isCode || isRule || isHeading || isTable || isHtml;
			inQuote = !endsBlock && isQuote;
			startsBlock ||= endsBlock || isQuote;
			break;
		}

		if (runsOn && !startsBlock) {
			findings.push({
				path,
				line: index + 1,
				message: "paragraph runs on from the line above: Obsidian's plugin browser shows the break, so join the lines",
			});
		} else {
			listIndents.length = nextIndents;
			for (const item of listIndents) {
				item.empty = false;
			}
			listIndents.push(...newItems);
			if (htmlEnd !== null && (htmlEnd === UNTIL_BLANK || !endsHtmlBlock(htmlEnd, rest))) {
				htmlBlock = { end: htmlEnd, indent: curParentCol };
			}
		}
		above = { index, endsBlock, inQuote: runsOn && !startsBlock ? above.inQuote : inQuote };
	}
	return findings;
}

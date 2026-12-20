// README paragraph-wrapping check for the docs check.
import { ATX_HEADING, LINE_BREAK, proseLines } from './docs-markdown.mjs';

// CommonMark §4.6 HTML blocks: types 1–5 end on their closing pattern; type 6 ends at a blank line.
const HTML_TYPE_1_TO_5 = [
	[/^<(?:pre|script|style|textarea)(?:[ \t]|>|$)/i, /<\/(?:pre|script|style|textarea)>/i],
	[/^<!--/, /-->/],
	[/^<\?/, /\?>/],
	[/^<![a-z]/i, />/],
	[/^<!\[CDATA\[/, /\]\]>/],
];
const HTML_TYPE_6_TAGS = [
	'address', 'article', 'aside', 'base', 'basefont', 'blockquote', 'body', 'caption', 'center',
	'col', 'colgroup', 'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'fieldset', 'figcaption',
	'figure', 'footer', 'form', 'frame', 'frameset', 'h[1-6]', 'head', 'header', 'hr', 'html',
	'iframe', 'legend', 'li', 'link', 'main', 'menu', 'menuitem', 'nav', 'noframes', 'ol',
	'optgroup', 'option', 'p', 'param', 'search', 'section', 'summary', 'table', 'tbody', 'td',
	'tfoot', 'th', 'thead', 'title', 'tr', 'track', 'ul',
].join('|');
const HTML_TYPE_6 = new RegExp(String.raw`^<\/?(?:${HTML_TYPE_6_TAGS})(?:[ \t]|\/?>|$)`, 'i');
// A thematic break, or the underline that makes the line above a heading.
const RULE_LINE = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|=+[ \t]*)$/;
const LIST_MARKER = /^([-*+]|(\d{1,9})[.)])(?:[ \t]+|$)/;

function matchHtmlBlock(rest) {
	for (const [open, close] of HTML_TYPE_1_TO_5) {
		if (open.test(rest)) {
			return close;
		}
	}
	return HTML_TYPE_6.test(rest) ? 'blank' : null;
}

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
	};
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
			const fenceCols = measureIndent(rawLines[above.index + 1]).cols;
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
			if (htmlBlock?.end === 'blank') {
				htmlBlock = null;
			}
			while (listIndents.length > 0 && listIndents.at(-1).empty) {
				listIndents.pop();
			}
			above = { index, endsBlock: true };
			continue;
		}
		if (htmlBlock !== null) {
			if (cols < htmlBlock.indent) {
				htmlBlock = null;
			} else {
				if (htmlBlock.end !== 'blank' && htmlBlock.end.test(line)) {
					htmlBlock = null;
				}
				above = { index, endsBlock: true };
				continue;
			}
		}
		const runsOn = above?.index === index - 1 && !above.endsBlock;
		let nextIndents = listIndents.length;
		while (nextIndents > 0 && cols < listIndents[nextIndents - 1].col) {
			nextIndents--;
		}
		const closedList = nextIndents < listIndents.length;
		const parentCol = nextIndents > 0 ? listIndents[nextIndents - 1].col : 0;
		const indented = cols - parentCol >= 4;
		const rest = line.slice(pos);

		const isRule = !indented && RULE_LINE.test(rest);
		const isHeading = !indented && ATX_HEADING.test(rest);
		const isTable = !indented && rest[0] === '|';
		const htmlEnd = !indented && !isRule && !isHeading && !isTable ? matchHtmlBlock(rest) : null;
		const isHtml = htmlEnd !== null;
		const isQuote = !indented && rest[0] === '>';
		const marker = !indented && !isRule && !isHeading && !isTable && !isHtml && !isQuote
			? parseListMarker(line, cols, pos)
			: null;
		// CommonMark §5.2: only a non-empty bullet or 1./1) item can interrupt a paragraph.
		const startsList = marker !== null && (
			!runsOn
			|| closedList
			|| (!marker.isEmpty && (!marker.ordered || marker.number === 1))
		);
		const endsBlock = isRule || isHeading || isTable || isHtml;
		const startsBlock = endsBlock || isQuote || startsList;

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
			if (startsList) {
				listIndents.push({ col: marker.contentCol, empty: marker.isEmpty });
			} else if (isHtml && (htmlEnd === 'blank' || !htmlEnd.test(rest))) {
				htmlBlock = { end: htmlEnd, indent: parentCol };
			}
		}
		above = { index, endsBlock: endsBlock || (startsList && (marker.isEmpty || marker.startsCode)) };
	}
	return findings;
}

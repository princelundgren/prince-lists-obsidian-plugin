// The docs check's rules, as pure functions. check-docs.mjs runs them on the repo and on pull
// request text.
import { ATX_HEADING, LINE_BREAK, proseLines, proseWithoutLinks } from './docs-markdown.mjs';

export { checkLinks, checkRawLinks, headingAnchors, headingSlug } from './docs-links.mjs';

const finding = (path, line, message) => ({ path, line, message });

const BRITISH = new Map(`
	behaviour behavior, behaviours behaviors, behavioural behavioral,
	colour color, colours colors, coloured colored, colouring coloring, colourful colorful,
	favour favor, favours favors, favoured favored, favourite favorite, favourites favorites,
	favourable favorable, honour honor, honours honors, honoured honored,
	neighbour neighbor, neighbours neighbors, neighbouring neighboring, neighbourhood neighborhood,
	flavour flavor, flavours flavors, humour humor, labour labor, rumour rumor,
	endeavour endeavor, endeavours endeavors,
	centre center, centres centers, centred centered, metre meter, metres meters,
	litre liter, litres liters, theatre theater, fibre fiber,
	licence license, licences licenses, defence defense, defences defenses,
	offence offense, offences offenses,
	catalogue catalog, catalogues catalogs, catalogued cataloged,
	analyse analyze, analysed analyzed, analysing analyzing,
	travelled traveled, travelling traveling, traveller traveler, travellers travelers,
	cancelled canceled, cancelling canceling, labelled labeled, labelling labeling,
	modelled modeled, modelling modeling, signalled signaled, signalling signaling,
	levelled leveled, levelling leveling,
	grey gray, greys grays, greyed grayed, greying graying, greyish grayish,
	whilst while, amongst among, programme program, programmes programs,
	judgement judgment, judgements judgments, ageing aging, artefact artifact, artefacts artifacts,
	learnt learned, fulfil fulfill, fulfils fulfills, fulfilment fulfillment,
	enrol enroll, enrolment enrollment, skilful skillful,
	practise practice, practised practiced, practising practicing,
	focussed focused, focussing focusing, speciality specialty, orientated oriented
`.trim().split(/,\s*/).map((pair) => pair.split(' ')));

// Stems of -ise verbs. Only the stem plus an ending is listed, so "emphasis" itself stays allowed.
for (const stem of [
	'organis', 'recognis', 'realis', 'normalis', 'serialis', 'deserialis', 'initialis', 'summaris',
	'prioritis', 'customis', 'optimis', 'utilis', 'authoris', 'categoris', 'finalis', 'minimis',
	'maximis', 'standardis', 'synchronis', 'visualis', 'localis', 'apologis', 'capitalis', 'memoris',
	'sanitis', 'specialis', 'emphasis',
]) {
	for (const ending of ['e', 'ed', 'es', 'ing', 'er', 'ers', 'ation', 'ations', 'able']) {
		BRITISH.set(stem + ending, stem.slice(0, -1) + 'z' + ending);
	}
}

// Not \b, which knows only ASCII letters and would end a word at a letter like é.
const WORD = (alternatives) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, 'giu');

// A URL can't be respelled.
const withoutUrls = (line) => line
	.replace(/<[a-z][a-z\d+.-]*:[^\s>]*>/gi, ' ')
	.replace(/https?:\/\/\S+/g, ' ');

const TEXT_RULES = [
	{
		// Prose only: code may quote a British spelling on purpose, as a search for it does.
		proseOnly: true,
		pattern: WORD([...BRITISH.keys()].join('|')),
		message: (match) => `British spelling "${match}": use "${BRITISH.get(match.toLowerCase())}"`,
	},
	{ pattern: /[åäöÅÄÖ]/gu, message: (match) => `non-English letter "${match}"` },
	{
		// The lookbehind lets URL paths such as example.com/home/ through, and leaves D:/Users/ to
		// the Windows rule. /home/runner/ is the GitHub Actions runner's home, which pasted CI logs
		// show.
		pattern: /(?<![\w.:-])(?:\/Users\/[\w.-]+|\/home\/(?!runner(?![\w.-]))[\w.-]+)/g,
		message: (match) => `local path "${match}"`,
	},
	// Windows ignores case in paths, and takes either slash.
	{ pattern: /(?<![\w.-])[a-z]:[\\/]users[\\/]/gi, message: (match) => `local path "${match}"` },
];

export function checkText(text, path) {
	const findings = [];
	const prose = new Map(proseWithoutLinks(text));
	text.split(LINE_BREAK).forEach((line, index) => {
		for (const { proseOnly, pattern, message } of TEXT_RULES) {
			const scanned = proseOnly ? withoutUrls(prose.get(index) ?? '') : line;
			// NFC, so a letter typed as a base letter plus a combining mark is caught too.
			for (const [match] of scanned.normalize('NFC').matchAll(pattern)) {
				findings.push(finding(path, index + 1, message(match)));
			}
		}
	});
	return findings;
}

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
			findings.push(finding(path, index + 1, "paragraph runs on from the line above: Obsidian's plugin browser shows the break, so join the lines"));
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

export const PR_PARTS = [
	'What does this PR do?',
	'Why is this change needed?',
	'How was this tested?',
	'Steps to reproduce',
	'Related tickets and links',
];
const MAX_PR_WORDS = 400;

// Removes comments but keeps a code span whole, so a <!-- inside one, which GitHub shows as text,
// hides nothing and its words still count. An unclosed comment runs to the end, as in HTML.
// Newlines stay, so line numbers still hold.
const withoutComments = (text) => text.replace(
	/(`+)[^\r\n]*?\1|<!--[\s\S]*?(?:-->|$)/g,
	(match, ticks) => ticks ? match : match.replace(/[^\r\n]/g, ''),
);

export function checkPullRequestTitle(title) {
	return checkText(title, 'PR title');
}

export function checkPullRequestBody(body) {
	const findings = checkText(body, 'PR body');
	const lines = withoutComments(body).split(LINE_BREAK);
	const headingLines = PR_PARTS.map(() => -1);
	let from = 0;
	PR_PARTS.forEach((part, i) => {
		const at = lines.findIndex((line, index) => index >= from && line.trim() === `## ${part}`);
		if (at === -1) {
			findings.push(finding('PR body', 1, `the "## ${part}" part is missing or out of order`));
		} else {
			headingLines[i] = at;
			from = at + 1;
		}
	});
	headingLines.forEach((at, i) => {
		if (at === -1) {
			return;
		}
		const next = lines.findIndex((line, index) => index > at && /^ {0,3}#{1,2}[ \t]/.test(line));
		const content = lines.slice(at + 1, next === -1 ? lines.length : next);
		if (!content.some((line) => line.trim() !== '')) {
			findings.push(finding('PR body', at + 1, `the "## ${PR_PARTS[i]}" part is empty`));
		}
	});
	// Counted like wc -w. There's no minimum, so a small change can stay short.
	const words = lines.join('\n').split(/\s+/).filter(Boolean).length;
	if (words > MAX_PR_WORDS) {
		findings.push(finding('PR body', 1, `${words} words; the limit is ${MAX_PR_WORDS}`));
	}
	return findings;
}

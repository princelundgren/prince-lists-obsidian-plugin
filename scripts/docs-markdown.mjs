// Pure Markdown syntax helpers for the docs check: prose lines, inline code spans, and
// CommonMark inline links and reference definitions.

export const LINE_BREAK = /\r\n|\r|\n/;
export const FENCE_OPENER = /^[ \t]*(?:(`{3,})[^`]*|(~{3,}).*)$/;
export const FENCE_CLOSER = /^[ \t]*(`{3,}|~{3,})[ \t]*$/;
// A space, not '', so the text on either side of a span doesn't join into one word.
export const withoutCodeSpans = (line) => line.replace(/(`+).*?\1/g, ' ');

// Yields [lineIndex, line] for each line outside front matter and fenced code blocks. Fences
// follow CommonMark, except that an opener may be indented any amount, as in a list item.
export function* proseLines(markdown) {
	const lines = markdown.split(LINE_BREAK);
	let index = 0;
	if (lines[0] === '---') {
		index = lines.indexOf('---', 1) + 1;
	}
	let fence = null;
	for (; index < lines.length; index++) {
		const line = lines[index];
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
		} else {
			yield [index, line];
		}
	}
}

const LINK_TITLE = /^[ \t]+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\))/;
// Leading [^...] is skipped so GFM/Obsidian footnote definitions aren't read as link targets.
const REF_DEF_START = /^ {0,3}\[(?!\^)[ \t]*(?:\\.|[^[\]\\\s])(?:\\.|[^[\]\\])*\]:[ \t]*/;
const ESCAPED_PUNCT = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;
const IS_ESCAPABLE = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/;

function isEscaped(text, index) {
	let slashes = 0;
	while (index - 1 - slashes >= 0 && text[index - 1 - slashes] === '\\') {
		slashes++;
	}
	return slashes % 2 === 1;
}

function readLinkDestination(text, start) {
	if (text[start] === '<') {
		for (let i = start + 1; i < text.length; i++) {
			if (text[i] === '\\' && IS_ESCAPABLE.test(text[i + 1] ?? '')) {
				i++;
			} else if (text[i] === '<') {
				return null;
			} else if (text[i] === '>') {
				return { target: text.slice(start + 1, i).replace(ESCAPED_PUNCT, '$1'), next: i + 1 };
			}
		}
		return null;
	}
	let i = start;
	let depth = 0;
	for (; i < text.length; i++) {
		const ch = text[i];
		if (ch === '\\' && IS_ESCAPABLE.test(text[i + 1] ?? '')) {
			i++;
		} else if (ch === '(') {
			if (++depth > 32) {
				return null;
			}
		} else if (ch === ')') {
			if (depth === 0) {
				break;
			}
			depth--;
		} else if (/\s/.test(ch) || ch === '<' || ch === '>') {
			break;
		}
	}
	return depth === 0 && i > start
		? { target: text.slice(start, i).replace(ESCAPED_PUNCT, '$1'), next: i }
		: null;
}

function readInlineLink(text, openParen) {
	if (text[openParen] !== '(') {
		return null;
	}
	let start = openParen + 1;
	while (text[start] === ' ' || text[start] === '\t') {
		start++;
	}
	const dest = readLinkDestination(text, start);
	if (!dest) {
		return null;
	}
	const after = text.slice(dest.next);
	const title = LINK_TITLE.exec(after)?.[0].length ?? 0;
	const close = /^[ \t]*\)/.exec(after.slice(title));
	return close
		? { target: dest.target, destStart: start, destNext: dest.next, next: dest.next + title + close[0].length }
		: null;
}

function readRefDestination(line, start) {
	const dest = readLinkDestination(line, start);
	return dest && /^[ \t]*$/.test(line.slice(dest.next).replace(LINK_TITLE, '')) ? dest : null;
}

function* scanRefDefs(markdown) {
	let pendingRefLine = null;
	for (const [index, line] of proseLines(markdown)) {
		const isWrappedDest = pendingRefLine !== null && pendingRefLine === index - 1;
		pendingRefLine = null;
		if (isWrappedDest) {
			const start = line.search(/[^ \t]/);
			const dest = start === -1 ? null : readRefDestination(line, start);
			if (dest) {
				yield { index, line, refDest: { start, ...dest }, isPendingRef: false };
				continue;
			}
		}
		const ref = REF_DEF_START.exec(line);
		if (ref) {
			if (ref[0].length === line.length) {
				pendingRefLine = index;
				yield { index, line, refDest: null, isPendingRef: true };
				continue;
			}
			const dest = readRefDestination(line, ref[0].length);
			if (dest) {
				yield { index, line, refDest: { start: ref[0].length, ...dest }, isPendingRef: false };
				continue;
			}
		}
		yield { index, line, refDest: null, isPendingRef: false };
	}
}

// Yields each unescaped inline link or image on a line, inner before outer. Pass a shared stack
// across adjacent lines of a paragraph so multi-line link labels still resolve.
function* findInlineLinks(text, stack = []) {
	for (let i = 0; i < text.length; i++) {
		if (text[i] === '\\' && IS_ESCAPABLE.test(text[i + 1] ?? '')) {
			i++;
		} else if (text[i] === '[') {
			const isImage = i > 0 && text[i - 1] === '!' && !isEscaped(text, i - 1);
			stack.push({ open: i, isImage, hasInnerLink: false });
		} else if (text[i] === ']' && stack.length > 0) {
			const top = stack.pop();
			const link = !top.isImage && top.hasInnerLink ? null : readInlineLink(text, i + 1);
			if (link) {
				yield { bangOpen: top.isImage ? top.open - 1 : top.open, open: top.open, close: i, ...link };
				if (!top.isImage) {
					for (const entry of stack) {
						entry.hasInnerLink = true;
					}
				}
				i = link.next - 1;
			}
		}
	}
}

// Replaces inline Markdown links and images with their label text.
export function stripInlineLinks(text) {
	const drops = [];
	for (const { bangOpen, open, close, next } of findInlineLinks(text)) {
		drops.push([bangOpen, open + 1], [close, next]);
	}
	drops.sort((a, b) => a[0] - b[0]);
	let out = '';
	let i = 0;
	for (const [start, end] of drops) {
		out += text.slice(i, start);
		i = end;
	}
	return out + text.slice(i);
}

export const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const LIST_ITEM = /^[ \t]*(?:[-*+][ \t]|\d{1,9}[.)][ \t])/;

// Yields { index, line, cleaned, refDest, links } for each prose line, carrying a paragraph
// bracket stack across adjacent prose lines so multi-line link labels resolve.
export function* scanProseLinks(markdown) {
	const stack = [];
	let prevIndex = null;
	for (const { index, line, refDest, isPendingRef } of scanRefDefs(markdown)) {
		if (prevIndex !== null && index !== prevIndex + 1) {
			stack.length = 0;
		}
		prevIndex = index;
		if (refDest || isPendingRef) {
			stack.length = 0;
			yield { index, line, cleaned: withoutCodeSpans(line), refDest, links: [] };
			continue;
		}
		if (/^[ \t]*$/.test(line)) {
			stack.length = 0;
			yield { index, line, cleaned: line, refDest: null, links: [] };
			continue;
		}
		const isHeading = ATX_HEADING.test(line);
		if (isHeading || LIST_ITEM.test(line)) {
			stack.length = 0;
		}
		const cleaned = withoutCodeSpans(line);
		const links = [...findInlineLinks(cleaned, stack)];
		if (isHeading) {
			stack.length = 0;
		}
		yield { index, line, cleaned, refDest: null, links };
	}
}

function stripInlineLinkTargets(line, links) {
	let out = '';
	let i = 0;
	for (const { destStart, destNext } of links) {
		out += `${line.slice(i, destStart)} `;
		i = destNext;
	}
	return out + line.slice(i);
}

// Yields [lineIndex, line] for each prose line, with code spans and link destinations stripped.
export function* proseWithoutLinks(markdown) {
	for (const { index, line, cleaned, refDest, links } of scanProseLinks(markdown)) {
		if (refDest) {
			yield [index, withoutCodeSpans(`${line.slice(0, refDest.start)} ${line.slice(refDest.next)}`)];
		} else {
			yield [index, stripInlineLinkTargets(cleaned, links)];
		}
	}
}

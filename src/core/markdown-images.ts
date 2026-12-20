import { wikiLinks, type WikiLink } from './wiki-links';

const ASCII_PUNCTUATION = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/;
const COMMONMARK_ESCAPE = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;
const MAX_PAREN_DEPTH = 32;

/** A CommonMark inline image link found in a line: its columns [from, to), closing `]` and destination. */
export interface MarkdownImageMatch {
	from: number;
	to: number;
	altEnd: number;
	destination: string;
}

/** CommonMark inline image links and Obsidian `![[...]]` embeds found outside inline targets. */
export interface MarkdownLineScan {
	images: MarkdownImageMatch[];
	wikiEmbeds: WikiLink[];
}

/** A single Markdown image link split into its raw alt text and `(dest ...)` tail. */
export interface MarkdownImageParts {
	alt: string;
	rest: string;
}

interface BracketOpener {
	from: number;
	isImage: boolean;
	active: boolean;
}

/**
 * Scans `text` for CommonMark inline image links `![alt](dest title)` and Obsidian `![[...]]`
 * wikilink embeds in one pass, matching nested and backslash-escaped brackets in alt text, `<...>`
 * or balanced-paren destinations, and double-quoted, single-quoted or parenthesized titles, while
 * ignoring wikilink embeds inside inline `(dest ...)` targets or escaped with a backslash.
 */
export function scanMarkdownLine(text: string): MarkdownLineScan {
	const allWikiEmbeds = wikiLinks(text).filter((wiki) => wiki.embed);
	let wikiIndex = 0;
	const images: MarkdownImageMatch[] = [];
	const matchedWikiEmbeds: WikiLink[] = [];
	const openers: BracketOpener[] = [];
	let activeLinks = 0;
	let activeImages = 0;
	let i = 0;
	while (i < text.length) {
		const ch = text[i];
		if (ch === '\\' && isAsciiPunctuation(text[i + 1])) {
			i += 2;
			continue;
		}
		while (wikiIndex < allWikiEmbeds.length && (allWikiEmbeds[wikiIndex]?.from ?? text.length) < i) wikiIndex++;
		const wiki = allWikiEmbeds[wikiIndex];
		if (wiki && wiki.from === i) {
			if (activeImages > 0) {
				for (let j = openers.length - 1; j >= 0 && activeImages > 0; j--) {
					const prev = openers[j];
					if (prev && prev.isImage && prev.active) {
						prev.active = false;
						activeImages--;
					}
				}
			}
			matchedWikiEmbeds.push(wiki);
			i = wiki.to;
			wikiIndex++;
			continue;
		}
		if (ch === '!' && text[i + 1] === '[') {
			openers.push({ from: i, isImage: true, active: true });
			activeImages++;
			i += 2;
			continue;
		}
		if (ch === '[') {
			openers.push({ from: i, isImage: false, active: true });
			activeLinks++;
			i++;
			continue;
		}
		if (ch === ']') {
			const opener = openers.pop();
			if (opener?.active) {
				if (opener.isImage) activeImages--;
				else activeLinks--;
			}
			if (opener?.active && text[i + 1] === '(') {
				const target = parseInlineTarget(text, i + 1);
				if (target !== null) {
					if (opener.isImage) {
						while (images.length > 0 && (images[images.length - 1]?.from ?? -1) >= opener.from) images.pop();
						images.push({ from: opener.from, to: target.end, altEnd: i, destination: target.destination });
					} else if (activeLinks > 0) {
						for (let j = openers.length - 1; j >= 0 && activeLinks > 0; j--) {
							const prev = openers[j];
							if (prev && !prev.isImage && prev.active) {
								prev.active = false;
								activeLinks--;
							}
						}
					}
					i = target.end;
					continue;
				}
			}
		}
		i++;
	}
	return { images, wikiEmbeds: matchedWikiEmbeds };
}

/** Splits a single Markdown image link into its raw alt text and `(dest ...)` tail, or null. */
export function markdownImageParts(markdown: string): MarkdownImageParts | null {
	const [match] = scanMarkdownLine(markdown).images;
	if (!match || match.from !== 0 || match.to !== markdown.length) return null;
	return { alt: markdown.slice(2, match.altEnd), rest: markdown.slice(match.altEnd + 1) };
}

function parseInlineTarget(text: string, openParen: number): { end: number; destination: string } | null {
	let i = skipSpaces(text, openParen + 1);
	const dest = parseDestination(text, i);
	if (dest === null) return null;
	const afterDest = dest.end;
	i = skipSpaces(text, afterDest);
	const titleOpener = text[i];
	if (i > afterDest && (titleOpener === '"' || titleOpener === "'" || titleOpener === '(')) {
		const titleEnd = parseTitle(text, i);
		if (titleEnd === null) return null;
		i = skipSpaces(text, titleEnd);
	}
	if (text[i] !== ')') return null;
	return { end: i + 1, destination: dest.raw.replace(COMMONMARK_ESCAPE, '$1') };
}

function parseDestination(text: string, start: number): { end: number; raw: string } | null {
	let i = start;
	if (text[i] === '<') {
		i++;
		const contentStart = i;
		while (i < text.length) {
			const ch = text[i];
			if (ch === '\\' && isAsciiPunctuation(text[i + 1])) {
				i += 2;
				continue;
			}
			if (ch === '<' || ch === '\r' || ch === '\n') return null;
			if (ch === '>') return { end: i + 1, raw: text.slice(contentStart, i) };
			i++;
		}
		return null;
	}
	let depth = 0;
	while (i < text.length) {
		const ch = text[i];
		if (ch === '\\' && isAsciiPunctuation(text[i + 1])) {
			i += 2;
			continue;
		}
		if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') break;
		if (ch === '(') {
			depth++;
			if (depth > MAX_PAREN_DEPTH) return null;
			i++;
			continue;
		}
		if (ch === ')') {
			if (depth === 0) break;
			depth--;
			i++;
			continue;
		}
		i++;
	}
	if (depth !== 0 || (i === start && text[i] !== ')')) return null;
	return { end: i, raw: text.slice(start, i) };
}

function parseTitle(text: string, start: number): number | null {
	const open = text[start];
	const close = open === '(' ? ')' : open;
	let i = start + 1;
	while (i < text.length) {
		const ch = text[i];
		if (ch === '\\' && isAsciiPunctuation(text[i + 1])) {
			i += 2;
			continue;
		}
		if (open === '(' && ch === '(') return null;
		if (ch === close) return i + 1;
		i++;
	}
	return null;
}

function isAsciiPunctuation(ch: string | undefined): boolean {
	return ch !== undefined && ASCII_PUNCTUATION.test(ch);
}

function skipSpaces(text: string, i: number): number {
	while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
	return i;
}

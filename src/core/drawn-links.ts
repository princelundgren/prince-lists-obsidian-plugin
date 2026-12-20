import { markdownImageParts } from './markdown-images';

/** Where a Markdown link's address leads, as Obsidian draws it in a note. */
export type LinkTarget =
	| { kind: 'web'; href: string }
	/** A script or data address, which Obsidian draws as a link with no address. */
	| { kind: 'unsafe' }
	| { kind: 'vault'; linktext: string };

/** A picture's alt text and its `width` or `widthxheight` size in pixels, each null when unset. */
export interface PictureLook {
	alt: string | null;
	size: string | null;
}

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const UNSAFE_SCHEME = /^(javascript|vbscript|data):/i;
const SIZE = /^\d+(x\d+)?$/;
const WEB_ADDRESS = /^https?:/i;
const WIKI_EMBED = /^!\[\[([^[\]|]*)(?:\|([^[\]]*))?\]\]$/;

/** The target of `address`, a Markdown link's address as typed, `<…>` included. */
export function linkTarget(address: string): LinkTarget {
	const unwrapped = address.startsWith('<') && address.endsWith('>') ? address.slice(1, -1) : address;
	if (UNSAFE_SCHEME.test(unwrapped)) return { kind: 'unsafe' };
	if (URL_SCHEME.test(unwrapped)) return { kind: 'web', href: unwrapped };
	try {
		return { kind: 'vault', linktext: decodeURIComponent(unwrapped) };
	} catch {
		return { kind: 'vault', linktext: unwrapped };
	}
}

/** Whether `href` is an http or https address, the only kind the notes editor opens itself. */
export function isWebAddress(href: string): boolean {
	return WEB_ADDRESS.test(href);
}

/**
 * The look of a picture from its Markdown, `![[path|caption|size]]` or `![caption|size](path)`, as
 * Obsidian draws it: a last `|` part that is a size sets the size, and the caption is the alt text. A
 * wiki embed without a caption has its path as alt text, and a Markdown picture without one has none.
 */
export function pictureLook(markdown: string): PictureLook {
	const wiki = WIKI_EMBED.exec(markdown);
	const text = wiki ? (wiki[2] ?? '') : (markdownImageParts(markdown)?.alt ?? '');
	const { caption, size } = splitTrailingSize(text, !wiki);
	return { alt: caption || (wiki ? (wiki[1] ?? null) : null), size };
}

/**
 * Sets or clears the pixel width of a picture's Markdown (`![[path|caption|size]]` or
 * `![caption|size](path)`), preserving its path, caption, and any title. Passing null removes an
 * existing size. Returns `markdown` unchanged if it is neither picture form.
 */
export function setPictureSize(markdown: string, width: number | null): string {
	if (width !== null && !Number.isFinite(width)) return markdown;
	const rounded = width === null ? null : String(Math.max(1, Math.round(width)));
	const wiki = WIKI_EMBED.exec(markdown);
	if (wiki) {
		const path = wiki[1] ?? '';
		const { caption } = splitTrailingSize(wiki[2] ?? '', false);
		const parts = [path];
		if (caption) parts.push(caption);
		if (rounded) parts.push(rounded);
		return `![[${parts.join('|')}]]`;
	}
	const md = markdownImageParts(markdown);
	if (md) {
		const { caption, sep } = splitTrailingSize(md.alt, true);
		const nextAlt = rounded ? (caption ? `${caption}${sep}${rounded}` : rounded) : caption;
		const next = `![${nextAlt}]${md.rest}`;
		if (!rounded && !markdownImageParts(next) && caption.startsWith('[') && caption.endsWith(']')) {
			return `![\\[${caption.slice(1, -1)}\\]]${md.rest}`;
		}
		return next;
	}
	return markdown;
}

function splitTrailingSize(text: string, allowEscapedBar: boolean): { caption: string; size: string | null; sep: string } {
	const bar = text.lastIndexOf('|');
	const last = text.slice(bar + 1);
	if (!SIZE.test(last)) return { caption: text, size: null, sep: '|' };
	const isEscaped = allowEscapedBar && bar > 0 && hasOddBackslashesBefore(text, bar);
	const caption = text.slice(0, Math.max(bar - (isEscaped ? 1 : 0), 0));
	return { caption, size: last, sep: isEscaped ? '\\|' : '|' };
}

function hasOddBackslashesBefore(text: string, index: number): boolean {
	let count = 0;
	for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) count++;
	return count % 2 === 1;
}

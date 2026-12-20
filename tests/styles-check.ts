const VAR_TOKEN = 'var\\(\\s*--[a-zA-Z0-9_-]+\\s*\\)';
const ALPHA_TOKEN = `(?:${VAR_TOKEN}|(?:\\d+(?:\\.\\d+)?|\\.\\d+)%?)`;

const VARIABLE_ONLY_COLOR_ARGS = [
	new RegExp(`^${VAR_TOKEN}(?:\\s*[,/]\\s*${ALPHA_TOKEN})?$`, 'i'),
	new RegExp(`^${VAR_TOKEN}\\s*,\\s*${VAR_TOKEN}\\s*,\\s*${VAR_TOKEN}(?:\\s*,\\s*${ALPHA_TOKEN})?$`, 'i'),
	new RegExp(`^${VAR_TOKEN}\\s+${VAR_TOKEN}\\s+${VAR_TOKEN}(?:\\s*/\\s*${ALPHA_TOKEN})?$`, 'i'),
];

const VARIABLE_CHANNEL_FUNCTIONS = new Set(['rgb', 'rgba', 'hsl', 'hsla']);

const HARD_CODED_COLOR_SOURCE =
	'(?<![a-zA-Z0-9_-])(?:#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![a-zA-Z0-9_-])|(rgba?|hsla?|hwb|oklab|oklch|lab|lch|color)\\()';

/**
 * Strip CSS comments and quoted string contents while preserving line breaks so
 * line numbers in downstream checks match the source stylesheet.
 */
export function stripCssCommentsAndStrings(css: string): string {
	let out = '';
	let i = 0;
	while (i < css.length) {
		const ch = css.charAt(i);
		if (ch === '"' || ch === "'") {
			const quote = ch;
			let newlines = 0;
			i++;
			while (i < css.length) {
				const c = css.charAt(i);
				i++;
				if (c === '\\') {
					if (i < css.length) {
						const escaped = css.charAt(i);
						i++;
						if (escaped === '\r' && css.charAt(i) === '\n') {
							i++;
							newlines++;
						} else if (escaped === '\n') {
							newlines++;
						}
					}
				} else if (c === quote) {
					break;
				} else if (c === '\n') {
					newlines++;
					break;
				}
			}
			out += quote + quote + '\n'.repeat(newlines);
		} else if (ch === '/' && css.charAt(i + 1) === '*') {
			let newlines = 0;
			i += 2;
			while (i < css.length && !(css.charAt(i) === '*' && css.charAt(i + 1) === '/')) {
				if (css.charAt(i) === '\n') newlines++;
				i++;
			}
			if (i < css.length) i += 2;
			out += newlines > 0 ? '\n'.repeat(newlines) : ' ';
		} else if (ch === '\\') {
			out += ch;
			i++;
			if (i < css.length && css.charAt(i) !== '\n' && css.charAt(i) !== '\r') {
				out += css.charAt(i);
				i++;
			}
		} else {
			out += ch;
			i++;
		}
	}
	return out;
}

function readBalancedParens(css: string, openIndex: number): { args: string; endIndex: number } | null {
	let depth = 1;
	for (let i = openIndex + 1; i < css.length; i++) {
		const ch = css.charAt(i);
		if (ch === '(') depth++;
		else if (ch === ')') {
			depth--;
			if (depth === 0) return { args: css.slice(openIndex + 1, i), endIndex: i + 1 };
		}
	}
	return null;
}

function isVariableOnlyColorCall(fn: string, args: string): boolean {
	if (!VARIABLE_CHANNEL_FUNCTIONS.has(fn.toLowerCase())) return false;
	const trimmed = args.trim();
	return VARIABLE_ONLY_COLOR_ARGS.some((pattern) => pattern.test(trimmed));
}

function countNewlines(text: string, from: number, to: number): number {
	let count = 0;
	for (let i = from; i < to; i++) {
		if (text.charAt(i) === '\n') count++;
	}
	return count;
}

/**
 * Find hard-coded hex colors and CSS color function literals outside comments
 * and strings, allowing variable-only color functions and color-mix().
 */
export function findHardCodedColors(css: string): string[] {
	const stripped = stripCssCommentsAndStrings(css);
	const pattern = new RegExp(HARD_CODED_COLOR_SOURCE, 'gi');
	const matches: string[] = [];
	let line = 1;
	let lastOffset = 0;

	for (let match = pattern.exec(stripped); match !== null; match = pattern.exec(stripped)) {
		line += countNewlines(stripped, lastOffset, match.index);
		lastOffset = match.index;

		const fn = match[1];
		if (fn === undefined) {
			matches.push(`line ${line}: ${match[0]}`);
			continue;
		}

		const openIndex = match.index + match[0].length - 1;
		const call = readBalancedParens(stripped, openIndex);
		if (call !== null && isVariableOnlyColorCall(fn, call.args)) {
			pattern.lastIndex = call.endIndex;
			continue;
		}

		const snippet = call !== null ? `${fn}(${call.args.trim().replace(/\s+/g, ' ')})` : match[0];
		matches.push(`line ${line}: ${snippet}`);
		if (call !== null) pattern.lastIndex = call.endIndex;
	}

	return matches;
}

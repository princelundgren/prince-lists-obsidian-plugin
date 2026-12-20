const CSS_NAMED_COLORS = new Set([
	'aliceblue', 'antiquewhite', 'aqua', 'aquamarine', 'azure', 'beige', 'bisque', 'black',
	'blanchedalmond', 'blue', 'blueviolet', 'brown', 'burlywood', 'cadetblue', 'chartreuse',
	'chocolate', 'coral', 'cornflowerblue', 'cornsilk', 'crimson', 'cyan', 'darkblue', 'darkcyan',
	'darkgoldenrod', 'darkgray', 'darkgreen', 'darkgrey', 'darkkhaki', 'darkmagenta',
	'darkolivegreen', 'darkorange', 'darkorchid', 'darkred', 'darksalmon', 'darkseagreen',
	'darkslateblue', 'darkslategray', 'darkslategrey', 'darkturquoise', 'darkviolet', 'deeppink',
	'deepskyblue', 'dimgray', 'dimgrey', 'dodgerblue', 'firebrick', 'floralwhite', 'forestgreen',
	'fuchsia', 'gainsboro', 'ghostwhite', 'gold', 'goldenrod', 'gray', 'green', 'greenyellow',
	'grey', 'honeydew', 'hotpink', 'indianred', 'indigo', 'ivory', 'khaki', 'lavender',
	'lavenderblush', 'lawngreen', 'lemonchiffon', 'lightblue', 'lightcoral', 'lightcyan',
	'lightgoldenrodyellow', 'lightgray', 'lightgreen', 'lightgrey', 'lightpink', 'lightsalmon',
	'lightseagreen', 'lightskyblue', 'lightslategray', 'lightslategrey', 'lightsteelblue',
	'lightyellow', 'lime', 'limegreen', 'linen', 'magenta', 'maroon', 'mediumaquamarine',
	'mediumblue', 'mediumorchid', 'mediumpurple', 'mediumseagreen', 'mediumslateblue',
	'mediumspringgreen', 'mediumturquoise', 'mediumvioletred', 'midnightblue', 'mintcream',
	'mistyrose', 'moccasin', 'navajowhite', 'navy', 'oldlace', 'olive', 'olivedrab', 'orange',
	'orangered', 'orchid', 'palegoldenrod', 'palegreen', 'paleturquoise', 'palevioletred',
	'papayawhip', 'peachpuff', 'peru', 'pink', 'plum', 'powderblue', 'purple', 'rebeccapurple',
	'red', 'rosybrown', 'royalblue', 'saddlebrown', 'salmon', 'sandybrown', 'seagreen', 'seashell',
	'sienna', 'silver', 'skyblue', 'slateblue', 'slategray', 'slategrey', 'snow', 'springgreen',
	'steelblue', 'tan', 'teal', 'thistle', 'tomato', 'turquoise', 'violet', 'wheat', 'white',
	'whitesmoke', 'yellow', 'yellowgreen',
]);

const VAR_TOKEN = 'var\\(\\s*--[a-zA-Z0-9_-]+\\s*\\)';
const ALPHA_TOKEN = `(?:${VAR_TOKEN}|(?:\\d+(?:\\.\\d+)?|\\.\\d+)%?)`;

const VARIABLE_ONLY_COLOR_ARGS = [
	new RegExp(`^${VAR_TOKEN}(?:\\s*[,/]\\s*${ALPHA_TOKEN})?$`, 'i'),
	new RegExp(`^${VAR_TOKEN}\\s*,\\s*${VAR_TOKEN}\\s*,\\s*${VAR_TOKEN}(?:\\s*,\\s*${ALPHA_TOKEN})?$`, 'i'),
	new RegExp(`^${VAR_TOKEN}\\s+${VAR_TOKEN}\\s+${VAR_TOKEN}(?:\\s*/\\s*${ALPHA_TOKEN})?$`, 'i'),
];

const VARIABLE_CHANNEL_FUNCTIONS = new Set(['rgb', 'rgba', 'hsl', 'hsla']);

const HARD_CODED_COLOR_SOURCE =
	'(?<![a-zA-Z0-9_-])(?:#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![a-zA-Z0-9_-])|(rgba?|hsla?|hwb|oklab|oklch|lab|lch|color)\\()|(?<![a-zA-Z0-9_/.#\\\\-])([a-z]+)(?![a-zA-Z0-9_(.-])';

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

function findDeclarationValueRanges(css: string): Array<{ start: number; end: number }> {
	const ranges: Array<{ start: number; end: number }> = [];
	let braceDepth = 0;
	let parenDepth = 0;

	for (let i = 0; i < css.length; i++) {
		const ch = css.charAt(i);
		if (ch === '\\') {
			i++;
			continue;
		}
		if (ch === '(') parenDepth++;
		else if (ch === ')' && parenDepth > 0) parenDepth--;
		else if (ch === '{' && parenDepth === 0) braceDepth++;
		else if (ch === '}' && parenDepth === 0 && braceDepth > 0) braceDepth--;
		else if (ch === ':' && braceDepth > 0 && parenDepth === 0) {
			if (css.charAt(i + 1) === ':') {
				i++;
				continue;
			}
			const start = i + 1;
			let j = start;
			let innerParens = 0;
			let innerBraces = 0;
			while (j < css.length) {
				const c = css.charAt(j);
				if (c === '\\') {
					j += j + 1 < css.length ? 2 : 1;
					continue;
				}
				if (c === '(') innerParens++;
				else if (c === ')' && innerParens > 0) innerParens--;
				else if (c === '{') {
					if (innerParens === 0 && innerBraces === 0) break;
					innerBraces++;
				} else if (c === '}') {
					if (innerBraces === 0) break;
					innerBraces--;
				} else if (c === ';' && innerParens === 0 && innerBraces === 0) {
					break;
				}
				j++;
			}
			if (j === css.length || css.charAt(j) !== '{') {
				ranges.push({ start, end: j });
				i = j - 1;
			}
		}
	}

	return ranges;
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
 * Find hard-coded hex colors, CSS color function literals, and CSS Color 4 named
 * colors inside declaration values, skipping comments, strings, selectors, and
 * at-rule preludes such as @supports probes.
 */
export function findHardCodedColors(css: string): string[] {
	const stripped = stripCssCommentsAndStrings(css);
	const ranges = findDeclarationValueRanges(stripped);
	const matches: string[] = [];
	const pattern = new RegExp(HARD_CODED_COLOR_SOURCE, 'gi');
	let line = 1;
	let lastOffset = 0;

	for (const { start, end } of ranges) {
		const value = stripped.slice(start, end);
		pattern.lastIndex = 0;

		for (let match = pattern.exec(value); match !== null; match = pattern.exec(value)) {
			const matchOffset = start + match.index;
			line += countNewlines(stripped, lastOffset, matchOffset);
			lastOffset = matchOffset;

			const fn = match[1];
			if (fn !== undefined) {
				const openIndex = match.index + match[0].length - 1;
				const call = readBalancedParens(value, openIndex);
				if (call !== null && isVariableOnlyColorCall(fn, call.args)) {
					pattern.lastIndex = call.endIndex;
					continue;
				}
				const snippet = call !== null ? `${fn}(${call.args.trim().replace(/\s+/g, ' ')})` : match[0];
				matches.push(`line ${line}: ${snippet}`);
				if (call !== null) pattern.lastIndex = call.endIndex;
				continue;
			}

			const word = match[2];
			if (word !== undefined) {
				if (CSS_NAMED_COLORS.has(word.toLowerCase())) {
					matches.push(`line ${line}: ${word}`);
				}
				continue;
			}

			matches.push(`line ${line}: ${match[0]}`);
		}
	}

	return matches;
}

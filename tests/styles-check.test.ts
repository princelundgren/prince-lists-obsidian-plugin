import { expect, test } from 'vitest';
import { findHardCodedColors, stripCssCommentsAndStrings } from './styles-check';

test('findHardCodedColors catches hex literals and CSS color functions, including inside color-mix() and var() fallbacks', () => {
	const css = [
		'.a { color: #fff; background: #0000; border-color: #ff0000; outline-color: #FF00AA80; }',
		'.b { color: rgb(0 0 0); background: RGBA(255, 0, 0, 0.5); }',
		'.c { color: hsl(120 100% 50%); background: hsla(120, 100%, 50%, 0.5); }',
		'.d { color: hwb(120 0% 0%); background: lab(50% 40 59.5); border-color: lch(52.2% 72.2 50); }',
		'.e { color: oklab(59% 0.1 0.1); background: OKLCH(60% 0.15 50); border-color: color(display-p3 1 0.5 0); }',
		'.f { background: color-mix(in srgb, #ff0000 50%, var(--text-normal)); }',
		'.g { background: color-mix(in oklch, oklch(60% 0.15 50) 50%, var(--text-normal)); }',
		'.h { color: var(--missing, #123456); background: rgb(var(--r), 0, 0); }',
		'.i { background: rgba(var(--mono-rgb-100, 0, 0, 0), 0.1); color: hsl(var(--accent-h), 50%, 50%); }',
	].join('\n');

	expect(findHardCodedColors(css)).toEqual([
		'line 1: #fff',
		'line 1: #0000',
		'line 1: #ff0000',
		'line 1: #FF00AA80',
		'line 2: rgb(0 0 0)',
		'line 2: RGBA(255, 0, 0, 0.5)',
		'line 3: hsl(120 100% 50%)',
		'line 3: hsla(120, 100%, 50%, 0.5)',
		'line 4: hwb(120 0% 0%)',
		'line 4: lab(50% 40 59.5)',
		'line 4: lch(52.2% 72.2 50)',
		'line 5: oklab(59% 0.1 0.1)',
		'line 5: OKLCH(60% 0.15 50)',
		'line 5: color(display-p3 1 0.5 0)',
		'line 6: #ff0000',
		'line 7: oklch(60% 0.15 50)',
		'line 8: #123456',
		'line 8: rgb(var(--r), 0, 0)',
		'line 9: rgba(var(--mono-rgb-100, 0, 0, 0), 0.1)',
		'line 9: hsl(var(--accent-h), 50%, 50%)',
	]);
});

test('findHardCodedColors allows variables, color-mix(), @supports probes, variable-only rgb/hsl, and ignores comments and strings', () => {
	const css = [
		'/* Comments with #ff0000, rgb(0 0 0), :has( and don\'t quotes are ignored.',
		'   Still inside the comment: oklch(0.6 0.15 50). */',
		'@supports (color: color-mix(in oklch, red 50%, transparent)) {',
		'\t.a {',
		'\t\tcolor: var(--text-normal);',
		'\t\tbackground-color: color-mix(in oklch, var(--interactive-accent) 20%, transparent);',
		'\t\tborder-color: currentColor;',
		'\t\toutline-color: transparent;',
		'\t\tbox-shadow: 0 1px 2px rgba(var(--mono-rgb-100), 0.1);',
		'\t\t--tint: rgb(var(--color-red-rgb) / 20%);',
		'\t\t--accent: hsl(var(--accent-h), var(--accent-s), var(--accent-l));',
		'\t\t--custom: foo-color(1);',
		'\t\tcontent: "#ff0000 /* not a comment \\" rgb(0 0 0)";',
		'\t}',
		'}',
		'@supports (background-color: color-mix(in srgb, white 80%, transparent)) {}',
		'div#abc, #fade-in, #12345 { color: unset; }',
	].join('\n');

	expect(findHardCodedColors(css)).toEqual([]);
	expect(stripCssCommentsAndStrings(css)).not.toMatch(/:has\(/i);
});

test('findHardCodedColors keeps accurate line numbers across comments, unclosed comment-like strings, and CSS escapes', () => {
	const css = [
		'/* line 1',
		'   line 2 with \'apostrophe\' */',
		'.a { content: "/* not a comment"; }',
		'.b\\\'c { color: #abc; }',
		'.d\\/* { background: rgb(0 0 0); }',
	].join('\n');

	expect(findHardCodedColors(css)).toEqual([
		'line 4: #abc',
		'line 5: rgb(0 0 0)',
	]);
});

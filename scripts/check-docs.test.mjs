// Runs with `node --test`. Plan Task 1's `vitest run --dir tests` keeps vitest from collecting it.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
	checkLinks,
	checkPullRequestBody,
	checkPullRequestTitle,
	checkRawLinks,
	checkReadmeParagraphs,
	checkText,
	headingAnchors,
	headingSlug,
	PR_PARTS,
} from './docs-checks.mjs';
import { checkThirdPartyNotices } from './docs-notices.mjs';

const CLI = fileURLToPath(new URL('check-docs.mjs', import.meta.url));
const TEMPLATE = readFileSync(new URL('../.github/pull_request_template.md', import.meta.url), 'utf8');
const lines = (findings) => findings.map(({ path, line, message }) => `${path}:${line}: ${message}`);

test('flags British spellings as whole words in any case', () => {
	assert.deepEqual(lines(checkText('The Behaviour is\nnormalised, whilst re-serialise and GREY.', 'a.md')), [
		'a.md:1: British spelling "Behaviour": use "behavior"',
		'a.md:2: British spelling "normalised": use "normalized"',
		'a.md:2: British spelling "whilst": use "while"',
		'a.md:2: British spelling "serialise": use "serialize"',
		'a.md:2: British spelling "GREY": use "gray"',
	]);
	assert.deepEqual(lines(checkText('customisable, sanitised, specialisation, emphasises', 'a.md')), [
		'a.md:1: British spelling "customisable": use "customizable"',
		'a.md:1: British spelling "sanitised": use "sanitized"',
		'a.md:1: British spelling "specialisation": use "specialization"',
		'a.md:1: British spelling "emphasises": use "emphasizes"',
	]);
});

test('leaves American words and lookalikes alone, and keeps "tick"', () => {
	const text = 'Tick and ticked items; analyses, promise, otherwise, raise, advise, hour, four, '
		+ 'greyhound, colors, normalize, canceled, license, catalog, flat, dialogue, emphasis.';
	assert.deepEqual(checkText(text, 'a.md'), []);
});

test('skips code and URLs for spelling, but not for letters and paths', () => {
	const text = [
		'Run `grep -w colour`, see [docs](https://example.com/colour) or <https://example.com/grey>,',
		'[notes](colour-notes.md), <mailto:grey@example.com> and https://example.com/behaviour. gre`x`y',
		'```',
		'grey /Users/someone ä',
		'```',
	].join('\n');
	assert.deepEqual(lines(checkText(text, 'a.md')), [
		'a.md:4: non-English letter "ä"',
		'a.md:4: local path "/Users/someone"',
	]);
});

test('skips parenthesized inline targets and reference destinations for spelling, while checking labels and titles', () => {
	const text = [
		'[notes](dir_(tests)/colour.md) [notes](<vaults/tests/Start (Tests)/colour.md>)',
		'[notes](dir_(tests)/colour.md "A grey title")',
		'[![colour](dir_(tests)/flavour.md "A grey title")](dir_(tests)/behaviour.md "A humour title")',
		'[colour',
		'notes](dir_(tests)/flavour.md "A grey title")',
		'[notes]: colour-notes.md',
		'[`colour`]: colour-notes.md',
		'[`colour`]:',
		'  colour-notes.md',
		'[colour]: dir_(tests)/colour.md "A grey title"',
		'[wrapped]:',
		'  dir_(tests)/colour.md "A grey title"',
		'[foo \\[bar\\]]: colour-notes.md',
		'[foo\\]: colour-notes.md',
		'',
		'Write \\[colour](grey.md) and \\[colour\\](grey.md) and [colour\\](flavour)](dir_(tests)/behaviour.md)',
		'[path-ref]: /Users/someone/colour.md',
	].join('\n');
	assert.deepEqual(lines(checkText(text, 'a.md')), [
		'a.md:2: British spelling "grey": use "gray"',
		'a.md:3: British spelling "colour": use "color"',
		'a.md:3: British spelling "grey": use "gray"',
		'a.md:3: British spelling "humour": use "humor"',
		'a.md:4: British spelling "colour": use "color"',
		'a.md:5: British spelling "grey": use "gray"',
		'a.md:10: British spelling "colour": use "color"',
		'a.md:10: British spelling "grey": use "gray"',
		'a.md:12: British spelling "grey": use "gray"',
		'a.md:14: British spelling "colour": use "color"',
		'a.md:16: British spelling "colour": use "color"',
		'a.md:16: British spelling "grey": use "gray"',
		'a.md:16: British spelling "colour": use "color"',
		'a.md:16: British spelling "grey": use "gray"',
		'a.md:16: British spelling "colour": use "color"',
		'a.md:16: British spelling "flavour": use "flavor"',
		'a.md:17: local path "/Users/someone"',
	]);
});

test('flags the letters å, ä and ö, composed or not', () => {
	assert.deepEqual(lines(checkText('Ö and a\u030A', 'a.md')), [
		'a.md:1: non-English letter "Ö"',
		'a.md:1: non-English letter "å"',
	]);
});

test('flags local paths but not URL paths or the CI runner\'s home', () => {
	const text = [
		'See /Users/someone/vault',
		'`/home/someone/x`',
		'C:\\Users\\someone, c:\\users\\someone and file:///D:/Users/someone',
		'https://example.com/home/page',
		'/home/runner/work/x and /home/runners',
	].join('\n');
	assert.deepEqual(lines(checkText(text, 'a.md')), [
		'a.md:1: local path "/Users/someone"',
		'a.md:2: local path "/home/someone"',
		'a.md:3: local path "C:\\Users\\"',
		'a.md:3: local path "c:\\users\\"',
		'a.md:3: local path "D:/Users/"',
		'a.md:5: local path "/home/runners"',
	]);
});

const RUNS_ON = 'paragraph runs on from the line above: Obsidian\'s plugin browser shows the break, so join the lines';

test('flags a README paragraph or list item that runs on to a second line', () => {
	const readme = [
		'A paragraph that goes on',
		'to a second line.',
		'',
		'- An item that goes on',
		'  to a second line.',
		'- **An item** with a nested list',
		'  - a nested item',
		'1. A step',
		'2. Another step',
		'## A heading',
		'Text right under the heading.',
		'> A quote',
		'',
		'| a | b |',
		'| --- | --- |',
		'<details>',
		'<summary>Install</summary>',
		'Text right under HTML.',
		'| a | b |',
		'Text right under a table row.',
		'---',
		'Text right under a thematic break.',
		'',
		'```markdown',
		'Code that goes on',
		'to a second line.',
		'```',
	].join('\n');
	assert.deepEqual(lines(checkReadmeParagraphs(readme, 'README.md')), [
		`README.md:2: ${RUNS_ON}`,
		`README.md:5: ${RUNS_ON}`,
	]);
});

test('flags wrapped README lines starting with inline HTML, hashtags or non-list numbers', () => {
	const cases = [
		'Press the shortcut\n<kbd>Cmd</kbd> to open',
		'Read more in\n<a href="https://example.com">the guide</a>.',
		'Highlight with\n<span>color</span>',
		'Format with\n<code>code</code>',
		'Visit\n<https://example.com> for details.',
		'Lead text\n    <div>indented 4 spaces</div>',
		'Lead text\n    | a | b |',
		'Lead\n</pre> more',
		'Lead\n<pre/> more',
		'Lead\n<![cdata[foo]]>',
		'Works with\n#tags in notes',
		'Not a heading\n####### seven hashes',
		'Indented\n    ## four spaces',
		'Released in\n2026. Then more',
		'Updated in\n2026) Then more',
		'See step\n2. Not a list start',
		'Trailing marker\n1. ',
		'- Released in\n  2026. Then more',
		'1. Released in\n   2026. Then more',
		'- 1. Released in\n     2026. Then more',
		'===\nwrapped line',
		'> Quote\n--',
	];
	for (const sample of cases) {
		assert.deepEqual(lines(checkReadmeParagraphs(sample, 'README.md')), [`README.md:2: ${RUNS_ON}`], sample);
	}
	for (const sample of [
		'Lead text\n    line 2\n    line 3',
		'> Quote\n===\nwrapped',
		'> foo\nbar\n===',
		'- > Quote\n  --\n  wrapped',
	]) {
		assert.deepEqual(lines(checkReadmeParagraphs(sample, 'README.md')), [
			`README.md:2: ${RUNS_ON}`,
			`README.md:3: ${RUNS_ON}`,
		], sample);
	}
});

test('flags wrapped README lines continuing after inline HTML or hashtags', () => {
	const cases = [
		'<kbd>Cmd</kbd> opens\nthe menu.',
		'<a href="https://example.com">Docs</a> cover\nevery feature.',
		'<span>Inline</span> text\ncontinues here.',
		'<code>flag</code> enables\nthe option.',
		'<https://example.com>\nhas more.',
		'</pre> more\nnext line.',
		'#tags in notes\ncount for their section.',
		'####### Seven hashes\ncontinues here.',
	];
	for (const sample of cases) {
		assert.deepEqual(lines(checkReadmeParagraphs(sample, 'README.md')), [`README.md:2: ${RUNS_ON}`], sample);
	}
});

test('allows CommonMark headings, block HTML and ordered lists without blank lines', () => {
	const allowed = [
		'Lead text\n## Heading\nText right under the heading.\n###### Level six\n##\nText after empty heading.',
		'Lead text\n<div>\nText inside div.\n</div>',
		'Lead text\n<details>\n<summary>Install</summary>\nText right under HTML.\n</details>',
		'Lead text\n<p align="center">\n  <img src="a.webp" width="200">\n  <img src="b.webp" width="200">\n</p>',
		'Lead text\n<p align="center">Centered</p>\nNext line.',
		'Lead text\n<!-- comment -->\nNext line.',
		'<!--\nline one\n\nline two\n-->\nNext line.',
		'Lead text\n<pre>\nline one\nline two\n</pre>\nNext line.',
		'Lead text\n<?xml version="1.0"?>\n<!DOCTYPE html>\n<![CDATA[data]]>\n<pre>code</pre>',
		'<table>\n  <tr>\n    <td>One</td>\n    <td>Two</td>\n  </tr>\n</table>',
		'Lead text\n1. First step\n2. Second step\n3. Third step',
		'Lead text\n1) First paren\n2) Second paren',
		'1. First\n   - nested bullet\n2. Second',
		'1. First\n   1. Nested one\n   2. Nested two\n2. Second',
		'## Steps\n2. Starting at two\n3. Then three',
		'1. First\n\n   Second paragraph\n2. Second',
		'1.\n   First line of item',
		'## Heading\n1.\nNext line',
		'-\nNext line',
		'1. Step\n   ```\n   code\n   ```\n   Para\n2. Next',
		'1. Step\n   <!-- comment\n   still comment -->\n2. Next',
		'1. Step\n   <p>\n   inside p\n   </p>\n2. Next',
		'1.     Code\n   2026. Inside?',
		'1.     Code\n       more code\n       third line',
		'1.     Code\n       more code\n   2026. Inside?',
		'## Example\n\n    const a = 1;\n    const b = 2;',
		'    # comment 1\n    # comment 2',
		'    <div>a</div>\n    <div>b</div>',
		'    code\nParagraph',
		'- 1. First\n  2. Second',
		'- <div>\n  Text inside div.\n  </div>',
		'- <!--\n  comment\n  -->',
		'- ## Heading\n  Paragraph under heading.',
		'- 1.\n  Next line',
		'1. -\nNext line',
		'1. ### Step one\n   Do the thing.',
		'- <details>\n  <summary>More</summary>\n  </details>',
		'Heading\n--',
		'- First\n-',
		'> Quote\n---',
		'> Quote\n> ===',
	];
	for (const sample of allowed) {
		assert.deepEqual(lines(checkReadmeParagraphs(sample, 'README.md')), [], sample);
	}
	assert.deepEqual(lines(checkReadmeParagraphs('1. First\n   wrapped line\n2. Second', 'README.md')), [
		`README.md:2: ${RUNS_ON}`,
	]);
	assert.deepEqual(lines(checkReadmeParagraphs('1. First\n\nParagraph\n2026. Wrapped year', 'README.md')), [
		`README.md:4: ${RUNS_ON}`,
	]);
	assert.deepEqual(lines(checkReadmeParagraphs('1.\n\n   Paragraph\n2026. Wrapped year', 'README.md')), [
		`README.md:4: ${RUNS_ON}`,
	]);
	assert.deepEqual(lines(checkReadmeParagraphs('1. First\n```\ncode\n```\n   Paragraph\n2026. Wrapped', 'README.md')), [
		`README.md:6: ${RUNS_ON}`,
	]);
	assert.deepEqual(lines(checkReadmeParagraphs('1. First\n   ```\n   in item\n   ```\n```\nat root\n```\n   Paragraph\n2026. Wrapped', 'README.md')), [
		`README.md:9: ${RUNS_ON}`,
	]);
	assert.deepEqual(lines(checkReadmeParagraphs('<!-- comment -->\nNext line\nwrapped line', 'README.md')), [
		`README.md:3: ${RUNS_ON}`,
	]);
});

test('makes heading anchors the way GitHub does', () => {
	const markdown = [
		'---',
		'# not: a heading',
		'---',
		'## Rules that are never broken',
		'## Where `✔` goes',
		"### This'll be a _Helpful_ Section, isn't it?",
		'## Use [the plan](plan.md) ##',
		'## my_name',
		'## Commands',
		'## Commands',
		'```',
		'## Commands',
		'```',
		'## Commands',
	].join('\n');
	assert.deepEqual([...headingAnchors(markdown)], [
		'rules-that-are-never-broken',
		'where--goes',
		'thisll-be-a-helpful-section-isnt-it',
		'use-the-plan',
		'my_name',
		'commands',
		'commands-1',
		'commands-2',
	]);
});

test('strips parenthesized, nested and escaped inline links when making heading anchors', () => {
	assert.equal(headingSlug('See [Start here](dir/b_(c).md)'), 'see-start-here');
	assert.equal(headingSlug('Read [Start here](<vaults/tests/Start here (Tests).md> "Title")'), 'read-start-here');
	assert.equal(headingSlug('See ![Logo](dir/b_(c).md)'), 'see-logo');
	assert.equal(headingSlug('[![Logo](dir/b_(c).md)](dir/a_(b_(c)).md)'), 'logo');
	assert.equal(headingSlug('See [foo [bar]](dir/b_(c).md)'), 'see-foo-bar');
	assert.equal(headingSlug('See [foo \\[bar\\]](dir/b_(c).md)'), 'see-foo-bar');
	assert.equal(headingSlug('See [foo\\](not-a-link)](dir/b_(c).md)'), 'see-foonot-a-link');
	assert.equal(headingSlug('Write \\[label](missing.md)'), 'write-labelmissingmd');
	assert.equal(headingSlug('Write \\[label\\](missing.md)'), 'write-labelmissingmd');
	assert.equal(headingSlug('Hello <em>World</em>'), 'hello-world');
	assert.equal(headingSlug('Use a < b < c'), 'use-a--b--c');

	const docs = new Map([
		['a.md', '[ok](b.md#see-start-here) [ok](b.md#read-start-here) [ok](b.md#logo) [bad](b.md#see-start-heremd)\n'],
		['b.md', [
			'## See [Start here](dir/b_(c).md)',
			'## Read [Start here](<vaults/tests/Start here (Tests).md>)',
			'## [![Logo](dir/b_(c).md)](dir/a_(b_(c)).md)',
		].join('\n')],
		['dir/b_(c).md', '# B\n'],
		['dir/a_(b_(c)).md', '# A\n'],
		['vaults/tests/Start here (Tests).md', '# Tests\n'],
	]);
	const files = new Set(['a.md', 'b.md', 'dir/b_(c).md', 'dir/a_(b_(c)).md', 'vaults/tests/Start here (Tests).md']);
	assert.deepEqual(lines(checkLinks(docs, files)), [
		'a.md:1: broken link "b.md#see-start-heremd": no heading #see-start-heremd in b.md',
	]);
});

test('finds fenced code the way CommonMark does, with indented fences too', () => {
	const text = [
		'1. A step:',
		'    ~~~~',
		'    grey 1',
		'    `````',
		'    grey 2',
		'    ~~~',
		'    grey 3',
		'    ~~~~ not a closer',
		'    grey 4',
		'    ~~~~',
		'```grey``` is a code span, not a fence',
		'grey 5',
	].join('\n');
	assert.deepEqual(lines(checkText(text, 'a.md')), ['a.md:12: British spelling "grey": use "gray"']);
});

test('reads front matter and headings with CRLF line endings', () => {
	assert.deepEqual([...headingAnchors('---\r\n# no\r\n---\r\n## A\r\n## A\r\n')], ['a', 'a-1']);
});

test('reports missing files and headings, and passes good links', () => {
	const docs = new Map([
		['README.md', [
			'[ok](AGENTS.md#commands) [ok](LICENSE#L1) [ok](docs/) [ok](./) [ok](.) [ok](#intro)',
			'[ok](AGENTS.md "The rules") [ok](<AGENTS.md>) [ok](AGENTS.md?plain=1#commands)',
			'[ok](My%20notes.md#caf%C3%A9) [ok](/docs/guide.md) [web](https://example.com/x.md)',
			"[missing](NOPE.md) [bad anchor](AGENTS.md#rules 'title') [bad local](#outro)",
			'[root](/NOPE.md) [bad encoding](x%E0%A4%A.md) `[in code](NOPE.md)`',
			'## Intro',
		].join('\r\n')],
		['AGENTS.md', '## Commands\n'],
		['My notes.md', '## Café\n'],
		['docs/guide.md', '[up](../README.md#intro) [up](../agents.md) [root](/) [root](/AGENTS.md)'],
	]);
	const files = new Set(['README.md', 'AGENTS.md', 'LICENSE', 'My notes.md', 'docs/guide.md']);
	assert.deepEqual(lines(checkLinks(docs, files)), [
		'README.md:4: broken link "NOPE.md": no file NOPE.md',
		'README.md:4: broken link "AGENTS.md#rules": no heading #rules in AGENTS.md',
		'README.md:4: broken link "#outro": no heading #outro in README.md',
		'README.md:5: broken link "/NOPE.md": no file NOPE.md',
		'README.md:5: broken link "x%E0%A4%A.md": bad percent-encoding',
		'docs/guide.md:1: broken link "../agents.md": no file agents.md',
	]);
});

test('reads inline link targets with parentheses and angle-bracketed spaces', () => {
	const docs = new Map([
		['a.md', [
			'[ok](dir/b_(c).md) [ok](dir/b_(c).md#details) [ok](dir/a_(b_(c)).md)',
			'[ok](dir/b_(c).md "Title") [ok](dir/b_(c).md \'Title\') [ok](dir/b_(c).md (Title))',
			'[![img](dir/b_(c).md)](dir/a_(b_(c)).md) [ok](dir/b_(c).md "see [x](nope.md)")',
			'[ok](vaults/tests/Start%20here%20(Tests).md#setup) [ok](<vaults/tests/Start here (Tests).md>)',
			'[ok](<vaults/tests/Start here (Tests).md#setup> "Guide") [web](https://example.com/a_(b))',
			'[ok](vaults/tests/Start%20here%20\\(Tests\\).md) [ok](dir/a\\).md)',
			'`[in code](dir/missing_(c).md)` [missing](dir/missing_(c).md)',
			'[missing](<dir/missing (c).md> "Title") [bad](vaults/tests/Start%20here%20(Tests).md#nope)',
			'[missing](dir/missing_(b_(c)).md) [missing](dir/missing_(c).md (Title))',
			'[![img](dir/b_(c).md)](dir/missing_outer_(c).md) [missing](dir/missing\\(c.md)',
			'[missing](<dir/missing\\>c.md>)',
			`[deep32](${'('.repeat(32)}nope32.md${')'.repeat(32)}) [deep33](${'('.repeat(33)}nope33.md${')'.repeat(33)})`,
		].join('\n')],
		['dir/b_(c).md', '## Details\n'],
		['dir/a_(b_(c)).md', '# Nested\n'],
		['dir/a).md', '# Unbalanced\n'],
		['vaults/tests/Start here (Tests).md', '## Setup\n'],
	]);
	const files = new Set(['a.md', 'dir/b_(c).md', 'dir/a_(b_(c)).md', 'dir/a).md', 'vaults/tests/Start here (Tests).md']);
	const deep32 = `${'('.repeat(32)}nope32.md${')'.repeat(32)}`;
	assert.deepEqual(lines(checkLinks(docs, files)), [
		'a.md:7: broken link "dir/missing_(c).md": no file dir/missing_(c).md',
		'a.md:8: broken link "dir/missing (c).md": no file dir/missing (c).md',
		'a.md:8: broken link "vaults/tests/Start%20here%20(Tests).md#nope": no heading #nope in vaults/tests/Start here (Tests).md',
		'a.md:9: broken link "dir/missing_(b_(c)).md": no file dir/missing_(b_(c)).md',
		'a.md:9: broken link "dir/missing_(c).md": no file dir/missing_(c).md',
		'a.md:10: broken link "dir/missing_outer_(c).md": no file dir/missing_outer_(c).md',
		'a.md:10: broken link "dir/missing(c.md": no file dir/missing(c.md',
		'a.md:11: broken link "dir/missing>c.md": no file dir/missing>c.md',
		`a.md:12: broken link "${deep32}": no file ${deep32}`,
	]);
});

test('checks reference-style link definitions and skips fenced code, footnotes and URLs', () => {
	const docs = new Map([
		['a.md', [
			'## Intro',
			'[ok-bare]: dir/b_(c).md',
			'[ok-double]: dir/b_(c).md "Title"',
			"[ok-single]: dir/b_(c).md 'Title'",
			'[ok-paren]: dir/b_(c).md (Title)',
			'[ok-angle]: <vaults/tests/Start here (Tests).md> "Start here"',
			'   [ok-indented]: dir/b_(c).md#details',
			'[ok-anchor]: #intro',
			'[ok-web]: https://example.com/missing.md',
			'[ok-proto]: //example.com/missing.md',
			'[ok-angle-web]: <https://example.com/a (b)>',
			'`[code-ref]: nope.md`',
			'    [indented-code]: nope.md',
			'[^1]: Done.',
			'[^2]: See [ok](dir/b_(c).md) and [bad](footnote-missing.md).',
			'[Note]: Prose with [bad](prose-missing.md).',
			'```markdown',
			'[in-fence]: nope.md',
			'[in-fence](dir/missing_(c).md)',
			'```',
			'[bad-bare]: nope.md',
			'[bad-angle]: <dir/missing (c).md> (Title)',
			'[bad-heading]: dir/b_(c).md#missing "Title"',
			'[bad-local]: #outro',
			'[`code-label`]: nope2.md',
			'[bad-encoding]: x%E0%A4%A.md',
			'   [bad-indented]: nope3.md',
			'[bad-escaped]: dir/missing\\).md',
		].join('\n')],
		['dir/b_(c).md', '## Details\n'],
		['vaults/tests/Start here (Tests).md', '## Setup\n'],
	]);
	const files = new Set(['a.md', 'dir/b_(c).md', 'vaults/tests/Start here (Tests).md']);
	assert.deepEqual(lines(checkLinks(docs, files)), [
		'a.md:15: broken link "footnote-missing.md": no file footnote-missing.md',
		'a.md:16: broken link "prose-missing.md": no file prose-missing.md',
		'a.md:21: broken link "nope.md": no file nope.md',
		'a.md:22: broken link "dir/missing (c).md": no file dir/missing (c).md',
		'a.md:23: broken link "dir/b_(c).md#missing": no heading #missing in dir/b_(c).md',
		'a.md:24: broken link "#outro": no heading #outro in a.md',
		'a.md:25: broken link "nope2.md": no file nope2.md',
		'a.md:26: broken link "x%E0%A4%A.md": bad percent-encoding',
		'a.md:27: broken link "nope3.md": no file nope3.md',
		'a.md:28: broken link "dir/missing).md": no file dir/missing).md',
	]);
});

test('skips escaped brackets and unmatched ]( while keeping multi-line inline links', () => {
	const docs = new Map([
		['a.md', [
			'Write \\[label](missing.md) and \\[label\\](missing.md) and interval (0, 1](inclusive)',
			'Write \\\\[label](missing-escaped-open.md)',
			'[foo\\](not-a-link)](dir/b_(c).md)',
			'[foo\\](not-a-link)](missing-after-escaped.md)',
			'[foo\\\\](missing-double-slash.md)',
			'[foo\\\\\\](not-a-link)](missing-triple-slash.md)',
			'See [step',
			'one](dir/b_(c).md) and [step',
			'two](missing-multiline.md).',
			'',
			'Unclosed [start',
			'',
			'end](not-a-link-across-blank.md)',
			'[outer [inner](dir/b_(c).md)](not-outer-link.md)',
			'Unclosed [before heading',
			'## heading](not-a-link-in-heading.md)',
			'## Heading with [unclosed',
			'end](not-a-link-after-heading.md)',
			'Unclosed [before list',
			'- item](not-a-link-in-list.md)',
			'Unclosed [before fence',
			'```',
			'code',
			'```',
			'end](not-a-link-after-fence.md)',
		].join('\n')],
		['dir/b_(c).md', '# B\n'],
	]);
	const files = new Set(['a.md', 'dir/b_(c).md']);
	assert.deepEqual(lines(checkLinks(docs, files)), [
		'a.md:2: broken link "missing-escaped-open.md": no file missing-escaped-open.md',
		'a.md:4: broken link "missing-after-escaped.md": no file missing-after-escaped.md',
		'a.md:5: broken link "missing-double-slash.md": no file missing-double-slash.md',
		'a.md:6: broken link "missing-triple-slash.md": no file missing-triple-slash.md',
		'a.md:9: broken link "missing-multiline.md": no file missing-multiline.md',
	]);
});

test('handles escaped brackets in reference labels and wrapped reference destinations', () => {
	const docs = new Map([
		['a.md', [
			'[foo \\[bar\\]]: dir/b_(c).md',
			'[foo \\[bar\\]]: nope-escaped-label.md',
			'[foo\\\\]: nope-escaped-slash.md',
			'[foo\\]: not-a-link',
			'[foo\\\\\\]: not-a-link',
			'[foo\\]: prose with [bad](inline-after-escaped.md)',
			'[wrapped-ok]:',
			'  dir/b_(c).md',
			'[wrapped-missing]:',
			'  missing-wrapped.md',
			'[wrapped-angle]:',
			'  <dir/missing (wrapped).md> "Title"',
			'[wrapped-4spaces]:',
			'    missing-indented.md',
			'[wrapped-trailing-space]:   ',
			'  missing-after-spaces.md',
			'[not-wrapped-blank]:',
			'',
			'  not-a-dest.md',
			'[not-wrapped-prose]:',
			'  Some prose with [bad](prose-after-bare.md).',
			'[not-wrapped-fence]:',
			'```',
			'in-fence.md',
			'```',
			'after-fence.md',
		].join('\n')],
		['dir/b_(c).md', '# B\n'],
	]);
	const files = new Set(['a.md', 'dir/b_(c).md']);
	assert.deepEqual(lines(checkLinks(docs, files)), [
		'a.md:2: broken link "nope-escaped-label.md": no file nope-escaped-label.md',
		'a.md:3: broken link "nope-escaped-slash.md": no file nope-escaped-slash.md',
		'a.md:6: broken link "inline-after-escaped.md": no file inline-after-escaped.md',
		'a.md:10: broken link "missing-wrapped.md": no file missing-wrapped.md',
		'a.md:12: broken link "dir/missing (wrapped).md": no file dir/missing (wrapped).md',
		'a.md:14: broken link "missing-indented.md": no file missing-indented.md',
		'a.md:16: broken link "missing-after-spaces.md": no file missing-after-spaces.md',
		'a.md:21: broken link "prose-after-bare.md": no file prose-after-bare.md',
	]);
});

test('reports a raw link to this repo\'s main whose file is missing, in Markdown or HTML', () => {
	const raw = 'https://raw.githubusercontent.com/princelundgren/prince-lists-obsidian-plugin';
	const upperRaw = raw.replace('princelundgren', 'PrinceLundgren');
	const docs = new Map([
		['README.md', [
			`![ok](${raw}/main/docs/a.gif?raw=true#x) <img src="${raw}/refs/heads/main/docs/b.webp" width="200">`,
			`![gone](${raw}/main/docs/old.png) | <img src="${raw}/main/docs/c.webp"> |`,
			`![ok](${upperRaw}/main/docs/my%20pic.png) ![bad](${raw}/main/x%E0%A4%A.png)`,
			`![other branch](${raw}/a-branch/NOPE.png) ![other repo](https://raw.githubusercontent.com/someone/else/main/x.png)`,
			`![not main](${raw}/Main/NOPE.png) See ${raw}/main/docs/a.gif, then ${raw}/main/README.md.`,
			`\`${raw}/main/NOPE.md\``,
			'```',
			`${raw}/main/IN-A-FENCE.md`,
			'```',
		].join('\n')],
	]);
	const files = new Set(['README.md', 'docs/a.gif', 'docs/b.webp', 'docs/my pic.png']);
	assert.deepEqual(lines(checkRawLinks(docs, files)), [
		`README.md:2: broken link "${raw}/main/docs/old.png": no file docs/old.png`,
		`README.md:2: broken link "${raw}/main/docs/c.webp": no file docs/c.webp`,
		`README.md:3: broken link "${raw}/main/x%E0%A4%A.png": bad percent-encoding`,
	]);
});

test('the command checks the files of the repo it runs in, and exits 1 on a problem', (t) => {
	const repo = mkdtempSync(join(tmpdir(), 'check-docs-'));
	t.after(() => rmSync(repo, { recursive: true, force: true }));
	execFileSync('git', ['init', '-q'], { cwd: repo });
	const write = (path, text) => {
		mkdirSync(dirname(join(repo, path)), { recursive: true });
		writeFileSync(join(repo, path), text);
	};
	write('README.md', 'Grey [rules](AGENTS.md)\nruns on.\n');
	write('AGENTS.md', '# Rules\n\nOnly the README keeps\nits paragraphs on one line.\n');
	write('.github/workflows/ci.yml', 'name: grey\n');
	write('tests/fixtures/list.md', '- [ ] grey [x](nope.md)\n');
	write('notes.txt', 'grey\n');
	write('config.yml', 'name: grey\n');
	write('ignored.md', 'grey\n');
	write('.gitignore', 'ignored.md\n');
	write('deleted.md', 'grey\n');
	execFileSync('git', ['add', 'deleted.md'], { cwd: repo });
	rmSync(join(repo, 'deleted.md'));

	const failing = spawnSync(process.execPath, [CLI], { cwd: join(repo, '.github'), encoding: 'utf8' });
	assert.equal(failing.status, 1);
	assert.deepEqual(failing.stdout.trim().split('\n'), [
		'.github/workflows/ci.yml:1: British spelling "grey": use "gray"',
		'README.md:1: British spelling "Grey": use "gray"',
		`README.md:2: ${RUNS_ON}`,
		'3 problems found.',
	]);

	write('README.md', 'Gray [rules](AGENTS.md)\n');
	rmSync(join(repo, '.github'), { recursive: true });
	const passing = spawnSync(process.execPath, [CLI], { cwd: repo, encoding: 'utf8' });
	assert.equal(passing.status, 0);
	assert.equal(passing.stdout.trim(), 'Docs check passed: 2 files.');
});

const body = (parts) => PR_PARTS.map((part, i) => `## ${part}\n\n${parts[i]}\n`).join('\n');
const goodParts = ['Adds a check.', 'Reviews kept finding it.', 'Ran the tests.', '1. Run it.', 'None'];

test('expects the parts the pull request template has', () => {
	assert.deepEqual(TEMPLATE.match(/^## .*/gm).map((heading) => heading.slice(3)), PR_PARTS);
	assert.deepEqual(lines(checkPullRequestBody(TEMPLATE)), [
		'PR body:1: the "## What does this PR do?" part is empty',
		'PR body:5: the "## Why is this change needed?" part is empty',
		'PR body:9: the "## How was this tested?" part is empty',
		'PR body:13: the "## Steps to reproduce" part is empty',
		'PR body:17: the "## Related tickets and links" part is empty',
	]);
});

test('passes a filled-in description, with CRLF line endings too', () => {
	assert.deepEqual(checkPullRequestBody(body(goodParts)), []);
	assert.deepEqual(checkPullRequestBody(body(goodParts).replace(/\n/g, '\r\n')), []);
	const subheading = [...goodParts];
	subheading[0] = '### The check\n\nAdds it.';
	assert.deepEqual(checkPullRequestBody(body(subheading).replace('## Steps to reproduce', '$& ')), []);
});

test('reports a missing or out-of-order part', () => {
	const renamed = body(goodParts).replace('## Steps to reproduce', '## Steps');
	assert.deepEqual(lines(checkPullRequestBody(renamed)), [
		'PR body:1: the "## Steps to reproduce" part is missing or out of order',
	]);
	const [what, why] = PR_PARTS.slice(0, 2).map((part) => `## ${part}`);
	const swapped = body(goodParts).replace(what, '#').replace(why, what).replace('#', why);
	assert.deepEqual(lines(checkPullRequestBody(swapped)), [
		'PR body:1: the "## Why is this change needed?" part is missing or out of order',
	]);
});

test('reports a part that holds only a comment, and hides what an unclosed one covers', () => {
	const commented = [...goodParts];
	commented[2] = '<!-- Each command you ran\nand its result. -->';
	commented[3] = '';
	assert.deepEqual(lines(checkPullRequestBody(body(commented))), [
		'PR body:9: the "## How was this tested?" part is empty',
		'PR body:14: the "## Steps to reproduce" part is empty',
	]);
	const unclosed = [...goodParts];
	unclosed[3] = '<!-- Steps a reviewer can follow';
	assert.deepEqual(lines(checkPullRequestBody(body(unclosed))), [
		'PR body:1: the "## Related tickets and links" part is missing or out of order',
		'PR body:13: the "## Steps to reproduce" part is empty',
	]);
});

test('reads a comment opener inside a code span as text', () => {
	const parts = [...goodParts];
	parts[0] = 'Strips each `<!--` comment.';
	assert.deepEqual(checkPullRequestBody(body(parts)), []);
});

test('allows 400 words, not counting comments, and no more', () => {
	const words = body(goodParts).split(/\s+/).filter(Boolean).length;
	const atLimit = [...goodParts];
	atLimit[0] += ' word'.repeat(400 - words) + ' <!-- not counted -->';
	assert.deepEqual(checkPullRequestBody(body(atLimit)), []);
	const overLimit = [...atLimit];
	overLimit[0] += ' word';
	assert.deepEqual(lines(checkPullRequestBody(body(overLimit))), ['PR body:1: 401 words; the limit is 400']);
});

test('checks the title and body text like the docs', () => {
	assert.deepEqual(lines(checkPullRequestTitle('Tidy the colour handling')), [
		'PR title:1: British spelling "colour": use "color"',
	]);
	const parts = [...goodParts];
	parts[4] = 'See /Users/someone/notes';
	assert.deepEqual(lines(checkPullRequestBody(body(parts))), [
		'PR body:19: local path "/Users/someone"',
	]);
});

test('the command checks a title that starts with "-" and a description file', (t) => {
	const repo = mkdtempSync(join(tmpdir(), 'check-docs-'));
	t.after(() => rmSync(repo, { recursive: true, force: true }));
	execFileSync('git', ['init', '-q'], { cwd: repo });
	writeFileSync(join(repo, 'README.md'), 'Gray\n');
	writeFileSync(join(repo, 'AGENTS.md'), 'Gray\n');
	writeFileSync(join(repo, 'body.txt'), body(goodParts).replace('## Steps to reproduce', '## Steps'));
	const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: repo, encoding: 'utf8' });

	const failing = run('--pr-title=-Tidy the colour handling', '--pr-body-file', 'body.txt');
	assert.equal(failing.status, 1);
	assert.deepEqual(failing.stdout.trim().split('\n'), [
		'PR title:1: British spelling "colour": use "color"',
		'PR body:1: the "## Steps to reproduce" part is missing or out of order',
		'2 problems found.',
	]);

	writeFileSync(join(repo, 'body.txt'), body(goodParts));
	const passing = run('--pr-title=-Tidy the color handling', '--pr-body-file', 'body.txt');
	assert.equal(passing.status, 0);
	assert.equal(passing.stdout.trim(), 'Docs check passed: 2 files, and the pull request title and description.');

	const mistyped = run('--pr-body', 'body.txt');
	assert.equal(mistyped.status, 1);
	assert.match(mistyped.stderr, /ERR_PARSE_ARGS_UNKNOWN_OPTION/);
});

test('checks THIRD_PARTY_NOTICES npm package versions against package-lock.json', () => {
	const notices = [
		'Intro text mentioning https://www.npmjs.com/package/ignored-in-prose.',
		'',
		'================================================================================',
		'commonmark 0.31.2 (https://www.npmjs.com/package/commonmark)',
		'================================================================================',
		'',
		'BSD license text.',
		'',
		'================================================================================',
		'@codemirror/lang-markdown 6.5.2 (https://www.npmjs.com/package/@codemirror/lang-markdown)',
		'================================================================================',
		'',
		'MIT License',
		'',
		'================================================================================',
		'obsidian-tasks 8.6.0 (https://github.com/obsidian-tasks-group/obsidian-tasks)',
		'================================================================================',
		'',
		'MIT License',
		'',
		'================================================================================',
		'missing-pkg 1.0.0 (https://www.npmjs.com/package/missing-pkg)',
		'================================================================================',
		'',
		'================================================================================',
		'wrong-name 1.0.0 (https://www.npmjs.com/package/right-name)',
		'================================================================================',
		'',
		'================================================================================',
		'extra-path 1.0.0 (https://www.npmjs.com/package/extra-path/v/1.0.0)',
		'================================================================================',
		'',
		'================================================================================',
		'no-version (https://www.npmjs.com/package/no-version)',
		'================================================================================',
		'',
		'================================================================================',
		'bad-query 1.0.0 (https://www.npmjs.com/package/bad-query?activeTab=code)',
		'================================================================================',
		'',
		'================================================================================',
		'bad-hash 1.0.0 (https://www.npmjs.com/package/bad-hash#readme)',
		'================================================================================',
		'',
		'================================================================================',
		'typo-url 1.0.0 (https://www.npmjs.com/packages/typo-url)',
		'================================================================================',
		'',
		'================================================================================',
		'no-scheme 1.0.0 (www.npmjs.com/package/no-scheme)',
		'================================================================================',
		'',
		'================================================================================',
		'@scope 1.0.0 (https://www.npmjs.com/package/@scope)',
		'================================================================================',
		'',
		'================================================================================',
		'commonmark/node_modules/entities 3.0.1 (https://www.npmjs.com/package/commonmark/node_modules/entities)',
		'================================================================================',
	].join('\n');
	const lock = {
		packages: {
			'node_modules/commonmark': { version: '0.31.2' },
			'node_modules/commonmark/node_modules/entities': { version: '3.0.1' },
			'node_modules/@codemirror/lang-markdown': { version: '6.5.3' },
			'node_modules/right-name': { version: '1.0.0' },
		},
	};
	assert.deepEqual(lines(checkThirdPartyNotices(notices, lock, 'THIRD_PARTY_NOTICES')), [
		'THIRD_PARTY_NOTICES:10: @codemirror/lang-markdown is listed as 6.5.2, but package-lock.json has 6.5.3',
		'THIRD_PARTY_NOTICES:22: missing-pkg is not a runtime dependency in package-lock.json',
		'THIRD_PARTY_NOTICES:26: notice package "wrong-name" does not match npm URL package "right-name"',
		'THIRD_PARTY_NOTICES:30: malformed npm notice header "extra-path 1.0.0 (https://www.npmjs.com/package/extra-path/v/1.0.0)": expected "<package> <version> (https://www.npmjs.com/package/<package>)"',
		'THIRD_PARTY_NOTICES:34: malformed npm notice header "no-version (https://www.npmjs.com/package/no-version)": expected "<package> <version> (https://www.npmjs.com/package/<package>)"',
		'THIRD_PARTY_NOTICES:38: malformed npm notice header "bad-query 1.0.0 (https://www.npmjs.com/package/bad-query?activeTab=code)": expected "<package> <version> (https://www.npmjs.com/package/<package>)"',
		'THIRD_PARTY_NOTICES:42: malformed npm notice header "bad-hash 1.0.0 (https://www.npmjs.com/package/bad-hash#readme)": expected "<package> <version> (https://www.npmjs.com/package/<package>)"',
		'THIRD_PARTY_NOTICES:46: malformed npm notice header "typo-url 1.0.0 (https://www.npmjs.com/packages/typo-url)": expected "<package> <version> (https://www.npmjs.com/package/<package>)"',
		'THIRD_PARTY_NOTICES:50: malformed npm notice header "no-scheme 1.0.0 (www.npmjs.com/package/no-scheme)": expected "<package> <version> (https://www.npmjs.com/package/<package>)"',
		'THIRD_PARTY_NOTICES:54: malformed npm notice header "@scope 1.0.0 (https://www.npmjs.com/package/@scope)": expected "<package> <version> (https://www.npmjs.com/package/<package>)"',
		'THIRD_PARTY_NOTICES:58: malformed npm notice header "commonmark/node_modules/entities 3.0.1 (https://www.npmjs.com/package/commonmark/node_modules/entities)": expected "<package> <version> (https://www.npmjs.com/package/<package>)"',
	]);
});

test('passes matching THIRD_PARTY_NOTICES headers with CRLF endings, trailing banner spaces, and nested runtime packages', () => {
	const notices = [
		'===   ',
		'@lezer/markdown 1.8.3 (HTTPS://npmjs.org/package/@lezer/markdown/)',
		'===   ',
		'',
		'===',
		'entities 3.0.1 (https://www.npmjs.com/package/entities)',
		'===',
		'',
		'===',
		'dev-only 1.0.0 (https://www.npmjs.com/package/dev-only)',
		'===',
		'',
		'===',
		'dev-opt 1.0.0 (https://www.npmjs.com/package/dev-opt)',
		'===',
		'',
		'===',
		'shared 2.0.0 (https://www.npmjs.com/package/shared)',
		'===',
		'',
		'===',
		'shared 3.0.0 (https://www.npmjs.com/package/shared)',
		'===',
	].join('\r\n');
	const lock = {
		packages: {
			'node_modules/@lezer/markdown': { version: '1.8.3' },
			'node_modules/entities': { version: '9.0.0', dev: true },
			'node_modules/commonmark/node_modules/entities': { version: '3.0.1' },
			'node_modules/dev-only': { version: '1.0.0', dev: true },
			'node_modules/other/node_modules/dev-opt': { version: '1.0.0', devOptional: true },
			'node_modules/a/node_modules/shared': { version: '2.0.0' },
			'node_modules/b/node_modules/shared': { version: '1.0.0' },
		},
	};
	assert.deepEqual(lines(checkThirdPartyNotices(notices, lock)), [
		'THIRD_PARTY_NOTICES:10: dev-only is not a runtime dependency in package-lock.json',
		'THIRD_PARTY_NOTICES:14: dev-opt is not a runtime dependency in package-lock.json',
		'THIRD_PARTY_NOTICES:22: shared is listed as 3.0.0, but package-lock.json has 1.0.0, 2.0.0',
	]);
	assert.deepEqual(lines(checkThirdPartyNotices(notices, {})), [
		'THIRD_PARTY_NOTICES:2: @lezer/markdown is not a runtime dependency in package-lock.json',
		'THIRD_PARTY_NOTICES:6: entities is not a runtime dependency in package-lock.json',
		'THIRD_PARTY_NOTICES:10: dev-only is not a runtime dependency in package-lock.json',
		'THIRD_PARTY_NOTICES:14: dev-opt is not a runtime dependency in package-lock.json',
		'THIRD_PARTY_NOTICES:18: shared is not a runtime dependency in package-lock.json',
		'THIRD_PARTY_NOTICES:22: shared is not a runtime dependency in package-lock.json',
	]);
});

test('the command checks THIRD_PARTY_NOTICES against package-lock.json when both exist', (t) => {
	const repo = mkdtempSync(join(tmpdir(), 'check-docs-'));
	t.after(() => rmSync(repo, { recursive: true, force: true }));
	execFileSync('git', ['init', '-q'], { cwd: repo });
	writeFileSync(join(repo, 'README.md'), 'Gray\n');
	writeFileSync(join(repo, 'package-lock.json'), JSON.stringify({
		packages: {
			'node_modules/@lezer/markdown': { version: '1.8.3' },
		},
	}));
	const makeNotices = (version) => [
		'===',
		`@lezer/markdown ${version} (https://www.npmjs.com/package/@lezer/markdown)`,
		'===',
		'',
		'Copyright (c) Felix Böhm',
	].join('\n');
	writeFileSync(join(repo, 'THIRD_PARTY_NOTICES'), makeNotices('1.8.1'));

	const failing = spawnSync(process.execPath, [CLI], { cwd: repo, encoding: 'utf8' });
	assert.equal(failing.status, 1);
	assert.deepEqual(failing.stdout.trim().split('\n'), [
		'THIRD_PARTY_NOTICES:2: @lezer/markdown is listed as 1.8.1, but package-lock.json has 1.8.3',
		'1 problem found.',
	]);

	writeFileSync(join(repo, 'THIRD_PARTY_NOTICES'), makeNotices('1.8.3'));
	const passing = spawnSync(process.execPath, [CLI], { cwd: repo, encoding: 'utf8' });
	assert.equal(passing.status, 0);
	assert.equal(passing.stdout.trim(), 'Docs check passed: 1 files.');
});

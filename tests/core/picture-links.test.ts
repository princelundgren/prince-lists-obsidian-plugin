import { describe, expect, test } from 'vitest';
import { pictureLinks, planPictureRemove, planPictureReplace, type PictureLinkAt } from '../../src/core/picture-links';
import { splitLines } from '../../src/core/lines';
import { contentStartOf } from './edit-helpers';

const FM = '---\nprincelists: true\n---\n';

// The link at `line` of `text`, as the menu finds it.
function linkAt(text: string, line: number, index = 0): PictureLinkAt {
	const lineText = splitLines(text)[line]?.text ?? '';
	const link = pictureLinks([lineText])[index];
	if (!link) throw new Error(`No picture link on line ${line}`);
	return { line, lineText, from: link.from, to: link.to };
}

function remove(text: string, notesOf: number | 'listNote', line: number, index = 0) {
	return planPictureRemove(text, contentStartOf(splitLines(text)), notesOf, linkAt(text, line, index));
}

describe('pictureLinks', () => {
	test('finds both kinds of picture link in reading order, with their columns and paths', () => {
		expect(pictureLinks(['see ![[a.png]] and ![b](sub/b%20c.jpg)', '![[d.webp|100]]'])).toEqual([
			{ line: 0, from: 4, to: 14, linkpath: 'a.png' },
			{ line: 0, from: 19, to: 38, linkpath: 'sub/b c.jpg' },
			{ line: 1, from: 0, to: 15, linkpath: 'd.webp' },
		]);
	});

	test('leaves out embedded notes, other files and pictures from the web', () => {
		expect(pictureLinks(['![[Garden]]', '![[plan.pdf]]', '![](https://example.com/a.png)'])).toEqual([]);
	});

	test('reads Markdown picture links with balanced, nested, escaped or angle-bracketed parentheses', () => {
		expect(pictureLinks([
			'![](photo%20(1).png)',
			'![](IMG(1).jpg)',
			'![x](sub/dir(2)/a.png)',
			'![](a\\(b.png)',
			'![](a(1).png "title")',
			'![](<photo (1).png>)',
			'![](a(b(1)).png)',
		])).toEqual([
			{ line: 0, from: 0, to: 20, linkpath: 'photo (1).png' },
			{ line: 1, from: 0, to: 15, linkpath: 'IMG(1).jpg' },
			{ line: 2, from: 0, to: 22, linkpath: 'sub/dir(2)/a.png' },
			{ line: 3, from: 0, to: 13, linkpath: 'a(b.png' },
			{ line: 4, from: 0, to: 21, linkpath: 'a(1).png' },
			{ line: 5, from: 0, to: 20, linkpath: 'photo (1).png' },
			{ line: 6, from: 0, to: 16, linkpath: 'a(b(1)).png' },
		]);
	});

	test('ignores Markdown picture links with unbalanced parentheses or backslash-escaped spaces', () => {
		expect(pictureLinks(['![](a(b.png)', '![](a(b(1).png)', '![](a\\ b.png)'])).toEqual([]);
	});

	test('recovers after a rejected Markdown picture link on the same line and handles escaped closing parens', () => {
		expect(pictureLinks([
			'![](a(b.png) ![](c(1).png)',
			'![](<unclosed ![](d.png)',
			'![](a\\)b.png)',
		])).toEqual([
			{ line: 0, from: 13, to: 26, linkpath: 'c(1).png' },
			{ line: 1, from: 14, to: 24, linkpath: 'd.png' },
			{ line: 2, from: 0, to: 13, linkpath: 'a)b.png' },
		]);
	});

	test('removes and replaces a Markdown picture link whose path has parentheses', () => {
		const text = `${FM}- [ ] a\n\n\tsee ![](photo%20(1).png) here\n`;
		expect(remove(text, 3, 5)?.next).toBe(`${FM}- [ ] a\n\n\tsee here\n`);
		const plan = planPictureReplace(text, contentStartOf(splitLines(text)), 3, linkAt(text, 5), '![[other.png]]');
		expect(plan?.next).toBe(`${FM}- [ ] a\n\n\tsee ![[other.png]] here\n`);
	});

	test('reads Markdown picture links with single-quote and parenthesis titles', () => {
		expect(pictureLinks([
			"![a](pic.png 'cap')",
			'![a](pic.png (cap))',
			"![a](<my pic.png> 'cap')",
			'![a](<my pic.png> (cap))',
			"![a](pic.png 'it\\'s ok')",
			'![a](pic.png (a \\(b\\) c))',
			"![a](pic.png '')",
			'![a](pic.png ())',
			"![a](pic.png 'a \\\\')",
			'![a](pic.png (a \\\\))',
			'![a](pic.png (cap) )',
			'![a](pic.png "he said \\"hi\\"")',
		])).toEqual([
			{ line: 0, from: 0, to: 19, linkpath: 'pic.png' },
			{ line: 1, from: 0, to: 19, linkpath: 'pic.png' },
			{ line: 2, from: 0, to: 24, linkpath: 'my pic.png' },
			{ line: 3, from: 0, to: 24, linkpath: 'my pic.png' },
			{ line: 4, from: 0, to: 24, linkpath: 'pic.png' },
			{ line: 5, from: 0, to: 25, linkpath: 'pic.png' },
			{ line: 6, from: 0, to: 16, linkpath: 'pic.png' },
			{ line: 7, from: 0, to: 16, linkpath: 'pic.png' },
			{ line: 8, from: 0, to: 20, linkpath: 'pic.png' },
			{ line: 9, from: 0, to: 20, linkpath: 'pic.png' },
			{ line: 10, from: 0, to: 20, linkpath: 'pic.png' },
			{ line: 11, from: 0, to: 30, linkpath: 'pic.png' },
		]);
	});

	test('reads Markdown picture links with nested or backslash-escaped brackets in alt text', () => {
		expect(pictureLinks([
			'![a [b]](pic.png)',
			'![a [b [c]]](pic.png)',
			'![[a] b](pic.png)',
			'![a \\] b](pic.png)',
			'![a \\[ b](pic.png)',
			'![a \\\\](pic.png)',
			'![a \\\\\\] b](pic.png)',
			'\\\\![a](pic.png)',
			'![a [b](https://example.com) c](pic.png)',
			'![a [b](url "a ] b")](pic.png)',
			"![a [b]](pic.png 'cap')",
			"[![a [b]](pic.png 'cap')](https://example.com)",
			'![[a [b]]](b.png)',
			'![a [[note]] b](pic.png)',
			'![[a [b.png]]](c.png)',
			'![[a.png|[b]]](c.png)',
			'![a \\![[b.png]] c](outer.png)',
		])).toEqual([
			{ line: 0, from: 0, to: 17, linkpath: 'pic.png' },
			{ line: 1, from: 0, to: 21, linkpath: 'pic.png' },
			{ line: 2, from: 0, to: 17, linkpath: 'pic.png' },
			{ line: 3, from: 0, to: 18, linkpath: 'pic.png' },
			{ line: 4, from: 0, to: 18, linkpath: 'pic.png' },
			{ line: 5, from: 0, to: 16, linkpath: 'pic.png' },
			{ line: 6, from: 0, to: 20, linkpath: 'pic.png' },
			{ line: 7, from: 2, to: 15, linkpath: 'pic.png' },
			{ line: 8, from: 0, to: 40, linkpath: 'pic.png' },
			{ line: 9, from: 0, to: 30, linkpath: 'pic.png' },
			{ line: 10, from: 0, to: 23, linkpath: 'pic.png' },
			{ line: 11, from: 1, to: 24, linkpath: 'pic.png' },
			{ line: 12, from: 0, to: 17, linkpath: 'b.png' },
			{ line: 13, from: 0, to: 24, linkpath: 'pic.png' },
			{ line: 14, from: 0, to: 21, linkpath: 'c.png' },
			{ line: 15, from: 0, to: 21, linkpath: 'c.png' },
			{ line: 16, from: 0, to: 29, linkpath: 'outer.png' },
		]);
	});

	test('rejects invalid titles, unbalanced brackets and escaped image openers', () => {
		expect(pictureLinks([
			'![a](pic.png (a (b) c))',
			'![a](pic.png (a ) b))',
			'![a](pic.png "unclosed)',
			"![a](pic.png 'unclosed)",
			'![a](pic.png (unclosed)',
			'![a](pic.png (a \\))',
			'![a](<pic.png>"t")',
			"![a](<pic.png>'t')",
			'![a](<pic.png>(t))',
			'![a](pic.png (t) extra)',
			'![a](pic.png "a" "b")',
			'![a \\\\] b](pic.png)',
			'\\![a](pic.png)',
			'!\\[a](pic.png)',
			'![a [b](pic.png)',
			'[link](https://example.com "![b](pic.png)")',
			'![[Garden]](b.png)',
			'![[clip.mp4]](b.png)',
			'![a ![[Garden]] c](outer.png)',
			'[link](![[Garden]]) ![[Other]](b.png)',
			'[link](https://example.com "![[b.png]]")',
			"[link](https://example.com '![[b.png]]')",
			'[link](https://example.com (![[b.png]]))',
			'[link](![[b.png]])',
			'![a](![[b.png]])',
			'\\![[b.png]]',
			'![[#heading.png]]',
			'![[|b.png]]',
		])).toEqual([]);
	});

	test('recovers after unclosed brackets or titles and avoids overlapping image spans', () => {
		expect(pictureLinks([
			'![a](pic.png "unclosed) ![b](ok.png)',
			"![a](pic.png 'unclosed) ![b](ok.png)",
			'![a](pic.png (a (b) c)) ![b](ok.png)',
			'![unclosed ![real](pic.png)',
			'![a [unclosed ![real](pic.png)',
			'![a [b](x.png) ![real](pic.png)',
			'![a ![b](inner.png)](outer.png)',
			'![first](first.png) ![a ![b](inner.png)](outer.png)',
			'![[a.png]](b.png)',
			'[outer [inner](https://example.com)](https://outer.com "![pic](pic.png)")',
			'[outer [inner]()](https://outer.com "![pic](pic.png)")',
			'![[Garden]](![pic](a.png))',
			'![[Garden]](note "![pic](a.png)")',
			'![[a.png]](![pic](b.png))',
			'![a ![[b.png]] c](outer.png)',
			'![a](pic.png "![[b.png]]")',
			'![a](pic.png "![[Garden]]") ![[Other]](b.png)',
			"![a](pic.png '![[b.png]]')",
			'![a](pic.png (![[b.png]]))',
			'![a](pic.png "![[b.png]]") ![[c.png]]',
			'![a [b](url "![[c.png]]")](outer.png)',
			'\\\\![[b.png]]',
			'![[a.png#heading|100]]',
			'[a ![[b.png]] c](https://example.com)',
			'![a](pic.png "unclosed ![[b.png]]',
			'![a \\\\![[b.png]] c](outer.png)',
		])).toEqual([
			{ line: 0, from: 24, to: 36, linkpath: 'ok.png' },
			{ line: 1, from: 24, to: 36, linkpath: 'ok.png' },
			{ line: 2, from: 24, to: 36, linkpath: 'ok.png' },
			{ line: 3, from: 11, to: 27, linkpath: 'pic.png' },
			{ line: 4, from: 14, to: 30, linkpath: 'pic.png' },
			{ line: 5, from: 15, to: 31, linkpath: 'pic.png' },
			{ line: 6, from: 0, to: 31, linkpath: 'outer.png' },
			{ line: 7, from: 0, to: 19, linkpath: 'first.png' },
			{ line: 7, from: 20, to: 51, linkpath: 'outer.png' },
			{ line: 8, from: 0, to: 10, linkpath: 'a.png' },
			{ line: 9, from: 56, to: 71, linkpath: 'pic.png' },
			{ line: 10, from: 37, to: 52, linkpath: 'pic.png' },
			{ line: 11, from: 12, to: 25, linkpath: 'a.png' },
			{ line: 12, from: 18, to: 31, linkpath: 'a.png' },
			{ line: 13, from: 0, to: 10, linkpath: 'a.png' },
			{ line: 13, from: 11, to: 24, linkpath: 'b.png' },
			{ line: 14, from: 4, to: 14, linkpath: 'b.png' },
			{ line: 15, from: 0, to: 26, linkpath: 'pic.png' },
			{ line: 16, from: 0, to: 27, linkpath: 'pic.png' },
			{ line: 17, from: 0, to: 26, linkpath: 'pic.png' },
			{ line: 18, from: 0, to: 26, linkpath: 'pic.png' },
			{ line: 19, from: 0, to: 26, linkpath: 'pic.png' },
			{ line: 19, from: 27, to: 37, linkpath: 'c.png' },
			{ line: 20, from: 0, to: 37, linkpath: 'outer.png' },
			{ line: 21, from: 2, to: 12, linkpath: 'b.png' },
			{ line: 22, from: 0, to: 22, linkpath: 'a.png' },
			{ line: 23, from: 3, to: 13, linkpath: 'b.png' },
			{ line: 24, from: 23, to: 33, linkpath: 'b.png' },
			{ line: 25, from: 6, to: 16, linkpath: 'b.png' },
		]);
	});

	test('removes and replaces Markdown picture links with bracketed alt or non-double-quote titles', () => {
		const quoted = `${FM}- [ ] a\n\n\tsee ![a [b]](pic.png 'cap') here\n`;
		expect(remove(quoted, 3, 5)?.next).toBe(`${FM}- [ ] a\n\n\tsee here\n`);
		const paren = `${FM}- [ ] a\n\n\tsee ![a \\] b](pic.png (cap)) here\n`;
		const plan = planPictureReplace(paren, contentStartOf(splitLines(paren)), 3, linkAt(paren, 5), '![[other.png]]');
		expect(plan?.next).toBe(`${FM}- [ ] a\n\n\tsee ![[other.png]] here\n`);
	});
});

describe('planPictureRemove', () => {
	test('a picture with text beside it leaves the text, with one space between', () => {
		const text = `${FM}- [ ] a\n\n\tsee ![[x.png]] here\n`;
		expect(remove(text, 3, 5)).toEqual({ next: `${FM}- [ ] a\n\n\tsee here\n`, edit: { start: 5, delta: 0, kind: 'change' } });
	});

	test('a picture in a block of its own between two blocks leaves one empty line between them', () => {
		const text = `${FM}- [ ] a\n\n\tone\n\n\t![[x.png]]\n\n\ttwo\n- [ ] b\n`;
		expect(remove(text, 3, 7)).toEqual({ next: `${FM}- [ ] a\n\n\tone\n\n\ttwo\n- [ ] b\n`, edit: { start: 7, delta: -2, kind: 'delete' } });
	});

	test("a picture in the notes' last block takes the empty line above it", () => {
		const text = `${FM}- [ ] a\n\n\tone\n\n\t![[x.png]]\n- [ ] b\n`;
		expect(remove(text, 3, 7)?.next).toBe(`${FM}- [ ] a\n\n\tone\n- [ ] b\n`);
	});

	test('a picture that was all the notes leaves the item with none', () => {
		const text = `${FM}- [ ] a\n\n\t![[x.png]]\n- [ ] b\n`;
		expect(remove(text, 3, 5)).toEqual({ next: `${FM}- [ ] a\n- [ ] b\n`, edit: { start: 4, delta: -2, kind: 'delete' } });
	});

	test("in a file without a final newline, the notes' last picture leaves none", () => {
		const text = `${FM}- [ ] a\n\n\tone\n\n\t![[x.png]]`;
		expect(remove(text, 3, 7)?.next).toBe(`${FM}- [ ] a\n\n\tone`);
	});

	test("the list note's last block keeps the empty line before the first item", () => {
		const text = `${FM}text\n\n![[x.png]]\n- [ ] item\n`;
		expect(remove(text, 'listNote', 5)?.next).toBe(`${FM}text\n\n- [ ] item\n`);
	});

	test('a picture that was all the list note leaves no empty line above the first item', () => {
		const text = `${FM}![[x.png]]\n\n- [ ] item\n`;
		expect(remove(text, 'listNote', 3)?.next).toBe(`${FM}- [ ] item\n`);
	});

	test('the second of two pictures on a line is the one removed', () => {
		const text = `${FM}- [ ] a\n\n\t![[x.png]] ![[y.png]]\n`;
		expect(remove(text, 3, 5, 1)?.next).toBe(`${FM}- [ ] a\n\n\t![[x.png]]\n`);
	});

	test('a picture that starts a line takes the space after it and leaves the indent', () => {
		const text = `${FM}- [ ] a\n\n\tone\n\t![[x.png]] here\n`;
		expect(remove(text, 3, 6)?.next).toBe(`${FM}- [ ] a\n\n\tone\n\there\n`);
	});

	test('a picture that starts the first line of a block leaves the indent', () => {
		const text = `${FM}- [ ] a\n\n\t![[x.png]] here\n`;
		expect(remove(text, 3, 5)?.next).toBe(`${FM}- [ ] a\n\n\there\n`);
	});

	test('a picture that starts a line of the list note leaves no space before the text', () => {
		const text = `${FM}![[x.png]] here\n\n- [ ] item\n`;
		expect(remove(text, 'listNote', 3)?.next).toBe(`${FM}here\n\n- [ ] item\n`);
	});

	test('with no empty line under the title, the empty line below the picture stays', () => {
		const text = `${FM}- [ ] a\n\t![[x.png]]\n\n\tmore\n`;
		expect(remove(text, 3, 4)?.next).toBe(`${FM}- [ ] a\n\n\tmore\n`);
	});

	test('nothing is removed when the line reads differently now', () => {
		const text = `${FM}- [ ] a\n\n\t![[x.png]]\n`;
		const at = { ...linkAt(text, 5), lineText: '\t![[y.png]]' };
		expect(planPictureRemove(text, 3, 3, at)).toBeNull();
	});

	test("nothing is removed from a line outside the item's notes", () => {
		const text = `${FM}- [ ] a\n\n\t![[x.png]]\n- [ ] b ![[x.png]]\n`;
		expect(remove(text, 3, 6)).toBeNull();
	});
});

describe('planPictureReplace', () => {
	test('replaces a picture link in item notes, keeping surrounding text and endings', () => {
		const text = `${FM}- [ ] a\r\n\r\n\tsee ![[x.png|300]] here\r\n`;
		const plan = planPictureReplace(text, contentStartOf(splitLines(text)), 3, linkAt(text, 5), '![[x.png]]');
		expect(plan).toEqual({ next: `${FM}- [ ] a\r\n\r\n\tsee ![[x.png]] here\r\n`, edit: { start: 5, delta: 0, kind: 'change' } });
	});

	test('replaces a picture link in the list note', () => {
		const text = `${FM}![[x.png|200]]\n\n- [ ] item\n`;
		const plan = planPictureReplace(text, contentStartOf(splitLines(text)), 'listNote', linkAt(text, 3), '![[y.png]]');
		expect(plan).toEqual({ next: `${FM}![[y.png]]\n\n- [ ] item\n`, edit: { start: 3, delta: 0, kind: 'change' } });
	});

	test('returns null when the line changed since the link was found', () => {
		const text = `${FM}- [ ] a\n\n\t![[x.png|200]]\n`;
		const at = { ...linkAt(text, 5), lineText: '\t![[other.png|200]]' };
		expect(planPictureReplace(text, 3, 3, at, '![[x.png]]')).toBeNull();
	});
});

import { describe, expect, test } from 'vitest';
import { isWebAddress, linkTarget, pictureLook, setPictureSize } from '../../src/core/drawn-links';

describe('linkTarget', () => {
	test('reads an address with a scheme as a web link', () => {
		expect(linkTarget('https://example.com/a')).toEqual({ kind: 'web', href: 'https://example.com/a' });
		expect(linkTarget('mailto:a@b.c')).toEqual({ kind: 'web', href: 'mailto:a@b.c' });
	});

	test('reads a script or data address as unsafe, in any case', () => {
		expect(linkTarget('javascript:alert(1)')).toEqual({ kind: 'unsafe' });
		expect(linkTarget('JavaScript:x')).toEqual({ kind: 'unsafe' });
		expect(linkTarget('vbscript:x')).toEqual({ kind: 'unsafe' });
		expect(linkTarget('data:text/html,hi')).toEqual({ kind: 'unsafe' });
	});

	test('reads any other address as a vault path, decoded', () => {
		expect(linkTarget('Some%20note.md')).toEqual({ kind: 'vault', linktext: 'Some note.md' });
	});

	test('keeps a stray percent sign as written', () => {
		expect(linkTarget('100%.md')).toEqual({ kind: 'vault', linktext: '100%.md' });
	});

	test('unwraps an address in angle brackets', () => {
		expect(linkTarget('<a b.md>')).toEqual({ kind: 'vault', linktext: 'a b.md' });
		expect(linkTarget('<javascript:x>')).toEqual({ kind: 'unsafe' });
	});
});

describe('pictureLook', () => {
	test('gives a wiki embed its path as alt text', () => {
		expect(pictureLook('![[Attachments/p.png]]')).toEqual({ alt: 'Attachments/p.png', size: null });
	});

	test('reads a size after the bar, keeping the path as alt text', () => {
		expect(pictureLook('![[p.png|100]]')).toEqual({ alt: 'p.png', size: '100' });
		expect(pictureLook('![[p.png|50x40]]')).toEqual({ alt: 'p.png', size: '50x40' });
	});

	test('reads a caption after the bar as alt text, with a size after it', () => {
		expect(pictureLook('![[p.png|a caption]]')).toEqual({ alt: 'a caption', size: null });
		expect(pictureLook('![[p.png|cap|100]]')).toEqual({ alt: 'cap', size: '100' });
	});

	test('reads a Markdown picture\'s alt text and size', () => {
		expect(pictureLook('![my alt](p.png)')).toEqual({ alt: 'my alt', size: null });
		expect(pictureLook('![my alt|100](p.png)')).toEqual({ alt: 'my alt', size: '100' });
	});

	test('gives a Markdown picture without alt text none', () => {
		expect(pictureLook('![](p.png)')).toEqual({ alt: null, size: null });
		expect(pictureLook('![|60x30](p.png)')).toEqual({ alt: null, size: '60x30' });
	});

	test('reads alt text and size when alt contains brackets or escapes, or title uses quotes or parentheses', () => {
		expect(pictureLook('![a [b]](p.png)')).toEqual({ alt: 'a [b]', size: null });
		expect(pictureLook('![a [b]|100](p.png)')).toEqual({ alt: 'a [b]', size: '100' });
		expect(pictureLook('![a \\] b|100](p.png)')).toEqual({ alt: 'a \\] b', size: '100' });
		expect(pictureLook("![a|100](p.png 'cap')")).toEqual({ alt: 'a', size: '100' });
		expect(pictureLook('![a|100](p.png (cap))')).toEqual({ alt: 'a', size: '100' });
		expect(pictureLook('![a\\|100](p.png)')).toEqual({ alt: 'a', size: '100' });
		expect(pictureLook('![\\|100](p.png)')).toEqual({ alt: null, size: '100' });
		expect(pictureLook('![a\\\\|100](p.png)')).toEqual({ alt: 'a\\\\', size: '100' });
		expect(pictureLook('![[Garden]](b.png)')).toEqual({ alt: null, size: null });
		expect(pictureLook('![[a [b].png|100]]')).toEqual({ alt: null, size: null });
		expect(pictureLook('![[p.png|a [b]|100]]')).toEqual({ alt: null, size: null });
		expect(pictureLook('prefix ![a|100](p.png)')).toEqual({ alt: null, size: null });
	});
});

describe('setPictureSize', () => {
	test('sets and updates width on wiki embeds, preserving any caption', () => {
		expect(setPictureSize('![[p.png]]', 300)).toBe('![[p.png|300]]');
		expect(setPictureSize('![[p.png|150]]', 300)).toBe('![[p.png|300]]');
		expect(setPictureSize('![[p.png|150x100]]', 300)).toBe('![[p.png|300]]');
		expect(setPictureSize('![[p.png|my caption]]', 300)).toBe('![[p.png|my caption|300]]');
		expect(setPictureSize('![[p.png|my caption|150]]', 300)).toBe('![[p.png|my caption|300]]');
	});

	test('resets size on wiki embeds, preserving any caption', () => {
		expect(setPictureSize('![[p.png|300]]', null)).toBe('![[p.png]]');
		expect(setPictureSize('![[p.png|300x200]]', null)).toBe('![[p.png]]');
		expect(setPictureSize('![[p.png|my caption|300]]', null)).toBe('![[p.png|my caption]]');
		expect(setPictureSize('![[p.png|my caption]]', null)).toBe('![[p.png|my caption]]');
		expect(setPictureSize('![[p.png]]', null)).toBe('![[p.png]]');
	});

	test('sets, updates, and resets width on Markdown pictures, preserving alt text and URL', () => {
		expect(setPictureSize('![](p.png)', 240)).toBe('![240](p.png)');
		expect(setPictureSize('![my alt](p.png)', 240)).toBe('![my alt|240](p.png)');
		expect(setPictureSize('![my alt|120](p.png)', 240)).toBe('![my alt|240](p.png)');
		expect(setPictureSize('![|60x30](p.png)', 240)).toBe('![240](p.png)');
		expect(setPictureSize('![240](p.png)', null)).toBe('![](p.png)');
		expect(setPictureSize('![|60x30](p.png)', null)).toBe('![](p.png)');
		expect(setPictureSize('![my alt|240](<a b.png> "t")', null)).toBe('![my alt](<a b.png> "t")');
		expect(setPictureSize('![a [b]](p.png)', 240)).toBe('![a [b]|240](p.png)');
		expect(setPictureSize('![a [b]|240](p.png)', null)).toBe('![a [b]](p.png)');
		expect(setPictureSize('![a \\] b](p.png)', 240)).toBe('![a \\] b|240](p.png)');
		expect(setPictureSize('![a \\] b|240](p.png)', null)).toBe('![a \\] b](p.png)');
		expect(setPictureSize("![a](p.png 'cap')", 240)).toBe("![a|240](p.png 'cap')");
		expect(setPictureSize('![a|240](p.png (cap))', null)).toBe('![a](p.png (cap))');
		expect(setPictureSize('![a\\|100](p.png)', 240)).toBe('![a\\|240](p.png)');
		expect(setPictureSize('![a\\|100](p.png)', null)).toBe('![a](p.png)');
		expect(setPictureSize('![\\|100](p.png)', 240)).toBe('![240](p.png)');
		expect(setPictureSize('![\\|100](p.png)', null)).toBe('![](p.png)');
		expect(setPictureSize('![a\\\\|100](p.png)', 240)).toBe('![a\\\\|240](p.png)');
		expect(setPictureSize('![a\\\\|100](p.png)', null)).toBe('![a\\\\](p.png)');
		expect(setPictureSize('![[SomeNote]|180](pic.png)', null)).toBe('![\\[SomeNote\\]](pic.png)');
		expect(setPictureSize('![[a.png]|180](b.png)', null)).toBe('![\\[a.png\\]](b.png)');
		expect(setPictureSize('![[SomeNote]\\|180](pic.png)', null)).toBe('![\\[SomeNote\\]](pic.png)');
		expect(setPictureSize('![[a [b]]|180](p.png)', null)).toBe('![[a [b]]](p.png)');
	});

	test('leaves non-picture strings and non-finite widths unchanged', () => {
		expect(setPictureSize('![foo]', 300)).toBe('![foo]');
		expect(setPictureSize('plain text', 300)).toBe('plain text');
		expect(setPictureSize('prefix ![a](p.png)', 240)).toBe('prefix ![a](p.png)');
		expect(setPictureSize('![a](p.png) ![b](q.png)', 240)).toBe('![a](p.png) ![b](q.png)');
		expect(setPictureSize('![[a.png]](b.png)', 240)).toBe('![[a.png]](b.png)');
		expect(setPictureSize('![[a [b].png]]', 240)).toBe('![[a [b].png]]');
		expect(setPictureSize('![[p.png|a [b]]]', 240)).toBe('![[p.png|a [b]]]');
		expect(setPictureSize('![[p.png]]', Number.NaN)).toBe('![[p.png]]');
		expect(setPictureSize('![[p.png]]', Number.POSITIVE_INFINITY)).toBe('![[p.png]]');
	});
});

describe('isWebAddress', () => {
	test('accepts http and https addresses, in any case', () => {
		expect(isWebAddress('https://example.com')).toBe(true);
		expect(isWebAddress('HTTP://example.com')).toBe(true);
	});

	test('refuses every other scheme', () => {
		expect(isWebAddress('file:///tmp/x')).toBe(false);
		expect(isWebAddress('obsidian://open?vault=x')).toBe(false);
		expect(isWebAddress('mailto:a@b.c')).toBe(false);
		expect(isWebAddress('javascript:alert(1)')).toBe(false);
	});
});

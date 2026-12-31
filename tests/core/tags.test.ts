import { describe, expect, test } from 'vitest';
import { carriesTags, isAnyLit, isTagBody, litForStrip, meetsLitTags, NO_LIT_TAGS, sameTag, stripTags, tagBodyAt, tagOfTyped, toggleTag } from '../../src/core/tags';

describe('tagBodyAt', () => {
	test('reads letters, numbers, _ - / and marks', () => {
		expect(tagBodyAt('frozen rest')).toBe('frozen');
		expect(tagBodyAt('shop/frozen')).toBe('shop/frozen');
		expect(tagBodyAt('a_b-c')).toBe('a_b-c');
		const decomposed = 'café'.normalize('NFD');
		expect(tagBodyAt(decomposed)).toBe(decomposed);
	});

	test('reads emoji and stops at U+200D zero-width joiner as Obsidian does (#665)', () => {
		for (const emoji of ['🧊', '❄\uFE0F', '🇸🇪', 'frozen🧊']) {
			expect(tagBodyAt(emoji)).toBe(emoji);
		}
		expect(tagBodyAt('\u{1F3F3}\uFE0F\u200D\u{1F308}')).toBe('\u{1F3F3}\uFE0F');
		expect(tagBodyAt('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}')).toBe('\u{1F468}');
	});

	test('reads non-ASCII punctuation and non-ASCII digits Obsidian accepts (#665)', () => {
		expect(tagBodyAt('col·lecció rest')).toBe('col·lecció');
		expect(tagBodyAt('スター・ウォーズ')).toBe('スター・ウォーズ');
		expect(tagBodyAt('١٢٣')).toBe('١٢٣');
	});

	test('needs a character that isn\'t an ASCII digit', () => {
		expect(tagBodyAt('1984')).toBeNull();
		expect(tagBodyAt('1984x')).toBe('1984x');
		expect(tagBodyAt('')).toBeNull();
		expect(tagBodyAt(' frozen')).toBeNull();
		expect(tagBodyAt('.x')).toBeNull();
		expect(tagBodyAt('\u200D\uFE0F')).toBeNull();
	});

	test('reads symbols outside ASCII, and stops at ASCII ones', () => {
		expect(tagBodyAt('a€b')).toBe('a€b');
		expect(tagBodyAt('20°')).toBe('20°');
		expect(tagBodyAt('a+b')).toBe('a');
		expect(tagBodyAt('a$')).toBe('a');
	});

	test('stops at punctuation', () => {
		expect(tagBodyAt('frozen.')).toBe('frozen');
		expect(tagBodyAt('frozen,pantry')).toBe('frozen');
		expect(tagBodyAt('frozen#x')).toBe('frozen');
		expect(tagBodyAt('frozen;')).toBe('frozen');
		for (const ch of '\'!"#$%&()*+,.:;<=>?@^`{|}~[]\\') {
			expect(tagBodyAt(`a${ch}b`)).toBe('a');
		}
		for (const ch of ['\u2000', '\u2014', '\u206F', '\u2E00', '\u2E2E', '\u2E7F']) {
			expect(tagBodyAt(`a${ch}b`)).toBe('a');
		}
	});
});

describe('isTagBody', () => {
	test('is true only when the whole text is a tag body', () => {
		expect(isTagBody('shop/frozen')).toBe(true);
		expect(isTagBody('frozen pantry')).toBe(false);
	});
});

describe('sameTag', () => {
	test('ignores case only', () => {
		expect(sameTag('Frozen', 'frozen')).toBe(true);
		expect(sameTag('shop', 'shop/frozen')).toBe(false);
	});
});

describe('tagOfTyped', () => {
	test('trims and drops one leading #', () => {
		expect(tagOfTyped('#frozen')).toBe('frozen');
		expect(tagOfTyped(' frozen ')).toBe('frozen');
	});

	test('refuses text that isn\'t a tag body', () => {
		for (const typed of ['#', '# frozen', '1984', 'frozen pantry', '##frozen']) {
			expect(tagOfTyped(typed)).toBeNull();
		}
	});
});

describe('carriesTags', () => {
	test('is true when every lit tag is carried, or is a parent of a carried tag', () => {
		expect(carriesTags(['shop/frozen'], ['Shop'])).toBe(true);
		expect(carriesTags(['a', 'b'], ['B', 'a'])).toBe(true);
		expect(carriesTags(['a'], [])).toBe(true);
	});

	test('is false when a lit tag is missing, or only starts the same letters as a carried tag', () => {
		expect(carriesTags(['shopping'], ['shop'])).toBe(false);
		expect(carriesTags(['a'], ['a', 'b'])).toBe(false);
	});
});

describe('meetsLitTags', () => {
	test('with nothing lit, meets every item', () => {
		expect(meetsLitTags(['frozen'], NO_LIT_TAGS)).toBe(true);
		expect(meetsLitTags([], NO_LIT_TAGS)).toBe(true);
	});

	test('with only No tag lit, meets only an item with no tag', () => {
		const noTag = { tags: [], untagged: true, any: false };
		expect(meetsLitTags([], noTag)).toBe(true);
		expect(meetsLitTags(['frozen'], noTag)).toBe(false);
	});

	test('with tags and No tag lit, meets the items carrying every lit tag and the items with no tag', () => {
		const frozenAndNoTag = { tags: ['frozen'], untagged: true, any: false };
		expect(meetsLitTags(['Frozen'], frozenAndNoTag)).toBe(true);
		expect(meetsLitTags([], frozenAndNoTag)).toBe(true);
		expect(meetsLitTags(['pantry'], frozenAndNoTag)).toBe(false);
		const twoAndNoTag = { tags: ['frozen', 'bulk'], untagged: true, any: false };
		expect(meetsLitTags(['frozen', 'bulk'], twoAndNoTag)).toBe(true);
		expect(meetsLitTags(['frozen'], twoAndNoTag)).toBe(false);
	});
});

describe('meetsLitTags with any', () => {
	test('meets an item carrying at least one lit tag', () => {
		const either = { tags: ['frozen', 'bulk'], untagged: false, any: true };
		expect(meetsLitTags(['bulk'], either)).toBe(true);
		expect(meetsLitTags(['pantry'], either)).toBe(false);
		expect(meetsLitTags([], either)).toBe(false);
	});

	test('with No tag lit, also meets an item with no tag', () => {
		const lit = { tags: ['frozen', 'bulk'], untagged: true, any: true };
		expect(meetsLitTags([], lit)).toBe(true);
		expect(meetsLitTags(['frozen'], lit)).toBe(true);
		expect(meetsLitTags(['pantry'], lit)).toBe(false);
	});

	test('finds a nested tag under a lit parent', () => {
		expect(meetsLitTags(['shop/frozen'], { tags: ['shop', 'bulk'], untagged: false, any: true })).toBe(true);
	});

	test('meets every item once no tag is lit', () => {
		expect(meetsLitTags(['pantry'], { tags: [], untagged: false, any: true })).toBe(true);
	});
});

describe('isAnyLit', () => {
	test('is true while a tag or No tag is lit', () => {
		expect(isAnyLit(NO_LIT_TAGS)).toBe(false);
		expect(isAnyLit({ tags: ['frozen'], untagged: false, any: false })).toBe(true);
		expect(isAnyLit({ tags: [], untagged: true, any: false })).toBe(true);
	});
});

describe('litForStrip', () => {
	test('keeps what is lit while the strip has a tag, and puts No tag out once it has none', () => {
		const noTag = { tags: [], untagged: true, any: false };
		expect(litForStrip(noTag, ['frozen'])).toBe(noTag);
		expect(litForStrip(noTag, [])).toEqual(NO_LIT_TAGS);
	});
});

describe('stripTags', () => {
	test('lists each tag once in the casing met first, carried before lit, sorted without regard to case', () => {
		expect(stripTags([['b', 'A'], ['a', 'c']], ['Z'])).toEqual(['A', 'b', 'c', 'Z']);
	});

	test('keeps a lit tag no item carries', () => {
		expect(stripTags([], ['x'])).toEqual(['x']);
	});
});

describe('toggleTag', () => {
	test('takes out a lit tag whatever its casing, and adds an unlit one at the end', () => {
		expect(toggleTag(['Frozen'], 'frozen')).toEqual([]);
		expect(toggleTag(['a'], 'b')).toEqual(['a', 'b']);
	});
});

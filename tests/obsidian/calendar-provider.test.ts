import { describe, expect, test } from 'vitest';
import { MAX_RETRY_DELAY_MS, parseRetryAfter } from '../../src/obsidian/calendar-provider';

describe('parseRetryAfter', () => {
	const nowMs = Date.parse('2026-12-05T12:00:00Z');

	test('parses numeric seconds and caps values above one hour', () => {
		expect(parseRetryAfter('0', nowMs)).toBe(0);
		expect(parseRetryAfter('120', nowMs)).toBe(120_000);
		expect(parseRetryAfter('  1.5  ', nowMs)).toBe(1_500);
		expect(parseRetryAfter('3600', nowMs)).toBe(3_600_000);
		expect(parseRetryAfter('3601', nowMs)).toBe(3_600_000);
		expect(parseRetryAfter('3000000', nowMs)).toBe(3_600_000);
		expect(parseRetryAfter('9'.repeat(400), nowMs)).toBe(3_600_000);
		expect(MAX_RETRY_DELAY_MS).toBe(3_600_000);
	});

	test('parses HTTP-date values, clamping past dates to 0 and far-future dates to one hour', () => {
		expect(parseRetryAfter('Sat, 05 Dec 2026 12:02:00 GMT', nowMs)).toBe(120_000);
		expect(parseRetryAfter('Sat, 05 Dec 2026 11:59:00 GMT', nowMs)).toBe(0);
		expect(parseRetryAfter('Wed, 01 Jan 3000 00:00:00 GMT', nowMs)).toBe(3_600_000);
	});

	test('returns undefined for missing, blank, signed, or unparseable values', () => {
		expect(parseRetryAfter(null, nowMs)).toBeUndefined();
		expect(parseRetryAfter('', nowMs)).toBeUndefined();
		expect(parseRetryAfter('   ', nowMs)).toBeUndefined();
		expect(parseRetryAfter('-5', nowMs)).toBeUndefined();
		expect(parseRetryAfter('-2050', nowMs)).toBeUndefined();
		expect(parseRetryAfter('+5000', nowMs)).toBeUndefined();
		expect(parseRetryAfter('Infinity', nowMs)).toBeUndefined();
		expect(parseRetryAfter('NaN', nowMs)).toBeUndefined();
		expect(parseRetryAfter('not-a-date', nowMs)).toBeUndefined();
		expect(parseRetryAfter('Sat, 05 Dec 2026 12:02:00 GMT', Number.NaN)).toBeUndefined();
	});
});

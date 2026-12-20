import { describe, expect, test } from 'vitest';
import {
	addDays,
	nextDay,
	readEnd,
	readRule,
	stepDay,
	upcomingDays,
	writeEnd,
	writeRule,
	type RepeatRule,
} from '../../src/core/repeat';

function rule(every: number, unit: RepeatRule['unit'], flags: Partial<RepeatRule> = {}): RepeatRule {
	return { every, unit, onLast: false, whenDone: false, ...flags };
}

describe('readRule', () => {
	test.each([
		['every day', rule(1, 'day')],
		['Every 3 Days', rule(3, 'day')],
		['every 1 day', rule(1, 'day')],
		['every 2 weeks', rule(2, 'week')],
		['every year', rule(1, 'year')],
		['every month on the last when done', rule(1, 'month', { onLast: true, whenDone: true })],
	])('reads %s', (text, expected) => {
		expect(readRule(text)).toEqual(expected);
	});

	test('reads a rule with spaces around it', () => {
		expect(readRule('  every day  ')).toEqual(rule(1, 'day'));
	});

	test('reads the largest N it can step', () => {
		expect(readRule('every 9999 days')).toEqual(rule(9999, 'day'));
	});

	test.each(['every 10000 days', 'every 99999999999 days'])('refuses %s, which would overflow the date range', (text) => {
		expect(readRule(text)).toBeNull();
	});

	test.each(['every weekday', 'every week on Tuesday', 'every 0 days', 'every day on the last', 'every month on the 31st'])(
		'refuses %s',
		(text) => {
			expect(readRule(text)).toBeNull();
		},
	);
});

describe('writeRule', () => {
	test.each([
		[rule(1, 'day'), 'every day'],
		[rule(3, 'day'), 'every 3 days'],
		[rule(2, 'month', { onLast: true }), 'every 2 months on the last'],
		[rule(1, 'week', { whenDone: true }), 'every week when done'],
	])('writes %j', (value, text) => {
		expect(writeRule(value)).toBe(text);
	});
});

describe('readEnd and writeEnd', () => {
	test('reads a date', () => {
		expect(readEnd('2026-12-31')).toEqual({ kind: 'date', day: '2026-12-31' });
	});

	test.each(['5x', '5X', '05x'])('reads %s as five times', (text) => {
		expect(readEnd(text)).toEqual({ kind: 'times', left: 5 });
	});

	test.each(['0x', '-1x', 'soon', '2026-02-30'])('refuses %s', (text) => {
		expect(readEnd(text)).toBeNull();
	});

	test('writes both kinds', () => {
		expect(writeEnd({ kind: 'date', day: '2026-12-31' })).toBe('🔚 2026-12-31');
		expect(writeEnd({ kind: 'times', left: 5 })).toBe('🔚 5x');
	});
});

describe('addDays', () => {
	test('crosses a month and a clock change', () => {
		expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
		expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
		expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
		// America/New_York (CI) and Europe/Stockholm: fall-back catches local +24h; spring-forward catches local setDate.
		expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
		expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
		expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
		expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
	});

	test('steps back across a clock change', () => {
		// America/New_York (CI) and Europe/Stockholm: spring-forward catches local -24h; fall-back catches local setDate.
		expect(addDays('2026-03-09', -1)).toBe('2026-03-08');
		expect(addDays('2026-03-30', -1)).toBe('2026-03-29');
		expect(addDays('2026-11-02', -1)).toBe('2026-11-01');
		expect(addDays('2026-10-26', -1)).toBe('2026-10-25');
	});
});

describe('stepDay', () => {
	test.each([
		['2026-01-31', rule(1, 'month'), '2026-02-28'],
		['2026-02-28', rule(1, 'month'), '2026-03-28'],
		['2024-02-29', rule(1, 'year'), '2025-02-28'],
		['2026-11-14', rule(2, 'month', { onLast: true }), '2026-11-30'],
		['2026-11-30', rule(2, 'month', { onLast: true }), '2027-01-31'],
		['2026-01-31', rule(1, 'month', { onLast: true }), '2026-02-28'],
		['2026-11-13', rule(3, 'day'), '2026-11-16'],
		['2026-11-13', rule(2, 'week'), '2026-11-27'],
		['2026-03-28', rule(1, 'day'), '2026-03-29'],
	])('from %s by %j gives %s', (day, repeat, expected) => {
		expect(stepDay(day, repeat)).toBe(expected);
	});
});

describe('years 0 to 99', () => {
	test.each([
		['0099-01-31', rule(1, 'month'), '0099-02-28'],
		['0001-01-31', rule(1, 'month'), '0001-02-28'],
		['0000-01-31', rule(1, 'month'), '0000-02-29'],
		['0004-01-31', rule(1, 'month', { onLast: true }), '0004-02-29'],
		['0099-06-15', rule(1, 'year'), '0100-06-15'],
		['0099-06-15', rule(1, 'month', { onLast: true }), '0099-06-30'],
		['0099-06-30', rule(1, 'month', { onLast: true }), '0099-07-31'],
		['0099-12-31', rule(1, 'day'), '0100-01-01'],
	])('stepDay from %s by %j gives %s', (day, repeat, expected) => {
		expect(stepDay(day, repeat)).toBe(expected);
	});
});

describe('the end of the date range', () => {
	test.each([
		['9999-12-31', rule(1, 'day')],
		['2026-01-01', rule(9999, 'year')],
		['9999-12-25', rule(1, 'week')],
		['9999-06-15', rule(1, 'year')],
		['9999-12-31', rule(1, 'month', { onLast: true })],
	])('stepDay from %s by %j gives null', (day, repeat) => {
		expect(stepDay(day, repeat)).toBeNull();
	});

	test('stepDay keeps the last day itself', () => {
		expect(stepDay('9999-12-30', rule(1, 'day'))).toBe('9999-12-31');
	});

	test('nextDay gives null when the step leaves the range', () => {
		expect(nextDay('9999-12-31', rule(1, 'day'), '2026-11-13')).toBeNull();
		expect(nextDay('9999-12-01', rule(1, 'month', { whenDone: true }), '9999-12-31')).toBeNull();
	});

	test('addDays gives null before 0000-01-01 and keeps the first day', () => {
		expect(addDays('0000-01-01', -1)).toBeNull();
		expect(addDays('0000-01-02', -1)).toBe('0000-01-01');
	});

	test('upcomingDays gives only the dates before the end', () => {
		expect(upcomingDays('9999-12-30', rule(1, 'day'), null, '9999-12-29', 3)).toEqual(['9999-12-31']);
	});
});

describe('nextDay', () => {
	const today = '2026-11-13';

	test.each([
		['a missed weekly item lands after today', '2026-11-01', rule(1, 'week'), today, '2026-11-15'],
		['an item ticked early steps once', '2026-11-20', rule(1, 'week'), today, '2026-11-27'],
		['an item ticked on its day steps once', '2026-11-13', rule(1, 'week'), today, '2026-11-20'],
		['a 31st monthly item missed by months drifts', '2026-01-31', rule(1, 'month'), '2026-04-15', '2026-04-28'],
		['when done steps from today', '2026-10-01', rule(1, 'month', { whenDone: true }), today, '2026-12-13'],
		['when done on the last', '2026-10-01', rule(1, 'month', { onLast: true, whenDone: true }), today, '2026-11-30'],
	])('%s', (_name, anchor, repeat, now, expected) => {
		expect(nextDay(anchor, repeat, now)).toBe(expected);
	});
});

describe('upcomingDays', () => {
	const today = '2026-11-13';
	const weekly = rule(1, 'week');

	test('lists the next dates with no end', () => {
		expect(upcomingDays('2026-11-13', weekly, null, today, 3)).toEqual(['2026-11-20', '2026-11-27', '2026-12-04']);
	});

	test('a count of 2x leaves one more date', () => {
		expect(upcomingDays('2026-11-13', weekly, { kind: 'times', left: 2 }, today, 3)).toEqual(['2026-11-20']);
	});

	test('a count of 1x leaves none, since that tick ends the repeat', () => {
		expect(upcomingDays('2026-11-13', weekly, { kind: 'times', left: 1 }, today, 3)).toEqual([]);
	});

	test('stops past an end date and keeps the end day itself', () => {
		expect(upcomingDays('2026-11-13', weekly, { kind: 'date', day: '2026-11-30' }, today, 3)).toEqual([
			'2026-11-20',
			'2026-11-27',
		]);
		expect(upcomingDays('2026-11-13', weekly, { kind: 'date', day: '2026-11-27' }, today, 3)).toEqual([
			'2026-11-20',
			'2026-11-27',
		]);
	});

	test('without an anchor, steps from today', () => {
		expect(upcomingDays(null, rule(1, 'day'), null, today, 3)).toEqual(['2026-11-14', '2026-11-15', '2026-11-16']);
	});

	test('a when done rule steps on from each projected date, not from today again', () => {
		const monthly = rule(1, 'month', { whenDone: true });
		expect(upcomingDays('2026-10-01', monthly, null, today, 3)).toEqual(['2026-12-13', '2027-01-13', '2027-02-13']);
	});
});

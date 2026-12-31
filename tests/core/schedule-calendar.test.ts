import { expect, test } from 'vitest';
import type { DayColors } from '../../src/core/day-color';
import { NO_LIT_TAGS } from '../../src/core/tags';
import { dayCellCountLabel } from '../../src/core/month-grid';
import { filterScheduleItems, type ScheduledItem, type ScheduleFilter } from '../../src/core/schedule';
import {
	calendarDayMarkers,
	dayFindsNothing,
	itemsForDay,
	selectedDayLabel,
} from '../../src/core/schedule-calendar';

const NO_FILTER: ScheduleFilter = { find: null, starredOnly: false, lit: NO_LIT_TAGS };
const COLORS: DayColors = { overdueColor: 'red', todayColor: 'blue', upcomingColor: 'purple' };
const PLAIN_COLORS: DayColors = { overdueColor: 'none', todayColor: 'none', upcomingColor: 'none' };

function item(overrides: Partial<ScheduledItem> & { day: string; title: string }): ScheduledItem {
	return {
		listPath: 'Tasks.md',
		listName: 'Tasks',
		titleLine: 1,
		line: `- [ ] ${overrides.title} ⏳ ${overrides.day}`,
		starred: false,
		tags: [],
		tailTags: [],
		carried: [],
		repeats: false,
		reminder: null,
		done: false,
		order: 0,
		notes: '',
		...overrides,
	};
}

test('calendarDayMarkers groups items by day and picks Appearance date colors', () => {
	const items = [
		item({ day: '2026-12-04', title: 'Overdue one' }),
		item({ day: '2026-12-04', title: 'Overdue done', done: true }),
		item({ day: '2026-12-05', title: 'Done before open', done: true }),
		item({ day: '2026-12-05', title: 'Open after done' }),
		item({ day: '2026-12-06', title: 'Today one' }),
		item({ day: '2026-12-10', title: 'Upcoming one' }),
		item({ day: '2026-12-12', title: 'Done only', done: true }),
	];
	const markers = calendarDayMarkers(items, '2026-12-06', COLORS);
	expect(markers.get('2026-12-04')).toEqual({ count: 2, hasOpen: true, color: 'red' });
	expect(markers.get('2026-12-05')).toEqual({ count: 2, hasOpen: true, color: 'red' });
	expect(markers.get('2026-12-06')).toEqual({ count: 1, hasOpen: true, color: 'blue' });
	expect(markers.get('2026-12-10')).toEqual({ count: 1, hasOpen: true, color: 'purple' });
	expect(markers.get('2026-12-12')).toEqual({ count: 1, hasOpen: false, color: 'none' });
	expect(markers.has('2026-12-07')).toBe(false);
});

test('calendarDayMarkers preserves none color when Appearance colors are unset', () => {
	const items = [item({ day: '2026-12-06', title: 'Today' })];
	const markers = calendarDayMarkers(items, '2026-12-06', PLAIN_COLORS);
	expect(markers.get('2026-12-06')).toEqual({ count: 1, hasOpen: true, color: 'none' });
});

test('calendarDayMarkers over filterScheduleItems respects starredOnly, tag, and find filters', () => {
	const items = [
		item({ day: '2026-12-06', title: 'Buy milk', starred: true, carried: ['errands'] }),
		item({ day: '2026-12-07', title: 'Send report', starred: false, carried: ['work'] }),
	];
	const starred = calendarDayMarkers(filterScheduleItems(items, { ...NO_FILTER, starredOnly: true }), '2026-12-06', COLORS);
	expect([...starred.keys()]).toEqual(['2026-12-06']);

	const byTag = calendarDayMarkers(filterScheduleItems(items, { ...NO_FILTER, lit: { tags: ['work'], untagged: false, any: false } }), '2026-12-06', COLORS);
	expect([...byTag.keys()]).toEqual(['2026-12-07']);

	const byFind = calendarDayMarkers(filterScheduleItems(items, { ...NO_FILTER, find: { text: 'milk', words: [], matches: (text) => text.toLowerCase().includes('milk') } }), '2026-12-06', COLORS);
	expect([...byFind.keys()]).toEqual(['2026-12-06']);
});

test('itemsForDay returns only items on that exact day, sorted by reminder time then list and order', () => {
	const items = [
		item({ day: '2026-12-05', title: 'Overdue' }),
		item({ day: '2026-12-06', title: 'No time', listName: 'Alpha', order: 1 }),
		item({ day: '2026-12-06', title: 'Late', listName: 'Beta', reminder: { day: '2026-12-06', time: '14:00' }, order: 0 }),
		item({ day: '2026-12-06', title: 'Early', listName: 'Beta', reminder: { day: '2026-12-06', time: '09:00' }, order: 2 }),
		item({ day: '2026-12-07', title: 'Tomorrow' }),
	];
	const matched = itemsForDay(items, '2026-12-06', '09:00');
	expect(matched.map((entry) => entry.title)).toEqual(['Early', 'Late', 'No time']);
});

test('dayFindsNothing distinguishes a filtered-out day from an empty day', () => {
	const items = [item({ day: '2026-12-06', title: 'Task', starred: false })];
	const starredFilter: ScheduleFilter = { ...NO_FILTER, starredOnly: true };
	expect(dayFindsNothing(items, '2026-12-06', [], starredFilter)).toBe(true);
	expect(dayFindsNothing(items, '2026-12-07', [], starredFilter)).toBe(false);
	expect(dayFindsNothing(items, '2026-12-06', [], NO_FILTER)).toBe(false);
	expect(dayFindsNothing(items, '2026-12-06', items, starredFilter)).toBe(false);
});

test('dayCellCountLabel formats singular and plural item counts', () => {
	expect(dayCellCountLabel(1)).toBe('1 item');
	expect(dayCellCountLabel(3)).toBe('3 items');
});

test('selectedDayLabel keeps Today/Tomorrow/Yesterday and includes the weekday and year on dates', () => {
	expect(selectedDayLabel('2026-12-06', '2026-12-06', 'en-US')).toBe('Today');
	expect(selectedDayLabel('2026-12-07', '2026-12-06', 'en-US')).toBe('Tomorrow');
	expect(selectedDayLabel('2026-12-05', '2026-12-06', 'en-US')).toBe('Yesterday');
	expect(selectedDayLabel('2026-12-10', '2026-12-06', 'en-US')).toBe('Thu, Dec 10, 2026');
	expect(selectedDayLabel('2026-12-25', '2026-12-06', 'en-GB')).toBe('Fri, 25 Dec 2026');
	expect(selectedDayLabel('2027-01-04', '2026-12-06', 'en-US')).toBe('Mon, Jan 4, 2027');
});

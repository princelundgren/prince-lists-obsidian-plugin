// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DesiredEvent } from '../../src/core/calendar-items';
import { CalendarRequestError } from '../../src/obsidian/calendar-provider';
import { loadCalendarRecord, saveCalendarRecord } from '../../src/obsidian/calendar-store';
import { InFlightTracker } from '../../src/obsidian/calendar-sync-ops';
import { createLateReplyHarness as createHarness, deferred, listText, timeoutError } from './calendar-sync-late-helpers';

vi.mock('obsidian', () => ({
	Notice: vi.fn(),
	TFile: class { constructor(public path: string) {} },
	getFrontMatterInfo: (text: string) => {
		if (!text.startsWith('---\n')) return { exists: false, from: 0, to: 0, contentStart: 0, frontmatter: '' };
		const end = text.indexOf('\n---\n', 4);
		return end === -1
			? { exists: false, from: 0, to: 0, contentStart: 0, frontmatter: '' }
			: { exists: true, from: 4, to: end + 1, contentStart: end + 5, frontmatter: text.slice(4, end) };
	},
	parseYaml: (yaml: string) => Object.fromEntries(
		yaml.split('\n').flatMap((line) => {
			const idx = line.indexOf(':');
			if (idx === -1) return [];
			const val = line.slice(idx + 1).trim();
			return [[line.slice(0, idx).trim(), val === 'true' ? true : val === 'false' ? false : val]];
		}),
	),
	parseFrontMatterTags: () => [],
}));

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('CalendarSyncEngine turnOff lifecycle and tracker isolation with late replies', () => {
	test('late reply arriving during a failed turnOff(true) is replayed once turnOff fails', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Item ⏳ 2026-12-05'));
		const lateCreate = deferred<void>();
		h.provider.createEvent = async () => { throw timeoutError(lateCreate.promise); };
		await h.engine.syncFile('Lists/Home.md');
		const id = Object.keys(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0] as string;
		await h.engine.pauseAndDrain();
		saveCalendarRecord(h.app, {});
		h.files.set('Lists/Home.md', listText('- [x] Item ⏳ 2026-12-05'));
		h.events.set(id, { id, summary: 'Item', day: '2026-12-05', time: '09:00', atDefaultHour: true, description: '', pastDays: -1 });

		const deleteCalGate = deferred<void>();
		h.provider.deleteCalendar = async () => { await deleteCalGate.promise; throw new CalendarRequestError('transient', '500'); };
		const off = h.engine.turnOff(true);
		await vi.advanceTimersByTimeAsync(0);
		lateCreate.resolve();
		await vi.advanceTimersByTimeAsync(0);
		deleteCalGate.resolve();
		expect(await off).toBe(false);
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[id]?.inDoubt).toBe(true);
		expect(vi.getTimerCount()).toBe(1);
		await vi.advanceTimersByTimeAsync(300_000);
		expect(h.events.has(id)).toBe(false);
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']).toEqual({});
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('failed turnOff(true) re-arms retry timer when retry was pending before turnOff', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Item ⏳ 2026-12-05'));
		const lateCreate = deferred<void>();
		h.provider.createEvent = async () => { throw timeoutError(lateCreate.promise); };
		await h.engine.syncFile('Lists/Home.md');
		lateCreate.resolve();
		await vi.advanceTimersByTimeAsync(0);
		expect(vi.getTimerCount()).toBe(1);

		h.provider.deleteCalendar = async () => { throw new CalendarRequestError('transient', '500'); };
		expect(await h.engine.turnOff(true)).toBe(false);
		expect(vi.getTimerCount()).toBe(1);

		await vi.advanceTimersByTimeAsync(300_000);
		expect(Object.values(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0]?.inDoubt).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('failed turnOff(true) while an active retry is running re-arms retries', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Item ⏳ 2026-12-05'));
		const lateCreate = deferred<void>();
		const retryEntered = deferred<void>();
		const retryGate = deferred<void>();
		const origUpdate = h.provider.updateEvent.bind(h.provider);
		let gatedOnce = false;
		h.provider.createEvent = async () => { throw timeoutError(lateCreate.promise); };
		h.provider.updateEvent = async (url: string, ev: DesiredEvent, options?: { forceDefaultHour?: boolean }) => {
			if (!gatedOnce) {
				gatedOnce = true;
				retryEntered.resolve();
				await retryGate.promise;
			}
			return origUpdate(url, ev, options);
		};

		await h.engine.syncFile('Lists/Home.md');
		lateCreate.resolve();
		await vi.advanceTimersByTimeAsync(0);

		const retryPromise = vi.advanceTimersByTimeAsync(60_000);
		await retryEntered.promise;
		expect(vi.getTimerCount()).toBe(0);

		h.provider.deleteCalendar = async () => { throw new CalendarRequestError('transient', '500'); };
		const off = h.engine.turnOff(true);
		await vi.advanceTimersByTimeAsync(0);
		retryGate.resolve();
		await retryPromise;
		expect(await off).toBe(false);
		expect(vi.getTimerCount()).toBe(1);

		await vi.advanceTimersByTimeAsync(300_000);
		expect(Object.values(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0]?.inDoubt).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('InFlightTracker isolates same event ID across different calendar URLs', () => {
		const tracker = new InFlightTracker();
		const id = `pl1-${'a'.repeat(64)}`;
		const urlA = 'https://old.example.com/princelists-1/';
		const urlB = 'https://new.example.com/princelists-1/';

		tracker.begin(id, urlA);
		tracker.markTimedOut(urlA, { path: 'Lists/Home.md', id, snapshot: null });
		expect(tracker.isInFlight(id, urlA)).toBe(true);
		expect(tracker.isInFlight(id, urlB)).toBe(false);

		const epochB = tracker.begin(id, urlB);
		tracker.finishLate(id, urlA);
		expect(tracker.finish(id, epochB, urlB)).toBe(true);
	});

	test('rejecting CalendarRequestError.settled still releases InFlightTracker and runs late-reply handler', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Item ⏳ 2026-12-05'));
		const lateReject = deferred<void>();
		h.provider.createEvent = async () => { throw new CalendarRequestError('transient', 'Timed out.', undefined, undefined, lateReject.promise); };
		await h.engine.syncFile('Lists/Home.md');
		await h.engine.pauseAndDrain();
		saveCalendarRecord(h.app, {});
		lateReject.reject(new Error('late failure'));
		await vi.advanceTimersByTimeAsync(0);
		expect(Object.values(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})).toMatchObject([{ summary: 'Item', inDoubt: true }]);
		expect(vi.getTimerCount()).toBe(1);
		await vi.advanceTimersByTimeAsync(300_000);
		expect(Object.values(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0]?.inDoubt).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test.each(['sendAllAgain', 'applyFirstSignIn'] as const)('syncFile queued during %s drains immediately when pendingFullReconcile stays armed with a retry timer', async (entry) => {
		const h = await createHarness();
		const orphanId = `pl1-${'d'.repeat(64)}`;
		h.events.set(orphanId, { id: orphanId, summary: 'Orphan', day: '2026-12-05', time: '09:00', atDefaultHour: true, description: '', pastDays: 0 });
		const lateOrphan = deferred<void>();
		const origDelete = h.provider.deleteEvent.bind(h.provider);
		let failFirst = true;
		h.provider.deleteEvent = async (url: string, evId: string) => {
			if (failFirst && evId === orphanId) { failFirst = false; throw timeoutError(lateOrphan.promise); }
			return origDelete(url, evId);
		};
		await h.engine.sendAllAgain();
		await h.engine.pauseAndDrain();

		const listGate = deferred<void>();
		const origList = h.provider.listEvents.bind(h.provider);
		h.provider.listEvents = async (url: string) => { await listGate.promise; return origList(url); };
		const exclusive = entry === 'sendAllAgain' ? h.engine.sendAllAgain() : h.engine.applyFirstSignIn('keep');
		await vi.advanceTimersByTimeAsync(0);

		h.files.set('Lists/Work.md', listText('- [ ] Queued ⏳ 2026-12-06'));
		const queued = h.engine.syncFile('Lists/Work.md');
		listGate.resolve();
		await Promise.all([exclusive, queued]);
		await vi.advanceTimersByTimeAsync(0);

		expect(Object.values(loadCalendarRecord(h.app)?.['Lists/Work.md'] ?? {})).toMatchObject([{ summary: 'Queued' }]);
		expect(vi.getTimerCount()).toBe(1);
		h.engine.dispose();
	});

	test.each(['sendAllAgain', 'applyFirstSignIn'] as const)('syncFile queued during a failed %s waits for retry backoff instead of draining immediately', async (entry) => {
		const h = await createHarness();
		const opGate = deferred<void>();
		let failOnce = true;
		if (entry === 'sendAllAgain') {
			const origList = h.provider.listEvents.bind(h.provider);
			h.provider.listEvents = async (url: string) => {
				if (failOnce) { failOnce = false; await opGate.promise; throw new CalendarRequestError('transient', '500'); }
				return origList(url);
			};
		} else {
			h.files.set('Lists/Home.md', listText('- [ ] Fail ⏳ 2026-12-05'));
			const origCreate = h.provider.createEvent.bind(h.provider);
			h.provider.createEvent = async (url: string, ev: DesiredEvent) => {
				if (failOnce && ev.summary === 'Fail') { failOnce = false; await opGate.promise; throw new CalendarRequestError('transient', '500'); }
				return origCreate(url, ev);
			};
		}
		const exclusive = entry === 'sendAllAgain' ? h.engine.sendAllAgain() : h.engine.applyFirstSignIn('send');
		await vi.advanceTimersByTimeAsync(0);

		h.files.set('Lists/Work.md', listText('- [ ] Queued ⏳ 2026-12-06'));
		const queued = h.engine.syncFile('Lists/Work.md');
		opGate.resolve();
		await Promise.all([exclusive, queued]);
		await vi.advanceTimersByTimeAsync(0);

		expect(h.events.size).toBe(0);
		expect(vi.getTimerCount()).toBe(1);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(h.events.size).toBe(entry === 'sendAllAgain' ? 1 : 2);
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('applyFirstSignIn re-arms pendingFullReconcile when fullReconcileEpoch advanced after pauseAndDrain', async () => {
		const h = await createHarness();
		const orphanId = `pl1-${'c'.repeat(64)}`;
		h.events.set(orphanId, { id: orphanId, summary: 'Orphan', day: '2026-12-05', time: '09:00', atDefaultHour: true, description: '', pastDays: 0 });
		const lateOrphan = deferred<void>();
		const origDelete = h.provider.deleteEvent.bind(h.provider);
		let failOnce = true;
		h.provider.deleteEvent = async (url: string, evId: string) => {
			if (failOnce && evId === orphanId) { failOnce = false; throw timeoutError(lateOrphan.promise); }
			return origDelete(url, evId);
		};
		await h.engine.sendAllAgain();
		await h.engine.pauseAndDrain();

		const inspection = await h.engine.inspectFirstSignIn();
		lateOrphan.resolve();
		await vi.advanceTimersByTimeAsync(0);
		await h.engine.pauseAndDrain();

		expect(await h.engine.applyFirstSignIn('keep', { ...inspection, pendingTimedOut: [] })).toBe(true);
		expect(vi.getTimerCount()).toBe(1);

		h.calls.length = 0;
		await vi.advanceTimersByTimeAsync(900_000);
		expect(h.calls).toContain('listEvents');
		expect(h.events.has(orphanId)).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});
});

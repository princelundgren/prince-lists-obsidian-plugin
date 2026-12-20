// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { ServerEventSummary } from '../../src/core/calendar-diff';
import type { DesiredEvent } from '../../src/core/calendar-items';
import { CalendarRequestError, type CalendarProvider } from '../../src/obsidian/calendar-provider';
import { loadCalendarRecord, saveCalendarRecord, setCalendarEnabled, setChosenCalendar } from '../../src/obsidian/calendar-store';
import { CalendarSyncEngine } from '../../src/obsidian/calendar-sync';
import { InFlightTracker } from '../../src/obsidian/calendar-sync-ops';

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

const sha256 = async (input: string): Promise<string> => createHash('sha256').update(input, 'utf8').digest('hex');
const listText = (...lines: string[]) => ['---', 'princelists: true', '---', ...lines].join('\n');

function deferred<T = void>() {
	let resolve!: (value: T | PromiseLike<T>) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
	return { promise, resolve, reject };
}

function timeoutError(pending: Promise<unknown>): CalendarRequestError {
	return new CalendarRequestError('transient', 'Calendar request timed out.', undefined, undefined, pending.then(() => undefined, () => undefined));
}

async function createHarness() {
	const { TFile: MockedTFile, getFrontMatterInfo, parseYaml } = await import('obsidian');
	const files = new Map<string, string>();
	const storage = new Map<string, unknown>();
	const events = new Map<string, DesiredEvent>();
	const calls: string[] = [];
	const notices: string[] = [];

	const provider: CalendarProvider = {
		discover: vi.fn(async () => {}),
		listPrinceListsCalendars: vi.fn(async () => []),
		createCalendar: vi.fn(async () => ({ url: 'https://cal.example.com/princelists-1/', id: 'princelists-1', displayName: 'PL' })),
		deleteCalendar: vi.fn(async () => {}),
		calendarExists: vi.fn(async () => true),
		listEvents: vi.fn(async (): Promise<ServerEventSummary[]> => {
			calls.push('listEvents');
			return [...events.values()].map((ev) => ({
				id: ev.id, summary: ev.summary, day: ev.day, time: ev.time, description: ev.description, triggerSeconds: 0, hasAlarm: true,
			}));
		}),
		createEvent: vi.fn(async (_url: string, ev: DesiredEvent) => { calls.push(`create:${ev.summary}`); events.set(ev.id, ev); }),
		updateEvent: vi.fn(async (_url: string, ev: DesiredEvent) => { calls.push(`update:${ev.summary}`); events.set(ev.id, ev); }),
		deleteEvent: vi.fn(async (_url: string, id: string) => { calls.push(`delete:${id}`); events.delete(id); }),
	};

	const makeFile = (path: string): TFile => new (MockedTFile as unknown as new (p: string) => TFile)(path);
	const app = {
		loadLocalStorage: (key: string) => storage.get(key) ?? null,
		saveLocalStorage: (key: string, data: unknown) => {
			if (data === null) storage.delete(key); else storage.set(key, structuredClone(data));
		},
		secretStorage: { getSecret: () => null, setSecret: () => {}, listSecrets: () => [] },
		vault: {
			getName: () => 'TestVault',
			getAbstractFileByPath: (path: string) => (files.has(path) ? makeFile(path) : null),
			getMarkdownFiles: () => [...files.keys()].map((p) => makeFile(p)),
			cachedRead: async (file: TFile) => files.get(file.path) ?? '',
		},
		metadataCache: {
			getFileCache: (file: TFile) => {
				const info = getFrontMatterInfo(files.get(file.path) ?? '');
				return info.exists ? { frontmatter: parseYaml(info.frontmatter) as Record<string, unknown> } : {};
			},
		},
	} as unknown as App;

	setCalendarEnabled(app, true);
	setChosenCalendar(app, { url: 'https://cal.example.com/princelists-1/', id: 'princelists-1', name: 'PL' });
	saveCalendarRecord(app, {});
	const engine = new CalendarSyncEngine({
		app, getDefaultHour: () => '09:00', createProvider: () => provider, notify: (msg) => notices.push(msg),
		hash: sha256, now: () => new Date(2026, 11, 4, 10, 0),
	});
	return { app, files, events, calls, notices, provider, engine };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('CalendarSyncEngine reconciliation and lifecycle with late replies', () => {
	test('failed sendAllAgain stops retry timers once its retry succeeds', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));
		const origList = h.provider.listEvents.bind(h.provider);
		let failOnce = true;
		h.provider.listEvents = async (url: string) => {
			if (failOnce) { failOnce = false; throw new CalendarRequestError('transient', '500'); }
			return origList(url);
		};

		await h.engine.sendAllAgain();
		expect(vi.getTimerCount()).toBe(1);

		await vi.advanceTimersByTimeAsync(60_000);
		expect(h.events.size).toBe(1);
		expect(vi.getTimerCount()).toBe(0);

		h.calls.length = 0;
		await vi.advanceTimersByTimeAsync(1_800_000);
		expect(h.calls).toEqual([]);
		h.engine.dispose();
	});

	test('sendAllAgain preserves inDoubt for still-pending timed-out ticked event until late reply settles', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Ghost ⏳ 2026-12-05'));
		const lateCreate = deferred<void>();
		h.provider.createEvent = async () => { throw timeoutError(lateCreate.promise); };

		await h.engine.syncFile('Lists/Home.md');
		const id = Object.keys(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0] as string;

		// Tick Ghost and run sendAllAgain while lateCreate has not reached the server yet.
		h.files.set('Lists/Home.md', listText('- [x] Ghost ⏳ 2026-12-05'));
		await h.engine.sendAllAgain();
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[id]?.inDoubt).toBe(true);
		expect(vi.getTimerCount()).toBe(1);

		// Late create reaches the server and answers late; retry removes Ghost and clears timers.
		h.events.set(id, { id, summary: 'Ghost', day: '2026-12-05', time: '09:00', atDefaultHour: true, description: '', pastDays: -1 });
		lateCreate.resolve();
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(h.events.has(id)).toBe(false);
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']).toEqual({});
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('orphan delete late reply requests full reconcile and schedules retry after timers were cleared', async () => {
		const h = await createHarness();
		const orphanId = `pl1-${'f'.repeat(64)}`;
		const orphan: DesiredEvent = { id: orphanId, summary: 'Orphan', day: '2026-12-05', time: '09:00', atDefaultHour: true, description: '', pastDays: 0 };
		h.events.set(orphanId, orphan);
		const lateOrphan = deferred<void>();
		const origDelete = h.provider.deleteEvent.bind(h.provider);
		let failOnce = true;
		h.provider.deleteEvent = async (url: string, evId: string) => {
			if (failOnce && evId === orphanId) { failOnce = false; throw timeoutError(lateOrphan.promise); }
			return origDelete(url, evId);
		};

		await h.engine.sendAllAgain();
		// Clear queued flags/timers as a canceled switch would; lateOrphan must re-arm full reconcile + retry.
		await h.engine.pauseAndDrain();
		expect(vi.getTimerCount()).toBe(0);

		lateOrphan.resolve();
		await vi.advanceTimersByTimeAsync(0);
		expect(vi.getTimerCount()).toBe(1);

		await vi.advanceTimersByTimeAsync(300_000);
		expect(h.events.has(orphanId)).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('late reply arriving during inspectFirstSignIn is preserved as inDoubt, and ordinary sync does not leak into later lost-record sync', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));
		const lateCreate = deferred<void>();
		h.provider.createEvent = async () => { throw timeoutError(lateCreate.promise); };
		await h.engine.syncFile('Lists/Home.md');
		const id = Object.keys(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0] as string;

		// Pause listEvents during sendAllAgain so lateCreate settles mid-inspection.
		const listGate = deferred<void>();
		const origList = h.provider.listEvents.bind(h.provider);
		h.provider.listEvents = async (url: string) => {
			await listGate.promise;
			return origList(url);
		};
		h.files.set('Lists/Home.md', listText('- [x] Task ⏳ 2026-12-05'));
		const reconcile = h.engine.sendAllAgain();
		await vi.advanceTimersByTimeAsync(0);

		lateCreate.resolve();
		await vi.advanceTimersByTimeAsync(0);
		listGate.resolve();
		await reconcile;

		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[id]?.inDoubt).toBe(true);
		expect(vi.getTimerCount()).toBe(1);

		// Retry settles cleanly and clears timers.
		h.provider.listEvents = origList;
		await vi.advanceTimersByTimeAsync(60_000);
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']).toEqual({});
		expect(vi.getTimerCount()).toBe(0);

		// Simulate lost localStorage record later -> settled Task must NOT be resurrected.
		saveCalendarRecord(h.app, null);
		await h.engine.syncAll();
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']).toEqual({});
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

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
		h.provider.deleteCalendar = async () => {
			await deleteCalGate.promise;
			throw new CalendarRequestError('transient', '500');
		};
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

	test('sendAllAgain deletes restored in-doubt ticked event cleanly via fileMap when late create already settled', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Ghost ⏳ 2026-12-05'));
		const lateCreate = deferred<void>();
		h.provider.createEvent = async () => { throw timeoutError(lateCreate.promise); };
		await h.engine.syncFile('Lists/Home.md');
		const id = Object.keys(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0] as string;

		const listGate = deferred<void>();
		const origList = h.provider.listEvents.bind(h.provider);
		h.provider.listEvents = async (url: string) => {
			await listGate.promise;
			return origList(url);
		};
		h.files.set('Lists/Home.md', listText('- [x] Ghost ⏳ 2026-12-05'));
		h.events.set(id, { id, summary: 'Ghost', day: '2026-12-05', time: '09:00', atDefaultHour: true, description: '', pastDays: -1 });
		const reconcile = h.engine.sendAllAgain();
		await vi.advanceTimersByTimeAsync(0);

		lateCreate.resolve();
		await vi.advanceTimersByTimeAsync(0);
		listGate.resolve();
		await reconcile;

		expect(h.events.has(id)).toBe(false);
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']).toEqual({});
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('standalone inspectFirstSignIn then applyFirstSignIn preserves timed-out event that settled between steps', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Ghost ⏳ 2026-12-05'));
		const lateCreate = deferred<void>();
		h.provider.createEvent = async () => { throw timeoutError(lateCreate.promise); };
		await h.engine.syncFile('Lists/Home.md');
		const id = Object.keys(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0] as string;

		h.files.set('Lists/Home.md', listText('- [x] Ghost ⏳ 2026-12-05'));
		const inspection = await h.engine.inspectFirstSignIn();
		lateCreate.resolve();
		await vi.advanceTimersByTimeAsync(0);
		await h.engine.applyFirstSignIn('send', inspection);

		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[id]?.inDoubt).toBe(true);
		expect(vi.getTimerCount()).toBe(1);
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

	test('applyFirstSignIn while halted clears halt and schedules retries when timed-out event stays inDoubt', async () => {
		for (const mode of ['keep', 'send'] as const) {
			const h = await createHarness();
			h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));
			const lateCreate = deferred<void>();
			const origCreate = h.provider.createEvent.bind(h.provider);
			let step = 0;
			h.provider.createEvent = async (url: string, ev: DesiredEvent) => {
				step++;
				if (step === 1) throw timeoutError(lateCreate.promise);
				if (step === 2) throw new CalendarRequestError('unauthorized', '401');
				return origCreate(url, ev);
			};

			await h.engine.syncFile('Lists/Home.md');
			const id = Object.keys(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0] as string;
			h.files.set('Lists/Other.md', listText('- [ ] Trigger ⏳ 2026-12-06'));
			await h.engine.syncFile('Lists/Other.md');
			expect(vi.getTimerCount()).toBe(0);

			h.files.delete('Lists/Other.md');
			await h.engine.applyFirstSignIn(mode);
			expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[id]?.inDoubt).toBe(true);
			expect(vi.getTimerCount()).toBe(1);

			lateCreate.resolve();
			await vi.advanceTimersByTimeAsync(0);
			await vi.advanceTimersByTimeAsync(60_000);
			expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[id]?.inDoubt).toBeUndefined();
			expect(vi.getTimerCount()).toBe(0);
			h.engine.dispose();
		}
	});

	test('orphan late reply on old active calendar does not pollute applyFirstSignIn for a new calendar override', async () => {
		const h = await createHarness();
		const orphanId = `pl1-${'e'.repeat(64)}`;
		h.events.set(orphanId, { id: orphanId, summary: 'Orphan', day: '2026-12-05', time: '09:00', atDefaultHour: true, description: '', pastDays: 0 });
		const lateOrphan = deferred<void>();
		h.provider.deleteEvent = async () => { throw timeoutError(lateOrphan.promise); };
		await h.engine.sendAllAgain();
		await h.engine.pauseAndDrain();

		const calB = { url: 'https://cal.example.com/princelists-2/', id: 'princelists-2', name: 'PL2' };
		const providerB: CalendarProvider = {
			...h.provider,
			listEvents: vi.fn(async () => []),
		};
		const inspectionB = await h.engine.inspectFirstSignIn(providerB, calB);

		// Old calendar A's orphan delete settles late before applyFirstSignIn runs for clean calendar B.
		lateOrphan.resolve();
		await vi.advanceTimersByTimeAsync(0);

		const ok = await h.engine.applyFirstSignIn('keep', inspectionB, providerB, calB);
		expect(ok).toBe(true);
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

		// Advance to fire the retry timer so retryTimer is null while the retry syncAll() is awaiting retryGate.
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

	test('applyFirstSignIn while halted clears halt before ops so a transient failure schedules retries', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));
		const origCreate = h.provider.createEvent.bind(h.provider);
		let step = 0;
		h.provider.createEvent = async (url: string, ev: DesiredEvent) => {
			step++;
			if (step === 1) throw new CalendarRequestError('unauthorized', '401');
			if (step === 2) throw new CalendarRequestError('transient', '500');
			return origCreate(url, ev);
		};

		await h.engine.syncFile('Lists/Home.md');
		expect(vi.getTimerCount()).toBe(0);

		expect(await h.engine.applyFirstSignIn('send')).toBe(false);
		expect(vi.getTimerCount()).toBe(1);

		await vi.advanceTimersByTimeAsync(60_000);
		expect(Object.values(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0]?.inDoubt).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('applyFirstSignIn while not halted keeps outageNotified while timed-out event stays inDoubt', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));
		const lateCreate = deferred<void>();
		h.provider.createEvent = async () => { throw timeoutError(lateCreate.promise); };

		await h.engine.syncFile('Lists/Home.md');
		expect(h.notices).toHaveLength(1);

		await h.engine.applyFirstSignIn('keep');
		expect(vi.getTimerCount()).toBe(1);

		h.provider.updateEvent = async () => { throw new CalendarRequestError('transient', '500'); };
		await vi.advanceTimersByTimeAsync(60_000);
		expect(h.notices).toHaveLength(1);
		h.engine.dispose();
	});

	test('rejecting CalendarRequestError.settled still releases InFlightTracker and runs late-reply handler', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Item ⏳ 2026-12-05'));
		const lateReject = deferred<void>();
		h.provider.createEvent = async () => {
			throw new CalendarRequestError('transient', 'Timed out.', undefined, undefined, lateReject.promise);
		};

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
});

// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { ServerEventSummary } from '../../src/core/calendar-diff';
import type { DesiredEvent } from '../../src/core/calendar-items';
import { CalendarRequestError, type CalendarProvider, type UpdateEventOptions } from '../../src/obsidian/calendar-provider';
import { loadCalendarRecord, saveCalendarRecord, setCalendarEnabled, setChosenCalendar } from '../../src/obsidian/calendar-store';
import { CalendarSyncEngine } from '../../src/obsidian/calendar-sync';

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
	const secrets = new Map<string, string>();
	const events = new Map<string, DesiredEvent>();
	const calls: string[] = [];

	const provider: CalendarProvider = {
		discover: vi.fn(async () => {}),
		listPrinceListsCalendars: vi.fn(async () => []),
		createCalendar: vi.fn(async () => ({ url: 'https://cal.example.com/princelists-1/', id: 'princelists-1', displayName: 'PL' })),
		deleteCalendar: vi.fn(async () => {}),
		calendarExists: vi.fn(async () => true),
		listEvents: vi.fn(async (): Promise<ServerEventSummary[]> => [...events.values()].map((ev) => ({
			id: ev.id, summary: ev.summary, day: ev.day, time: ev.time, description: ev.description, triggerSeconds: 0, hasAlarm: true,
		}))),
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
		secretStorage: { getSecret: (id: string) => secrets.get(id) ?? null, setSecret: (id: string, v: string) => { secrets.set(id, v); }, listSecrets: () => [...secrets.keys()] },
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
		app, getDefaultHour: () => '09:00', createProvider: () => provider, notify: () => {},
		hash: sha256, now: () => new Date(2026, 11, 4, 10, 0),
	});
	const homeEntries = () => Object.values(loadCalendarRecord(app)?.['Lists/Home.md'] ?? {});
	return { app, files, events, calls, provider, engine, homeEntries };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('CalendarSyncEngine late replies after timed-out requests', () => {
	test.each(['resolve', 'reject'] as const)('create: keeps inDoubt while timed-out request is pending, then settles after late %s', async (outcome) => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Ship ⏳ 2026-12-05'));
		const firstReq = deferred<void>();
		h.provider.createEvent = async (_url: string, ev: DesiredEvent) => { h.calls.push(`create:${ev.summary}`); throw timeoutError(firstReq.promise); };
		await h.engine.syncFile('Lists/Home.md');
		expect(h.homeEntries()).toMatchObject([{ summary: 'Ship', inDoubt: true }]);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(h.calls).toEqual(['create:Ship', 'update:Ship']);
		expect(h.homeEntries()).toMatchObject([{ summary: 'Ship', inDoubt: true }]);
		if (outcome === 'resolve') firstReq.resolve(); else firstReq.reject(new Error('late failure'));
		await vi.advanceTimersByTimeAsync(0);
		expect(h.homeEntries()).toMatchObject([{ summary: 'Ship', inDoubt: true }]);
		await vi.advanceTimersByTimeAsync(300_000);
		expect(h.calls).toEqual(['create:Ship', 'update:Ship', 'update:Ship']);
		expect(h.homeEntries()[0]?.inDoubt).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('update: keeps inDoubt while earlier timed-out update is unanswered, then settles cleanly', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Ship ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');

		const timedOutUpdate = deferred<void>();
		let failFirst = true;
		const origUpdate = h.provider.updateEvent.bind(h.provider);
		h.provider.updateEvent = async (url: string, ev: DesiredEvent, opts?: UpdateEventOptions) => {
			if (failFirst) { failFirst = false; throw timeoutError(timedOutUpdate.promise); }
			return origUpdate(url, ev, opts);
		};

		h.files.set('Lists/Home.md', listText('- [ ] Ship ⏳ 2026-12-06'));
		await h.engine.syncFile('Lists/Home.md');
		await vi.advanceTimersByTimeAsync(60_000);
		expect(h.homeEntries()).toMatchObject([{ summary: 'Ship', day: '2026-12-06', inDoubt: true }]);
		timedOutUpdate.resolve();
		await vi.advanceTimersByTimeAsync(300_000);
		expect(h.homeEntries()[0]?.inDoubt).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('delete: keeps record entry inDoubt across retry while timed-out delete is unanswered, then removes it', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Ship ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');
		const id = [...h.events.keys()][0] as string;

		const timedOutDelete = deferred<void>();
		let failFirst = true;
		const origDelete = h.provider.deleteEvent.bind(h.provider);
		h.provider.deleteEvent = async (url: string, evId: string) => {
			if (failFirst) { failFirst = false; throw timeoutError(timedOutDelete.promise); }
			return origDelete(url, evId);
		};

		h.files.set('Lists/Home.md', listText('- [x] Ship ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[id]?.inDoubt).toBe(true);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[id]?.inDoubt).toBe(true);
		timedOutDelete.resolve();
		await vi.advanceTimersByTimeAsync(300_000);
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']).toEqual({});
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('late reply arriving while a retry is in flight prevents that retry from clearing inDoubt', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Race ⏳ 2026-12-05'));
		const firstReq = deferred<void>();
		const secondReq = deferred<void>();
		let attempt = 0;

		h.provider.createEvent = async () => { throw timeoutError(firstReq.promise); };
		h.provider.updateEvent = async (_url: string, ev: DesiredEvent) => {
			attempt++;
			if (attempt === 1) await secondReq.promise;
			h.events.set(ev.id, ev);
		};

		await h.engine.syncFile('Lists/Home.md');
		await vi.advanceTimersByTimeAsync(60_000);
		expect(attempt).toBe(1);

		firstReq.resolve();
		await vi.advanceTimersByTimeAsync(0);
		secondReq.resolve();
		await vi.advanceTimersByTimeAsync(0);
		expect(h.homeEntries()).toMatchObject([{ summary: 'Race', inDoubt: true }]);

		await vi.advanceTimersByTimeAsync(300_000);
		expect(attempt).toBe(2);
		expect(h.homeEntries()[0]?.inDoubt).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test('event-refused on update or delete retry while timed-out request is pending keeps event inDoubt', async () => {
		const h1 = await createHarness();
		h1.files.set('Lists/Home.md', listText('- [ ] Item ⏳ 2026-12-05'));
		const req1 = deferred<void>();
		h1.provider.createEvent = async () => { throw timeoutError(req1.promise); };
		h1.provider.updateEvent = async () => { throw new CalendarRequestError('event-refused', '400'); };
		await h1.engine.syncFile('Lists/Home.md');
		await vi.advanceTimersByTimeAsync(60_000);
		expect(h1.homeEntries()[0]).toMatchObject({ inDoubt: true });
		expect(h1.homeEntries()[0]?.refused).toBeUndefined();
		req1.resolve();
		await vi.advanceTimersByTimeAsync(300_000);
		expect(h1.homeEntries()[0]).toMatchObject({ refused: true });
		expect(vi.getTimerCount()).toBe(0);
		h1.engine.dispose();

		const h2 = await createHarness();
		h2.files.set('Lists/Home.md', listText('- [ ] Del ⏳ 2026-12-05'));
		await h2.engine.syncFile('Lists/Home.md');
		const id = [...h2.events.keys()][0] as string;
		const req2 = deferred<void>();
		let first = true;
		h2.provider.deleteEvent = async () => {
			if (first) { first = false; throw timeoutError(req2.promise); }
			throw new CalendarRequestError('event-refused', '403');
		};
		h2.files.set('Lists/Home.md', listText('- [x] Del ⏳ 2026-12-05'));
		await h2.engine.syncFile('Lists/Home.md');
		await vi.advanceTimersByTimeAsync(60_000);
		expect(loadCalendarRecord(h2.app)?.['Lists/Home.md']?.[id]?.inDoubt).toBe(true);
		req2.resolve();
		await vi.advanceTimersByTimeAsync(300_000);
		expect(loadCalendarRecord(h2.app)?.['Lists/Home.md']).toEqual({});
		expect(vi.getTimerCount()).toBe(0);
		h2.engine.dispose();
	});

	test('late reply during concurrent other-file sync is not clobbered and keeps retry timer alive', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Ghost ⏳ 2026-12-05'));
		const lateCreate = deferred<void>();
		const otherGate = deferred<void>();
		const origCreate = h.provider.createEvent.bind(h.provider);
		h.provider.createEvent = async (url: string, ev: DesiredEvent) => {
			if (ev.summary === 'Ghost') throw timeoutError(lateCreate.promise);
			await otherGate.promise;
			return origCreate(url, ev);
		};

		await h.engine.syncFile('Lists/Home.md');
		const id = Object.keys(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})[0] as string;
		await h.engine.pauseAndDrain();
		saveCalendarRecord(h.app, {});
		h.files.set('Lists/Home.md', listText('- [x] Ghost ⏳ 2026-12-05'));
		h.files.set('Lists/Other.md', listText('- [ ] Other ⏳ 2026-12-06'));
		const otherSync = h.engine.syncFile('Lists/Other.md');
		await vi.advanceTimersByTimeAsync(0);

		h.events.set(id, { id, summary: 'Ghost', day: '2026-12-05', time: '09:00', atDefaultHour: true, description: '', pastDays: -1 });
		lateCreate.resolve();
		await vi.advanceTimersByTimeAsync(0);
		otherGate.resolve();
		await otherSync;

		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[id]?.inDoubt).toBe(true);
		expect(vi.getTimerCount()).toBe(1);
		await vi.advanceTimersByTimeAsync(300_000);
		expect(h.events.has(id)).toBe(false);
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']).toEqual({});
		expect(vi.getTimerCount()).toBe(0);
		h.engine.dispose();
	});

	test.each(['dispose', 'turnOff', 'switchCalendar'] as const)('late reply after %s writes nothing and schedules no retries', async (action) => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Item ⏳ 2026-12-05'));
		const pending = deferred<void>();
		h.provider.createEvent = async () => { throw timeoutError(pending.promise); };
		await h.engine.syncFile('Lists/Home.md');

		if (action === 'dispose') h.engine.dispose();
		else if (action === 'turnOff') expect(await h.engine.turnOff(false)).toBe(true);
		else {
			await h.engine.pauseAndDrain();
			setChosenCalendar(h.app, { url: 'https://cal.example.com/princelists-2/', id: 'princelists-2', name: 'PL 2' });
			saveCalendarRecord(h.app, {});
		}
		const saveSpy = vi.spyOn(h.app, 'saveLocalStorage');
		saveSpy.mockClear();
		pending.resolve();
		await vi.advanceTimersByTimeAsync(1_000_000);
		expect(saveSpy).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
		if (action === 'turnOff') expect(loadCalendarRecord(h.app)).toBeNull();
		h.engine.dispose();
	});
});

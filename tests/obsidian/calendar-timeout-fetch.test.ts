// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import { buildEventIcs } from '../../src/core/calendar-ics';
import { CalDavProvider } from '../../src/obsidian/caldav-client';
import { createRequestUrlFetch } from '../../src/obsidian/caldav-fetch';
import { CalendarRequestError } from '../../src/obsidian/calendar-provider';
import {
	loadCalendarRecord,
	saveCalendarRecord,
	setCalendarEnabled,
	setChosenCalendar,
} from '../../src/obsidian/calendar-store';
import { CalendarSyncEngine } from '../../src/obsidian/calendar-sync';
import { GoogleTokenManager } from '../../src/obsidian/google-auth';
import { GoogleCalendarProvider } from '../../src/obsidian/google-calendar-client';

interface MockResponse {
	status: number;
	headers: Record<string, string>;
	text: string;
}

const mockRequestUrl = vi.fn<(req: { url: string; method?: string }) => Promise<MockResponse> | MockResponse>();

vi.mock('obsidian', () => ({
	Notice: vi.fn(),
	requestUrl: (req: { url: string; method?: string }) => mockRequestUrl(req),
	TFile: class {
		constructor(public path: string) {}
	},
	getFrontMatterInfo: (text: string) => {
		if (!text.startsWith('---\n')) return { exists: false, from: 0, to: 0, contentStart: 0, frontmatter: '' };
		const end = text.indexOf('\n---\n', 4);
		if (end === -1) return { exists: false, from: 0, to: 0, contentStart: 0, frontmatter: '' };
		return { exists: true, from: 4, to: end + 1, contentStart: end + 5, frontmatter: text.slice(4, end) };
	},
	parseYaml: (yaml: string) => {
		const out: Record<string, unknown> = {};
		for (const line of yaml.split('\n')) {
			const idx = line.indexOf(':');
			if (idx === -1) continue;
			const key = line.slice(0, idx).trim();
			const val = line.slice(idx + 1).trim();
			out[key] = val === 'true' ? true : val === 'false' ? false : val;
		}
		return out;
	},
	parseFrontMatterTags: () => [],
}));

function deferred<T = void>(): {
	promise: Promise<T>;
	resolve: (value: T | PromiseLike<T>) => void;
	reject: (reason?: unknown) => void;
} {
	let resolve!: (value: T | PromiseLike<T>) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

beforeEach(() => {
	vi.useFakeTimers();
	mockRequestUrl.mockReset();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('withTimeout late-reply tracking', () => {
	test.each(['resolve', 'reject'] as const)('attaches settled promise on timeout and swallows late %s without unhandled rejection', async (outcome) => {
		const pending = deferred<MockResponse>();
		mockRequestUrl.mockReturnValueOnce(pending.promise);
		const fetchFn = createRequestUrlFetch({ timeoutMs: 30_000 });

		const caught = fetchFn('https://cal.example.com/princelists-1/ev.ics').catch((err: unknown) => err);
		await vi.advanceTimersByTimeAsync(30_000);

		const err = await caught;
		expect(err).toBeInstanceOf(CalendarRequestError);
		const calErr = err as CalendarRequestError;
		expect(calErr.kind).toBe('transient');
		expect(calErr.settled).toBeInstanceOf(Promise);

		let settledDone = false;
		void calErr.settled?.then(() => { settledDone = true; });
		await vi.advanceTimersByTimeAsync(0);
		expect(settledDone).toBe(false);

		if (outcome === 'resolve') pending.resolve({ status: 201, headers: {}, text: '' });
		else pending.reject(new Error('late network reset'));

		await calErr.settled;
		expect(settledDone).toBe(true);
	});

	test('GoogleCalendarProvider preserves timeout settled promise', async () => {
		const pending = deferred<MockResponse>();
		mockRequestUrl.mockReturnValueOnce(pending.promise);
		const secrets = new Map<string, string>();
		const tokenManager = new GoogleTokenManager({
			secrets: {
				getSecret: (id) => secrets.get(id) ?? null,
				setSecret: (id, value) => { secrets.set(id, value); },
			},
		});
		tokenManager.primeAccessToken('tok', 3600);
		const provider = new GoogleCalendarProvider({
			tokenManager,
			timeoutMs: 30_000,
			getTimeZone: () => 'UTC',
		});

		const caught = provider
			.deleteEvent('https://www.googleapis.com/calendar/v3/calendars/cal-1', `pl1-${'a'.repeat(64)}`)
			.catch((err: unknown) => err);
		await vi.advanceTimersByTimeAsync(30_000);

		const err = await caught as CalendarRequestError;
		expect(err).toBeInstanceOf(CalendarRequestError);
		expect(err.settled).toBeInstanceOf(Promise);
		let settledDone = false;
		void err.settled?.then(() => { settledDone = true; });
		await vi.advanceTimersByTimeAsync(0);
		expect(settledDone).toBe(false);
		pending.reject(new Error('late google failure'));
		await err.settled;
		expect(settledDone).toBe(true);
	});

	test('CalDavProvider timeout keeps event inDoubt through CalendarSyncEngine until late reply settles', async () => {
		const { TFile: MockedTFile, getFrontMatterInfo, parseYaml } = await import('obsidian');
		const files = new Map<string, string>([['Lists/Home.md', '---\nprincelists: true\n---\n- [ ] Dentist ⏳ 2026-12-05']]);
		const storage = new Map<string, unknown>();
		const makeFile = (path: string): TFile => new (MockedTFile as unknown as new (p: string) => TFile)(path);
		const app = {
			loadLocalStorage: (key: string) => storage.get(key) ?? null,
			saveLocalStorage: (key: string, data: unknown) => {
				if (data === null) storage.delete(key);
				else storage.set(key, structuredClone(data));
			},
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

		const provider = new CalDavProvider({
			serverUrl: 'https://cal.example.com/',
			username: 'u',
			password: 'p',
			timeoutMs: 30_000,
		});
		const engine = new CalendarSyncEngine({
			app,
			getDefaultHour: () => '09:00',
			createProvider: () => provider,
			notify: () => {},
			hash: async (input) => createHash('sha256').update(input, 'utf8').digest('hex'),
			now: () => new Date(2026, 11, 4, 10, 0),
		});

		const hangingPut = deferred<MockResponse>();
		let createdIcs = '';
		mockRequestUrl.mockImplementation((req): Promise<MockResponse> | MockResponse => {
			if (req.method === 'PUT' && mockRequestUrl.mock.calls.length === 1) return hangingPut.promise;
			if (req.method === 'GET') {
				return createdIcs ? { status: 200, headers: { etag: '"e1"' }, text: createdIcs } : { status: 404, headers: {}, text: '' };
			}
			if (req.method === 'PROPFIND') return { status: 207, headers: {}, text: '' };
			if (req.method === 'PUT') {
				createdIcs = buildEventIcs({
					id: Object.keys(loadCalendarRecord(app)?.['Lists/Home.md'] ?? {})[0] as string,
					summary: 'Dentist',
					day: '2026-12-05',
					time: '09:00',
					atDefaultHour: true,
					description: 'obsidian://open?vault=TestVault&file=Lists%2FHome.md',
					pastDays: -1,
				});
				return { status: 201, headers: {}, text: '' };
			}
			return { status: 200, headers: {}, text: '' };
		});

		const syncPromise = engine.syncFile('Lists/Home.md');
		await vi.advanceTimersByTimeAsync(30_000);
		await syncPromise;
		expect(Object.values(loadCalendarRecord(app)?.['Lists/Home.md'] ?? {})).toMatchObject([{ summary: 'Dentist', inDoubt: true }]);

		await vi.advanceTimersByTimeAsync(60_000);
		expect(Object.values(loadCalendarRecord(app)?.['Lists/Home.md'] ?? {})).toMatchObject([{ summary: 'Dentist', inDoubt: true }]);

		hangingPut.resolve({ status: 201, headers: {}, text: '' });
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(300_000);
		expect(Object.values(loadCalendarRecord(app)?.['Lists/Home.md'] ?? {})[0]?.inDoubt).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
		engine.dispose();
	});
});

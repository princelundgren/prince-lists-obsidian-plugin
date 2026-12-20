// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { ServerEventSummary } from '../../src/core/calendar-diff';
import type { DesiredEvent } from '../../src/core/calendar-items';
import { completeGoogleAuthCallback, connectCalendarProvider, disconnectGoogleAccount } from '../../src/obsidian/calendar-connect';
import { CalendarRequestError, type CalendarProvider } from '../../src/obsidian/calendar-provider';
import {
	getCalendarPassword,
	getCalendarProvider,
	getCalendarServerUrl,
	getCalendarTimeZone,
	getCalendarUsername,
	getChosenCalendar,
	getGoogleRefreshToken,
	isCalendarEnabled,
	loadCalendarRecord,
	saveCalendarRecord,
	secretIdForProvider,
	setCalendarEnabled,
	setCalendarPassword,
	setCalendarPasswordKey,
	setCalendarProvider,
	setCalendarServerUrl,
	setCalendarTimeZone,
	setCalendarUsername,
	setChosenCalendar,
} from '../../src/obsidian/calendar-store';
import { CalendarSyncEngine } from '../../src/obsidian/calendar-sync';
import { GOOGLE_REFRESH_TOKEN_SECRET_ID, type GoogleAuthFlow, type GoogleTokenManager } from '../../src/obsidian/google-auth';
import { askFirstSignInDiff } from '../../src/view/calendar-modals';

vi.mock('../../src/view/calendar-modals', () => ({
	askChooseCalendar: vi.fn(async (_app: unknown, calendars: { url: string; id: string; displayName: string }[]) => calendars[0] ?? null),
	askFirstSignInDiff: vi.fn(async () => 'send'),
	askConfirmTurnOff: vi.fn(async () => 'cancel'),
	showCalendarCreated: vi.fn(async () => {}),
}));

vi.mock('obsidian', () => ({
	Notice: vi.fn(),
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

const sha256 = async (input: string): Promise<string> =>
	createHash('sha256').update(input, 'utf8').digest('hex');

const listText = (...lines: string[]) => ['---', 'princelists: true', '---', ...lines].join('\n');

interface Harness {
	app: App;
	files: Map<string, string>;
	readPaths: string[];
	unindexed: Set<string>;
	storage: Map<string, unknown>;
	secrets: Map<string, string>;
	failStorageWrites: boolean;
	notices: string[];
	provider: CalendarProvider & {
		events: Map<string, DesiredEvent>;
		calls: string[];
		nextError: CalendarRequestError | null;
		failDeleteCalendar: boolean;
	};
	engine: CalendarSyncEngine;
	defaultHour: string;
}

async function createHarness(options?: {
	enabled?: boolean;
	initRecord?: boolean;
	createProvider?: () => CalendarProvider | null;
	onLostRecord?: () => Promise<'send' | 'keep' | null>;
	onTurnOff?: (opts: { deleteCalendar: boolean; provider: string }) => Promise<void> | void;
}): Promise<Harness> {
	const { TFile: MockedTFile, getFrontMatterInfo, parseYaml } = await import('obsidian');
	const files = new Map<string, string>();
	const readPaths: string[] = [];
	const unindexed = new Set<string>();
	const storage = new Map<string, unknown>();
	const secrets = new Map<string, string>();
	const notices: string[] = [];

	const harness: Harness = {
		app: null as unknown as App,
		files,
		readPaths,
		unindexed,
		storage,
		secrets,
		failStorageWrites: false,
		notices,
		defaultHour: '09:00',
		provider: {
			events: new Map(),
			calls: [],
			nextError: null,
			failDeleteCalendar: false,
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => []),
			createCalendar: vi.fn(async () => ({ url: 'https://cal/princelists-1/', id: 'princelists-1', displayName: 'PL' })),
			deleteCalendar: vi.fn(async () => {
				harness.provider.calls.push('deleteCalendar');
				if (harness.provider.failDeleteCalendar) throw new CalendarRequestError('transient', 'failed');
			}),
			calendarExists: vi.fn(async () => true),
			listEvents: vi.fn(async (): Promise<ServerEventSummary[]> => {
				harness.provider.calls.push('listEvents');
				return [...harness.provider.events.values()].map((ev) => ({
					id: ev.id,
					summary: ev.summary,
					day: ev.day,
					time: ev.time,
					description: ev.description,
					triggerSeconds: 0,
					hasAlarm: true,
				}));
			}),
			createEvent: vi.fn(async (_url: string, ev: DesiredEvent) => {
				harness.provider.calls.push(`create:${ev.summary}`);
				if (harness.provider.nextError) {
					const err = harness.provider.nextError;
					harness.provider.nextError = null;
					throw err;
				}
				harness.provider.events.set(ev.id, ev);
			}),
			updateEvent: vi.fn(async (_url: string, ev: DesiredEvent, opts?: { forceDefaultHour?: boolean }) => {
				harness.provider.calls.push(`update:${ev.summary}:${opts?.forceDefaultHour ? 'force' : 'normal'}`);
				if (harness.provider.nextError) {
					const err = harness.provider.nextError;
					harness.provider.nextError = null;
					throw err;
				}
				harness.provider.events.set(ev.id, ev);
			}),
			deleteEvent: vi.fn(async (_url: string, id: string) => {
				harness.provider.calls.push(`delete:${id}`);
				if (harness.provider.nextError) {
					const err = harness.provider.nextError;
					harness.provider.nextError = null;
					throw err;
				}
				harness.provider.events.delete(id);
			}),
		},
		engine: null as unknown as CalendarSyncEngine,
	};

	const makeFile = (path: string): TFile => {
		const Ctor = MockedTFile as unknown as new (p: string) => TFile;
		return new Ctor(path);
	};

	harness.app = {
		loadLocalStorage: (key: string) => storage.get(key) ?? null,
		saveLocalStorage: (key: string, data: unknown) => {
			if (harness.failStorageWrites && key === 'princelists-calendar-record') {
				throw new Error('QuotaExceededError');
			}
			if (data === null) storage.delete(key);
			else storage.set(key, structuredClone(data));
		},
		secretStorage: {
			getSecret: (id: string) => secrets.get(id) ?? null,
			setSecret: (id: string, value: string) => { secrets.set(id, value); },
			listSecrets: () => [...secrets.keys()],
		},
		vault: {
			getName: () => 'TestVault',
			getAbstractFileByPath: (path: string) => (files.has(path) ? makeFile(path) : null),
			getMarkdownFiles: () => [...files.keys()].map((p) => makeFile(p)),
			cachedRead: async (file: TFile) => {
				readPaths.push(file.path);
				return files.get(file.path) ?? '';
			},
		},
		metadataCache: {
			getFileCache: (file: TFile) => {
				if (unindexed.has(file.path)) return null;
				const text = files.get(file.path) ?? '';
				const info = getFrontMatterInfo(text);
				if (!info.exists) return {};
				return { frontmatter: parseYaml(info.frontmatter) as Record<string, unknown> };
			},
		},
	} as unknown as App;

	setCalendarEnabled(harness.app, options?.enabled ?? true);
	setChosenCalendar(harness.app, { url: 'https://cal.example.com/princelists-1/', id: 'princelists-1', name: 'PrinceLists – TestVault' });
	if (options?.initRecord !== false) saveCalendarRecord(harness.app, {});

	harness.engine = new CalendarSyncEngine({
		app: harness.app,
		getDefaultHour: () => harness.defaultHour,
		createProvider: () => (options?.createProvider ? options.createProvider() : harness.provider),
		notify: (msg) => notices.push(msg),
		hash: sha256,
		now: () => new Date(2026, 11, 4, 10, 0),
		onLostRecord: options?.onLostRecord,
		onTurnOff: options?.onTurnOff,
	});

	return harness;
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('CalendarSyncEngine', () => {
	test('makes zero requests while calendar alerts are off', async () => {
		const h = await createHarness({ enabled: false });
		h.files.set('Lists/Work.md', listText('- [ ] Ship ⏳ 2026-12-05'));
		await h.engine.syncAll();
		await h.engine.syncFile('Lists/Work.md');
		expect(h.provider.calls).toEqual([]);
	});

	test('aborts before any network call if write-ahead local storage save fails', async () => {
		const h = await createHarness();
		h.files.set('Lists/Work.md', listText('- [ ] Ship ⏳ 2026-12-05'));
		h.failStorageWrites = true;
		await h.engine.syncFile('Lists/Work.md');
		await h.engine.syncFile('Lists/Work.md');
		expect(h.provider.calls).toEqual([]);
		expect(h.notices).toEqual(["Couldn't save calendar sync state to local storage."]);

		h.failStorageWrites = false;
		await vi.advanceTimersByTimeAsync(300_000);
		expect(h.provider.events.size).toBe(1);
		h.engine.dispose();
	});

	test('syncs create, update, tick/delete, untick, and non-list transition (edges 6, 7)', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Buy milk ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');
		expect(h.provider.events.size).toBe(1);

		// Tick item -> deletes event
		h.files.set('Lists/Home.md', listText('- [x] Buy milk ✔ 2026-12-04 10:00 ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');
		expect(h.provider.events.size).toBe(0);

		// Untick item -> recreates event (edge 7)
		h.files.set('Lists/Home.md', listText('- [ ] Buy milk ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');
		expect(h.provider.events.size).toBe(1);

		// List stops being a list -> deletes events and drops record entry (edge 6)
		h.files.set('Lists/Home.md', '- [ ] Buy milk ⏳ 2026-12-05');
		await h.engine.syncFile('Lists/Home.md');
		expect(h.provider.events.size).toBe(0);
		expect(loadCalendarRecord(h.app)?.['Lists/Home.md']).toBeUndefined();
	});

	test('skips unindexed files during startup catch-up without deleting their record', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Buy milk ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');
		expect(h.provider.events.size).toBe(1);

		h.unindexed.add('Lists/Home.md');
		h.provider.calls.length = 0;
		await h.engine.syncAll();
		expect(h.provider.calls).toEqual([]);
		expect(h.provider.events.size).toBe(1);
	});

	test('handles folder rename and file delete/restore (edges 13, 14)', async () => {
		const h = await createHarness();
		h.files.set('Old/A.md', listText('- [ ] Task A ⏳ 2026-12-05'));
		await h.engine.syncFile('Old/A.md');
		const oldId = [...h.provider.events.keys()][0] as string;

		h.files.delete('Old/A.md');
		h.files.set('New/A.md', listText('- [ ] Task A ⏳ 2026-12-05'));
		await h.engine.handleRename('Old', 'New', true);
		expect(h.provider.events.has(oldId)).toBe(false);
		expect(h.provider.events.size).toBe(1);

		// Delete then restore
		h.files.delete('New/A.md');
		await h.engine.handleDelete('New/A.md');
		expect(h.provider.events.size).toBe(0);

		h.files.set('New/A.md', listText('- [ ] Task A ⏳ 2026-12-05'));
		await h.engine.syncFile('New/A.md');
		expect(h.provider.events.size).toBe(1);
	});

	test('triggers first-sign-in reconciliation when local storage record is lost', async () => {
		const onLostRecord = vi.fn(async () => 'send' as const);
		const h = await createHarness({ initRecord: false, onLostRecord });
		h.files.set('Lists/Home.md', listText('- [ ] Buy milk ⏳ 2026-12-05'));
		await h.engine.syncAll();
		expect(onLostRecord).toHaveBeenCalledTimes(1);
		expect(h.provider.events.size).toBe(1);
	});

	test('passes forceDefaultHour on local defaultReminderTime change (edge 24)', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Morning ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');

		h.defaultHour = '08:00';
		h.provider.calls.length = 0;
		await h.engine.syncAll({ forceDefaultHour: true });
		expect(h.provider.calls).toEqual(['update:Morning:force']);
	});

	test('halts with one notice on 401 and on calendar-missing without retrying (edges 18, 19)', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] One ⏳ 2026-12-05'));
		h.provider.nextError = new CalendarRequestError('unauthorized', '401');
		await h.engine.syncFile('Lists/Home.md');
		expect(h.notices).toHaveLength(1);

		h.provider.calls.length = 0;
		await h.engine.syncFile('Lists/Home.md');
		await vi.advanceTimersByTimeAsync(1_000_000);
		expect(h.provider.calls).toEqual([]);

		// Reset halt and test calendar-missing
		h.engine.resetHalt();
		h.notices.length = 0;
		h.provider.nextError = new CalendarRequestError('calendar-missing', '404');
		await h.engine.syncFile('Lists/Home.md');
		expect(h.notices).toHaveLength(1);
		h.provider.calls.length = 0;
		await vi.advanceTimersByTimeAsync(1_000_000);
		expect(h.provider.calls).toEqual([]);
	});

	test('records 4xx event-refused with notice and continues syncing remaining events', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Bad ⏳ 2026-12-05', '- [ ] Good ⏳ 2026-12-06'));
		h.provider.nextError = new CalendarRequestError('event-refused', '400');
		await h.engine.syncFile('Lists/Home.md');

		expect(h.notices).toEqual(['Calendar server refused reminder "Bad".']);
		expect(h.provider.events.size).toBe(1);
		const rec = loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {};
		expect(Object.values(rec).some((r) => r.summary === 'Bad' && r.refused === true)).toBe(true);
	});

	test('backs off 1m, 5m, 15m with Retry-After, one notice per outage, and dispose clears timers (edge 20)', async () => {
		const h = await createHarness();
		const outageNotice = "Couldn't reach the calendar server. Calendar sync will retry automatically.";
		const expectRetryAt = async (delayMs: number, label: string): Promise<void> => {
			h.provider.calls.length = 0;
			await vi.advanceTimersByTimeAsync(delayMs - 1);
			expect(h.provider.calls, `before ${label}`).toEqual([]);
			await vi.advanceTimersByTimeAsync(1);
			expect(h.provider.calls, `at ${label}`).toEqual(['update:Retry me:normal']);
		};
		h.files.set('Lists/Home.md', listText('- [ ] Retry me ⏳ 2026-12-05'));

		try {
			// Initial outage: 1m, 5m, 15m backoff with one notice for the whole outage
			h.provider.nextError = new CalendarRequestError('transient', '500');
			await h.engine.syncFile('Lists/Home.md');
			expect(h.provider.calls).toEqual(['create:Retry me']);
			expect(h.notices).toEqual([outageNotice]);

			for (const delayMs of [60_000, 300_000, 900_000]) {
				h.provider.nextError = new CalendarRequestError('transient', '500');
				await expectRetryAt(delayMs, `${delayMs}ms`);
				expect(h.notices, `after ${delayMs}ms failure`).toEqual([outageNotice]);
			}

			// Steady 15m cap, then recovery clears the pending timer
			await expectRetryAt(900_000, '15m cap recovery');
			expect(h.provider.events.size).toBe(1);
			expect(h.notices).toEqual([outageNotice]);
			expect(vi.getTimerCount()).toBe(0);

			// Second outage after recovery: notice and backoff reset, Retry-After extends 1m to 120s, and a 30s Retry-After respects the 5m base floor
			h.files.set('Lists/Home.md', listText('- [ ] Retry me ⏳ 2026-12-06'));
			h.provider.nextError = new CalendarRequestError('rate-limited', '429', 120_000);
			await h.engine.syncFile('Lists/Home.md');
			expect(h.notices).toEqual([outageNotice, outageNotice]);

			h.provider.nextError = new CalendarRequestError('rate-limited', '429', 30_000);
			await expectRetryAt(120_000, '120s Retry-After');
			expect(h.notices).toEqual([outageNotice, outageNotice]);

			await expectRetryAt(300_000, '5m base floor over 30s Retry-After');
			expect([...h.provider.events.values()][0]?.day).toBe('2026-12-06');
			expect(h.notices).toEqual([outageNotice, outageNotice]);
			expect(vi.getTimerCount()).toBe(0);

			// Unload cancels any pending retry timer
			h.files.set('Lists/Home.md', listText('- [ ] Retry me ⏳ 2026-12-07'));
			h.provider.nextError = new CalendarRequestError('transient', '500');
			await h.engine.syncFile('Lists/Home.md');
			expect(vi.getTimerCount()).toBe(1);
			h.engine.dispose();
			expect(vi.getTimerCount()).toBe(0);
			h.provider.calls.length = 0;
			await vi.advanceTimersByTimeAsync(1_000_000);
			expect(h.provider.calls).toEqual([]);
		} finally {
			h.engine.dispose();
		}
	});

	test('turnOff deletes calendar before disabling, or keeps enabled when delete fails (edge 25)', async () => {
		const h = await createHarness();
		h.provider.failDeleteCalendar = true;
		const failed = await h.engine.turnOff(true);
		expect(failed).toBe(false);
		expect(isCalendarEnabled(h.app)).toBe(true);
		expect(getChosenCalendar(h.app)).not.toBeNull();

		h.provider.failDeleteCalendar = false;
		const ok = await h.engine.turnOff(true);
		expect(ok).toBe(true);
		expect(isCalendarEnabled(h.app)).toBe(false);
		expect(getChosenCalendar(h.app)).toBeNull();
	});

	test('first sign-in keep mode sets record without sending, and sendAllAgain reconciles', async () => {
		const h = await createHarness({ initRecord: false });
		h.files.set('Lists/Home.md', listText('- [ ] Local item ⏳ 2026-12-05'));
		await h.engine.applyFirstSignIn('keep');
		expect(h.provider.events.size).toBe(0);
		expect(Object.keys(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})).toHaveLength(1);

		await h.engine.sendAllAgain();
		expect(h.provider.events.size).toBe(1);
	});

	test('Google turnOff keeps tokens on failed delete, clears local state on Keep, and uses provider-aware 401 notice', async () => {
		const onTurnOff = vi.fn();
		const h = await createHarness({ onTurnOff });
		setCalendarProvider(h.app, 'google');
		setCalendarTimeZone(h.app, 'Europe/Stockholm');

		// Failed delete does not invoke onTurnOff and preserves local state.
		h.provider.failDeleteCalendar = true;
		expect(await h.engine.turnOff(true)).toBe(false);
		expect(onTurnOff).not.toHaveBeenCalled();
		expect(getCalendarTimeZone(h.app)).toBe('Europe/Stockholm');

		// Keep invokes onTurnOff(deleteCalendar=false) and clears Google local state.
		h.provider.failDeleteCalendar = false;
		expect(await h.engine.turnOff(false)).toBe(true);
		expect(onTurnOff).toHaveBeenCalledWith({ deleteCalendar: false, provider: 'google' });
		expect(getChosenCalendar(h.app)).toBeNull();
		expect(getCalendarTimeZone(h.app)).toBeNull();
		expect(isCalendarEnabled(h.app)).toBe(false);

		// Provider-aware 401 notice for Google.
		const h2 = await createHarness();
		setCalendarProvider(h2.app, 'google');
		h2.files.set('Lists/Home.md', listText('- [ ] Item ⏳ 2026-12-05'));
		h2.provider.nextError = new CalendarRequestError('unauthorized', '401');
		await h2.engine.syncFile('Lists/Home.md');
		expect(h2.notices).toEqual(['Google Calendar sign-in expired. Disconnect and reconnect in PrinceLists settings.']);
	});

	test('editing a non-list note does not cancel outage retry timer for inDoubt events', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Stuck ⏳ 2026-12-05'));
		h.files.set('Notes/Daily.md', '# Ordinary note');
		h.provider.nextError = new CalendarRequestError('transient', '500');
		await h.engine.syncFile('Lists/Home.md');

		// Edit an unrelated note before the 60s retry fires.
		await h.engine.syncFile('Notes/Daily.md');

		// Retry must still fire at 60s and recover Stuck.
		h.provider.calls.length = 0;
		await vi.advanceTimersByTimeAsync(60_000);
		expect(h.provider.calls).toEqual(['update:Stuck:normal']);
		expect(h.provider.events.size).toBe(1);
	});

	test('buildInitialRecord retains >2-day-old server events so ticking them later deletes them', async () => {
		const h = await createHarness({ initRecord: false });
		// Today in harness is 2026-12-04; 2026-11-28 is 6 days past (>2).
		h.files.set('Lists/Home.md', listText('- [ ] Overdue ⏳ 2026-11-28'));
		const id = `pl1-${await sha256('princelists-1\x00Lists/Home.md\x00Overdue\x000')}`;
		h.provider.events.set(id, {
			id,
			summary: 'Overdue',
			day: '2026-11-28',
			time: '09:00',
			atDefaultHour: true,
			description: 'obsidian://open?vault=TestVault&file=Lists%2FHome.md',
			pastDays: 6,
		});

		await h.engine.applyFirstSignIn('send');
		expect(Object.keys(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})).toContain(id);

		// Ticking the overdue item must delete it from the calendar.
		h.files.set('Lists/Home.md', listText('- [x] Overdue ⏳ 2026-11-28'));
		await h.engine.syncFile('Lists/Home.md');
		expect(h.provider.events.has(id)).toBe(false);
	});

	test('runFilesCheck delegates lost null record to runFullCheck and skips onLostRecord when ops are empty', async () => {
		const onLostRecord = vi.fn(async () => 'send' as const);
		const h = await createHarness({ initRecord: false, onLostRecord });
		h.files.set('Lists/Home.md', listText('- [ ] No date'));
		h.files.set('Lists/Other.md', listText('- [ ] Also no date'));

		// Single-file sync with null record must reconcile all vault lists without prompting for 0 diffs.
		await h.engine.syncFile('Lists/Home.md');
		expect(onLostRecord).not.toHaveBeenCalled();
		expect(loadCalendarRecord(h.app)).toEqual({ 'Lists/Home.md': {}, 'Lists/Other.md': {} });
	});

	test('preserves forceDefaultHour across transient failure retries', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Morning ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');

		h.defaultHour = '08:00';
		h.provider.nextError = new CalendarRequestError('transient', '500');
		await h.engine.syncAll({ forceDefaultHour: true });

		h.provider.calls.length = 0;
		await vi.advanceTimersByTimeAsync(60_000);
		expect(h.provider.calls).toEqual(['update:Morning:force']);
	});

	test('retries failed applyFirstSignIn(send) with full server reconciliation to finish orphan deletes', async () => {
		const h = await createHarness({ initRecord: false });
		const orphanId = `pl1-${'b'.repeat(64)}`;
		h.provider.events.set(orphanId, {
			id: orphanId,
			summary: 'Orphan',
			day: '2026-12-05',
			time: '09:00',
			atDefaultHour: true,
			description: '',
			pastDays: 0,
		});
		h.files.set('Lists/Home.md', listText('- [ ] Fresh ⏳ 2026-12-05'));
		h.provider.nextError = new CalendarRequestError('transient', '500');

		await h.engine.sendAllAgain();
		expect(h.provider.events.has(orphanId)).toBe(true);

		await vi.advanceTimersByTimeAsync(59_999);
		expect(h.provider.events.has(orphanId)).toBe(true);
		await vi.advanceTimersByTimeAsync(1);
		expect(h.provider.events.has(orphanId)).toBe(false);
		expect(h.provider.events.size).toBe(1);
	});

	test('sendAllAgain retries full reconciliation when listEvents fails with a transient error', async () => {
		const h = await createHarness();
		const orphanId = `pl1-${'c'.repeat(64)}`;
		h.provider.events.set(orphanId, {
			id: orphanId,
			summary: 'Orphan',
			day: '2026-12-05',
			time: '09:00',
			atDefaultHour: true,
			description: '',
			pastDays: 0,
		});
		h.files.set('Lists/Home.md', listText('- [ ] Fresh ⏳ 2026-12-05'));
		const origList = h.provider.listEvents.bind(h.provider);
		let failOnce = true;
		h.provider.listEvents = async (url) => {
			if (failOnce) {
				failOnce = false;
				throw new CalendarRequestError('transient', '500');
			}
			return origList(url);
		};

		await h.engine.sendAllAgain();
		expect(h.provider.events.has(orphanId)).toBe(true);

		await vi.advanceTimersByTimeAsync(59_999);
		expect(h.provider.events.has(orphanId)).toBe(true);
		await vi.advanceTimersByTimeAsync(1);
		expect(h.provider.events.has(orphanId)).toBe(false);
		expect(h.provider.events.size).toBe(1);
	});

	test('pauseAndDrain clears queued work and waits for an in-flight sync run', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Slow ⏳ 2026-12-05'));
		h.files.set('Lists/Other.md', listText('- [ ] Queued ⏳ 2026-12-05'));
		let releaseCreate!: () => void;
		const origCreate = h.provider.createEvent.bind(h.provider);
		h.provider.createEvent = async (url, ev) => {
			await new Promise<void>((resolve) => { releaseCreate = resolve; });
			return origCreate(url, ev);
		};

		const firstRun = h.engine.syncFile('Lists/Home.md');
		await vi.advanceTimersByTimeAsync(0);
		// Queue a second file while the first is in flight, then pauseAndDrain.
		const queuedRun = h.engine.syncFile('Lists/Other.md');
		let drained = false;
		const drain = h.engine.pauseAndDrain().then(() => { drained = true; });
		await vi.advanceTimersByTimeAsync(0);
		expect(drained).toBe(false);

		releaseCreate();
		await Promise.all([firstRun, queuedRun, drain]);
		expect(drained).toBe(true);
		// Only the in-flight file was created; the queued file was cleared before running.
		expect(h.provider.events.size).toBe(1);
	});

	test('queues sendAllAgain behind an open lost-record prompt without deadlocking', async () => {
		let resolvePrompt!: (choice: 'send' | 'keep') => void;
		const h = await createHarness({
			initRecord: false,
			onLostRecord: () => new Promise<'send' | 'keep'>((resolve) => { resolvePrompt = resolve; }),
		});
		h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));

		const fullCheck = h.engine.syncAll();
		await vi.advanceTimersByTimeAsync(0);
		let sendAllDone = false;
		const sendAll = h.engine.sendAllAgain().then(() => { sendAllDone = true; });
		await vi.advanceTimersByTimeAsync(0);
		expect(sendAllDone).toBe(false);

		resolvePrompt('keep');
		await Promise.all([fullCheck, sendAll]);
		expect(sendAllDone).toBe(true);
		expect(h.provider.events.size).toBe(1);
	});

	test('pushes pending forceDefaultHour update when pendingFullReconcile retries', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Morning ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');

		const origList = h.provider.listEvents.bind(h.provider);
		let failOnce = true;
		h.provider.listEvents = async (url) => {
			if (failOnce) {
				failOnce = false;
				throw new CalendarRequestError('transient', '500');
			}
			return origList(url);
		};

		await h.engine.sendAllAgain();
		h.defaultHour = '08:00';
		h.provider.nextError = new CalendarRequestError('transient', '500');
		await h.engine.syncAll({ forceDefaultHour: true });

		h.provider.calls.length = 0;
		await vi.advanceTimersByTimeAsync(300_000);
		expect(h.provider.calls).toContain('update:Morning:force');
	});

	test('editing an unrelated note while pendingFullReconcile is set does not cancel the 60s retry timer', async () => {
		const h = await createHarness();
		const orphanId = `pl1-${'e'.repeat(64)}`;
		h.provider.events.set(orphanId, {
			id: orphanId,
			summary: 'Orphan',
			day: '2026-12-05',
			time: '09:00',
			atDefaultHour: true,
			description: '',
			pastDays: 0,
		});
		h.files.set('Notes/Daily.md', '# Ordinary note');
		const origList = h.provider.listEvents.bind(h.provider);
		let failOnce = true;
		h.provider.listEvents = async (url) => {
			if (failOnce) {
				failOnce = false;
				throw new CalendarRequestError('transient', '500');
			}
			return origList(url);
		};

		await h.engine.sendAllAgain();
		await h.engine.syncFile('Notes/Daily.md');

		await vi.advanceTimersByTimeAsync(59_999);
		expect(h.provider.events.has(orphanId)).toBe(true);
		await vi.advanceTimersByTimeAsync(1);
		expect(h.provider.events.has(orphanId)).toBe(false);
	});

	test('turnOff while onLostRecord is pending aborts without writing record or events', async () => {
		let resolvePrompt!: (choice: 'send' | 'keep') => void;
		const h = await createHarness({
			initRecord: false,
			onLostRecord: () => new Promise<'send' | 'keep'>((resolve) => { resolvePrompt = resolve; }),
		});
		h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));

		const fullCheck = h.engine.syncAll();
		await vi.advanceTimersByTimeAsync(0);
		const turningOff = h.engine.turnOff(false);
		await vi.advanceTimersByTimeAsync(0);
		resolvePrompt('send');
		await Promise.all([fullCheck, turningOff]);

		expect(h.provider.events.size).toBe(0);
		expect(loadCalendarRecord(h.app)).toBeNull();
	});

	describe('abort on disconnect and unload', () => {
		const pauseFirst = <Args extends unknown[], R>(fn: (...args: Args) => Promise<R>) => {
			let release!: () => void;
			let calls = 0;
			const wrapped = async (...args: Args): Promise<R> => {
				calls++;
				if (calls === 1) await new Promise<void>((resolve) => { release = resolve; });
				return fn(...args);
			};
			return { wrapped, release: () => release(), getCalls: () => calls };
		};

		const expectNoRetry = async (h: Harness): Promise<void> => {
			h.provider.calls.length = 0;
			await vi.advanceTimersByTimeAsync(1_000_000);
			expect(h.provider.calls).toEqual([]);
		};

		const reloadEngine = (h: Harness): CalendarSyncEngine => new CalendarSyncEngine({
			app: h.app,
			getDefaultHour: () => h.defaultHour,
			createProvider: () => h.provider,
			notify: (msg) => h.notices.push(msg),
			hash: sha256,
			now: () => new Date(2026, 11, 4, 10, 0),
		});

		test('turnOff stops a multi-op sync after the in-flight op finishes without sending remaining ops', async () => {
			const h = await createHarness();
			h.files.set('Lists/A.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06', '- [ ] Third ⏳ 2026-12-07'));
			h.files.set('Lists/B.md', listText('- [ ] Fourth ⏳ 2026-12-08'));
			const gate = pauseFirst(h.provider.createEvent.bind(h.provider));
			h.provider.createEvent = gate.wrapped;

			const sync = h.engine.syncAll();
			await vi.advanceTimersByTimeAsync(0);
			let turnedOff = false;
			const off = h.engine.turnOff(false).then((ok) => { turnedOff = true; return ok; });
			await vi.advanceTimersByTimeAsync(0);
			expect(turnedOff).toBe(false);

			gate.release();
			const [, ok] = await Promise.all([sync, off]);
			expect(ok).toBe(true);
			expect(h.provider.calls).toEqual(['create:First']);
			expect(isCalendarEnabled(h.app)).toBe(false);
			expect(loadCalendarRecord(h.app)).toBeNull();
			await expectNoRetry(h);
		});

		test('failed turnOff(true) after aborting a multi-op sync leaves in-flight op inDoubt and unsent ops for the next check', async () => {
			const h = await createHarness();
			h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06', '- [ ] Third ⏳ 2026-12-07'));
			h.provider.failDeleteCalendar = true;
			const gate = pauseFirst(h.provider.createEvent.bind(h.provider));
			h.provider.createEvent = gate.wrapped;

			const sync = h.engine.syncFile('Lists/Home.md');
			await vi.advanceTimersByTimeAsync(0);
			const off = h.engine.turnOff(true);
			await vi.advanceTimersByTimeAsync(0);
			gate.release();
			const [, ok] = await Promise.all([sync, off]);

			expect(ok).toBe(false);
			expect(h.provider.calls).toEqual(['create:First', 'deleteCalendar']);
			expect(Object.values(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})).toMatchObject([{ summary: 'First', inDoubt: true }]);
			await expectNoRetry(h);

			await h.engine.syncAll();
			expect(h.provider.calls).toEqual(['update:First:normal', 'create:Second', 'create:Third']);
			expect(h.provider.events.size).toBe(3);
			const settled = Object.values(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {});
			expect(settled).toHaveLength(3);
			expect(settled.some((ev) => ev.inDoubt)).toBe(false);
		});

		test('dispose stops a multi-op sync after the in-flight op with no post-unload writes, notices, or retries', async () => {
			const h = await createHarness();
			h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06', '- [ ] Third ⏳ 2026-12-07'));
			const gate = pauseFirst(h.provider.createEvent.bind(h.provider));
			h.provider.createEvent = gate.wrapped;
			const saveSpy = vi.spyOn(h.app, 'saveLocalStorage');

			const sync = h.engine.syncFile('Lists/Home.md');
			await vi.advanceTimersByTimeAsync(0);
			saveSpy.mockClear();
			h.engine.dispose();
			gate.release();
			await sync;

			expect(h.provider.calls).toEqual(['create:First']);
			expect(saveSpy).not.toHaveBeenCalled();
			expect(h.notices).toEqual([]);
			expect(Object.values(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})).toMatchObject([{ summary: 'First', inDoubt: true }]);
			await expectNoRetry(h);

			await reloadEngine(h).syncAll();
			expect(h.provider.calls).toEqual(['update:First:normal', 'create:Second', 'create:Third']);
			expect(h.provider.events.size).toBe(3);
		});

		test('dispose while an in-flight op fails suppresses record writes, notices, retries, and remaining ops', async () => {
			for (const err of [
				new CalendarRequestError('event-refused', '400'),
				new CalendarRequestError('transient', '500'),
			]) {
				const h = await createHarness();
				h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06'));
				let rejectFirst!: (reason: unknown) => void;
				h.provider.createEvent = async (_url, ev) => {
					h.provider.calls.push(`create:${ev.summary}`);
					if (h.provider.calls.length === 1) await new Promise<void>((_resolve, reject) => { rejectFirst = reject; });
				};
				const saveSpy = vi.spyOn(h.app, 'saveLocalStorage');

				const sync = h.engine.syncFile('Lists/Home.md');
				await vi.advanceTimersByTimeAsync(0);
				saveSpy.mockClear();
				h.engine.dispose();
				rejectFirst(err);
				await sync;

				expect(h.provider.calls).toEqual(['create:First']);
				expect(saveSpy).not.toHaveBeenCalled();
				expect(h.notices).toEqual([]);
				await expectNoRetry(h);
			}
		});

		test('dispose mid-applyFirstSignIn stops remaining ops and returns false without writes or retries', async () => {
			const h = await createHarness({ initRecord: false });
			h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06', '- [ ] Third ⏳ 2026-12-07'));
			const gate = pauseFirst(h.provider.createEvent.bind(h.provider));
			h.provider.createEvent = gate.wrapped;
			const saveSpy = vi.spyOn(h.app, 'saveLocalStorage');

			const apply = h.engine.applyFirstSignIn('send');
			await vi.advanceTimersByTimeAsync(0);
			saveSpy.mockClear();
			h.engine.dispose();
			gate.release();
			expect(await apply).toBe(false);
			expect(h.provider.calls).toEqual(['listEvents', 'create:First']);
			expect(saveSpy).not.toHaveBeenCalled();
			expect(h.notices).toEqual([]);
			expect(Object.values(loadCalendarRecord(h.app)?.['Lists/Home.md'] ?? {})).toMatchObject([{ summary: 'First', inDoubt: true }]);
			await expectNoRetry(h);
		});

		test('turnOff mid-applyFirstSignIn stops remaining ops, returns false, and clears storage without retries', async () => {
			const h = await createHarness({ initRecord: false });
			h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06'));
			const gate = pauseFirst(h.provider.createEvent.bind(h.provider));
			h.provider.createEvent = gate.wrapped;

			const apply = h.engine.applyFirstSignIn('send');
			await vi.advanceTimersByTimeAsync(0);
			const off = h.engine.turnOff(false);
			await vi.advanceTimersByTimeAsync(0);
			gate.release();
			const [applied, turnedOff] = await Promise.all([apply, off]);
			expect(applied).toBe(false);
			expect(turnedOff).toBe(true);
			expect(h.provider.calls).toEqual(['listEvents', 'create:First']);
			expect(loadCalendarRecord(h.app)).toBeNull();
			await expectNoRetry(h);
		});

		test('dispose mid-applyFirstSignIn during calendar switch rolls back cleanly without retries', async () => {
			const h = await createHarness();
			h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06'));
			await h.engine.syncFile('Lists/Home.md');
			const recordBeforeSwitch = structuredClone(loadCalendarRecord(h.app));
			const chosenBeforeSwitch = getChosenCalendar(h.app);
			const newCalls: string[] = [];
			const gate = pauseFirst(async (_url: string, ev: DesiredEvent) => { newCalls.push(`create:${ev.summary}`); });
			const newProvider: CalendarProvider = {
				discover: vi.fn(async () => {}),
				listPrinceListsCalendars: vi.fn(async () => [{ url: 'https://cal2.example.com/princelists-2/', id: 'princelists-2', displayName: 'PL 2' }]),
				createCalendar: vi.fn(), deleteCalendar: vi.fn(), calendarExists: vi.fn(async () => true),
				listEvents: vi.fn(async () => []), createEvent: gate.wrapped, updateEvent: vi.fn(), deleteEvent: vi.fn(),
			};

			const notices: string[] = [];
			const connectPromise = connectCalendarProvider({ app: h.app, syncEngine: h.engine, provider: newProvider, providerPreset: 'fastmail', notify: (msg) => notices.push(msg) });
			await vi.advanceTimersByTimeAsync(0);
			h.engine.dispose();
			gate.release();
			expect(await connectPromise).toBe(false);
			expect(newCalls).toEqual(['create:First']);
			expect(notices).toEqual([]);
			expect(loadCalendarRecord(h.app)).toEqual(recordBeforeSwitch);
			expect(getChosenCalendar(h.app)).toEqual(chosenBeforeSwitch);
			await expectNoRetry(h);
		});

		test('dispose during inspectFirstSignIn marks inspection aborted and connectCalendarProvider bails out without modal, writes, or notices', async () => {
			for (const phase of ['read', 'listEvents'] as const) {
				vi.mocked(askFirstSignInDiff).mockClear();
				const h = await createHarness();
				setCalendarProvider(h.app, 'google');
				setCalendarTimeZone(h.app, 'Europe/Stockholm');
				h.files.set('Lists/A.md', listText('- [ ] First ⏳ 2026-12-05'));
				h.files.set('Lists/B.md', listText('- [ ] Second ⏳ 2026-12-06'));
				const notices: string[] = [];
				const phases: string[] = [];
				const readGate = pauseFirst(h.app.vault.cachedRead.bind(h.app.vault));
				const listGate = pauseFirst(async (): Promise<ServerEventSummary[]> => []);
				const listEventsSpy = vi.fn(async (): Promise<ServerEventSummary[]> => []);
				if (phase === 'read') h.app.vault.cachedRead = readGate.wrapped;
				const newProvider: CalendarProvider = {
					discover: vi.fn(async () => {}),
					listPrinceListsCalendars: vi.fn(async () => [{ url: 'https://cal2.example.com/princelists-2/', id: 'princelists-2', displayName: 'PL 2' }]),
					createCalendar: vi.fn(), deleteCalendar: vi.fn(), calendarExists: vi.fn(async () => true),
					listEvents: phase === 'listEvents' ? listGate.wrapped : listEventsSpy,
					createEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(),
				};
				const saveSpy = vi.spyOn(h.app, 'saveLocalStorage');

				const connectPromise = connectCalendarProvider({
					app: h.app, syncEngine: h.engine, provider: newProvider, providerPreset: 'google',
					onPhase: (p) => phases.push(p), notify: (msg) => notices.push(msg),
				});
				await vi.advanceTimersByTimeAsync(0);
				saveSpy.mockClear();
				h.engine.dispose();
				if (phase === 'read') readGate.release();
				else listGate.release();

				expect(await connectPromise).toBe(false);
				expect(askFirstSignInDiff).not.toHaveBeenCalled();
				expect(phases).toEqual([]);
				expect(notices).toEqual([]);
				expect(saveSpy).not.toHaveBeenCalled();
				expect(getCalendarTimeZone(h.app)).toBe('Europe/Stockholm');
				if (phase === 'read') expect(listEventsSpy).not.toHaveBeenCalled();
			}
		});

		test('turnOff racing inspectFirstSignIn marks inspection aborted so applyFirstSignIn refuses it after turnOff completes', async () => {
			const h = await createHarness();
			h.files.set('Lists/A.md', listText('- [ ] Pay rent ⏳ 2026-12-05'));
			h.files.set('Lists/B.md', listText('- [ ] Doctor ⏳ 2026-12-06'));
			const readGate = pauseFirst(h.app.vault.cachedRead.bind(h.app.vault));
			h.app.vault.cachedRead = readGate.wrapped;

			const inspectPromise = h.engine.inspectFirstSignIn();
			await vi.advanceTimersByTimeAsync(0);
			expect(await h.engine.turnOff(false)).toBe(true);
			readGate.release();
			const inspection = await inspectPromise;

			expect(inspection.aborted).toBe(true);
			expect(h.provider.calls).toEqual([]);
			expect(await h.engine.applyFirstSignIn('send', inspection, h.provider, { url: 'https://cal/1/', id: 'c1', name: 'PL' })).toBe(false);
			expect(loadCalendarRecord(h.app)).toBeNull();
		});

		test('dispose while turnOff waits in pauseAndDrain aborts before deleting calendar, running onTurnOff, or clearing storage', async () => {
			const onTurnOff = vi.fn();
			const h = await createHarness({ onTurnOff });
			h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06'));
			const gate = pauseFirst(h.provider.createEvent.bind(h.provider));
			h.provider.createEvent = gate.wrapped;
			const saveSpy = vi.spyOn(h.app, 'saveLocalStorage');

			const sync = h.engine.syncFile('Lists/Home.md');
			await vi.advanceTimersByTimeAsync(0);
			const off = h.engine.turnOff(true);
			await vi.advanceTimersByTimeAsync(0);
			saveSpy.mockClear();
			h.engine.dispose();
			gate.release();
			const [, ok] = await Promise.all([sync, off]);

			expect(ok).toBe(false);
			expect(h.provider.calls).toEqual(['create:First']);
			expect(onTurnOff).not.toHaveBeenCalled();
			expect(saveSpy).not.toHaveBeenCalled();
			expect(isCalendarEnabled(h.app)).toBe(true);
		});

		test('dispose during file read in runFilesCheck aborts without writing record or calling provider', async () => {
			const h = await createHarness();
			h.files.set('Lists/Empty.md', listText('- [ ] No date'));
			h.files.set('Lists/Dated.md', listText('- [ ] Task ⏳ 2026-12-05'));
			const readGate = pauseFirst(h.app.vault.cachedRead.bind(h.app.vault));
			h.app.vault.cachedRead = readGate.wrapped;
			const saveSpy = vi.spyOn(h.app, 'saveLocalStorage');

			const sync = h.engine.syncAll();
			await vi.advanceTimersByTimeAsync(0);
			saveSpy.mockClear();
			h.engine.dispose();
			readGate.release();
			await sync;
			expect(saveSpy).not.toHaveBeenCalled();
			expect(h.provider.calls).toEqual([]);
			expect(h.notices).toEqual([]);
		});

		test('dispose during multi-op delete stops remaining deletes and preserves record for reload', async () => {
			const h = await createHarness();
			h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06'));
			await h.engine.syncFile('Lists/Home.md');
			const [firstId, secondId] = [...h.provider.events.keys()] as [string, string];
			h.provider.calls.length = 0;
			h.files.set('Lists/Home.md', '# Plain note');
			const delGate = pauseFirst(h.provider.deleteEvent.bind(h.provider));
			h.provider.deleteEvent = delGate.wrapped;
			const saveSpy = vi.spyOn(h.app, 'saveLocalStorage');

			const sync = h.engine.syncFile('Lists/Home.md');
			await vi.advanceTimersByTimeAsync(0);
			saveSpy.mockClear();
			h.engine.dispose();
			delGate.release();
			await sync;
			expect(h.provider.calls).toEqual([`delete:${firstId}`]);
			expect(saveSpy).not.toHaveBeenCalled();
			expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[firstId]?.inDoubt).toBe(true);
			expect(loadCalendarRecord(h.app)?.['Lists/Home.md']?.[secondId]).toBeDefined();

			h.provider.calls.length = 0;
			await reloadEngine(h).syncAll();
			expect(h.provider.calls).toEqual([`delete:${firstId}`, `delete:${secondId}`]);
			expect(loadCalendarRecord(h.app)?.['Lists/Home.md']).toBeUndefined();
		});

		test('dispose during sendAllAgain file scan skips remaining reads and listEvents', async () => {
			const h = await createHarness();
			h.files.set('Lists/A.md', listText('- [ ] First ⏳ 2026-12-05'));
			h.files.set('Lists/B.md', listText('- [ ] Second ⏳ 2026-12-06'));
			const inspectGate = pauseFirst(h.app.vault.cachedRead.bind(h.app.vault));
			h.app.vault.cachedRead = inspectGate.wrapped;

			const send = h.engine.sendAllAgain();
			await vi.advanceTimersByTimeAsync(0);
			h.engine.dispose();
			inspectGate.release();
			await send;
			expect(inspectGate.getCalls()).toBe(1);
			expect(h.provider.calls).toEqual([]);
		});

		test('turnOff while sendAllAgain listEvents rejects suppresses notices and retries', async () => {
			const h = await createHarness();
			h.files.set('Lists/A.md', listText('- [ ] First ⏳ 2026-12-05'));
			let rejectList!: (err: unknown) => void;
			h.provider.listEvents = async () => {
				h.provider.calls.push('listEvents');
				return await new Promise<ServerEventSummary[]>((_resolve, reject) => { rejectList = reject; });
			};

			const send = h.engine.sendAllAgain();
			await vi.advanceTimersByTimeAsync(0);
			const off = h.engine.turnOff(false);
			await vi.advanceTimersByTimeAsync(0);
			rejectList(new CalendarRequestError('transient', '500'));
			expect((await Promise.all([send, off]))[1]).toBe(true);
			expect(h.provider.calls).toEqual(['listEvents']);
			expect(h.notices).toEqual([]);
			await expectNoRetry(h);
		});

		test('turnOff racing completeGoogleAuthCallback does not resurrect wiped tokens, timezone, or record', async () => {
			for (const phase of ['inspect', 'pauseAndDrain', 'apply'] as const) {
				const h = await createHarness();
				setCalendarProvider(h.app, 'google');
				setCalendarTimeZone(h.app, 'Europe/Stockholm');
				h.app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-old');
				h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06'));
				await h.engine.syncFile('Lists/Home.md');
				h.provider.calls.length = 0;

				const notices: string[] = [];
				const tokenManager = { clear: vi.fn() } as unknown as GoogleTokenManager;
				const authFlow = {
					matchesPendingState: vi.fn(() => true),
					handleCallback: vi.fn(async () => {
						h.app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-new');
						return { ok: true as const };
					}),
				} as unknown as GoogleAuthFlow;
				const listGate = pauseFirst(async (): Promise<ServerEventSummary[]> => []);
				const createGate = pauseFirst(async (_url: string, _ev: DesiredEvent) => {});
				const newProvider: CalendarProvider = {
					discover: vi.fn(async () => {}),
					listPrinceListsCalendars: vi.fn(async () => [
						{ url: 'https://cal2.example.com/princelists-2/', id: 'princelists-2', displayName: 'PL 2' },
					]),
					createCalendar: vi.fn(), deleteCalendar: vi.fn(), calendarExists: vi.fn(async () => true),
					listEvents: phase === 'inspect' ? listGate.wrapped : vi.fn(async () => []),
					createEvent: phase === 'apply' ? createGate.wrapped : vi.fn(async () => {}),
					updateEvent: vi.fn(), deleteEvent: vi.fn(),
				};

				let activeSync: Promise<void> | null = null;
				let releaseSyncGate: (() => void) | null = null;
				if (phase === 'pauseAndDrain') {
					h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06', '- [ ] Third ⏳ 2026-12-07'));
					const syncGate = pauseFirst(h.provider.createEvent.bind(h.provider));
					releaseSyncGate = syncGate.release;
					h.provider.createEvent = syncGate.wrapped;
					activeSync = h.engine.syncFile('Lists/Home.md');
					await vi.advanceTimersByTimeAsync(0);
				}

				const callbackPromise = completeGoogleAuthCallback({
					app: h.app, syncEngine: h.engine, authFlow, tokenManager,
					params: { code: 'c', state: 's' },
					providerFactory: () => newProvider,
					notify: (msg) => notices.push(msg),
				});
				await vi.advanceTimersByTimeAsync(0);

				if (phase === 'inspect') {
					expect(await h.engine.turnOff(false)).toBe(true);
					listGate.release();
				} else if (phase === 'pauseAndDrain') {
					const offPromise = h.engine.turnOff(false);
					await vi.advanceTimersByTimeAsync(0);
					releaseSyncGate?.();
					expect((await Promise.all([activeSync, offPromise]))[1]).toBe(true);
				} else {
					const offPromise = h.engine.turnOff(false);
					await vi.advanceTimersByTimeAsync(0);
					createGate.release();
					expect(await offPromise).toBe(true);
				}

				expect(await callbackPromise).toBe(false);
				expect(isCalendarEnabled(h.app)).toBe(false);
				expect(loadCalendarRecord(h.app)).toBeNull();
				expect(getCalendarTimeZone(h.app)).toBeNull();
				expect(getGoogleRefreshToken(h.app)).toBeNull();
				expect(notices).toEqual(['Signing in to Google Calendar…']);
			}
		});

		test('dispose during inspectFirstSignIn rejection or pre-inspection steps aborts without notices or createCalendar', async () => {
			// inspectFirstSignIn after dispose returns aborted even when storage has no chosen calendar.
			const hDisposed = await createHarness({ enabled: false, initRecord: false });
			setChosenCalendar(hDisposed.app, null);
			hDisposed.engine.dispose();
			expect((await hDisposed.engine.inspectFirstSignIn()).aborted).toBe(true);

			// Rejected listEvents after dispose returns false from direct applyFirstSignIn instead of rejecting.
			const hReject = await createHarness({ initRecord: false });
			hReject.files.set('Lists/A.md', listText('- [ ] Task ⏳ 2026-12-05'));
			let rejectList!: (err: unknown) => void;
			hReject.provider.listEvents = async () => await new Promise<ServerEventSummary[]>((_r, reject) => { rejectList = reject; });
			const applyPromise = hReject.engine.applyFirstSignIn('send');
			await vi.advanceTimersByTimeAsync(0);
			hReject.engine.dispose();
			rejectList(new CalendarRequestError('transient', '500'));
			expect(await applyPromise).toBe(false);
			expect(hReject.notices).toEqual([]);
			await expectNoRetry(hReject);

			// Pre-inspection dispose stops before createCalendar and suppresses discover rejections.
			const hConnect = await createHarness({ enabled: false, initRecord: false });
			const listGate = pauseFirst(async () => []);
			const createCalSpy = vi.fn(async () => ({ url: 'https://cal/new/', id: 'new', displayName: 'New' }));
			const notices: string[] = [];
			const connectA = connectCalendarProvider({
				app: hConnect.app, syncEngine: hConnect.engine, providerPreset: 'icloud',
				notify: (msg) => notices.push(msg),
				provider: {
					discover: vi.fn(async () => {}), listPrinceListsCalendars: listGate.wrapped,
					createCalendar: createCalSpy, deleteCalendar: vi.fn(), calendarExists: vi.fn(async () => true),
					listEvents: vi.fn(async () => []), createEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(),
				},
			});
			await vi.advanceTimersByTimeAsync(0);
			hConnect.engine.dispose();
			listGate.release();
			expect(await connectA).toBe(false);
			expect(createCalSpy).not.toHaveBeenCalled();
			expect(notices).toEqual([]);

			const hDiscover = await createHarness({ enabled: false, initRecord: false });
			let rejectDiscover!: (err: unknown) => void;
			const discoverNotices: string[] = [];
			const connectB = connectCalendarProvider({
				app: hDiscover.app, syncEngine: hDiscover.engine, providerPreset: 'icloud',
				notify: (msg) => discoverNotices.push(msg),
				provider: {
					discover: async () => await new Promise<void>((_r, reject) => { rejectDiscover = reject; }),
					listPrinceListsCalendars: vi.fn(async () => []), createCalendar: vi.fn(),
					deleteCalendar: vi.fn(), calendarExists: vi.fn(async () => true),
					listEvents: vi.fn(async () => []), createEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(),
				},
			});
			await vi.advanceTimersByTimeAsync(0);
			hDiscover.engine.dispose();
			rejectDiscover(new CalendarRequestError('transient', 'offline'));
			expect(await connectB).toBe(false);
			expect(discoverNotices).toEqual([]);
		});

		test('dispose during turnOff deleteCalendar or Google revoke stops subsequent teardown, notices, and storage writes', async () => {
			const onTurnOff = vi.fn();
			const h = await createHarness({ onTurnOff });
			const delGate = pauseFirst(h.provider.deleteCalendar.bind(h.provider));
			h.provider.deleteCalendar = delGate.wrapped;
			const saveSpy = vi.spyOn(h.app, 'saveLocalStorage');

			const off = h.engine.turnOff(true);
			await vi.advanceTimersByTimeAsync(0);
			saveSpy.mockClear();
			h.engine.dispose();
			delGate.release();

			expect(await off).toBe(false);
			expect(onTurnOff).not.toHaveBeenCalled();
			expect(saveSpy).not.toHaveBeenCalled();
			expect(isCalendarEnabled(h.app)).toBe(true);

			// disconnectGoogleAccount suppresses notices and storage writes when disposed mid-revoke.
			const hGoogle = await createHarness();
			setCalendarProvider(hGoogle.app, 'google');
			setCalendarTimeZone(hGoogle.app, 'Europe/Stockholm');
			hGoogle.app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-live');
			const clearSpy = vi.fn();
			const tokenManager = { clear: clearSpy } as unknown as GoogleTokenManager;
			const revokeGate = pauseFirst(async (_token: string) => false);
			const googleSaveSpy = vi.spyOn(hGoogle.app, 'saveLocalStorage');
			const googleSecretSpy = vi.spyOn(hGoogle.app.secretStorage, 'setSecret');
			const notices: string[] = [];

			const disc = disconnectGoogleAccount({
				app: hGoogle.app, tokenManager, deleteCalendar: true,
				revokeFn: revokeGate.wrapped,
				notify: (msg) => notices.push(msg),
				isDisposed: () => hGoogle.engine.isDisposed(),
			});
			await vi.advanceTimersByTimeAsync(0);
			googleSaveSpy.mockClear();
			googleSecretSpy.mockClear();
			hGoogle.engine.dispose();
			revokeGate.release();
			await disc;

			expect(clearSpy).toHaveBeenCalledTimes(1);
			expect(notices).toEqual([]);
			expect(googleSaveSpy).not.toHaveBeenCalled();
			expect(googleSecretSpy).not.toHaveBeenCalled();
		});

		test('failed turnOff(true) preserves pendingFullReconcile and pendingForceDefaultHour for the next check', async () => {
			// 1. Aborted sendAllAgain keeps pendingFullReconcile so server-only orphans are still deleted later.
			const hOrphan = await createHarness();
			const orphanId = `pl1-${'a'.repeat(64)}`;
			hOrphan.files.set('Lists/Home.md', listText('- [ ] Keep me ⏳ 2026-12-05'));
			hOrphan.provider.events.set(orphanId, {
				id: orphanId, summary: 'Orphan', day: '2026-12-06', time: '09:00',
				atDefaultHour: true, description: '', pastDays: -2,
			});
			hOrphan.provider.failDeleteCalendar = true;
			const createGate = pauseFirst(hOrphan.provider.createEvent.bind(hOrphan.provider));
			hOrphan.provider.createEvent = createGate.wrapped;

			const send = hOrphan.engine.sendAllAgain();
			await vi.advanceTimersByTimeAsync(0);
			const offOrphan = hOrphan.engine.turnOff(true);
			await vi.advanceTimersByTimeAsync(0);
			createGate.release();
			expect((await Promise.all([send, offOrphan]))[1]).toBe(false);
			expect(hOrphan.provider.events.has(orphanId)).toBe(true);
			await expectNoRetry(hOrphan);

			hOrphan.provider.calls.length = 0;
			await hOrphan.engine.syncAll();
			expect(hOrphan.provider.calls).toContain('listEvents');
			expect(hOrphan.provider.calls).toContain(`delete:${orphanId}`);
			expect(hOrphan.provider.events.has(orphanId)).toBe(false);

			// 2. Aborted forceDefaultHour sync keeps pendingForceDefaultHour for the next syncAll.
			const hHour = await createHarness();
			hHour.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06'));
			await hHour.engine.syncAll();
			hHour.provider.calls.length = 0;
			hHour.defaultHour = '08:00';
			hHour.provider.failDeleteCalendar = true;
			const updateGate = pauseFirst(hHour.provider.updateEvent.bind(hHour.provider));
			hHour.provider.updateEvent = updateGate.wrapped;

			const forceSync = hHour.engine.syncAll({ forceDefaultHour: true });
			await vi.advanceTimersByTimeAsync(0);
			const offHour = hHour.engine.turnOff(true);
			await vi.advanceTimersByTimeAsync(0);
			updateGate.release();
			expect((await Promise.all([forceSync, offHour]))[1]).toBe(false);
			expect(hHour.provider.calls).toEqual(['update:First:force', 'deleteCalendar']);
			await expectNoRetry(hHour);

			hHour.provider.calls.length = 0;
			await hHour.engine.syncAll();
			expect(hHour.provider.calls).toEqual(['update:First:force', 'update:Second:force']);
		});

		test('rollback waits for in-flight turnOff(true) deleteCalendar and skips onPhase idle on dispose', async () => {
			for (const deleteSucceeds of [true, false]) {
				const h = await createHarness();
				setCalendarProvider(h.app, 'google');
				setCalendarTimeZone(h.app, 'Europe/Stockholm');
				h.app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-old');
				h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05'));
				await h.engine.syncFile('Lists/Home.md');
				h.provider.calls.length = 0;
				if (!deleteSucceeds) {
					h.provider.failDeleteCalendar = true;
					h.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Recovery ⏳ 2026-12-06'));
				}
				const delGate = pauseFirst(h.provider.deleteCalendar.bind(h.provider));
				h.provider.deleteCalendar = delGate.wrapped;

				const clearSpy = vi.fn();
				const tokenManager = { clear: clearSpy } as unknown as GoogleTokenManager;
				const authFlow = {
					matchesPendingState: vi.fn(() => true),
					handleCallback: vi.fn(async () => {
						h.app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-new');
						return { ok: true as const };
					}),
				} as unknown as GoogleAuthFlow;
				const createGate = pauseFirst(async (_url: string, _ev: DesiredEvent) => {});
				const newProvider: CalendarProvider = {
					discover: vi.fn(async () => {}),
					listPrinceListsCalendars: vi.fn(async () => [
						{ url: 'https://cal2.example.com/princelists-2/', id: 'princelists-2', displayName: 'PL 2' },
					]),
					createCalendar: vi.fn(), deleteCalendar: vi.fn(), calendarExists: vi.fn(async () => true),
					listEvents: vi.fn(async () => []), createEvent: createGate.wrapped,
					updateEvent: vi.fn(), deleteEvent: vi.fn(),
				};
				const phases: string[] = [];

				let callbackSettled = false;
				const callbackPromise = completeGoogleAuthCallback({
					app: h.app, syncEngine: h.engine, authFlow, tokenManager,
					params: { code: 'c', state: 's' },
					providerFactory: () => newProvider,
					onPhase: (p) => phases.push(p),
					notify: () => {},
				}).then((ok) => { callbackSettled = true; return ok; });
				await vi.advanceTimersByTimeAsync(0);

				const offPromise = h.engine.turnOff(true);
				await vi.advanceTimersByTimeAsync(0);
				createGate.release();
				await vi.advanceTimersByTimeAsync(0);

				// While deleteCalendar is still in flight, rollback waits instead of writing tokens or dropping recovery sync.
				expect(callbackSettled).toBe(false);
				expect(clearSpy).not.toHaveBeenCalled();

				delGate.release();
				const [turnedOff, connected] = await Promise.all([offPromise, callbackPromise]);
				await vi.advanceTimersByTimeAsync(0);

				expect(turnedOff).toBe(deleteSucceeds);
				expect(connected).toBe(false);
				expect(phases[phases.length - 1]).toBe('idle');
				if (deleteSucceeds) {
					expect(isCalendarEnabled(h.app)).toBe(false);
					expect(loadCalendarRecord(h.app)).toBeNull();
					expect(getCalendarTimeZone(h.app)).toBeNull();
					expect(getGoogleRefreshToken(h.app)).toBeNull();
					expect(h.provider.calls).toEqual(['deleteCalendar']);
				} else {
					expect(isCalendarEnabled(h.app)).toBe(true);
					expect(getCalendarTimeZone(h.app)).toBe('Europe/Stockholm');
					expect(getGoogleRefreshToken(h.app)).toBe('rt-old');
					expect(h.provider.calls).toContain('create:Recovery');
				}
			}

			// dispose during completeGoogleAuthCallback suppresses the finally onPhase('idle') callback.
			const hDisposed = await createHarness({ enabled: false, initRecord: false });
			const callbackGate = pauseFirst(async () => ({ ok: false as const, reason: 'failed' as const }));
			const authFlow = {
				matchesPendingState: vi.fn(() => true),
				handleCallback: callbackGate.wrapped,
			} as unknown as GoogleAuthFlow;
			const phases: string[] = [];
			const cb = completeGoogleAuthCallback({
				app: hDisposed.app, syncEngine: hDisposed.engine, authFlow,
				tokenManager: { clear: vi.fn() } as unknown as GoogleTokenManager,
				params: { code: 'c', state: 's' },
				onPhase: (p) => phases.push(p),
				notify: () => {},
			});
			await vi.advanceTimersByTimeAsync(0);
			hDisposed.engine.dispose();
			callbackGate.release();
			expect(await cb).toBe(false);
			expect(phases).toEqual(['connecting']);
		});

		test('concurrent turnOff calls coalesce onto the active disconnect promise', async () => {
			const onTurnOff = vi.fn();
			const h = await createHarness({ onTurnOff });
			const delGate = pauseFirst(h.provider.deleteCalendar.bind(h.provider));
			h.provider.deleteCalendar = delGate.wrapped;

			let waitDone = false;
			const firstOff = h.engine.turnOff(true);
			await vi.advanceTimersByTimeAsync(0);
			const secondOff = h.engine.turnOff(false);
			const waitPromise = h.engine.waitForTurnOff().then(() => { waitDone = true; });
			await vi.advanceTimersByTimeAsync(0);

			expect(secondOff).toBe(firstOff);
			expect(waitDone).toBe(false);
			expect(h.engine.isAborted()).toBe(true);

			delGate.release();
			const [ok1, ok2] = await Promise.all([firstOff, secondOff]);
			await waitPromise;
			expect(ok1).toBe(true);
			expect(ok2).toBe(true);
			expect(waitDone).toBe(true);
			expect(h.provider.calls).toEqual(['deleteCalendar']);
			expect(onTurnOff).toHaveBeenCalledTimes(1);
		});

		test('failed turnOff(true) racing connectCalendarProvider pauseAndDrain or active-calendar rollback preserves pending flags', async () => {
			// 1. Pre-apply pauseAndDrain bailout preserves pendingForceDefaultHour when turnOff(true) fails.
			const hHour = await createHarness();
			hHour.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05', '- [ ] Second ⏳ 2026-12-06'));
			await hHour.engine.syncAll();
			hHour.provider.calls.length = 0;
			hHour.defaultHour = '08:00';
			hHour.provider.failDeleteCalendar = true;
			const updateGate = pauseFirst(hHour.provider.updateEvent.bind(hHour.provider));
			hHour.provider.updateEvent = updateGate.wrapped;
			const candidateProvider: CalendarProvider = {
				discover: vi.fn(async () => {}),
				listPrinceListsCalendars: vi.fn(async () => [
					{ url: 'https://cal2.example.com/princelists-2/', id: 'princelists-2', displayName: 'PL 2' },
				]),
				createCalendar: vi.fn(), deleteCalendar: vi.fn(), calendarExists: vi.fn(async () => true),
				listEvents: vi.fn(async () => []), createEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(),
			};

			const forceSync = hHour.engine.syncAll({ forceDefaultHour: true });
			await vi.advanceTimersByTimeAsync(0);
			const connectA = connectCalendarProvider({
				app: hHour.app, syncEngine: hHour.engine, provider: candidateProvider, providerPreset: 'fastmail', notify: () => {},
			});
			await vi.advanceTimersByTimeAsync(0);
			const offA = hHour.engine.turnOff(true);
			await vi.advanceTimersByTimeAsync(0);
			updateGate.release();
			const [, connectedA, turnedOffA] = await Promise.all([forceSync, connectA, offA]);
			expect(connectedA).toBe(false);
			expect(turnedOffA).toBe(false);

			hHour.provider.calls.length = 0;
			await hHour.engine.syncAll();
			expect(hHour.provider.calls).toEqual(['update:First:force', 'update:Second:force']);

			// 2. Rollback after failed turnOff(true) mid-applyFirstSignIn on the active calendar preserves pendingFullReconcile.
			const hOrphan = await createHarness();
			const orphanId = `pl1-${'b'.repeat(64)}`;
			hOrphan.files.set('Lists/Home.md', listText('- [ ] Keep me ⏳ 2026-12-05'));
			hOrphan.provider.events.set(orphanId, {
				id: orphanId, summary: 'Orphan', day: '2026-12-06', time: '09:00',
				atDefaultHour: true, description: '', pastDays: -2,
			});
			hOrphan.provider.failDeleteCalendar = true;
			const createGate = pauseFirst(hOrphan.provider.createEvent.bind(hOrphan.provider));
			hOrphan.provider.createEvent = createGate.wrapped;
			const activeCal = getChosenCalendar(hOrphan.app)!;
			hOrphan.provider.listPrinceListsCalendars = vi.fn(async () => [
				{ url: activeCal.url, id: activeCal.id, displayName: activeCal.name },
			]);

			const connectB = connectCalendarProvider({
				app: hOrphan.app, syncEngine: hOrphan.engine, provider: hOrphan.provider, providerPreset: 'fastmail', notify: () => {},
			});
			await vi.advanceTimersByTimeAsync(0);
			const offB = hOrphan.engine.turnOff(true);
			await vi.advanceTimersByTimeAsync(0);
			createGate.release();
			const [connectedB, turnedOffB] = await Promise.all([connectB, offB]);
			await vi.advanceTimersByTimeAsync(0);
			expect(connectedB).toBe(false);
			expect(turnedOffB).toBe(false);
			expect(hOrphan.provider.events.has(orphanId)).toBe(false);
		});

		test('rollback awaits turnOff started during its pauseAndDrain and preserves forceDefaultHour on non-aborted switch failure', async () => {
			// 1. turnOff(true) starting while rollback's pauseAndDrain waits on an active syncFile run.
			const h = await createHarness();
			h.files.set('Lists/Home.md', listText('- [ ] Existing ⏳ 2026-12-05'));
			await h.engine.syncFile('Lists/Home.md');
			h.provider.calls.length = 0;
			h.provider.failDeleteCalendar = true;
			const createGate = pauseFirst(h.provider.createEvent.bind(h.provider));
			h.provider.createEvent = createGate.wrapped;
			const delGate = pauseFirst(h.provider.deleteCalendar.bind(h.provider));
			h.provider.deleteCalendar = delGate.wrapped;

			// Fail applyFirstSignIn('keep') via a one-shot record write error while queuing a vault edit
			// so withExclusiveRun's finally starts drainQueue(), pausing rollback's pauseAndDrain on createGate.
			vi.mocked(askFirstSignInDiff).mockResolvedValueOnce('keep');
			const origSave = h.app.saveLocalStorage.bind(h.app);
			let failOnce = true;
			h.app.saveLocalStorage = (key: string, data: unknown) => {
				if (failOnce && key === 'princelists-calendar-record') {
					failOnce = false;
					h.files.set('Lists/Home.md', listText('- [ ] Existing ⏳ 2026-12-05', '- [ ] Added ⏳ 2026-12-06', '- [ ] Recovery ⏳ 2026-12-07'));
					queueMicrotask(() => { void h.engine.syncFile('Lists/Home.md'); });
					throw new Error('QuotaExceededError');
				}
				origSave(key, data);
			};

			const candidateProvider: CalendarProvider = {
				discover: vi.fn(async () => {}),
				listPrinceListsCalendars: vi.fn(async () => [
					{ url: 'https://cal2.example.com/princelists-2/', id: 'princelists-2', displayName: 'PL 2' },
				]),
				createCalendar: vi.fn(), deleteCalendar: vi.fn(), calendarExists: vi.fn(async () => true),
				listEvents: vi.fn(async () => []), createEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(),
			};

			const onRollback = vi.fn();
			let connectSettled = false;
			const connectA = connectCalendarProvider({
				app: h.app, syncEngine: h.engine, provider: candidateProvider, providerPreset: 'fastmail',
				onRollback, notify: () => {},
			}).then((ok) => { connectSettled = true; return ok; });
			await vi.advanceTimersByTimeAsync(0);

			// Start turnOff(true) while rollback's pauseAndDrain is waiting on the queued fileSync, then release createGate.
			const offPromise = h.engine.turnOff(true);
			await vi.advanceTimersByTimeAsync(0);
			createGate.release();
			await vi.advanceTimersByTimeAsync(0);

			expect(connectSettled).toBe(false);
			expect(onRollback).not.toHaveBeenCalled();

			delGate.release();
			const [connectedA, turnedOffA] = await Promise.all([connectA, offPromise]);
			await vi.advanceTimersByTimeAsync(0);
			expect(connectedA).toBe(false);
			expect(turnedOffA).toBe(false);
			expect(onRollback).toHaveBeenCalledTimes(1);
			expect(h.provider.calls).toContain('create:Recovery');

			// 2. Non-aborted switch failure preserves a default-hour change queued while applyFirstSignIn was running.
			const hHour = await createHarness();
			hHour.files.set('Lists/Home.md', listText('- [ ] First ⏳ 2026-12-05'));
			await hHour.engine.syncAll();
			hHour.provider.calls.length = 0;

			let rejectHourSwitch!: (err: unknown) => void;
			const hourProvider: CalendarProvider = {
				discover: vi.fn(async () => {}),
				listPrinceListsCalendars: vi.fn(async () => [
					{ url: 'https://cal2.example.com/princelists-2/', id: 'princelists-2', displayName: 'PL 2' },
				]),
				createCalendar: vi.fn(), deleteCalendar: vi.fn(), calendarExists: vi.fn(async () => true),
				listEvents: vi.fn(async () => []),
				createEvent: async () => await new Promise<void>((_r, reject) => { rejectHourSwitch = reject; }),
				updateEvent: vi.fn(), deleteEvent: vi.fn(),
			};

			const connectB = connectCalendarProvider({
				app: hHour.app, syncEngine: hHour.engine, provider: hourProvider, providerPreset: 'fastmail', notify: () => {},
			});
			await vi.advanceTimersByTimeAsync(0);
			hHour.defaultHour = '08:00';
			void hHour.engine.syncAll({ forceDefaultHour: true });
			rejectHourSwitch(new CalendarRequestError('transient', '500'));
			expect(await connectB).toBe(false);
			await vi.advanceTimersByTimeAsync(0);
			expect(hHour.provider.calls).toEqual(['update:First:force']);
		});
	});

	test('failed switch rollback restores previous calendar record and avoids spurious calls or stale retry', async () => {
		const h = await createHarness({ initRecord: false });
		h.files.set('Lists/Home.md', listText('- [ ] Overdue ⏳ 2026-11-28', '- [ ] Tomorrow ⏳ 2026-12-05'));
		const overdueId = `pl1-${await sha256('princelists-1\x00Lists/Home.md\x00Overdue\x000')}`;
		const tomorrowId = `pl1-${await sha256('princelists-1\x00Lists/Home.md\x00Tomorrow\x000')}`;
		h.provider.events.set(overdueId, {
			id: overdueId,
			summary: 'Overdue',
			day: '2026-11-28',
			time: '09:00',
			atDefaultHour: true,
			description: 'obsidian://open?vault=TestVault&file=Lists%2FHome.md',
			pastDays: 6,
		});
		h.provider.events.set(tomorrowId, {
			id: tomorrowId,
			summary: 'Tomorrow',
			day: '2026-12-05',
			time: '09:00',
			atDefaultHour: true,
			description: 'obsidian://open?vault=TestVault&file=Lists%2FHome.md',
			pastDays: -1,
		});
		await h.engine.applyFirstSignIn('send');
		const recordBeforeSwitch = structuredClone(loadCalendarRecord(h.app));
		h.provider.calls.length = 0;

		// Attempt to switch to a new calendar whose createEvent fails transiently.
		const failingProvider: CalendarProvider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://cal2.example.com/princelists-2/', id: 'princelists-2', displayName: 'PL 2' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(async () => true),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(async () => { throw new CalendarRequestError('transient', '500'); }),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};

		const ok = await connectCalendarProvider({
			app: h.app,
			syncEngine: h.engine,
			provider: failingProvider,
			providerPreset: 'fastmail',
			notify: () => {},
		});
		await vi.advanceTimersByTimeAsync(0);

		expect(ok).toBe(false);
		expect(loadCalendarRecord(h.app)).toEqual(recordBeforeSwitch);
		expect(h.provider.calls).toEqual([]);

		// No stale retry timer or pendingFullReconcile from the failed switch fires against Calendar A.
		await vi.advanceTimersByTimeAsync(60_000);
		expect(h.provider.calls).toEqual([]);

		// Ticking the >2-day-old overdue item still deletes it from Calendar A.
		h.files.set('Lists/Home.md', listText('- [x] Overdue ⏳ 2026-11-28', '- [ ] Tomorrow ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');
		expect(h.provider.events.has(overdueId)).toBe(false);
		expect(h.provider.events.has(tomorrowId)).toBe(true);
	});

	test('failed switch on 401 does not leave the previously connected calendar halted', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Existing ⏳ 2026-12-05'));
		await h.engine.syncFile('Lists/Home.md');
		const recordBeforeSwitch = structuredClone(loadCalendarRecord(h.app));
		h.provider.calls.length = 0;

		const unauthorizedProvider: CalendarProvider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://cal2.example.com/princelists-2/', id: 'princelists-2', displayName: 'PL 2' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(async () => true),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(async () => { throw new CalendarRequestError('unauthorized', '401'); }),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};

		const ok = await connectCalendarProvider({
			app: h.app,
			syncEngine: h.engine,
			provider: unauthorizedProvider,
			providerPreset: 'fastmail',
			notify: () => {},
		});
		await vi.advanceTimersByTimeAsync(0);

		expect(ok).toBe(false);
		expect(loadCalendarRecord(h.app)).toEqual(recordBeforeSwitch);

		// Subsequent edits still sync normally to the previously connected calendar.
		h.files.set('Lists/Home.md', listText('- [ ] Existing ⏳ 2026-12-05', '- [ ] Added ⏳ 2026-12-06'));
		await h.engine.syncFile('Lists/Home.md');
		expect(h.provider.calls).toEqual(['create:Added']);
		expect(h.provider.events.size).toBe(2);
	});

	test('refused delete drops the event from the record, notifies once, and continues syncing other events and lists', async () => {
		const h = await createHarness();
		h.files.set('Lists/First.md', listText('- [ ] Protected ⏳ 2026-12-05', '- [ ] Removable ⏳ 2026-12-06'));
		await h.engine.syncFile('Lists/First.md');
		const [protectedId, removableId] = [...h.provider.events.keys()] as [string, string];
		h.provider.calls.length = 0;

		// Remove dates from both items in First.md, add a second list with a new dated item, and refuse only the first delete.
		h.files.set('Lists/First.md', listText('- [ ] Protected', '- [ ] Removable'));
		h.files.set('Lists/Second.md', listText('- [ ] Follow-up ⏳ 2026-12-06'));
		h.provider.nextError = new CalendarRequestError('event-refused', '403');

		await h.engine.syncAll();

		expect(h.notices).toEqual(['Calendar server refused to remove reminder "Protected".']);
		expect(loadCalendarRecord(h.app)?.['Lists/First.md']?.[protectedId]).toBeUndefined();
		expect(loadCalendarRecord(h.app)?.['Lists/First.md']?.[removableId]).toBeUndefined();
		expect(h.provider.calls).toEqual([`delete:${protectedId}`, `delete:${removableId}`, 'create:Follow-up']);

		// A later check does not retry the refused delete or schedule an outage retry.
		h.provider.calls.length = 0;
		h.notices.length = 0;
		await vi.advanceTimersByTimeAsync(120_000);
		await h.engine.syncAll();
		expect(h.provider.calls).toEqual([]);
		expect(h.notices).toEqual([]);
	});

	test('refused orphan delete during sendAllAgain shows generic notice and finishes reconciling', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Fresh ⏳ 2026-12-06'));
		const orphanId = `pl1-${'a'.repeat(64)}`;
		h.provider.events.set(orphanId, {
			id: orphanId,
			summary: 'Orphan',
			day: '2026-12-05',
			time: '09:00',
			atDefaultHour: true,
			description: '',
			pastDays: -1,
		});
		const origDelete = h.provider.deleteEvent.bind(h.provider);
		h.provider.deleteEvent = async (url, id) => {
			if (id === orphanId) throw new CalendarRequestError('event-refused', '403');
			return origDelete(url, id);
		};

		await h.engine.sendAllAgain();

		expect(h.notices).toEqual(['Calendar server refused to remove a reminder.']);
		expect(h.provider.calls).toContain('create:Fresh');

		h.provider.calls.length = 0;
		h.notices.length = 0;
		await vi.advanceTimersByTimeAsync(120_000);
		expect(h.provider.calls).toEqual([]);
		expect(h.notices).toEqual([]);
	});

	test('full check reads only lists and recorded paths, skipping plain notes', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Buy milk ⏳ 2026-12-05'));
		h.files.set('Lists/Former.md', listText('- [ ] Old task ⏳ 2026-12-06'));
		await h.engine.syncFile('Lists/Home.md');
		await h.engine.syncFile('Lists/Former.md');
		expect(h.provider.events.size).toBe(2);

		// Turn Former.md back into a plain note and add unrelated plain notes.
		h.files.set('Lists/Former.md', '# Just a note\nNo marker here.');
		h.files.set('Notes/A.md', '# Note A');
		h.files.set('Notes/B.md', '---\ntitle: B\n---\nBody');
		h.files.set('Notes/C.md', '---\nprincelists: false\n---\nNot a list');
		h.readPaths.length = 0;

		await h.engine.syncAll();

		expect(h.readPaths.sort()).toEqual(['Lists/Former.md', 'Lists/Home.md']);
		expect(h.provider.events.size).toBe(1);
		expect(loadCalendarRecord(h.app)?.['Lists/Former.md']).toBeUndefined();
	});

	test('first sign-in inspection reads lists and unindexed files while skipping indexed plain notes', async () => {
		const h = await createHarness({ initRecord: false });
		h.files.set('Lists/Home.md', listText('- [ ] Buy milk ⏳ 2026-12-05'));
		h.files.set('Lists/Unindexed.md', listText('- [ ] Keep me ⏳ 2026-12-06'));
		h.files.set('Notes/A.md', '# Plain note');
		h.files.set('Notes/B.md', '---\nprincelists: false\n---\nNot a list');
		h.unindexed.add('Lists/Unindexed.md');
		h.readPaths.length = 0;

		const inspection = await h.engine.inspectFirstSignIn();

		expect(h.readPaths.sort()).toEqual(['Lists/Home.md', 'Lists/Unindexed.md']);
		expect(inspection.desiredByFile.size).toBe(2);
		expect(inspection.ops).toHaveLength(2);
	});

	test('folder rename skips indexed plain notes while keeping lists and unindexed files', async () => {
		const h = await createHarness();
		h.files.set('Old/List.md', listText('- [ ] Task A ⏳ 2026-12-05'));
		await h.engine.syncFile('Old/List.md');

		h.files.delete('Old/List.md');
		h.files.set('New/List.md', listText('- [ ] Task A ⏳ 2026-12-05'));
		h.files.set('New/Unindexed.md', listText('- [ ] Task B ⏳ 2026-12-06'));
		h.files.set('New/Plain.md', '# Just a note');
		h.files.set('New/False.md', '---\nprincelists: false\n---\nBody');
		h.unindexed.add('New/Unindexed.md');
		h.readPaths.length = 0;

		await h.engine.handleRename('Old', 'New', true);

		expect(h.readPaths.sort()).toEqual(['New/List.md', 'New/Unindexed.md']);
		expect(h.provider.events.size).toBe(2);
	});

	for (const provider of ['icloud', 'custom', 'google'] as const) {
		for (const deleteCalendar of [false, true]) {
			test(`turnOff(${deleteCalendar}) for ${provider} removes all calendar local storage keys and empties all PrinceLists secrets`, async () => {
				const revokeFn = vi.fn(async () => true);
				let tokenDuringTurnOff: string | null = null;
				const h = await createHarness({
					onTurnOff: async (opts) => {
						if (opts.provider !== 'google') return;
						tokenDuringTurnOff = getGoogleRefreshToken(h.app);
						await disconnectGoogleAccount({
							app: h.app,
							tokenManager: { clear: () => {} } as unknown as GoogleTokenManager,
							deleteCalendar: opts.deleteCalendar,
							revokeFn,
						});
					},
				});
				setCalendarProvider(h.app, provider);
				if (provider === 'custom') setCalendarServerUrl(h.app, 'https://dav.example.com/');
				if (provider !== 'google') {
					setCalendarUsername(h.app, 'someone@example.com');
					setCalendarPassword(h.app, 'active-secret', provider);
				} else {
					setCalendarTimeZone(h.app, 'Europe/Stockholm');
				}
				// Simulate secrets typed for other services during editing and an old Google token.
				setCalendarPassword(h.app, 'fastmail-secret', 'fastmail');
				setCalendarPassword(h.app, 'nextcloud-secret', 'nextcloud');
				h.secrets.set(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'google-refresh-token');

				const ok = await h.engine.turnOff(deleteCalendar);
				expect(ok).toBe(true);
				if (provider === 'google') {
					expect(tokenDuringTurnOff).toBe('google-refresh-token');
				}
				expect(revokeFn).toHaveBeenCalledTimes(provider === 'google' && deleteCalendar ? 1 : 0);
				if (provider === 'google' && deleteCalendar) {
					expect(revokeFn).toHaveBeenCalledWith('google-refresh-token');
				}
				expect([...h.storage.keys()].filter((k) => k.startsWith('princelists-calendar-'))).toEqual([]);
				for (const caldav of ['icloud', 'fastmail', 'nextcloud', 'custom'] as const) {
					expect(h.secrets.get(secretIdForProvider(caldav)) ?? '').toBe('');
					expect(getCalendarPassword(h.app, caldav)).toBe('');
				}
				expect(h.secrets.get(GOOGLE_REFRESH_TOKEN_SECRET_ID) ?? '').toBe('');
				expect(getGoogleRefreshToken(h.app)).toBeNull();
				expect(isCalendarEnabled(h.app)).toBe(false);
				expect(getChosenCalendar(h.app)).toBeNull();
				expect(loadCalendarRecord(h.app)).toBeNull();
				expect(getCalendarUsername(h.app)).toBe('');
				expect(getCalendarServerUrl(h.app)).toBe('');
				expect(getCalendarProvider(h.app)).toBe('icloud');
			});
		}
	}

	test('turnOff empties a legacy secret pointer value and does not create empty secrets for unused providers', async () => {
		const h = await createHarness();
		setCalendarProvider(h.app, 'icloud');
		setCalendarUsername(h.app, 'someone@example.com');
		setCalendarPasswordKey(h.app, 'legacy-custom-secret');
		h.secrets.set('legacy-custom-secret', 'legacy-secret-value');

		expect(getCalendarPassword(h.app)).toBe('legacy-secret-value');
		expect(await h.engine.turnOff(false)).toBe(true);
		expect([...h.storage.keys()].filter((k) => k.startsWith('princelists-calendar-'))).toEqual([]);
		expect(getCalendarPassword(h.app)).toBe('');
		expect(h.secrets.get('legacy-custom-secret')).toBe('');
		expect([...h.secrets.keys()]).toEqual(['legacy-custom-secret']);
	});

	test('turnOff(true) keeps all sign-in details and secrets when calendar delete fails', async () => {
		const h = await createHarness();
		setCalendarProvider(h.app, 'custom');
		setCalendarServerUrl(h.app, 'https://dav.example.com/');
		setCalendarUsername(h.app, 'someone@example.com');
		setCalendarPassword(h.app, 'custom-secret', 'custom');
		setCalendarPassword(h.app, 'icloud-secret', 'icloud');
		h.secrets.set(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'google-refresh-token');
		h.provider.failDeleteCalendar = true;

		expect(await h.engine.turnOff(true)).toBe(false);
		expect(isCalendarEnabled(h.app)).toBe(true);
		expect(getCalendarProvider(h.app)).toBe('custom');
		expect(getCalendarServerUrl(h.app)).toBe('https://dav.example.com/');
		expect(getCalendarUsername(h.app)).toBe('someone@example.com');
		expect(getCalendarPassword(h.app, 'custom')).toBe('custom-secret');
		expect(getCalendarPassword(h.app, 'icloud')).toBe('icloud-secret');
		expect(getGoogleRefreshToken(h.app)).toBe('google-refresh-token');
		expect(getChosenCalendar(h.app)).not.toBeNull();
		expect(loadCalendarRecord(h.app)).not.toBeNull();
	});

	test('caps huge, infinite, and NaN Retry-After delays before calling setTimeout', async () => {
		const h = await createHarness();
		h.files.set('Lists/Home.md', listText('- [ ] Retry me ⏳ 2026-12-05'));
		const setTimeoutSpy = vi.spyOn(window, 'setTimeout');
		const lastDelay = () => setTimeoutSpy.mock.calls[setTimeoutSpy.mock.calls.length - 1]?.[1];

		try {
			// Exceeds signed 32-bit int max (~24.8 days), which would overflow setTimeout and loop immediately.
			setTimeoutSpy.mockClear();
			h.provider.nextError = new CalendarRequestError('rate-limited', '503', 3_000_000_000);
			await h.engine.syncFile('Lists/Home.md');
			expect(lastDelay()).toBe(3_600_000);

			h.provider.calls.length = 0;
			await vi.advanceTimersByTimeAsync(3_599_999);
			expect(h.provider.calls).toEqual([]);
			await vi.advanceTimersByTimeAsync(1);
			expect(h.provider.calls).toEqual(['update:Retry me:normal']);
			expect(h.provider.events.size).toBe(1);

			// Positive Infinity caps to one hour as well.
			setTimeoutSpy.mockClear();
			h.files.set('Lists/Home.md', listText('- [ ] Retry me ⏳ 2026-12-06'));
			h.provider.nextError = new CalendarRequestError('rate-limited', '429', Number.POSITIVE_INFINITY);
			await h.engine.syncFile('Lists/Home.md');
			expect(lastDelay()).toBe(3_600_000);

			h.provider.calls.length = 0;
			await vi.advanceTimersByTimeAsync(3_599_999);
			expect(h.provider.calls).toEqual([]);
			await vi.advanceTimersByTimeAsync(1);
			expect(h.provider.calls).toEqual(['update:Retry me:normal']);

			// NaN falls back to the 1-minute base backoff instead of firing immediately.
			setTimeoutSpy.mockClear();
			h.files.set('Lists/Home.md', listText('- [ ] Retry me ⏳ 2026-12-07'));
			h.provider.nextError = new CalendarRequestError('rate-limited', '429', Number.NaN);
			await h.engine.syncFile('Lists/Home.md');
			expect(lastDelay()).toBe(60_000);

			h.provider.calls.length = 0;
			await vi.advanceTimersByTimeAsync(59_999);
			expect(h.provider.calls).toEqual([]);
			await vi.advanceTimersByTimeAsync(1);
			expect(h.provider.calls).toEqual(['update:Retry me:normal']);
		} finally {
			h.engine.dispose();
			setTimeoutSpy.mockRestore();
		}
	});

	describe('missing stored credentials', () => {
		const CALDAV_NOTICE = 'Calendar sync sign-in was rejected. Disconnect and reconnect in PrinceLists settings.';
		const GOOGLE_NOTICE = 'Google Calendar sign-in expired. Disconnect and reconnect in PrinceLists settings.';

		test('syncFile halts with one CalDAV notice and no retries when credentials are missing', async () => {
			const createProvider = vi.fn(() => null);
			const h = await createHarness({ createProvider });
			h.files.set('Lists/Home.md', listText('- [ ] Pay rent ⏳ 2026-12-05'));

			await h.engine.syncFile('Lists/Home.md');
			expect(h.notices).toEqual([CALDAV_NOTICE]);
			expect(createProvider).toHaveBeenCalledTimes(1);

			await h.engine.syncFile('Lists/Home.md');
			await h.engine.syncAll();
			await vi.advanceTimersByTimeAsync(1_000_000);
			expect(h.notices).toEqual([CALDAV_NOTICE]);
			expect(createProvider).toHaveBeenCalledTimes(1);
		});

		test('syncAll halts with one Google notice when credentials are missing, including with a lost record', async () => {
			const createProvider = vi.fn(() => null);
			const onLostRecord = vi.fn(async () => 'send' as const);
			const h = await createHarness({ initRecord: false, createProvider, onLostRecord });
			setCalendarProvider(h.app, 'google');
			h.files.set('Lists/Home.md', listText('- [ ] Dentist ⏳ 2026-12-05'));

			await h.engine.syncAll();
			expect(h.notices).toEqual([GOOGLE_NOTICE]);
			expect(onLostRecord).not.toHaveBeenCalled();
			expect(createProvider).toHaveBeenCalledTimes(1);

			await h.engine.syncFile('Lists/Home.md');
			await h.engine.syncAll();
			await vi.advanceTimersByTimeAsync(1_000_000);
			expect(h.notices).toEqual([GOOGLE_NOTICE]);
			expect(createProvider).toHaveBeenCalledTimes(1);
		});

		test('cancels an active outage retry and halts when credentials disappear before retry fires', async () => {
			let hasCreds = true;
			let h!: Harness;
			const createProvider = vi.fn(() => (hasCreds ? h.provider : null));
			h = await createHarness({ createProvider });
			h.files.set('Lists/Home.md', listText('- [ ] Retry me ⏳ 2026-12-05'));
			h.provider.nextError = new CalendarRequestError('transient', '500');

			await h.engine.syncFile('Lists/Home.md');
			expect(h.notices).toEqual(["Couldn't reach the calendar server. Calendar sync will retry automatically."]);
			expect(vi.getTimerCount()).toBe(1);

			hasCreds = false;
			h.notices.length = 0;
			createProvider.mockClear();
			await h.engine.syncFile('Lists/Home.md');
			expect(h.notices).toEqual([CALDAV_NOTICE]);
			expect(vi.getTimerCount()).toBe(0);
			expect(createProvider).toHaveBeenCalledTimes(1);

			await vi.advanceTimersByTimeAsync(1_000_000);
			await h.engine.syncFile('Lists/Home.md');
			expect(h.notices).toEqual([CALDAV_NOTICE]);
			expect(createProvider).toHaveBeenCalledTimes(1);
		});

		test('halts without further retries when credentials disappear before a scheduled outage retry fires', async () => {
			let hasCreds = true;
			let h!: Harness;
			const createProvider = vi.fn(() => (hasCreds ? h.provider : null));
			h = await createHarness({ createProvider });
			h.files.set('Lists/Home.md', listText('- [ ] Retry me ⏳ 2026-12-05'));
			h.provider.nextError = new CalendarRequestError('transient', '500');

			await h.engine.syncFile('Lists/Home.md');
			expect(h.notices).toEqual(["Couldn't reach the calendar server. Calendar sync will retry automatically."]);

			hasCreds = false;
			h.notices.length = 0;
			createProvider.mockClear();
			await vi.advanceTimersByTimeAsync(60_000);
			expect(h.notices).toEqual([CALDAV_NOTICE]);
			expect(createProvider).toHaveBeenCalledTimes(1);
			expect(vi.getTimerCount()).toBe(0);

			await vi.advanceTimersByTimeAsync(1_000_000);
			await h.engine.syncFile('Lists/Home.md');
			expect(h.notices).toEqual([CALDAV_NOTICE]);
			expect(createProvider).toHaveBeenCalledTimes(1);
		});

		test('sendAllAgain re-surfaces the notice once when credentials are missing and stays halted without retrying', async () => {
			const createProvider = vi.fn(() => null);
			const h = await createHarness({ createProvider });
			setCalendarProvider(h.app, 'google');
			h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));

			await h.engine.syncFile('Lists/Home.md');
			expect(h.notices).toEqual([GOOGLE_NOTICE]);

			await h.engine.sendAllAgain();
			expect(h.notices).toEqual([GOOGLE_NOTICE, GOOGLE_NOTICE]);

			await h.engine.syncFile('Lists/Home.md');
			await h.engine.syncAll();
			await vi.advanceTimersByTimeAsync(1_000_000);
			expect(h.notices).toEqual([GOOGLE_NOTICE, GOOGLE_NOTICE]);
			expect(createProvider).toHaveBeenCalledTimes(2);
		});

		test('pendingFullReconcile retry halts with one notice when credentials disappear', async () => {
			let hasCreds = true;
			let h!: Harness;
			const createProvider = vi.fn(() => (hasCreds ? h.provider : null));
			h = await createHarness({ createProvider });
			h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));
			h.provider.listEvents = async () => { throw new CalendarRequestError('transient', '500'); };

			await h.engine.sendAllAgain();
			expect(h.notices).toEqual(["Couldn't reach the calendar server. Calendar sync will retry automatically."]);

			hasCreds = false;
			h.notices.length = 0;
			createProvider.mockClear();
			await vi.advanceTimersByTimeAsync(60_000);
			expect(h.notices).toEqual([CALDAV_NOTICE]);
			expect(createProvider).toHaveBeenCalledTimes(1);

			await vi.advanceTimersByTimeAsync(1_000_000);
			await h.engine.syncAll();
			expect(h.notices).toEqual([CALDAV_NOTICE]);
			expect(createProvider).toHaveBeenCalledTimes(1);
		});

		test('applyFirstSignIn halts with notice when enabled and missing credentials, and stays silent when disabled or without a chosen calendar', async () => {
			const hEnabled = await createHarness({ createProvider: () => null });
			expect(await hEnabled.engine.applyFirstSignIn('send')).toBe(false);
			expect(hEnabled.notices).toEqual([CALDAV_NOTICE]);
			await hEnabled.engine.syncFile('Lists/Home.md');
			await vi.advanceTimersByTimeAsync(1_000_000);
			expect(hEnabled.notices).toEqual([CALDAV_NOTICE]);

			const hDisabled = await createHarness({ enabled: false, createProvider: () => null });
			expect(await hDisabled.engine.applyFirstSignIn('send')).toBe(false);
			expect(hDisabled.notices).toEqual([]);

			const hNoCal = await createHarness({ createProvider: () => null });
			setChosenCalendar(hNoCal.app, null);
			expect(await hNoCal.engine.applyFirstSignIn('send')).toBe(false);
			await hNoCal.engine.sendAllAgain();
			expect(hNoCal.notices).toEqual([]);
		});

		test('inspectFirstSignIn throws unauthorized when credentials or chosen calendar are missing and returns aborted after dispose', async () => {
			const createProvider = vi.fn(() => null);
			const h = await createHarness({ createProvider });
			await expect(h.engine.inspectFirstSignIn()).rejects.toMatchObject({
				name: 'CalendarRequestError',
				kind: 'unauthorized',
			});
			expect(createProvider).toHaveBeenCalledTimes(1);

			createProvider.mockClear();
			setChosenCalendar(h.app, null);
			await expect(h.engine.inspectFirstSignIn()).rejects.toMatchObject({
				name: 'CalendarRequestError',
				kind: 'unauthorized',
			});
			expect(createProvider).not.toHaveBeenCalled();

			h.engine.dispose();
			const aborted = await h.engine.inspectFirstSignIn();
			expect(aborted.aborted).toBe(true);
			expect(createProvider).not.toHaveBeenCalled();
		});

		test('turnOff handles missing credentials cleanly without unauthorized notices', async () => {
			const hKeep = await createHarness({ createProvider: () => null });
			await hKeep.engine.syncAll();
			expect(hKeep.notices).toEqual([CALDAV_NOTICE]);
			hKeep.notices.length = 0;

			expect(await hKeep.engine.turnOff(false)).toBe(true);
			expect(hKeep.notices).toEqual([]);
			expect(isCalendarEnabled(hKeep.app)).toBe(false);
			expect(getChosenCalendar(hKeep.app)).toBeNull();

			const hDelete = await createHarness({ createProvider: () => null });
			expect(await hDelete.engine.turnOff(true)).toBe(false);
			expect(hDelete.notices).toEqual(["Couldn't delete the calendar because sign-in details are missing."]);
			expect(isCalendarEnabled(hDelete.app)).toBe(true);
		});

		test('disposed engine never shows a missing-credentials notice', async () => {
			const createProvider = vi.fn(() => null);
			const h = await createHarness({ createProvider });
			h.engine.dispose();

			await h.engine.syncFile('Lists/Home.md');
			await h.engine.syncAll();
			await h.engine.sendAllAgain();
			expect(await h.engine.applyFirstSignIn('send')).toBe(false);
			expect(h.notices).toEqual([]);
			expect(createProvider).not.toHaveBeenCalled();
		});

		test('resolves provider once when runFullCheck and runFilesCheck delegate to each other', async () => {
			let h!: Harness;
			const createProvider = vi.fn(() => h.provider);
			h = await createHarness({ createProvider });
			h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));

			await h.engine.syncAll();
			expect(createProvider).toHaveBeenCalledTimes(1);

			createProvider.mockClear();
			saveCalendarRecord(h.app, null);
			await h.engine.syncFile('Lists/Home.md');
			expect(createProvider).toHaveBeenCalledTimes(1);
		});
	});

	describe('refused calendar listing', () => {
		const refusedNotice = (status?: number): string =>
			status !== undefined
				? `Calendar server refused to list reminders (${status}). Calendar sync paused.`
				: 'Calendar server refused to list reminders. Calendar sync paused.';

		const refuseListing = (h: Harness, err: CalendarRequestError): void => {
			h.provider.listEvents = vi.fn(async () => {
				h.provider.calls.push('listEvents');
				throw err;
			});
		};

		test('sendAllAgain halts with one refusal notice including status and schedules no retry on 403 listing refusal', async () => {
			const h = await createHarness();
			h.files.set('Lists/Home.md', listText('- [ ] Pay rent ⏳ 2026-12-05'));
			refuseListing(h, new CalendarRequestError('event-refused', 'Calendar server refused request (403).', undefined, 403));

			await h.engine.sendAllAgain();
			expect(h.notices).toEqual([refusedNotice(403)]);
			expect(vi.getTimerCount()).toBe(0);
			expect(h.provider.calls).toEqual(['listEvents']);

			await h.engine.syncFile('Lists/Home.md');
			await h.engine.syncAll();
			await vi.advanceTimersByTimeAsync(1_000_000);
			expect(h.notices).toEqual([refusedNotice(403)]);
			expect(h.provider.calls).toEqual(['listEvents']);
		});

		test('lost-record full check via syncAll or syncFile halts on 400 listing refusal without prompting or retrying', async () => {
			for (const trigger of ['syncAll', 'syncFile'] as const) {
				const onLostRecord = vi.fn(async () => 'send' as const);
				const h = await createHarness({ initRecord: false, onLostRecord });
				h.files.set('Lists/Home.md', listText('- [ ] Dentist ⏳ 2026-12-05'));
				refuseListing(h, new CalendarRequestError('event-refused', 'Google Calendar refused request (400).', undefined, 400));

				if (trigger === 'syncAll') await h.engine.syncAll();
				else await h.engine.syncFile('Lists/Home.md');

				expect(h.notices).toEqual([refusedNotice(400)]);
				expect(onLostRecord).not.toHaveBeenCalled();
				expect(vi.getTimerCount()).toBe(0);
				expect(h.provider.calls).toEqual(['listEvents']);

				await h.engine.syncFile('Lists/Home.md');
				await h.engine.syncAll();
				await vi.advanceTimersByTimeAsync(1_000_000);
				expect(h.notices).toEqual([refusedNotice(400)]);
				expect(h.provider.calls).toEqual(['listEvents']);
			}
		});

		test('handles refused listing without HTTP status gracefully and never prints undefined', async () => {
			const h = await createHarness({ initRecord: false });
			h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));
			refuseListing(h, new CalendarRequestError('event-refused', 'Invalid Google Calendar URL.'));

			await h.engine.syncAll();
			expect(h.notices).toEqual([refusedNotice()]);
			expect(h.notices[0]).not.toContain('undefined');
			expect(vi.getTimerCount()).toBe(0);
		});

		test('cancels a live outage retry timer immediately when a lost-record check hits a 403 listing refusal', async () => {
			const h = await createHarness();
			h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));
			h.provider.nextError = new CalendarRequestError('transient', '500', undefined, 500);
			await h.engine.syncFile('Lists/Home.md');
			expect(vi.getTimerCount()).toBe(1);

			saveCalendarRecord(h.app, null);
			h.notices.length = 0;
			h.provider.calls.length = 0;
			refuseListing(h, new CalendarRequestError('event-refused', 'Calendar server refused request (403).', undefined, 403));

			await h.engine.syncFile('Lists/Home.md');
			expect(h.notices).toEqual([refusedNotice(403)]);
			expect(vi.getTimerCount()).toBe(0);
			await vi.advanceTimersByTimeAsync(1_000_000);
			expect(h.provider.calls).toEqual(['listEvents']);
		});

		test('cancels pendingFullReconcile outage retry and halts when retry hits a 403 listing refusal', async () => {
			const h = await createHarness();
			h.files.set('Lists/Home.md', listText('- [ ] Task ⏳ 2026-12-05'));
			let attempt = 0;
			h.provider.listEvents = vi.fn(async () => {
				attempt++;
				h.provider.calls.push(`listEvents:${attempt}`);
				if (attempt === 1) throw new CalendarRequestError('transient', '500', undefined, 500);
				throw new CalendarRequestError('event-refused', 'Calendar server refused request (403).', undefined, 403);
			});

			await h.engine.sendAllAgain();
			expect(h.notices).toEqual(["Couldn't reach the calendar server. Calendar sync will retry automatically."]);
			expect(vi.getTimerCount()).toBe(1);

			h.notices.length = 0;
			await vi.advanceTimersByTimeAsync(60_000);
			expect(h.notices).toEqual([refusedNotice(403)]);
			expect(vi.getTimerCount()).toBe(0);
			expect(h.provider.calls).toEqual(['listEvents:1', 'listEvents:2']);

			await vi.advanceTimersByTimeAsync(1_000_000);
			await h.engine.syncAll();
			expect(h.notices).toEqual([refusedNotice(403)]);
			expect(h.provider.calls).toEqual(['listEvents:1', 'listEvents:2']);
		});

		test('manual sendAllAgain retries after halt, preserves forceDefaultHour, and recovers into sync or outage', async () => {
			const h = await createHarness({ initRecord: false });
			h.files.set('Lists/Home.md', listText('- [ ] Morning ⏳ 2026-12-05'));
			const existingId = `pl1-${await sha256('princelists-1\x00Lists/Home.md\x00Morning\x000')}`;
			h.provider.events.set(existingId, {
				id: existingId, summary: 'Morning', day: '2026-12-05', time: '09:00',
				atDefaultHour: true, description: 'obsidian://open?vault=TestVault&file=Lists%2FHome.md', pastDays: -1,
			});

			let mode: 'refused' | 'outage' | 'ok' = 'refused';
			const origList = h.provider.listEvents.bind(h.provider);
			h.provider.listEvents = async (url) => {
				if (mode === 'refused') throw new CalendarRequestError('event-refused', 'Calendar server refused request (403).', undefined, 403);
				if (mode === 'outage') throw new CalendarRequestError('transient', '500', undefined, 500);
				return origList(url);
			};

			h.defaultHour = '08:00';
			await h.engine.syncAll({ forceDefaultHour: true });
			expect(h.notices).toEqual([refusedNotice(403)]);
			expect(vi.getTimerCount()).toBe(0);

			// Manual retry while still refused re-surfaces once and stays halted.
			await h.engine.sendAllAgain();
			expect(h.notices).toEqual([refusedNotice(403), refusedNotice(403)]);
			expect(vi.getTimerCount()).toBe(0);

			// Manual retry hitting a real outage notifies as an outage and schedules a retry.
			mode = 'outage';
			h.notices.length = 0;
			await h.engine.sendAllAgain();
			expect(h.notices).toEqual(["Couldn't reach the calendar server. Calendar sync will retry automatically."]);
			expect(vi.getTimerCount()).toBe(1);

			// Once server allows listing, manual sync recovers and applies pending forceDefaultHour.
			mode = 'ok';
			h.provider.calls.length = 0;
			await h.engine.sendAllAgain();
			expect(h.provider.calls).toEqual(['listEvents', 'update:Morning:force']);
			expect(h.provider.events.get(existingId)?.time).toBe('08:00');
			expect(vi.getTimerCount()).toBe(0);
		});

		test('preserves forceDefaultHour changed while already halted and applies it on sendAllAgain', async () => {
			const h = await createHarness({ initRecord: false });
			h.files.set('Lists/Home.md', listText('- [ ] Morning ⏳ 2026-12-05'));
			const existingId = `pl1-${await sha256('princelists-1\x00Lists/Home.md\x00Morning\x000')}`;
			h.provider.events.set(existingId, {
				id: existingId, summary: 'Morning', day: '2026-12-05', time: '09:00',
				atDefaultHour: true, description: 'obsidian://open?vault=TestVault&file=Lists%2FHome.md', pastDays: -1,
			});

			let refused = true;
			const origList = h.provider.listEvents.bind(h.provider);
			h.provider.listEvents = async (url) => {
				if (refused) throw new CalendarRequestError('event-refused', 'Calendar server refused request (403).', undefined, 403);
				return origList(url);
			};

			await h.engine.syncAll();
			expect(h.notices).toEqual([refusedNotice(403)]);
			expect(vi.getTimerCount()).toBe(0);

			// Change default hour while halted: stays quiet and makes no requests.
			h.provider.calls.length = 0;
			h.defaultHour = '08:00';
			await h.engine.syncAll({ forceDefaultHour: true });
			expect(h.provider.calls).toEqual([]);
			expect(h.notices).toEqual([refusedNotice(403)]);

			// When server recovers and user runs Manual sync, existing default-hour event updates.
			refused = false;
			await h.engine.sendAllAgain();
			expect(h.provider.calls).toEqual(['listEvents', 'update:Morning:force']);
			expect(h.provider.events.get(existingId)?.time).toBe('08:00');
		});

		test('connectCalendarProvider surfaces listing refusal without halting an already-connected calendar', async () => {
			const h = await createHarness();
			h.files.set('Lists/Home.md', listText('- [ ] Existing ⏳ 2026-12-05'));
			await h.engine.syncFile('Lists/Home.md');
			h.provider.calls.length = 0;

			const connectNotices: string[] = [];
			const refusedProvider: CalendarProvider = {
				discover: vi.fn(async () => {}),
				listPrinceListsCalendars: vi.fn(async () => [{ url: 'https://cal2.example.com/princelists-2/', id: 'princelists-2', displayName: 'PL 2' }]),
				createCalendar: vi.fn(), deleteCalendar: vi.fn(), calendarExists: vi.fn(async () => true),
				listEvents: vi.fn(async () => { throw new CalendarRequestError('event-refused', 'Calendar server refused request (403).', undefined, 403); }),
				createEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(),
			};

			const ok = await connectCalendarProvider({
				app: h.app, syncEngine: h.engine, provider: refusedProvider, providerPreset: 'custom',
				notify: (msg) => connectNotices.push(msg),
			});

			expect(ok).toBe(false);
			expect(connectNotices).toEqual(['Calendar server refused request (403).']);
			expect(h.notices).toEqual([]);

			h.files.set('Lists/Home.md', listText('- [ ] Existing ⏳ 2026-12-05', '- [ ] New ⏳ 2026-12-06'));
			await h.engine.syncFile('Lists/Home.md');
			expect(h.provider.calls).toEqual(['create:New']);
		});
	});
});

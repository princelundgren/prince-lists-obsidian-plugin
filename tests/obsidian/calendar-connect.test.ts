import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App } from 'obsidian';
import { completeGoogleAuthCallback, connectCalendarProvider } from '../../src/obsidian/calendar-connect';
import type { CalendarProvider, PrinceListsCalendar } from '../../src/obsidian/calendar-provider';
import {
	getCalendarTimeZone, getChosenCalendar, getGoogleRefreshToken, isCalendarEnabled, loadCalendarRecord,
	saveCalendarRecord, setCalendarEnabled, setCalendarProvider, setCalendarTimeZone, setChosenCalendar,
} from '../../src/obsidian/calendar-store';
import type { CalendarSyncEngine } from '../../src/obsidian/calendar-sync';
import { GOOGLE_REFRESH_TOKEN_SECRET_ID, GoogleTokenManager, type GoogleAuthFlow } from '../../src/obsidian/google-auth';

const mockChooseCalendar = vi.fn<(app: App, calendars: PrinceListsCalendar[]) => Promise<PrinceListsCalendar | 'create' | null>>();
const mockFirstSignInDiff = vi.fn<() => Promise<'send' | 'keep' | null>>();
const mockShowCreated = vi.fn<(app: App, calendarName: string, providerName: string) => Promise<void>>();

vi.mock('../../src/view/calendar-modals', () => ({
	askChooseCalendar: (app: App, calendars: PrinceListsCalendar[]) => mockChooseCalendar(app, calendars),
	askFirstSignInDiff: () => mockFirstSignInDiff(),
	showCalendarCreated: (app: App, calendarName: string, providerName: string) => mockShowCreated(app, calendarName, providerName),
}));
vi.mock('obsidian', () => ({ Notice: vi.fn() }));

const CREATED_CAL: PrinceListsCalendar = { url: 'https://cal.example.com/princelists-new/', id: 'princelists-new', displayName: 'PrinceLists – Demo' };
const EXISTING_CAL: PrinceListsCalendar = { url: 'https://cal.example.com/princelists-existing/', id: 'princelists-existing', displayName: 'PrinceLists – Existing' };

function makeApp(): App {
	const storage = new Map<string, unknown>();
	const secrets = new Map<string, string>();
	return {
		loadLocalStorage: (key: string) => storage.get(key) ?? null,
		saveLocalStorage: (key: string, data: unknown) => { if (data === null) storage.delete(key); else storage.set(key, data); },
		secretStorage: {
			getSecret: (id: string) => secrets.get(id) ?? null,
			setSecret: (id: string, val: string) => { secrets.set(id, val); },
			listSecrets: () => [...secrets.keys()],
		},
		vault: { getName: () => 'Demo' },
	} as unknown as App;
}

function makeEngine(overrides: Partial<CalendarSyncEngine> = {}): CalendarSyncEngine {
	return {
		syncAll: vi.fn(async () => {}), turnOff: vi.fn(async () => true), sendAllAgain: vi.fn(async () => {}),
		resetHalt: vi.fn(), restorePending: vi.fn(), waitForTurnOff: vi.fn(async () => {}),
		pauseAndDrain: vi.fn(async () => ({ fullReconcile: false, forceDefaultHour: false })),
		getStopEpoch: vi.fn(() => 0), isDisposed: vi.fn(() => false), isAborted: vi.fn(() => false),
		inspectFirstSignIn: vi.fn(async () => ({ ops: [], desiredByFile: new Map() })),
		applyFirstSignIn: vi.fn(async () => true),
		...overrides,
	} as unknown as CalendarSyncEngine;
}

function makeProvider(overrides: Partial<CalendarProvider> = {}) {
	const deleteCalendar = vi.fn(async (_url: string) => {});
	const provider: CalendarProvider = {
		discover: vi.fn(async () => {}), listPrinceListsCalendars: vi.fn(async () => []),
		createCalendar: vi.fn(async () => CREATED_CAL), deleteCalendar,
		calendarExists: vi.fn(async () => true), listEvents: vi.fn(async () => []),
		createEvent: vi.fn(async () => {}), updateEvent: vi.fn(async () => {}), deleteEvent: vi.fn(async () => {}),
		...overrides,
	};
	return { provider, deleteCalendar };
}

beforeEach(() => {
	mockChooseCalendar.mockReset().mockImplementation(async (_app, calendars) => calendars[0] ?? null);
	mockFirstSignInDiff.mockReset().mockResolvedValue('send');
	mockShowCreated.mockReset().mockResolvedValue(undefined);
});

describe('connectCalendarProvider created-calendar cleanup (#743)', () => {
	test('deletes newly created calendar when inspectFirstSignIn throws or returns aborted while not disposed', async () => {
		const app = makeApp();
		const order: string[] = [];
		const notices: string[] = [];
		const deleteSpy = vi.fn(async () => { order.push('deleteCalendar'); });
		const { provider } = makeProvider({ listPrinceListsCalendars: vi.fn(async () => [EXISTING_CAL]), deleteCalendar: deleteSpy });
		mockChooseCalendar.mockResolvedValueOnce('create');
		const engine = makeEngine({ inspectFirstSignIn: vi.fn(async () => { throw new Error('REPORT failed'); }) });

		expect(await connectCalendarProvider({
			app, syncEngine: engine, provider, providerPreset: 'icloud',
			notify: (m) => { order.push('notify'); notices.push(m); },
		})).toBe(false);
		expect(deleteSpy).toHaveBeenCalledTimes(1);
		expect(deleteSpy).toHaveBeenCalledWith(CREATED_CAL.url);
		expect(order).toEqual(['deleteCalendar', 'notify']);
		expect(notices).toEqual(['REPORT failed']);
		expect(isCalendarEnabled(app)).toBe(false);
		expect(getChosenCalendar(app)).toBeNull();

		const aborted = makeProvider();
		const abortedNotices: string[] = [];
		const abortedEngine = makeEngine({ inspectFirstSignIn: vi.fn(async () => ({ ops: [], desiredByFile: new Map(), aborted: true })) });
		expect(await connectCalendarProvider({
			app: makeApp(), syncEngine: abortedEngine, provider: aborted.provider, providerPreset: 'icloud', notify: (m) => abortedNotices.push(m),
		})).toBe(false);
		expect(aborted.deleteCalendar).toHaveBeenCalledTimes(1);
		expect(aborted.deleteCalendar).toHaveBeenCalledWith(CREATED_CAL.url);
		expect(abortedNotices).toEqual([]);
	});

	test.each(['returns-false', 'throws'] as const)('restores local record before deleteCalendar and runs onRollback after when applyFirstSignIn %s', async (mode) => {
		const app = makeApp();
		setCalendarProvider(app, 'google');
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: EXISTING_CAL.url, id: EXISTING_CAL.id, name: EXISTING_CAL.displayName });
		setCalendarTimeZone(app, 'America/New_York');
		saveCalendarRecord(app, { 'Lists/Home.md': {} });

		const order: string[] = [];
		const notices: string[] = [];
		let recordDuringDelete: unknown;
		let tzDuringDelete: string | null = null;
		const deleteSpy = vi.fn(async () => {
			order.push('deleteCalendar');
			recordDuringDelete = loadCalendarRecord(app);
			tzDuringDelete = getCalendarTimeZone(app);
			saveCalendarRecord(app, { 'Lists/Home.md': {}, 'Lists/Concurrent.md': {} });
		});
		const { provider } = makeProvider({ deleteCalendar: deleteSpy });
		const restorePending = vi.fn();
		let drainCalls = 0;
		const engine = makeEngine({
			pauseAndDrain: vi.fn(async () => {
				order.push('pauseAndDrain');
				return { fullReconcile: false, forceDefaultHour: ++drainCalls === 2 };
			}),
			restorePending,
			applyFirstSignIn: vi.fn(async () => {
				saveCalendarRecord(app, { 'Lists/Candidate.md': {} });
				if (mode === 'throws') throw new Error('PUT failed');
				return false;
			}),
		});

		expect(await connectCalendarProvider({
			app, syncEngine: engine, provider, providerPreset: 'google',
			onRollback: () => { order.push('onRollback'); }, notify: (m) => notices.push(m),
		})).toBe(false);
		expect(deleteSpy).toHaveBeenCalledTimes(1);
		expect(deleteSpy).toHaveBeenCalledWith(CREATED_CAL.url);
		expect(order).toEqual(['pauseAndDrain', 'pauseAndDrain', 'deleteCalendar', 'pauseAndDrain', 'onRollback']);
		expect(recordDuringDelete).toEqual({ 'Lists/Home.md': {} });
		expect(tzDuringDelete).toBe('America/New_York');
		expect(loadCalendarRecord(app)).toEqual({ 'Lists/Home.md': {}, 'Lists/Concurrent.md': {} });
		expect(restorePending).toHaveBeenCalledWith({ fullReconcile: false, forceDefaultHour: true });
		expect(notices).toEqual([mode === 'throws' ? 'PUT failed' : "Couldn't finish syncing calendar reminders."]);
	});

	test('preserves preCleanupPending.fullReconcile if aborted during deleteCalendar while sync stays enabled', async () => {
		const app = makeApp();
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: EXISTING_CAL.url, id: EXISTING_CAL.id, name: EXISTING_CAL.displayName });
		let aborted = false;
		let drainCalls = 0;
		const restorePending = vi.fn();
		const { provider } = makeProvider({ deleteCalendar: vi.fn(async () => { aborted = true; }) });
		const engine = makeEngine({
			isAborted: vi.fn(() => aborted),
			pauseAndDrain: vi.fn(async () => ({ fullReconcile: ++drainCalls === 2, forceDefaultHour: false })),
			restorePending,
			applyFirstSignIn: vi.fn(async () => false),
		});

		expect(await connectCalendarProvider({ app, syncEngine: engine, provider, providerPreset: 'icloud', notify: () => {} })).toBe(false);
		expect(restorePending).toHaveBeenCalledWith({ fullReconcile: true, forceDefaultHour: false });
	});

	test('deletes newly created Google calendar before rollbackGoogleTokens clears or swaps credentials', async () => {
		for (const scenario of ['switch-apply-false', 'fresh-inspect-throws'] as const) {
			const app = makeApp();
			if (scenario === 'switch-apply-false') {
				setCalendarProvider(app, 'google');
				setCalendarEnabled(app, true);
				setChosenCalendar(app, { url: EXISTING_CAL.url, id: EXISTING_CAL.id, name: EXISTING_CAL.displayName });
				app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-old');
			}
			const tokenManager = new GoogleTokenManager({ secrets: app.secretStorage, fetchFn: vi.fn<typeof fetch>() });
			const authFlow = {
				matchesPendingState: vi.fn(() => true),
				handleCallback: vi.fn(async () => {
					tokenManager.clear();
					app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-new');
					tokenManager.primeAccessToken('at-new', 3600);
					return { ok: true as const };
				}),
			} as unknown as GoogleAuthFlow;

			let tokenDuringDelete: string | null = null;
			let secretDuringDelete: string | null = null;
			const deleteSpy = vi.fn(async () => {
				tokenDuringDelete = await tokenManager.getAccessToken();
				secretDuringDelete = getGoogleRefreshToken(app);
			});
			const { provider } = makeProvider({
				createCalendar: vi.fn(async () => { if (scenario === 'fresh-inspect-throws') setCalendarTimeZone(app, 'Europe/Stockholm'); return CREATED_CAL; }),
				deleteCalendar: deleteSpy,
			});
			const engine = makeEngine(
				scenario === 'switch-apply-false'
					? { applyFirstSignIn: vi.fn(async () => false) }
					: { inspectFirstSignIn: vi.fn(async () => { throw new Error('List events failed'); }) },
			);
			expect(await completeGoogleAuthCallback({
				app, syncEngine: engine, authFlow, tokenManager,
				params: { code: 'c', state: 's' }, providerFactory: () => provider, notify: () => {},
			})).toBe(false);
			expect(deleteSpy).toHaveBeenCalledTimes(1);
			expect(tokenDuringDelete).toBe('at-new');
			expect(secretDuringDelete).toBe('rt-new');
			expect(getGoogleRefreshToken(app)).toBe(scenario === 'switch-apply-false' ? 'rt-old' : null);
			if (scenario === 'fresh-inspect-throws') expect(getCalendarTimeZone(app)).toBeNull();
		}
	});

	test('swallows deleteCalendar failures without masking original error or blocking rollback', async () => {
		for (const mode of ['throws', 'returns-false'] as const) {
			const onRollback = vi.fn();
			const notices: string[] = [];
			const deleteSpy = vi.fn(async () => { throw new Error('Delete failed'); });
			const { provider } = makeProvider({ deleteCalendar: deleteSpy });
			const engine = makeEngine({ applyFirstSignIn: vi.fn(async () => { if (mode === 'throws') throw new Error('Original sync error'); return false; }) });

			expect(await connectCalendarProvider({
				app: makeApp(), syncEngine: engine, provider, providerPreset: 'icloud', onRollback, notify: (m) => notices.push(m),
			})).toBe(false);
			expect(deleteSpy).toHaveBeenCalledTimes(1);
			expect(onRollback).toHaveBeenCalledTimes(1);
			expect(notices).toEqual([mode === 'throws' ? 'Original sync error' : "Couldn't finish syncing calendar reminders."]);
		}
	});

	test.each(['after-create', 'during-inspect', 'during-apply'] as const)('skips deleteCalendar when syncEngine is disposed (%s)', async (stage) => {
		let disposed = false;
		const { provider, deleteCalendar } = makeProvider({
			createCalendar: vi.fn(async () => { if (stage === 'after-create') disposed = true; return CREATED_CAL; }),
		});
		const engine = makeEngine({
			isDisposed: vi.fn(() => disposed), isAborted: vi.fn(() => disposed),
			inspectFirstSignIn: vi.fn(async () => {
				if (stage === 'during-inspect') { disposed = true; return { ops: [], desiredByFile: new Map(), aborted: true }; }
				return { ops: [], desiredByFile: new Map() };
			}),
			applyFirstSignIn: vi.fn(async () => { if (stage === 'during-apply') { disposed = true; return false; } return true; }),
		});
		expect(await connectCalendarProvider({ app: makeApp(), syncEngine: engine, provider, providerPreset: 'icloud', notify: () => {} })).toBe(false);
		expect(deleteCalendar).not.toHaveBeenCalled();
	});

	test('deletes newly created calendar when aborted after createCalendar, during pauseAndDrain, or after applyFirstSignIn while not disposed', async () => {
		for (const stage of ['after-create', 'pauseAndDrain', 'after-apply'] as const) {
			let aborted = false;
			const order: string[] = [];
			const deleteSpy = vi.fn(async () => { order.push('deleteCalendar'); });
			const { provider } = makeProvider({
				createCalendar: vi.fn(async () => { if (stage === 'after-create') aborted = true; return CREATED_CAL; }),
				deleteCalendar: deleteSpy,
			});
			const engine = makeEngine({
				isAborted: vi.fn(() => aborted),
				waitForTurnOff: vi.fn(async () => { order.push('waitForTurnOff'); }),
				pauseAndDrain: vi.fn(async () => { if (stage === 'pauseAndDrain') aborted = true; return { fullReconcile: false, forceDefaultHour: false }; }),
				applyFirstSignIn: vi.fn(async () => { if (stage === 'after-apply') aborted = true; return true; }),
			});
			expect(await connectCalendarProvider({
				app: makeApp(), syncEngine: engine, provider, providerPreset: 'icloud',
				onRollback: () => { order.push('onRollback'); }, notify: () => {},
			})).toBe(false);
			expect(deleteSpy).toHaveBeenCalledTimes(1);
			if (stage === 'pauseAndDrain') expect(order).toEqual(['deleteCalendar', 'waitForTurnOff']);
			if (stage === 'after-apply') expect(order).toEqual(['deleteCalendar', 'waitForTurnOff', 'waitForTurnOff', 'onRollback']);
		}
	});

	test('never deletes an existing calendar, when createCalendar throws, or after connection commits', async () => {
		for (const path of ['inspect-throws', 'diff-cancel', 'apply-false', 'apply-throws'] as const) {
			const { provider, deleteCalendar } = makeProvider({ listPrinceListsCalendars: vi.fn(async () => [EXISTING_CAL]) });
			mockChooseCalendar.mockResolvedValueOnce(EXISTING_CAL);
			if (path === 'diff-cancel') mockFirstSignInDiff.mockResolvedValueOnce(null);
			const engine = makeEngine({
				inspectFirstSignIn: vi.fn(async () => {
					if (path === 'inspect-throws') throw new Error('boom');
					return { ops: [{ kind: 'create' as const, event: {} as never }], desiredByFile: new Map() };
				}),
				applyFirstSignIn: vi.fn(async () => { if (path === 'apply-throws') throw new Error('boom'); return path !== 'apply-false'; }),
			});
			expect(await connectCalendarProvider({ app: makeApp(), syncEngine: engine, provider, providerPreset: 'icloud', notify: () => {} })).toBe(false);
			expect(deleteCalendar).not.toHaveBeenCalled();
		}

		const createFail = makeProvider({ createCalendar: vi.fn(async () => { throw new Error('MKCALENDAR 500'); }) });
		const createNotices: string[] = [];
		expect(await connectCalendarProvider({
			app: makeApp(), syncEngine: makeEngine(), provider: createFail.provider, providerPreset: 'icloud', notify: (m) => createNotices.push(m),
		})).toBe(false);
		expect(createFail.deleteCalendar).not.toHaveBeenCalled();
		expect(createNotices).toEqual(['MKCALENDAR 500']);

		const committedApp = makeApp();
		const committed = makeProvider();
		mockShowCreated.mockRejectedValueOnce(new Error('Modal failed'));
		expect(await connectCalendarProvider({ app: committedApp, syncEngine: makeEngine(), provider: committed.provider, providerPreset: 'icloud', notify: () => {} })).toBe(false);
		expect(getChosenCalendar(committedApp)?.url).toBe(CREATED_CAL.url);
		expect(committed.deleteCalendar).not.toHaveBeenCalled();
	});
});

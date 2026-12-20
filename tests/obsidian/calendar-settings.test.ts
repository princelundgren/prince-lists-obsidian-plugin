// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, Plugin } from 'obsidian';
import {
	completeGoogleAuthCallback,
	connectCalendarProvider,
	disconnectGoogleAccount,
} from '../../src/obsidian/calendar-connect';
import {
	calendarSettingItems,
	getCalendarControlValue,
	isCalendarControlKey,
	runSignInFlow,
	runTestConnection,
	setCalendarControlValue,
	type CalendarSettingsState,
} from '../../src/obsidian/calendar-settings';
import {
	clearCalendarPassword,
	effectiveServerUrl,
	getCalendarPassword,
	getCalendarPasswordKey,
	getCalendarProvider,
	getCalendarServerUrl,
	getCalendarTimeZone,
	getCalendarUsername,
	getChosenCalendar,
	getGoogleRefreshToken,
	hasCalendarPassword,
	isCalendarEnabled,
	setCalendarEnabled,
	setCalendarPassword,
	setCalendarPasswordKey,
	setCalendarProvider,
	setCalendarServerUrl,
	setCalendarTimeZone,
	setCalendarUsername,
	setChosenCalendar,
} from '../../src/obsidian/calendar-store';
import type { GoogleAuthFlow, GoogleTokenManager } from '../../src/obsidian/google-auth';
import { GOOGLE_REFRESH_TOKEN_SECRET_ID } from '../../src/obsidian/google-auth';
import type { PrinceListsCalendar } from '../../src/obsidian/calendar-provider';
import { CalendarSyncEngine } from '../../src/obsidian/calendar-sync';
import { DEFAULT_SETTINGS, PrinceListsSettingTab } from '../../src/obsidian/settings';
import type { OverdueLook } from '../../src/obsidian/overdue-look';

const mockTurnOffChoice = vi.fn<() => Promise<'delete' | 'keep' | 'cancel'>>();
const mockChooseCalendar = vi.fn<(app: App, calendars: PrinceListsCalendar[]) => Promise<PrinceListsCalendar | 'create' | null>>();
const mockFirstSignInDiff = vi.fn<() => Promise<'send' | 'keep' | null>>();
const mockShowCreated = vi.fn<(app: App, calendarName: string, providerName: string) => Promise<void>>();
const mockDiscover = vi.fn<() => Promise<void>>();
const mockListCalendars = vi.fn<() => Promise<PrinceListsCalendar[]>>();
const mockCreateCalendar = vi.fn<(name: string) => Promise<PrinceListsCalendar>>();
const mockCalDavCtor = vi.fn<(opts: { serverUrl: string; username: string; password: string }) => void>();

vi.mock('../../src/view/calendar-modals', () => ({
	askConfirmTurnOff: () => mockTurnOffChoice(),
	askChooseCalendar: (app: App, calendars: PrinceListsCalendar[]) => mockChooseCalendar(app, calendars),
	askFirstSignInDiff: () => mockFirstSignInDiff(),
	showCalendarCreated: (app: App, calendarName: string, providerName: string) => mockShowCreated(app, calendarName, providerName),
}));

vi.mock('../../src/obsidian/caldav-client', () => ({
	CalDavProvider: class {
		constructor(opts: { serverUrl: string; username: string; password: string }) {
			mockCalDavCtor(opts);
		}
		discover = mockDiscover;
		listPrinceListsCalendars = mockListCalendars;
		createCalendar = mockCreateCalendar;
	},
}));

const superGet = vi.fn((_key: string) => 'from-data-json');
const superSet = vi.fn(async (_key: string, _value: unknown) => {});
const tabUpdate = vi.fn();

vi.mock('obsidian', () => ({
	Notice: vi.fn(),
	Platform: { isDesktop: true, isMobile: false, isPhone: false, isTablet: false },
	getLanguage: () => 'en',
	PluginSettingTab: class {
		containerEl = document.createElement('div');
		constructor(public app: App, public plugin: Plugin) {}
		getControlValue(key: string): unknown {
			return superGet(key);
		}
		async setControlValue(key: string, value: unknown): Promise<void> {
			await superSet(key, value);
		}
		update(): void {
			tabUpdate();
		}
		display(): void {
			tabUpdate();
		}
		hide(): void {}
	},
}));

function makeApp(): App {
	const storage = new Map<string, unknown>();
	const secrets = new Map<string, string>();
	return {
		loadLocalStorage: (key: string) => storage.get(key) ?? null,
		saveLocalStorage: (key: string, data: unknown) => {
			if (data === null) storage.delete(key);
			else storage.set(key, data);
		},
		secretStorage: {
			getSecret: (id: string) => secrets.get(id) ?? null,
			setSecret: (id: string, val: string) => { secrets.set(id, val); },
			listSecrets: () => [...secrets.keys()],
		},
		vault: { getName: () => 'Demo' },
	} as unknown as App;
}

function makeEngine(turnOffResult = true): CalendarSyncEngine {
	return {
		syncAll: vi.fn(async () => {}),
		turnOff: vi.fn(async () => turnOffResult),
		sendAllAgain: vi.fn(async () => {}),
		resetHalt: vi.fn(),
		pauseAndDrain: vi.fn(async () => ({ fullReconcile: false, forceDefaultHour: false })),
		restorePending: vi.fn(),
		waitForTurnOff: vi.fn(async () => {}),
		getStopEpoch: vi.fn(() => 0),
		isDisposed: vi.fn(() => false),
		isAborted: vi.fn(() => false),
		inspectFirstSignIn: vi.fn(async () => ({ ops: [], desiredByFile: new Map() })),
		applyFirstSignIn: vi.fn(async () => true),
	} as unknown as CalendarSyncEngine;
}

function renderCalDavSetup(app: App, engine: CalendarSyncEngine, refresh: () => void, state: CalendarSettingsState) {
	const items = calendarSettingItems(app, engine, refresh, state);
	const passwordItem = items.find((i) => 'name' in i && i.name === 'App password');
	const footerItem = items.find((i) => 'name' in i && i.name === '' && (!('visible' in i) || (typeof i.visible === 'function' ? i.visible() : i.visible !== false)));
	const settingEl = document.createElement('div');
	settingEl.addClass = (...cls: string[]) => settingEl.classList.add(...cls);
	let inputEl!: HTMLInputElement;
	let clearBtnEl!: HTMLButtonElement;
	let onClear: (() => void) | undefined;
	if (passwordItem && 'render' in passwordItem && passwordItem.render) {
		passwordItem.render({
			settingEl,
			setDesc: () => {},
			addText: (cb: (t: { inputEl: HTMLInputElement }) => void) => {
				inputEl = document.createElement('input');
				inputEl.addClass = (...cls: string[]) => inputEl.classList.add(...cls);
				cb({ inputEl });
			},
			addButton: (cb: (b: unknown) => void) => {
				clearBtnEl = document.createElement('button');
				clearBtnEl.addClass = (...cls: string[]) => clearBtnEl.classList.add(...cls);
				const btn = {
					buttonEl: clearBtnEl,
					setButtonText: () => btn,
					onClick: (fn: () => void) => { onClear = fn; return btn; },
				};
				cb(btn);
			},
		} as never, {} as never);
	}
	const footerButtons: { text: string; onClick?: () => void }[] = [];
	if (footerItem && 'render' in footerItem && footerItem.render) {
		footerItem.render({
			setDesc: () => {},
			addButton: (cb: (b: unknown) => void) => {
				const entry: { text: string; onClick?: () => void } = { text: '' };
				const btn = {
					setButtonText: (t: string) => { entry.text = t; return btn; },
					setDisabled: () => btn,
					setCta: () => btn,
					onClick: (fn: () => void) => { entry.onClick = fn; return btn; },
				};
				cb(btn);
				footerButtons.push(entry);
			},
		} as never, {} as never);
	}
	return { inputEl, clearBtnEl, onClear, footerButtons };
}

beforeEach(() => {
	mockTurnOffChoice.mockReset();
	mockChooseCalendar.mockReset().mockImplementation(async (_app, calendars) => calendars[0] ?? null);
	mockFirstSignInDiff.mockReset().mockResolvedValue('send');
	mockShowCreated.mockReset().mockResolvedValue(undefined);
	mockDiscover.mockReset().mockResolvedValue(undefined);
	mockListCalendars.mockReset().mockResolvedValue([]);
	mockCreateCalendar.mockReset();
	mockCalDavCtor.mockReset();
	superGet.mockClear();
	superSet.mockClear();
	tabUpdate.mockClear();
});

describe('calendar settings presets and storage routing', () => {
	test('defaults to icloud, auto-fills preset URLs, and falls back to custom when serverUrl exists without provider', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();

		expect(getCalendarProvider(app)).toBe('icloud');
		expect(effectiveServerUrl(app)).toBe('https://caldav.icloud.com/');

		await setCalendarControlValue(app, engine, 'calendarProvider', 'fastmail', refresh);
		expect(getCalendarProvider(app)).toBe('fastmail');
		expect(effectiveServerUrl(app)).toBe('https://caldav.fastmail.com/');
		expect(getCalendarServerUrl(app)).toBe('https://caldav.fastmail.com/');

		// Switching from a preset to Nextcloud clears the stored preset URL.
		await setCalendarControlValue(app, engine, 'calendarProvider', 'nextcloud', refresh);
		expect(getCalendarServerUrl(app)).toBe('');

		// Fresh app with pre-existing serverUrl and no stored provider opens as custom.
		const legacyApp = makeApp();
		setCalendarServerUrl(legacyApp, 'https://dav.example.org/');
		expect(getCalendarProvider(legacyApp)).toBe('custom');
		expect(effectiveServerUrl(legacyApp)).toBe('https://dav.example.org/');
	});

	test('progressive disclosure shows Connect calendar when off, setup when editing, and one Connected row without calendar name', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();
		const state = { editingAccount: false };

		const visibleItems = () => calendarSettingItems(app, engine, refresh, state).filter((item) => {
			const vis = 'visible' in item ? item.visible : undefined;
			return typeof vis === 'function' ? vis() : vis !== false;
		});
		const isVisible = (name: string) => visibleItems().some((i) => 'name' in i && i.name === name);

		// While disconnected and not editing, only the Calendar sync row (Connect calendar) shows.
		expect(isVisible('Calendar sync')).toBe(true);
		expect(isVisible('Calendar service')).toBe(false);
		expect(isVisible('Server URL')).toBe(false);

		// Clicking Connect calendar enters setup; Server URL only for nextcloud/custom.
		state.editingAccount = true;
		expect(isVisible('Calendar sync')).toBe(false);
		expect(isVisible('Calendar service')).toBe(true);
		expect(isVisible('Server URL')).toBe(false);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'fastmail', refresh);
		expect(isVisible('Server URL')).toBe(false);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'nextcloud', refresh);
		expect(isVisible('Server URL')).toBe(true);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'custom', refresh);
		expect(isVisible('Server URL')).toBe(true);

		// Once connected, credentials collapse behind the connected Calendar sync row, which never shows the calendar's name.
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://cal/princelists-1/', id: 'princelists-1', name: 'PrinceLists – Demo' });
		state.editingAccount = false;
		expect(isVisible('Calendar sync')).toBe(true);
		expect(isVisible('Calendar service')).toBe(false);
		expect(isVisible('Server URL')).toBe(false);

		const connectedRow = visibleItems().find((i) => 'name' in i && i.name === 'Calendar sync');
		let renderedDesc = '';
		const connectedButtons: string[] = [];
		if (connectedRow && 'render' in connectedRow && connectedRow.render) {
			connectedRow.render({
				setDesc: (d: string) => { renderedDesc = d; },
				addButton: (cb: (btn: unknown) => void) => {
					const entry = { text: '' };
					const btn = {
						setButtonText: (t: string) => { entry.text = t; return btn; },
						setDisabled: () => btn,
						onClick: () => btn,
					};
					cb(btn);
					connectedButtons.push(entry.text);
				},
			} as never, {} as never);
		}
		expect(renderedDesc).toBe('Connected to Custom CalDAV server. Syncs automatically when lists change.');
		expect(renderedDesc).not.toContain('PrinceLists – Demo');
		expect(connectedButtons).toEqual(['Manual sync', 'Disconnect']);
	});

	test('routes calendar keys to local storage without touching data.json via super', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const settingChanged = vi.fn();
		const host = { settings: { ...DEFAULT_SETTINGS }, settingChanged, createScheduleNote: vi.fn() } as unknown as Plugin & {
			settings: typeof DEFAULT_SETTINGS;
			settingChanged: typeof settingChanged;
			createScheduleNote: () => Promise<void>;
		};
		const tab = new PrinceListsSettingTab(app, host, {} as OverdueLook, engine);

		expect(isCalendarControlKey('calendarUsername')).toBe(true);
		expect(isCalendarControlKey('defaultReminderTime')).toBe(false);

		await tab.setControlValue('calendarUsername', 'alice@example.com');
		expect(tab.getControlValue('calendarUsername')).toBe('alice@example.com');
		expect(superSet).not.toHaveBeenCalled();
		expect(settingChanged).not.toHaveBeenCalled();

		await tab.setControlValue('defaultReminderTime', '08:00');
		expect(superSet).toHaveBeenCalledWith('defaultReminderTime', '08:00');
		expect(settingChanged).toHaveBeenCalledWith('defaultReminderTime');
	});

	test('disconnect stays connected when canceled or when calendar deletion fails (edge 25)', async () => {
		const app = makeApp();
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://cal/princelists-1/', id: 'princelists-1', name: 'PrinceLists – Demo' });

		const turnOff = vi.fn(async () => false);
		const engine = { ...makeEngine(false), turnOff } as unknown as CalendarSyncEngine;
		const refresh = vi.fn();
		const state: CalendarSettingsState = { editingAccount: false };

		mockTurnOffChoice.mockResolvedValueOnce('cancel');
		await setCalendarControlValue(app, engine, 'calendarEnabled', false, refresh, state);
		expect(isCalendarEnabled(app)).toBe(true);
		expect(refresh).toHaveBeenCalledTimes(1);

		mockTurnOffChoice.mockResolvedValueOnce('delete');
		await setCalendarControlValue(app, engine, 'calendarEnabled', false, refresh, state);
		expect(turnOff).toHaveBeenCalledWith(true);
		expect(isCalendarEnabled(app)).toBe(true);
		expect(state.busyAction).toBeUndefined();
		expect(refresh).toHaveBeenCalledTimes(3);
	});

	test('stores separate write-only secrets per provider without manual IDs', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();

		setCalendarPassword(app, 'icloud-secret');
		expect(hasCalendarPassword(app)).toBe(true);
		expect(getCalendarPassword(app)).toBe('icloud-secret');

		await setCalendarControlValue(app, engine, 'calendarProvider', 'fastmail', refresh);
		setCalendarPassword(app, 'fastmail-secret');
		expect(getCalendarPassword(app)).toBe('fastmail-secret');

		await setCalendarControlValue(app, engine, 'calendarProvider', 'icloud', refresh);
		expect(getCalendarPassword(app)).toBe('icloud-secret');

		clearCalendarPassword(app);
		expect(hasCalendarPassword(app)).toBe(false);
	});

	test('sign-in auto-creates when 0 calendars exist and prompts to pick or create a new calendar when 1 or more exist (#644)', async () => {
		const app = makeApp();
		setCalendarUsername(app, 'alice@example.com');
		setCalendarPassword(app, 'app-secret');
		const engine = makeEngine();
		const refresh = vi.fn();

		const cal1: PrinceListsCalendar = { url: 'https://cal/princelists-1/', id: 'princelists-1', displayName: 'PrinceLists – Work' };
		const cal2: PrinceListsCalendar = { url: 'https://cal/princelists-2/', id: 'princelists-2', displayName: 'PrinceLists – Home' };
		const cal3: PrinceListsCalendar = { url: 'https://cal/princelists-3/', id: 'princelists-3', displayName: 'PrinceLists – Demo' };

		// 0 existing -> enables sync, creates one automatically, and shows the Calendar created popup.
		mockListCalendars.mockResolvedValueOnce([]);
		mockCreateCalendar.mockResolvedValueOnce(cal1);
		await runSignInFlow(app, engine, refresh);
		expect(isCalendarEnabled(app)).toBe(true);
		expect(mockCreateCalendar).toHaveBeenCalledTimes(1);
		expect(mockChooseCalendar).not.toHaveBeenCalled();
		expect(mockShowCreated).toHaveBeenCalledWith(app, 'PrinceLists – Work', 'Apple iCloud Calendar');
		expect(getChosenCalendar(app)?.id).toBe('princelists-1');

		// 1 existing -> asks the user; picking existing connects without creating another or showing created popup.
		mockCreateCalendar.mockClear();
		mockShowCreated.mockClear();
		mockListCalendars.mockResolvedValueOnce([cal1]);
		mockChooseCalendar.mockResolvedValueOnce(cal1);
		await runSignInFlow(app, engine, refresh);
		expect(mockCreateCalendar).not.toHaveBeenCalled();
		expect(mockChooseCalendar).toHaveBeenCalledWith(app, [cal1]);
		expect(mockShowCreated).not.toHaveBeenCalled();
		expect(getChosenCalendar(app)?.id).toBe('princelists-1');

		// 1 existing -> choosing 'create' creates a new calendar for this vault, skips diff prompt even with dated items, and shows Calendar created popup.
		mockCreateCalendar.mockClear();
		mockShowCreated.mockClear();
		mockChooseCalendar.mockClear();
		mockFirstSignInDiff.mockClear();
		const applySpy = vi.fn(async () => true);
		const createEngine = {
			...makeEngine(),
			inspectFirstSignIn: vi.fn(async () => ({ ops: [{ kind: 'create', event: {} as never }], desiredByFile: new Map() })),
			applyFirstSignIn: applySpy,
		} as unknown as CalendarSyncEngine;
		mockListCalendars.mockResolvedValueOnce([cal1]);
		mockChooseCalendar.mockResolvedValueOnce('create');
		mockCreateCalendar.mockResolvedValueOnce(cal3);
		await runSignInFlow(app, createEngine, refresh);
		expect(mockChooseCalendar).toHaveBeenCalledWith(app, [cal1]);
		expect(mockCreateCalendar).toHaveBeenCalledWith('PrinceLists – Demo');
		expect(mockFirstSignInDiff).not.toHaveBeenCalled();
		expect(applySpy).toHaveBeenCalledWith('send', expect.anything(), expect.anything(), expect.objectContaining({ id: 'princelists-3' }));
		expect(mockShowCreated).toHaveBeenCalledWith(app, 'PrinceLists – Demo', 'Apple iCloud Calendar');
		expect(getChosenCalendar(app)?.id).toBe('princelists-3');

		// 1 existing -> canceling leaves the chosen calendar unchanged and does not create one.
		mockCreateCalendar.mockClear();
		mockShowCreated.mockClear();
		mockChooseCalendar.mockClear();
		refresh.mockClear();
		mockListCalendars.mockResolvedValueOnce([cal1]);
		mockChooseCalendar.mockResolvedValueOnce(null);
		await runSignInFlow(app, engine, refresh);
		expect(mockCreateCalendar).not.toHaveBeenCalled();
		expect(mockShowCreated).not.toHaveBeenCalled();
		expect(refresh).not.toHaveBeenCalled();
		expect(getChosenCalendar(app)?.id).toBe('princelists-3');

		// >1 existing -> picks among existing or creates a new calendar for this vault.
		mockCreateCalendar.mockClear();
		mockShowCreated.mockClear();
		mockChooseCalendar.mockClear();
		mockListCalendars.mockResolvedValueOnce([cal1, cal2]);
		mockChooseCalendar.mockResolvedValueOnce(cal2);
		await runSignInFlow(app, engine, refresh);
		expect(mockCreateCalendar).not.toHaveBeenCalled();
		expect(mockChooseCalendar).toHaveBeenCalledWith(app, [cal1, cal2]);
		expect(mockShowCreated).not.toHaveBeenCalled();
		expect(getChosenCalendar(app)?.id).toBe('princelists-2');

		mockListCalendars.mockResolvedValueOnce([cal1, cal2]);
		mockChooseCalendar.mockResolvedValueOnce('create');
		mockCreateCalendar.mockResolvedValueOnce(cal3);
		await runSignInFlow(app, engine, refresh);
		expect(mockCreateCalendar).toHaveBeenCalledWith('PrinceLists – Demo');
		expect(mockShowCreated).toHaveBeenCalledWith(app, 'PrinceLists – Demo', 'Apple iCloud Calendar');
		expect(getChosenCalendar(app)?.id).toBe('princelists-3');
	});

	test('test connection verifies credentials read-only without creating a calendar or enabling sync', async () => {
		const app = makeApp();
		setCalendarUsername(app, 'alice@example.com');
		setCalendarPassword(app, 'app-secret');

		mockListCalendars.mockResolvedValueOnce([]);
		expect(await runTestConnection(app)).toBe(true);
		expect(mockDiscover).toHaveBeenCalledTimes(1);
		expect(mockCreateCalendar).not.toHaveBeenCalled();
		expect(isCalendarEnabled(app)).toBe(false);

		mockDiscover.mockRejectedValueOnce(new Error('Calendar sign-in was rejected (401).'));
		expect(await runTestConnection(app)).toBe(false);
	});

	test('draft provider state never corrupts active provider on Cancel and hides CalDAV fields for Google', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();
		setCalendarProvider(app, 'icloud');
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://cal/princelists-1/', id: 'princelists-1', name: 'PL' });

		const state: CalendarSettingsState = { editingAccount: true, selectedProvider: 'icloud' };
		const visibleNames = () => calendarSettingItems(app, engine, refresh, state)
			.filter((item) => {
				const vis = 'visible' in item ? item.visible : undefined;
				return typeof vis === 'function' ? vis() : vis !== false;
			})
			.map((item) => ('name' in item ? item.name : ''));

		// Switching to Google in draft mode does not persist to localStorage.
		await setCalendarControlValue(app, engine, 'calendarProvider', 'google', refresh, state);
		expect(getCalendarProvider(app)).toBe('icloud');
		expect(getCalendarControlValue(app, 'calendarProvider', state)).toBe('google');
		expect(visibleNames()).toContain('Calendar service');
		expect(visibleNames()).not.toContain('Server URL');
		expect(visibleNames()).not.toContain('Apple Account email');
		expect(visibleNames()).not.toContain('App password');

		// Only the Google footer row is visible (Cancel + Sign in with Google, no Test/Save).
		const visibleFooters = calendarSettingItems(app, engine, refresh, state).filter((item) => {
			const vis = 'visible' in item ? item.visible : undefined;
			const shown = typeof vis === 'function' ? vis() : vis !== false;
			return shown && 'name' in item && item.name === '';
		});
		expect(visibleFooters).toHaveLength(1);
		const footer = visibleFooters[0];
		const buttons: { text: string; disabled: boolean; onClick?: () => void }[] = [];
		if (footer && 'render' in footer && footer.render) {
			footer.render({
				setDesc: () => {},
				addButton: (cb: (btn: unknown) => void) => {
					const entry: { text: string; disabled: boolean; onClick?: () => void } = { text: '', disabled: false };
					const btn = {
						setButtonText: (t: string) => { entry.text = t; return btn; },
						setDisabled: (d: boolean) => { entry.disabled = d; return btn; },
						setCta: () => btn,
						onClick: (fn: () => void) => { entry.onClick = fn; return btn; },
					};
					cb(btn);
					buttons.push(entry);
				},
			} as never, {} as never);
		}
		expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Sign in with Google']);

		// Clicking Cancel leaves the persisted iCloud provider untouched.
		buttons.find((b) => b.text === 'Cancel')?.onClick?.();
		expect(state.editingAccount).toBe(false);
		expect(state.selectedProvider).toBeUndefined();
		expect(getCalendarProvider(app)).toBe('icloud');
	});

	test('saving a non-Google provider clears Google token manager, refresh token, and timezone', async () => {
		const app = makeApp();
		setCalendarProvider(app, 'google');
		app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'google-rt');
		setCalendarTimeZone(app, 'Europe/Stockholm');
		setCalendarUsername(app, 'alice@example.com');
		setCalendarPassword(app, 'icloud-pass', 'icloud');

		const engine = makeEngine();
		const refresh = vi.fn();
		const clearTokens = vi.fn();
		const state: CalendarSettingsState = { editingAccount: true, selectedProvider: 'icloud' };
		const cal1: PrinceListsCalendar = { url: 'https://cal/princelists-1/', id: 'princelists-1', displayName: 'PL' };
		mockListCalendars.mockResolvedValueOnce([cal1]);

		await runSignInFlow(app, engine, refresh, state, { startSignIn: vi.fn(async () => {}), clearTokens });

		expect(getCalendarProvider(app)).toBe('icloud');
		expect(clearTokens).toHaveBeenCalledTimes(1);
		expect(getGoogleRefreshToken(app)).toBeNull();
		expect(getCalendarTimeZone(app)).toBeNull();
	});

	test('completeGoogleAuthCallback finishes sign-in even when Settings is closed', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const onConnected = vi.fn();
		const tokenManager = { clear: vi.fn() } as unknown as GoogleTokenManager;
		const authFlow = {
			matchesPendingState: vi.fn(() => true),
			handleCallback: vi.fn(async () => {
				app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-live');
				return { ok: true as const };
			}),
		} as unknown as GoogleAuthFlow;
		const googleProvider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://www.googleapis.com/calendar/v3/calendars/cal1', id: 'princelists-0123456789abcdef', displayName: 'PrinceLists – Demo' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};

		const ok = await completeGoogleAuthCallback({
			app,
			syncEngine: engine,
			authFlow,
			tokenManager,
			params: { code: 'abc', state: 'xyz' },
			providerFactory: () => googleProvider,
			onConnected,
		});

		expect(ok).toBe(true);
		expect(getCalendarProvider(app)).toBe('google');
		expect(isCalendarEnabled(app)).toBe(true);
		expect(getChosenCalendar(app)?.id).toBe('princelists-0123456789abcdef');
		expect(onConnected).toHaveBeenCalledTimes(1);
	});

	test('disconnectGoogleAccount keeps remote grant on Keep and revokes (with notice on failure) on Delete', async () => {
		const app = makeApp();
		app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-1');
		setCalendarTimeZone(app, 'Europe/Stockholm');
		const clear = vi.fn();
		const tokenManager = { clear } as unknown as GoogleTokenManager;
		const revokeFn = vi.fn(async () => false);
		const notices: string[] = [];

		// Keep: clears local state only, never revokes.
		await disconnectGoogleAccount({
			app,
			tokenManager,
			deleteCalendar: false,
			revokeFn,
			notify: (m) => notices.push(m),
		});
		expect(revokeFn).not.toHaveBeenCalled();
		expect(clear).toHaveBeenCalledTimes(1);
		expect(getGoogleRefreshToken(app)).toBeNull();
		expect(getCalendarTimeZone(app)).toBeNull();
		expect(notices).toEqual([]);

		// Delete with revoke failure: still clears local state and surfaces notice.
		app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-2');
		setCalendarTimeZone(app, 'Europe/Stockholm');
		await disconnectGoogleAccount({
			app,
			tokenManager,
			deleteCalendar: true,
			revokeFn,
			notify: (m) => notices.push(m),
		});
		expect(revokeFn).toHaveBeenCalledWith('rt-2');
		expect(getGoogleRefreshToken(app)).toBeNull();
		expect(getCalendarTimeZone(app)).toBeNull();
		expect(notices).toHaveLength(1);
		expect(notices[0]).toContain('Google Account settings');
	});

	test('disconnectGoogleAccount still clears local state and notifies when revokeFn rejects', async () => {
		const app = makeApp();
		app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-throw');
		setCalendarTimeZone(app, 'Europe/Stockholm');
		const clear = vi.fn();
		const tokenManager = { clear } as unknown as GoogleTokenManager;
		const revokeFn = vi.fn(async () => { throw new Error('network down'); });
		const notices: string[] = [];

		await disconnectGoogleAccount({
			app,
			tokenManager,
			deleteCalendar: true,
			revokeFn,
			notify: (m) => notices.push(m),
		});

		expect(clear).toHaveBeenCalledTimes(1);
		expect(getGoogleRefreshToken(app)).toBeNull();
		expect(getCalendarTimeZone(app)).toBeNull();
		expect(notices).toHaveLength(1);
		expect(notices[0]).toContain('Google Account settings');
	});

	test('completeGoogleAuthCallback shows progress notice only on valid state+code and restores previous token on cancel when already connected', async () => {
		const app = makeApp();
		setCalendarProvider(app, 'google');
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://www.googleapis.com/calendar/v3/calendars/cal1', id: 'princelists-0123456789abcdef', name: 'PL' });
		app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-previous');

		const engine = makeEngine();
		const clearTokenManager = vi.fn();
		const tokenManager = { clear: clearTokenManager } as unknown as GoogleTokenManager;

		// Error / mismatched state: no "Signing in to Google Calendar…" notice.
		const mismatchNotices: string[] = [];
		const mismatchFlow = {
			matchesPendingState: vi.fn(() => false),
			handleCallback: vi.fn(async () => ({ ok: false as const, reason: 'state-mismatch' as const })),
		} as unknown as GoogleAuthFlow;
		await completeGoogleAuthCallback({
			app,
			syncEngine: engine,
			authFlow: mismatchFlow,
			tokenManager,
			params: { code: 'abc', state: 'bad' },
			notify: (m) => mismatchNotices.push(m),
		});
		expect(mismatchNotices).not.toContain('Signing in to Google Calendar…');

		const errorNotices: string[] = [];
		const errorFlow = {
			matchesPendingState: vi.fn(() => true),
			handleCallback: vi.fn(async () => ({ ok: false as const, reason: 'cancelled' as const, error: 'access_denied' })),
		} as unknown as GoogleAuthFlow;
		await completeGoogleAuthCallback({
			app,
			syncEngine: engine,
			authFlow: errorFlow,
			tokenManager,
			params: { error: 'access_denied', state: 'xyz' },
			notify: (m) => errorNotices.push(m),
		});
		expect(errorNotices).not.toContain('Signing in to Google Calendar…');

		// Valid callback where user cancels calendar picker: shows progress notice, restores previous refresh token.
		const cancelNotices: string[] = [];
		const validFlow = {
			matchesPendingState: vi.fn(() => true),
			handleCallback: vi.fn(async () => {
				app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-new');
				return { ok: true as const };
			}),
		} as unknown as GoogleAuthFlow;
		const googleProvider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://www.googleapis.com/calendar/v3/calendars/cal1', id: 'princelists-0123456789abcdef', displayName: 'Cal 1' },
				{ url: 'https://www.googleapis.com/calendar/v3/calendars/cal2', id: 'princelists-fedcba9876543210', displayName: 'Cal 2' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};
		mockChooseCalendar.mockResolvedValueOnce(null);

		const ok = await completeGoogleAuthCallback({
			app,
			syncEngine: engine,
			authFlow: validFlow,
			tokenManager,
			params: { code: 'abc', state: 'xyz' },
			providerFactory: () => googleProvider,
			notify: (m) => cancelNotices.push(m),
		});

		expect(ok).toBe(false);
		expect(cancelNotices).toContain('Signing in to Google Calendar…');
		expect(getGoogleRefreshToken(app)).toBe('rt-previous');
		expect(clearTokenManager).toHaveBeenCalled();
	});

	test('connectCalendarProvider does not persist or clear Google tokens when applyFirstSignIn returns false', async () => {
		const app = makeApp();
		setCalendarProvider(app, 'google');
		app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-keep');
		setCalendarTimeZone(app, 'Europe/Stockholm');

		const engine = {
			...makeEngine(),
			applyFirstSignIn: vi.fn(async () => false),
		} as unknown as CalendarSyncEngine;
		const onClearGoogle = vi.fn();
		const onConnected = vi.fn();
		const notices: string[] = [];
		const provider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://cal/princelists-1/', id: 'princelists-1', displayName: 'PL' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};

		const ok = await connectCalendarProvider({
			app,
			syncEngine: engine,
			provider,
			providerPreset: 'icloud',
			onClearGoogle,
			onConnected,
			notify: (m) => notices.push(m),
		});

		expect(ok).toBe(false);
		expect(getCalendarProvider(app)).toBe('google');
		expect(isCalendarEnabled(app)).toBe(false);
		expect(getChosenCalendar(app)).toBeNull();
		expect(getGoogleRefreshToken(app)).toBe('rt-keep');
		expect(getCalendarTimeZone(app)).toBe('Europe/Stockholm');
		expect(onClearGoogle).not.toHaveBeenCalled();
		expect(onConnected).not.toHaveBeenCalled();
		expect(notices).not.toContain('Calendar sync connected.');
	});

	test('connectCalendarProvider clears old timezone when switching from one Google Calendar to another', async () => {
		const app = makeApp();
		setCalendarProvider(app, 'google');
		setCalendarEnabled(app, true);
		setChosenCalendar(app, {
			url: 'https://www.googleapis.com/calendar/v3/calendars/calA',
			id: 'princelists-1111111111111111',
			name: 'Cal A',
		});
		setCalendarTimeZone(app, 'America/New_York');

		const engine = makeEngine();
		const provider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://www.googleapis.com/calendar/v3/calendars/calB', id: 'princelists-2222222222222222', displayName: 'Cal B' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};

		const ok = await connectCalendarProvider({
			app,
			syncEngine: engine,
			provider,
			providerPreset: 'google',
			notify: () => {},
		});

		expect(ok).toBe(true);
		expect(getChosenCalendar(app)?.url).toBe('https://www.googleapis.com/calendar/v3/calendars/calB');
		expect(getCalendarTimeZone(app)).toBeNull();
	});

	test('draft serverUrl and username stay isolated until Save, clear preset URLs for nextcloud/custom, and render CalDAV footer row', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();
		setCalendarProvider(app, 'icloud');
		setCalendarUsername(app, 'saved@icloud.com');
		setCalendarPassword(app, 'nc-secret', 'nextcloud');

		const state: CalendarSettingsState = {
			editingAccount: true,
			selectedProvider: 'icloud',
			draftServerUrl: 'https://caldav.icloud.com/',
			draftUsername: 'saved@icloud.com',
		};

		// Switching draft provider from icloud to nextcloud clears the iCloud preset URL in draft without touching storage.
		await setCalendarControlValue(app, engine, 'calendarProvider', 'nextcloud', refresh, state);
		expect(getCalendarControlValue(app, 'calendarServerUrl', state)).toBe('');
		expect(getCalendarServerUrl(app)).toBe('https://caldav.icloud.com/');

		// Editing draft URL and username does not touch persisted values.
		await setCalendarControlValue(app, engine, 'calendarServerUrl', 'https://nc.example.com/dav/', refresh, state);
		await setCalendarControlValue(app, engine, 'calendarUsername', 'draft-user', refresh, state);
		expect(getCalendarServerUrl(app)).toBe('https://caldav.icloud.com/');
		expect(getCalendarUsername(app)).toBe('saved@icloud.com');

		// CalDAV footer row shows Cancel, Test, Save.
		const visibleFooters = calendarSettingItems(app, engine, refresh, state).filter((item) => {
			const vis = 'visible' in item ? item.visible : undefined;
			const shown = typeof vis === 'function' ? vis() : vis !== false;
			return shown && 'name' in item && item.name === '';
		});
		expect(visibleFooters).toHaveLength(1);
		const buttons: { text: string; disabled: boolean; onClick?: () => void }[] = [];
		const footer = visibleFooters[0];
		if (footer && 'render' in footer && footer.render) {
			footer.render({
				setDesc: () => {},
				addButton: (cb: (btn: unknown) => void) => {
					const entry: { text: string; disabled: boolean; onClick?: () => void } = { text: '', disabled: false };
					const btn = {
						setButtonText: (t: string) => { entry.text = t; return btn; },
						setDisabled: (d: boolean) => { entry.disabled = d; return btn; },
						setCta: () => btn,
						onClick: (fn: () => void) => { entry.onClick = fn; return btn; },
					};
					cb(btn);
					buttons.push(entry);
				},
			} as never, {} as never);
		}
		expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Test', 'Save']);

		// Cancel discards draft without altering persisted storage.
		buttons.find((b) => b.text === 'Cancel')?.onClick?.();
		expect(getCalendarServerUrl(app)).toBe('https://caldav.icloud.com/');
		expect(getCalendarUsername(app)).toBe('saved@icloud.com');
		expect(state.draftServerUrl).toBeUndefined();
		expect(state.draftUsername).toBeUndefined();

		// Saving persists draft serverUrl and username.
		state.editingAccount = true;
		state.selectedProvider = 'nextcloud';
		state.draftServerUrl = 'https://nc.example.com/dav/';
		state.draftUsername = 'draft-user';
		const cal1: PrinceListsCalendar = { url: 'https://nc.example.com/dav/princelists-1/', id: 'princelists-1', displayName: 'PL' };
		mockListCalendars.mockResolvedValueOnce([cal1]);
		const cancelSignIn = vi.fn();
		const clearTokens = vi.fn();
		await runSignInFlow(app, engine, refresh, state, { startSignIn: vi.fn(async () => {}), cancelSignIn, clearTokens });

		expect(getCalendarProvider(app)).toBe('nextcloud');
		expect(getCalendarServerUrl(app)).toBe('https://nc.example.com/dav/');
		expect(getCalendarUsername(app)).toBe('draft-user');
		expect(cancelSignIn).toHaveBeenCalledTimes(1);
		expect(clearTokens).toHaveBeenCalledTimes(1);
	});

	test('draft app password stays isolated on blur, Clear, Cancel, Test, and failed Save, and persists only on successful Save (#643)', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();
		setCalendarProvider(app, 'icloud');
		setCalendarUsername(app, 'first@example.com');
		setCalendarPassword(app, 'first-app-password', 'icloud');
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://cal/princelists-1/', id: 'princelists-1', name: 'PL' });

		const state: CalendarSettingsState = {
			editingAccount: true,
			selectedProvider: 'icloud',
			draftServerUrl: 'https://caldav.icloud.com/',
			draftUsername: 'first@example.com',
		};

		const renderPasswordAndFooter = () => renderCalDavSetup(app, engine, refresh, state);

		// 1. Type a new password, blur, then Cancel: secret store stays untouched and field stays write-only.
		const ui1 = renderPasswordAndFooter();
		expect(ui1.inputEl.value).toBe('');
		expect(ui1.clearBtnEl.hidden).toBe(false);
		ui1.inputEl.value = 'second-app-password';
		ui1.inputEl.dispatchEvent(new Event('change'));
		ui1.inputEl.dispatchEvent(new Event('blur'));
		expect(getCalendarPassword(app, 'icloud')).toBe('first-app-password');
		ui1.footerButtons.find((b) => b.text === 'Cancel')?.onClick?.();
		expect(getCalendarPassword(app, 'icloud')).toBe('first-app-password');
		expect(state.editingAccount).toBe(false);
		expect(state.draftPassword).toBeUndefined();
		expect(state.draftPasswordCleared).toBe(false);

		// 2. Clear then Cancel: secret store stays untouched, Clear hides button, and typing + erasing after Clear does not resurrect the old secret.
		state.editingAccount = true;
		state.selectedProvider = 'icloud';
		state.draftServerUrl = 'https://caldav.icloud.com/';
		state.draftUsername = 'first@example.com';
		const ui2 = renderPasswordAndFooter();
		expect(ui2.clearBtnEl.hidden).toBe(false);
		ui2.onClear?.();
		expect(ui2.clearBtnEl.hidden).toBe(true);
		expect(getCalendarPassword(app, 'icloud')).toBe('first-app-password');
		expect(await runTestConnection(app, state)).toBe(false);
		ui2.inputEl.value = 'temp';
		ui2.inputEl.dispatchEvent(new Event('input'));
		expect(ui2.clearBtnEl.hidden).toBe(false);
		ui2.inputEl.value = '';
		ui2.inputEl.dispatchEvent(new Event('input'));
		expect(ui2.clearBtnEl.hidden).toBe(true);
		expect(await runTestConnection(app, state)).toBe(false);

		// Switching provider resets draftPassword and draftPasswordCleared and clears DOM value even when switching to Google.
		ui2.inputEl.value = 'google-switch-secret';
		ui2.inputEl.dispatchEvent(new Event('input'));
		await setCalendarControlValue(app, engine, 'calendarProvider', 'google', refresh, state);
		expect(state.draftPassword).toBeUndefined();
		expect(state.draftPasswordCleared).toBe(false);
		expect(ui2.inputEl.value).toBe('');

		ui2.footerButtons.find((b) => b.text === 'Cancel')?.onClick?.();
		expect(getCalendarPassword(app, 'icloud')).toBe('first-app-password');

		// 3. Clicking the rendered Test button flushes an un-blurred value before redraw and tests without storing it.
		state.editingAccount = true;
		state.selectedProvider = 'icloud';
		state.draftServerUrl = 'https://caldav.icloud.com/';
		state.draftUsername = 'first@example.com';
		const ui3 = renderPasswordAndFooter();
		ui3.inputEl.value = 'tested-app-password';
		mockListCalendars.mockResolvedValueOnce([]);
		ui3.footerButtons.find((b) => b.text === 'Test')?.onClick?.();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(mockCalDavCtor).toHaveBeenLastCalledWith({
			serverUrl: 'https://caldav.icloud.com/',
			username: 'first@example.com',
			password: 'tested-app-password',
		});
		expect(getCalendarPassword(app, 'icloud')).toBe('first-app-password');

		// 4. Failed Save via rendered Save button leaves the stored password unchanged.
		ui3.inputEl.value = 'failed-app-password';
		mockDiscover.mockRejectedValueOnce(new Error('Network down'));
		ui3.footerButtons.find((b) => b.text === 'Save')?.onClick?.();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(getCalendarPassword(app, 'icloud')).toBe('first-app-password');

		// 5. Successful Save via rendered Save button stores the snapshotted draft password and clears draft state.
		ui3.inputEl.value = 'saved-app-password';
		const cal1: PrinceListsCalendar = { url: 'https://cal/princelists-1/', id: 'princelists-1', displayName: 'PL' };
		mockListCalendars.mockResolvedValueOnce([cal1]);
		ui3.footerButtons.find((b) => b.text === 'Save')?.onClick?.();
		expect(ui3.inputEl.disabled).toBe(true);
		expect(ui3.clearBtnEl.disabled).toBe(true);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(getCalendarPassword(app, 'icloud')).toBe('saved-app-password');
		expect(state.editingAccount).toBe(false);
		expect(state.draftPassword).toBeUndefined();
		expect(state.draftPasswordCleared).toBe(false);
		expect(ui3.inputEl.disabled).toBe(false);
		expect(ui3.clearBtnEl.disabled).toBe(false);
	});

	test.each([
		['succeeds', () => mockDiscover.mockResolvedValue(undefined)],
		['fails', () => mockDiscover.mockRejectedValue(new Error('Network down'))],
	])('a typed app password survives a Test that %s and a failed Save, and is stored by the Save that connects', async (_outcome, arrangeServer) => {
		const app = makeApp();
		const state: CalendarSettingsState = {
			editingAccount: true,
			selectedProvider: 'icloud',
			draftServerUrl: 'https://caldav.icloud.com/',
			draftUsername: 'first@example.com',
		};
		// Obsidian's update() clears each row and renders it again, so every refresh makes a new input.
		const render = () => renderCalDavSetup(app, makeEngine(), () => { ui = render(); }, state);
		let ui = render();
		const click = async (text: string) => {
			ui.footerButtons.find((b) => b.text === text)?.onClick?.();
			await new Promise((resolve) => setTimeout(resolve, 0));
		};
		arrangeServer();
		const typedInto = ui.inputEl;
		typedInto.value = 'typed-app-password';

		await click('Test');
		expect(ui.inputEl).not.toBe(typedInto);
		expect(ui.inputEl.value).toBe('typed-app-password');

		await click('Test');
		expect(mockCalDavCtor).toHaveBeenCalledTimes(2);
		expect(mockCalDavCtor).toHaveBeenLastCalledWith(expect.objectContaining({ password: 'typed-app-password' }));
		expect(getCalendarPassword(app, 'icloud')).toBe('');

		mockDiscover.mockRejectedValueOnce(new Error('Network down'));
		await click('Save');
		expect(ui.inputEl.value).toBe('typed-app-password');
		expect(getCalendarPassword(app, 'icloud')).toBe('');

		mockDiscover.mockResolvedValue(undefined);
		mockListCalendars.mockResolvedValue([{ url: 'https://cal/princelists-1/', id: 'princelists-1', displayName: 'PL' }]);
		await click('Save');
		expect(getCalendarPassword(app, 'icloud')).toBe('typed-app-password');
		expect(ui.inputEl.value).toBe('');
	});

	test('getCalendarPassword falls back to legacy secret when providerOverride matches active provider, and setCalendarPassword updates passwordSecretKey', () => {
		const app = makeApp();
		setCalendarProvider(app, 'icloud');
		setCalendarPasswordKey(app, 'legacy-custom-secret');
		app.secretStorage.setSecret('legacy-custom-secret', 'old-secret');

		expect(getCalendarPassword(app, 'icloud')).toBe('old-secret');
		expect(getCalendarPassword(app, 'fastmail')).toBe('');

		setCalendarPassword(app, 'new-icloud-secret', 'icloud');
		expect(getCalendarPasswordKey(app)).toBe('princelists-caldav-icloud');
		expect(getCalendarPassword(app, 'icloud')).toBe('new-icloud-secret');
	});

	test('notifyCalendarConnected uses update() fallback when connected, skips when detached, and hide() clears callbacks', () => {
		const app = makeApp();
		const engine = makeEngine();
		const host = { settings: { ...DEFAULT_SETTINGS }, settingChanged: vi.fn(), createScheduleNote: vi.fn() } as unknown as Plugin & {
			settings: typeof DEFAULT_SETTINGS;
			settingChanged: () => void;
			createScheduleNote: () => Promise<void>;
		};
		const tab = new PrinceListsSettingTab(app, host, {} as OverdueLook, engine);

		// Detached containerEl: notifyCalendarConnected does not call update().
		tab.notifyCalendarConnected();
		expect(tabUpdate).not.toHaveBeenCalled();

		// Attached containerEl with no redraw callback: falls back to update().
		document.body.appendChild(tab.containerEl);
		try {
			tab.notifyCalendarConnected();
			expect(tabUpdate).toHaveBeenCalledTimes(1);

			// After hide(), redraw/flushPassword are cleared so a subsequent attached notify falls back to update().
			tab.getSettingDefinitions();
			tab.hide();
			tab.notifyCalendarConnected();
			expect(tabUpdate).toHaveBeenCalledTimes(2);
		} finally {
			tab.containerEl.remove();
		}
	});

	test('settings action buttons ignore double-clicks while busy and Google Cancel invokes cancelSignIn', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();
		const state: CalendarSettingsState = { editingAccount: true, selectedProvider: 'google' };
		let resolveSignIn!: () => void;
		const startSignIn = vi.fn(() => new Promise<void>((resolve) => { resolveSignIn = resolve; }));
		const cancelSignIn = vi.fn();

		const items = calendarSettingItems(app, engine, refresh, state, {
			startSignIn,
			cancelSignIn,
			clearTokens: vi.fn(),
		});
		const googleFooter = items.find((item) => {
			const vis = 'visible' in item ? item.visible : undefined;
			const shown = typeof vis === 'function' ? vis() : vis !== false;
			return shown && 'name' in item && item.name === '';
		});
		let footerDesc = '';
		const classes: string[] = [];
		const attrs: Record<string, string> = {};
		const buttons: { text: string; disabled: boolean; onClick?: () => void }[] = [];
		if (googleFooter && 'render' in googleFooter && googleFooter.render) {
			googleFooter.render({
				settingEl: { addClass: (cls: string) => { classes.push(cls); } },
				descEl: { setAttribute: (k: string, v: string) => { attrs[k] = v; } },
				setDesc: (d: string) => { footerDesc = d; },
				addButton: (cb: (btn: unknown) => void) => {
					const entry: { text: string; disabled: boolean; onClick?: () => void } = { text: '', disabled: false };
					const btn = {
						setButtonText: (t: string) => { entry.text = t; return btn; },
						setDisabled: (d: boolean) => { entry.disabled = d; return btn; },
						setCta: () => btn,
						onClick: (fn: () => void) => { entry.onClick = fn; return btn; },
					};
					cb(btn);
					buttons.push(entry);
				},
			} as never, {} as never);
		}
		expect(classes).toContain('princelists-calendar-actions');
		expect(attrs['aria-live']).toBe('polite');

		const cancelBtn = buttons[0]!;
		const signInBtn = buttons[1]!;
		signInBtn.onClick?.();
		signInBtn.onClick?.();
		expect(startSignIn).toHaveBeenCalledTimes(1);

		resolveSignIn();
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();

		// Once browser opened, enters waiting-google: Sign in disabled, Cancel stays enabled, extra clicks ignored.
		expect(state.busyAction).toBe('waiting-google');
		expect(footerDesc).toBe('Waiting for Google sign-in in your browser…');
		expect(signInBtn.text).toBe('Waiting for Google…');
		expect(signInBtn.disabled).toBe(true);
		expect(cancelBtn.disabled).toBe(false);

		signInBtn.onClick?.();
		expect(startSignIn).toHaveBeenCalledTimes(1);

		cancelBtn.onClick?.();
		expect(cancelSignIn).toHaveBeenCalledTimes(1);
		expect(state.busyAction).toBeUndefined();
		expect(state.editingAccount).toBe(false);
	});

	test('connectCalendarProvider awaits pauseAndDrain before resetHalt and applyFirstSignIn', async () => {
		const app = makeApp();
		const order: string[] = [];
		let releaseDrain!: () => void;
		const engine = makeEngine();
		engine.pauseAndDrain = vi.fn(() => new Promise<{ fullReconcile: boolean; forceDefaultHour: boolean }>((resolve) => {
			order.push('pauseAndDrain:start');
			releaseDrain = () => {
				order.push('pauseAndDrain:done');
				resolve({ fullReconcile: false, forceDefaultHour: false });
			};
		}));
		engine.resetHalt = vi.fn(() => { order.push('resetHalt'); });
		engine.applyFirstSignIn = vi.fn(async () => {
			order.push('applyFirstSignIn');
			return true;
		});

		const provider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://www.googleapis.com/calendar/v3/calendars/c1', id: 'princelists-0123456789abcdef', displayName: 'PrinceLists (Demo)' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};

		const connecting = connectCalendarProvider({
			app,
			syncEngine: engine,
			provider,
			providerPreset: 'google',
		});
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		expect(order).toEqual(['pauseAndDrain:start']);

		releaseDrain();
		const ok = await connecting;
		expect(ok).toBe(true);
		expect(order).toEqual(['pauseAndDrain:start', 'pauseAndDrain:done', 'resetHalt', 'applyFirstSignIn']);
	});

	test('connectCalendarProvider clears cached timezone before applyFirstSignIn and restores it if applyFirstSignIn fails', async () => {
		const app = makeApp();
		setCalendarProvider(app, 'google');
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://www.googleapis.com/calendar/v3/calendars/old', id: 'princelists-1111111111111111', name: 'Old' });
		setCalendarTimeZone(app, 'America/New_York');

		let tzDuringApply: string | null = 'unset';
		const syncAll = vi.fn(async () => {});
		const engine = makeEngine();
		engine.syncAll = syncAll;
		engine.applyFirstSignIn = vi.fn(async () => {
			tzDuringApply = getCalendarTimeZone(app);
			return false;
		});
		const provider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://www.googleapis.com/calendar/v3/calendars/new', id: 'princelists-2222222222222222', displayName: 'New' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};
		const notices: string[] = [];

		const ok = await connectCalendarProvider({
			app,
			syncEngine: engine,
			provider,
			providerPreset: 'google',
			notify: (m) => notices.push(m),
		});

		expect(ok).toBe(false);
		expect(tzDuringApply).toBeNull();
		expect(getCalendarTimeZone(app)).toBe('America/New_York');
		expect(syncAll).toHaveBeenCalledTimes(1);
		expect(notices).toEqual(["Couldn't finish syncing calendar reminders."]);
	});

	test('completeGoogleAuthCallback clears new token while preserving timezone when canceled re-sign-in had no prior token', async () => {
		const app = makeApp();
		setCalendarProvider(app, 'google');
		setCalendarEnabled(app, true);
		setCalendarTimeZone(app, 'Europe/Stockholm');
		const engine = makeEngine();
		const tokenManager = { clear: vi.fn() } as unknown as GoogleTokenManager;
		const authFlow = {
			matchesPendingState: vi.fn(() => true),
			handleCallback: vi.fn(async () => {
				app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-new');
				return { ok: true as const };
			}),
		} as unknown as GoogleAuthFlow;
		mockChooseCalendar.mockResolvedValueOnce(null);
		const provider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://www.googleapis.com/calendar/v3/calendars/a', id: 'princelists-1111111111111111', displayName: 'A' },
				{ url: 'https://www.googleapis.com/calendar/v3/calendars/b', id: 'princelists-2222222222222222', displayName: 'B' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};

		const ok = await completeGoogleAuthCallback({
			app,
			syncEngine: engine,
			authFlow,
			tokenManager,
			params: { code: 'abc', state: 'xyz' },
			providerFactory: () => provider,
		});

		expect(ok).toBe(false);
		expect(getGoogleRefreshToken(app)).toBeNull();
		expect(getCalendarTimeZone(app)).toBe('Europe/Stockholm');
	});

	test('disconnect leaves settings in fresh-install state with no draft provider, server, user name or password', async () => {
		const app = makeApp();
		setCalendarProvider(app, 'custom');
		setCalendarServerUrl(app, 'https://dav.example.com/');
		setCalendarUsername(app, 'alice@example.com');
		setCalendarPassword(app, 'custom-secret', 'custom');
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://dav.example.com/princelists-1/', id: 'princelists-1', name: 'PrinceLists – Demo' });

		const engine = new CalendarSyncEngine({
			app,
			getDefaultHour: () => '09:00',
			createProvider: () => null,
			notify: () => {},
		});
		const refresh = vi.fn();
		const state: CalendarSettingsState = {
			editingAccount: true,
			selectedProvider: 'custom',
			draftServerUrl: 'https://draft.example.com/',
			draftUsername: 'draft-user',
		};
		calendarSettingItems(app, engine, refresh, state);

		mockTurnOffChoice.mockResolvedValueOnce('keep');
		await setCalendarControlValue(app, engine, 'calendarEnabled', false, refresh, state);
		engine.dispose();

		expect(state.editingAccount).toBe(false);
		expect(state.selectedProvider).toBeUndefined();
		expect(state.draftServerUrl).toBeUndefined();
		expect(state.draftUsername).toBeUndefined();
		expect(getCalendarControlValue(app, 'calendarEnabled', state)).toBe(false);
		expect(getCalendarControlValue(app, 'calendarProvider', state)).toBe('icloud');
		expect(getCalendarControlValue(app, 'calendarServerUrl', state)).toBe('');
		expect(getCalendarControlValue(app, 'calendarUsername', state)).toBe('');
		expect(hasCalendarPassword(app, 'custom')).toBe(false);
		expect(hasCalendarPassword(app, 'icloud')).toBe(false);
	});

	test('connected row disables buttons and shows live status during Manual sync and Disconnect', async () => {
		const app = makeApp();
		setCalendarProvider(app, 'google');
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://www.googleapis.com/calendar/v3/calendars/c1', id: 'princelists-1', name: 'PL' });

		let releaseSync!: () => void;
		let releaseTurnOff!: () => void;
		const engine = makeEngine();
		engine.sendAllAgain = vi.fn(() => new Promise<void>((resolve) => { releaseSync = resolve; }));
		engine.turnOff = vi.fn(() => new Promise<boolean>((resolve) => {
			releaseTurnOff = () => {
				setCalendarEnabled(app, false);
				setChosenCalendar(app, null);
				resolve(true);
			};
		}));

		const refresh = vi.fn();
		const state: CalendarSettingsState = { editingAccount: false };
		const items = calendarSettingItems(app, engine, refresh, state);
		const connectedRow = items.find((item) => {
			const vis = 'visible' in item ? item.visible : undefined;
			return (typeof vis === 'function' ? vis() : vis !== false) && 'name' in item && item.name === 'Calendar sync';
		});

		let desc = '';
		const classes: string[] = [];
		const attrs: Record<string, string> = {};
		const buttons: { text: string; disabled: boolean; onClick?: () => void }[] = [];
		if (connectedRow && 'render' in connectedRow && connectedRow.render) {
			connectedRow.render({
				settingEl: { addClass: (cls: string) => { classes.push(cls); } },
				descEl: { setAttribute: (k: string, v: string) => { attrs[k] = v; } },
				setDesc: (d: string) => { desc = d; },
				addButton: (cb: (btn: unknown) => void) => {
					const entry: { text: string; disabled: boolean; onClick?: () => void } = { text: '', disabled: false };
					const btn = {
						setButtonText: (t: string) => { entry.text = t; return btn; },
						setDisabled: (d: boolean) => { entry.disabled = d; return btn; },
						onClick: (fn: () => void) => { entry.onClick = fn; return btn; },
					};
					cb(btn);
					buttons.push(entry);
				},
			} as never, {} as never);
		}
		expect(classes).toContain('princelists-calendar-actions');
		expect(attrs['aria-live']).toBe('polite');

		const [syncBtn, disconnectBtn] = buttons as [{ text: string; disabled: boolean; onClick?: () => void }, { text: string; disabled: boolean; onClick?: () => void }];
		expect(desc).toBe('Connected to Google Calendar. Syncs automatically when lists change.');
		expect(syncBtn.text).toBe('Manual sync');
		expect(disconnectBtn.text).toBe('Disconnect');

		// Manual sync locks both buttons and updates copy.
		syncBtn.onClick?.();
		expect(desc).toBe('Syncing reminders with Google Calendar…');
		expect(syncBtn.text).toBe('Syncing…');
		expect(syncBtn.disabled).toBe(true);
		expect(disconnectBtn.disabled).toBe(true);

		releaseSync();
		await Promise.resolve();
		await Promise.resolve();
		expect(desc).toBe('Connected to Google Calendar. Syncs automatically when lists change.');
		expect(syncBtn.text).toBe('Manual sync');
		expect(syncBtn.disabled).toBe(false);
		expect(disconnectBtn.disabled).toBe(false);

		// Disconnect locks both buttons and shows Disconnecting… while turnOff runs.
		mockTurnOffChoice.mockResolvedValueOnce('delete');
		disconnectBtn.onClick?.();
		await Promise.resolve();
		await Promise.resolve();
		expect(desc).toBe('Disconnecting from Google Calendar…');
		expect(disconnectBtn.text).toBe('Disconnecting…');
		expect(syncBtn.disabled).toBe(true);
		expect(disconnectBtn.disabled).toBe(true);

		releaseTurnOff();
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		expect(state.busyAction).toBeUndefined();
	});

	test('completeGoogleAuthCallback reports connecting -> syncing phases and idle on failure, and tab preserves active phase across hide', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const phases: string[] = [];
		const tokenManager = { clear: vi.fn() } as unknown as GoogleTokenManager;
		const authFlow = {
			matchesPendingState: vi.fn(() => true),
			handleCallback: vi.fn(async () => {
				app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-live');
				return { ok: true as const };
			}),
		} as unknown as GoogleAuthFlow;
		const googleProvider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://www.googleapis.com/calendar/v3/calendars/cal1', id: 'princelists-0123456789abcdef', displayName: 'PL' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};

		const host = { settings: { ...DEFAULT_SETTINGS }, settingChanged: vi.fn(), createScheduleNote: vi.fn() } as unknown as Plugin & {
			settings: typeof DEFAULT_SETTINGS;
			settingChanged: () => void;
			createScheduleNote: () => Promise<void>;
		};
		const tab = new PrinceListsSettingTab(app, host, {} as OverdueLook, engine);
		document.body.appendChild(tab.containerEl);
		try {
			tab.setCalendarPhase('connecting');
			tab.hide();
			// Reopening while connecting keeps editingAccount & google selected.
			expect(tab.getControlValue('calendarProvider')).toBe('google');

			const ok = await completeGoogleAuthCallback({
				app,
				syncEngine: engine,
				authFlow,
				tokenManager,
				params: { code: 'abc', state: 'xyz' },
				providerFactory: () => googleProvider,
				onPhase: (phase) => {
					phases.push(phase);
					tab.setCalendarPhase(phase);
				},
				onConnected: () => tab.notifyCalendarConnected(),
			});
			expect(ok).toBe(true);
			expect(phases).toEqual(['connecting', 'syncing']);

			// Failure path transitions back to idle and clears busyAction.
			const failPhases: string[] = [];
			setCalendarProvider(app, 'icloud');
			tab.setCalendarPhase('connecting');
			const failFlow = {
				matchesPendingState: vi.fn(() => true),
				handleCallback: vi.fn(async () => ({ ok: false as const, reason: 'cancelled' as const, error: 'access_denied' })),
			} as unknown as GoogleAuthFlow;
			const failed = await completeGoogleAuthCallback({
				app,
				syncEngine: engine,
				authFlow: failFlow,
				tokenManager,
				params: { error: 'access_denied', state: 'xyz' },
				onPhase: (phase) => {
					failPhases.push(phase);
					tab.setCalendarPhase(phase);
				},
			});
			expect(failed).toBe(false);
			expect(failPhases).toEqual(['idle']);
			tab.hide();
			expect(tab.getControlValue('calendarProvider')).toBe('icloud');

			// Unexpected rejection still transitions back to idle via try/finally.
			const throwPhases: string[] = [];
			const throwingFlow = {
				matchesPendingState: vi.fn(() => true),
				handleCallback: vi.fn(async () => { throw new Error('boom'); }),
			} as unknown as GoogleAuthFlow;
			await expect(completeGoogleAuthCallback({
				app,
				syncEngine: engine,
				authFlow: throwingFlow,
				tokenManager,
				params: { code: 'abc', state: 'xyz' },
				onPhase: (phase) => {
					throwPhases.push(phase);
					tab.setCalendarPhase(phase);
				},
			})).rejects.toThrow('boom');
			expect(throwPhases).toEqual(['connecting', 'idle']);
			tab.hide();
			expect(tab.getControlValue('calendarProvider')).toBe('icloud');
		} finally {
			tab.containerEl.remove();
		}
	});

	test('CalDAV Test and Save disable buttons with status text, and provider switch cancels waiting-google or ignores while locked', async () => {
		const app = makeApp();
		setCalendarProvider(app, 'icloud');
		setCalendarUsername(app, 'alice@example.com');
		setCalendarPassword(app, 'icloud-secret', 'icloud');

		const engine = makeEngine();
		const refresh = vi.fn();
		const cancelSignIn = vi.fn();
		const state: CalendarSettingsState = {
			editingAccount: true,
			selectedProvider: 'icloud',
			draftUsername: 'alice@example.com',
		};
		const items = calendarSettingItems(app, engine, refresh, state, {
			startSignIn: vi.fn(async () => {}),
			cancelSignIn,
			clearTokens: vi.fn(),
		});
		const caldavFooter = items.find((item) => {
			const vis = 'visible' in item ? item.visible : undefined;
			return (typeof vis === 'function' ? vis() : vis !== false) && 'name' in item && item.name === '';
		});

		let desc = '';
		const classes: string[] = [];
		const attrs: Record<string, string> = {};
		const buttons: { text: string; disabled: boolean; onClick?: () => void }[] = [];
		if (caldavFooter && 'render' in caldavFooter && caldavFooter.render) {
			caldavFooter.render({
				settingEl: { addClass: (cls: string) => { classes.push(cls); } },
				descEl: { setAttribute: (k: string, v: string) => { attrs[k] = v; } },
				setDesc: (d: string) => { desc = d; },
				addButton: (cb: (btn: unknown) => void) => {
					const entry: { text: string; disabled: boolean; onClick?: () => void } = { text: '', disabled: false };
					const btn = {
						setButtonText: (t: string) => { entry.text = t; return btn; },
						setDisabled: (d: boolean) => { entry.disabled = d; return btn; },
						setCta: () => btn,
						onClick: (fn: () => void) => { entry.onClick = fn; return btn; },
					};
					cb(btn);
					buttons.push(entry);
				},
			} as never, {} as never);
		}
		expect(classes).toContain('princelists-calendar-actions');
		expect(attrs['aria-live']).toBe('polite');
		const [cancelBtn, testBtn, saveBtn] = buttons as [
			{ text: string; disabled: boolean; onClick?: () => void },
			{ text: string; disabled: boolean; onClick?: () => void },
			{ text: string; disabled: boolean; onClick?: () => void },
		];

		// Test locks all three buttons and shows Testing….
		let releaseDiscover!: () => void;
		mockDiscover.mockImplementationOnce(() => new Promise<void>((resolve) => { releaseDiscover = resolve; }));
		mockListCalendars.mockResolvedValueOnce([]);
		testBtn.onClick?.();
		expect(desc).toBe('Testing connection…');
		expect(testBtn.text).toBe('Testing…');
		expect(cancelBtn.disabled).toBe(true);
		expect(testBtn.disabled).toBe(true);
		expect(saveBtn.disabled).toBe(true);

		// Provider switch is ignored while locked.
		await setCalendarControlValue(app, engine, 'calendarProvider', 'google', refresh, state);
		expect(state.selectedProvider).toBe('icloud');

		releaseDiscover();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(desc).toBe('');
		expect(testBtn.text).toBe('Test');
		expect(testBtn.disabled).toBe(false);

		// Save locks all three buttons and shows Saving….
		let releaseSaveDiscover!: () => void;
		mockDiscover.mockImplementationOnce(() => new Promise<void>((resolve) => { releaseSaveDiscover = resolve; }));
		mockListCalendars.mockResolvedValueOnce([{ id: 'https://caldav.icloud.com/cal', url: 'https://caldav.icloud.com/cal', displayName: 'PrinceLists' }]);
		saveBtn.onClick?.();
		expect(desc).toBe('Connecting and syncing reminders…');
		expect(saveBtn.text).toBe('Saving…');
		expect(cancelBtn.disabled).toBe(true);
		expect(testBtn.disabled).toBe(true);
		expect(saveBtn.disabled).toBe(true);
		releaseSaveDiscover();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(state.busyAction).toBeUndefined();
		expect(saveBtn.text).toBe('Save');
		expect(saveBtn.disabled).toBe(false);

		// Switching away from Google while waiting-google cancels sign-in and clears busyAction.
		cancelSignIn.mockClear();
		state.editingAccount = true;
		state.selectedProvider = 'google';
		state.busyAction = 'waiting-google';
		await setCalendarControlValue(app, engine, 'calendarProvider', 'icloud', refresh, state);
		expect(cancelSignIn).toHaveBeenCalledTimes(1);
		expect(state.selectedProvider).toBe('icloud');
		expect(state.busyAction).toBeUndefined();
	});
});

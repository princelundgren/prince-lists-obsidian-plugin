import { Notice, type App, type SettingGroupItem } from 'obsidian';
import { askConfirmTurnOff } from '../view/calendar-modals';
import { CalDavProvider } from './caldav-client';
import { connectCalendarProvider, PROVIDER_NAMES } from './calendar-connect';
import {
	getCalendarPassword,
	getCalendarProvider,
	getCalendarServerUrl,
	getCalendarUsername,
	getChosenCalendar,
	hasCalendarPassword,
	isCalendarEnabled,
	PROVIDER_PRESET_URLS,
	setCalendarEnabled,
	setCalendarPassword,
	setCalendarProvider,
	setCalendarServerUrl,
	setCalendarUsername,
	type CalendarProviderPreset,
} from './calendar-store';
import type { CalendarSyncEngine } from './calendar-sync';

export const CALENDAR_CONTROL_KEYS = new Set([
	'calendarEnabled',
	'calendarProvider',
	'calendarServerUrl',
	'calendarUsername',
]);

export type CalendarBusyAction =
	| 'waiting-google'
	| 'connecting-google'
	| 'syncing-google'
	| 'testing'
	| 'saving'
	| 'sync'
	| 'disconnect';

export interface CalendarSettingsState {
	editingAccount: boolean;
	selectedProvider?: CalendarProviderPreset;
	draftServerUrl?: string;
	draftUsername?: string;
	draftPassword?: string;
	draftPasswordCleared?: boolean;
	busy?: boolean;
	busyAction?: CalendarBusyAction;
	redraw?: () => void;
	flushPassword?: () => void;
	cancelGoogleSignIn?: () => void;
}

export interface GoogleSettingsAuth {
	startSignIn: () => Promise<void>;
	cancelSignIn?: () => void;
	clearTokens: () => void;
}

type CalDavProviderPreset = Exclude<CalendarProviderPreset, 'google'>;

const USERNAME_LABELS: Record<CalDavProviderPreset, { name: string; desc: string; placeholder: string; passwordDesc: string }> = {
	icloud: {
		name: 'Apple Account email',
		desc: 'Your Apple Account email address.',
		placeholder: 'name@example.com',
		passwordDesc: "Create an app-specific password at account.apple.com under Sign-In and Security. Stored in Obsidian's secret store; never shown back.",
	},
	fastmail: {
		name: 'Fastmail email',
		desc: 'Your Fastmail email address.',
		placeholder: 'name@fastmail.com',
		passwordDesc: "Create a CalDAV app password in Fastmail Settings → Privacy & Security. Stored in Obsidian's secret store; never shown back.",
	},
	nextcloud: {
		name: 'Nextcloud user name',
		desc: 'Your Nextcloud user name.',
		placeholder: 'username',
		passwordDesc: "Create an app password in Nextcloud Personal settings → Security. Stored in Obsidian's secret store; never shown back.",
	},
	custom: {
		name: 'User name',
		desc: 'User name for your CalDAV account.',
		placeholder: 'username',
		passwordDesc: "Use a revocable app password. Stored in Obsidian's secret store; never shown back.",
	},
};

export function isCalendarControlKey(key: string): boolean {
	return CALENDAR_CONTROL_KEYS.has(key);
}

export function activeEditingProvider(app: App, state?: CalendarSettingsState): CalendarProviderPreset {
	if (state?.editingAccount && state.selectedProvider) {
		return state.selectedProvider;
	}
	return getCalendarProvider(app);
}

function activeDraftServerUrl(app: App, state?: CalendarSettingsState): string {
	if (state?.editingAccount && state.draftServerUrl !== undefined) {
		return state.draftServerUrl;
	}
	return getCalendarServerUrl(app);
}

function activeDraftUsername(app: App, state?: CalendarSettingsState): string {
	if (state?.editingAccount && state.draftUsername !== undefined) {
		return state.draftUsername;
	}
	return getCalendarUsername(app);
}

function activeDraftPassword(app: App, providerPreset: CalendarProviderPreset, state?: CalendarSettingsState): string {
	if (state?.editingAccount) {
		if (state.draftPassword) return state.draftPassword;
		if (state.draftPasswordCleared) return '';
	}
	return getCalendarPassword(app, providerPreset);
}

function beginEditing(app: App, state: CalendarSettingsState): void {
	state.editingAccount = true;
	state.selectedProvider = getCalendarProvider(app);
	state.draftServerUrl = getCalendarServerUrl(app);
	state.draftUsername = getCalendarUsername(app);
	state.draftPassword = undefined;
	state.draftPasswordCleared = false;
}

export function clearEditing(state: CalendarSettingsState): void {
	state.editingAccount = false;
	state.selectedProvider = undefined;
	state.draftServerUrl = undefined;
	state.draftUsername = undefined;
	state.draftPassword = undefined;
	state.draftPasswordCleared = false;
	state.busyAction = undefined;
}

function setBusyAction(state: CalendarSettingsState | undefined, action: CalendarBusyAction | undefined, refresh?: () => void): void {
	if (!state) return;
	state.busyAction = action;
	if (state.redraw) state.redraw();
	else refresh?.();
}

function isActionLocked(state: CalendarSettingsState): boolean {
	return Boolean(state.busy || (state.busyAction !== undefined && state.busyAction !== 'waiting-google'));
}

function runExclusive(
	state: CalendarSettingsState,
	task: () => Promise<unknown>,
	action?: CalendarBusyAction,
): void {
	if (isActionLocked(state)) return;
	state.busy = true;
	if (action !== undefined) {
		state.busyAction = action;
		state.redraw?.();
	}
	let promise: Promise<unknown>;
	try {
		promise = task();
	} catch (err: unknown) {
		console.error('PrinceLists: calendar settings action failed', err);
		state.busy = false;
		if (action !== undefined) {
			state.busyAction = undefined;
			state.redraw?.();
		}
		return;
	}
	void promise
		.catch((err: unknown) => {
			console.error('PrinceLists: calendar settings action failed', err);
		})
		.finally(() => {
			state.busy = false;
			if (action !== undefined && state.busyAction === action) {
				state.busyAction = undefined;
				state.redraw?.();
			}
		});
}

export function getCalendarControlValue(app: App, key: string, state?: CalendarSettingsState): unknown {
	switch (key) {
		case 'calendarEnabled':
			return isCalendarEnabled(app);
		case 'calendarProvider':
			return activeEditingProvider(app, state);
		case 'calendarServerUrl':
			return activeDraftServerUrl(app, state);
		case 'calendarUsername':
			return activeDraftUsername(app, state);
		default:
			return undefined;
	}
}

export async function setCalendarControlValue(
	app: App,
	syncEngine: CalendarSyncEngine,
	key: string,
	value: unknown,
	refresh: () => void,
	state?: CalendarSettingsState,
): Promise<void> {
	switch (key) {
		case 'calendarEnabled': {
			const next = value === true;
			const doRefresh = () => {
				if (state?.redraw) state.redraw();
				else refresh();
			};
			if (next) {
				setCalendarEnabled(app, true);
				doRefresh();
				void syncEngine.syncAll();
				return;
			}
			const chosen = getChosenCalendar(app);
			if (!chosen) {
				setBusyAction(state, 'disconnect', refresh);
				try {
					await syncEngine.turnOff(false);
					if (state) clearEditing(state);
				} finally {
					if (state?.busyAction === 'disconnect') state.busyAction = undefined;
					doRefresh();
				}
				return;
			}
			const choice = await askConfirmTurnOff(app, { isGoogle: getCalendarProvider(app) === 'google' });
			if (choice === 'cancel') {
				doRefresh();
				return;
			}
			setBusyAction(state, 'disconnect', refresh);
			try {
				const ok = await syncEngine.turnOff(choice === 'delete');
				if (ok && state) clearEditing(state);
			} finally {
				if (state?.busyAction === 'disconnect') state.busyAction = undefined;
				doRefresh();
			}
			return;
		}
		case 'calendarProvider': {
			if (state && isActionLocked(state)) {
				if (state.redraw) state.redraw();
				else refresh();
				return;
			}
			const preset = value as CalendarProviderPreset;
			if (state?.editingAccount) {
				if (state.busyAction === 'waiting-google' && preset !== 'google') {
					state.cancelGoogleSignIn?.();
					state.busyAction = undefined;
				}
				state.selectedProvider = preset;
				state.draftPassword = undefined;
				state.draftPasswordCleared = false;
				const presetUrl = PROVIDER_PRESET_URLS[preset];
				if (presetUrl) {
					state.draftServerUrl = presetUrl;
				} else {
					const current = activeDraftServerUrl(app, state);
					if (Object.values(PROVIDER_PRESET_URLS).includes(current)) {
						state.draftServerUrl = '';
					}
				}
			} else {
				setCalendarProvider(app, preset);
			}
			(state?.redraw ?? refresh)();
			return;
		}
		case 'calendarServerUrl': {
			const url = typeof value === 'string' ? value : '';
			if (state?.editingAccount) {
				state.draftServerUrl = url;
			} else {
				setCalendarServerUrl(app, url);
			}
			return;
		}
		case 'calendarUsername': {
			const username = typeof value === 'string' ? value : '';
			if (state?.editingAccount) {
				state.draftUsername = username;
			} else {
				setCalendarUsername(app, username);
			}
			return;
		}
	}
}

export function calendarSettingItems(
	app: App,
	syncEngine: CalendarSyncEngine,
	refresh: () => void,
	state: CalendarSettingsState = { editingAccount: false },
	googleAuth?: GoogleSettingsAuth,
): SettingGroupItem[] {
	const isConnected = () => isCalendarEnabled(app) && getChosenCalendar(app) !== null;
	const showDisconnected = () => !isConnected() && !state.editingAccount;
	const showSetup = () => state.editingAccount;
	const showConnected = () => isConnected() && !state.editingAccount;
	const currentProvider = () => activeEditingProvider(app, state);
	const showCalDavSetup = () => showSetup() && currentProvider() !== 'google';

	const redraws: (() => void)[] = [];
	const notifyRefresh = () => {
		for (const fn of redraws) fn();
		refresh();
	};
	state.redraw = notifyRefresh;
	state.cancelGoogleSignIn = googleAuth?.cancelSignIn;

	const usernameItems: SettingGroupItem[] = (Object.keys(USERNAME_LABELS) as CalDavProviderPreset[]).map((preset) => {
		const copy = USERNAME_LABELS[preset];
		return {
			name: copy.name,
			desc: copy.desc,
			visible: () => showSetup() && currentProvider() === preset,
			render: (setting) => {
				setting.addText((text) => {
					text.inputEl.addClass('princelists-calendar-input');
					text
						.setPlaceholder(copy.placeholder)
						.setValue(activeDraftUsername(app, state))
						.onChange((val) => { state.draftUsername = val; });
					redraws.push(() => { text.setValue(activeDraftUsername(app, state)); });
				});
			},
		};
	});

	return [
		{
			name: 'Calendar sync',
			desc: 'Sync dated items to a calendar so your calendar app notifies you on every device. Stored per device.',
			aliases: ['Reminders', 'Calendar alerts', 'Notifications'],
			visible: showDisconnected,
			render: (setting) => {
				setting.addButton((button) =>
					button
						.setButtonText('Connect calendar')
						.setCta()
						.onClick(() => {
							beginEditing(app, state);
							notifyRefresh();
						}),
				);
			},
		},
		{
			name: 'Calendar sync',
			desc: '',
			aliases: ['Reminders', 'Calendar alerts', 'Notifications'],
			visible: showConnected,
			render: (setting) => {
				setting.settingEl?.addClass('princelists-calendar-actions');
				setting.descEl?.setAttribute('aria-live', 'polite');
				let syncBtn: { setButtonText(t: string): unknown; setDisabled(d: boolean): unknown } | null = null;
				let disconnectBtn: { setButtonText(t: string): unknown; setDisabled(d: boolean): unknown } | null = null;
				const syncStatus = () => {
					const provider = getCalendarProvider(app);
					const name = PROVIDER_NAMES[provider];
					const action = state.busyAction;
					if (action === 'sync') {
						setting.setDesc(`Syncing reminders with ${name}…`);
					} else if (action === 'disconnect') {
						setting.setDesc(`Disconnecting from ${name}…`);
					} else {
						setting.setDesc(`Connected to ${name}. Syncs automatically when lists change.`);
					}
					const locked = action === 'sync' || action === 'disconnect';
					syncBtn?.setButtonText(action === 'sync' ? 'Syncing…' : 'Manual sync');
					syncBtn?.setDisabled(locked);
					disconnectBtn?.setButtonText(action === 'disconnect' ? 'Disconnecting…' : 'Disconnect');
					disconnectBtn?.setDisabled(locked);
				};
				setting.addButton((button) => {
					syncBtn = button;
					button.setButtonText('Manual sync').onClick(() => {
						runExclusive(state, () => syncEngine.sendAllAgain(), 'sync');
					});
				});
				setting.addButton((button) => {
					disconnectBtn = button;
					button.setButtonText('Disconnect').onClick(() => {
						runExclusive(state, () => setCalendarControlValue(app, syncEngine, 'calendarEnabled', false, refresh, state));
					});
				});
				syncStatus();
				redraws.push(syncStatus);
			},
		},
		{
			name: 'Calendar service',
			desc: 'Choose your calendar provider. Stored per device.',
			aliases: ['Calendar provider'],
			visible: showSetup,
			control: {
				type: 'dropdown',
				key: 'calendarProvider',
				defaultValue: 'icloud',
				options: PROVIDER_NAMES,
			},
		},
		{
			name: 'Server URL',
			desc: 'Your CalDAV server address (must start with https://).',
			visible: () => {
				if (!showCalDavSetup()) return false;
				const active = currentProvider();
				return active === 'nextcloud' || active === 'custom';
			},
			render: (setting) => {
				setting.addText((text) => {
					text.inputEl.addClass('princelists-calendar-input');
					text
						.setPlaceholder('https://caldav.example.com/')
						.setValue(activeDraftServerUrl(app, state))
						.onChange((val) => { state.draftServerUrl = val; });
					redraws.push(() => { text.setValue(activeDraftServerUrl(app, state)); });
				});
			},
		},
		...usernameItems,
		{
			name: 'App password',
			desc: "Use a revocable app password. Stored in Obsidian's secret store; never shown back.",
			visible: showCalDavSetup,
			render: (setting) => {
				setting.settingEl.addClass('princelists-calendar-password-row');
				let inputEl: HTMLInputElement | null = null;
				let clearBtn: HTMLButtonElement | null = null;
				const syncPasswordUi = () => {
					const hasDraft = Boolean(state.draftPassword);
					const locked = state.busyAction === 'testing' || state.busyAction === 'saving';
					if (inputEl) {
						inputEl.value = state.draftPassword ?? '';
						inputEl.disabled = locked;
					}
					if (clearBtn) clearBtn.disabled = locked;
					const active = currentProvider();
					if (active === 'google') return;
					const saved = !state.draftPasswordCleared && hasCalendarPassword(app, active);
					setting.setDesc(USERNAME_LABELS[active].passwordDesc);
					if (inputEl) {
						inputEl.placeholder = saved ? 'Saved — type to replace' : 'Paste app password';
					}
					if (clearBtn) clearBtn.hidden = !hasDraft && !saved;
				};
				const captureInput = () => {
					if (isActionLocked(state)) return;
					const active = currentProvider();
					if (active === 'google') return;
					const trimmed = inputEl?.value.trim() ?? '';
					state.draftPassword = trimmed || undefined;
					if (clearBtn) {
						const saved = !state.draftPasswordCleared && hasCalendarPassword(app, active);
						clearBtn.hidden = !state.draftPassword && !saved;
					}
				};
				state.flushPassword = captureInput;

				setting.addText((text) => {
					inputEl = text.inputEl;
					inputEl.type = 'password';
					inputEl.autocomplete = 'off';
					inputEl.addClass('princelists-calendar-input');
					inputEl.addEventListener('input', captureInput);
					inputEl.addEventListener('change', captureInput);
					inputEl.addEventListener('blur', captureInput);
				});
				setting.addButton((button) => {
					clearBtn = button.buttonEl;
					clearBtn.addClass('princelists-calendar-clear');
					button.setButtonText('Clear').onClick(() => {
						if (isActionLocked(state)) return;
						const active = currentProvider();
						if (active === 'google') return;
						state.draftPassword = undefined;
						state.draftPasswordCleared = true;
						if (inputEl) inputEl.value = '';
						syncPasswordUi();
					});
				});
				syncPasswordUi();
				redraws.push(syncPasswordUi);
			},
		},
		{
			name: '',
			desc: '',
			visible: showCalDavSetup,
			render: (setting) => {
				setting.settingEl?.addClass('princelists-calendar-actions');
				setting.descEl?.setAttribute('aria-live', 'polite');
				let cancelBtn: { setDisabled(d: boolean): unknown } | null = null;
				let testBtn: { setButtonText(t: string): unknown; setDisabled(d: boolean): unknown } | null = null;
				let saveBtn: { setButtonText(t: string): unknown; setDisabled(d: boolean): unknown } | null = null;
				const syncCalDavFooter = () => {
					const action = state.busyAction;
					const locked = action === 'testing' || action === 'saving';
					setting.setDesc(
						action === 'testing'
							? 'Testing connection…'
							: action === 'saving'
								? 'Connecting and syncing reminders…'
								: '',
					);
					cancelBtn?.setDisabled(locked);
					testBtn?.setButtonText(action === 'testing' ? 'Testing…' : 'Test');
					testBtn?.setDisabled(locked);
					saveBtn?.setButtonText(action === 'saving' ? 'Saving…' : 'Save');
					saveBtn?.setDisabled(locked);
				};
				setting.addButton((button) => {
					cancelBtn = button;
					button.setButtonText('Cancel').onClick(() => {
						if (isActionLocked(state)) return;
						googleAuth?.cancelSignIn?.();
						clearEditing(state);
						notifyRefresh();
					});
				});
				setting.addButton((button) => {
					testBtn = button;
					button.setButtonText('Test').onClick(() => {
						if (isActionLocked(state)) return;
						state.flushPassword?.();
						runExclusive(state, () => runTestConnection(app, state), 'testing');
					});
				});
				setting.addButton((button) => {
					saveBtn = button;
					button
						.setButtonText('Save')
						.setCta()
						.onClick(() => {
							if (isActionLocked(state)) return;
							state.flushPassword?.();
							runExclusive(state, () => runSignInFlow(app, syncEngine, () => state.redraw?.(), state, googleAuth), 'saving');
						});
				});
				syncCalDavFooter();
				redraws.push(syncCalDavFooter);
			},
		},
		{
			name: '',
			desc: '',
			visible: () => showSetup() && currentProvider() === 'google',
			render: (setting) => {
				setting.settingEl?.addClass('princelists-calendar-actions');
				setting.descEl?.setAttribute('aria-live', 'polite');
				let cancelBtn: { setDisabled(d: boolean): unknown } | null = null;
				let signInBtn: { setButtonText(t: string): unknown; setDisabled(d: boolean): unknown } | null = null;
				const syncGoogleFooter = () => {
					const action = state.busyAction;
					const inFlight = action === 'connecting-google' || action === 'syncing-google';
					const waiting = action === 'waiting-google';
					setting.setDesc(
						waiting
							? 'Waiting for Google sign-in in your browser…'
							: action === 'connecting-google'
								? 'Signing in to Google Calendar…'
								: action === 'syncing-google'
									? 'Syncing reminders with Google Calendar…'
									: '',
					);
					cancelBtn?.setDisabled(inFlight);
					signInBtn?.setButtonText(
						waiting
							? 'Waiting for Google…'
							: action === 'connecting-google'
								? 'Signing in…'
								: action === 'syncing-google'
									? 'Syncing…'
									: 'Sign in with Google',
					);
					signInBtn?.setDisabled(waiting || inFlight);
				};
				setting.addButton((button) => {
					cancelBtn = button;
					button.setButtonText('Cancel').onClick(() => {
						if (isActionLocked(state)) return;
						googleAuth?.cancelSignIn?.();
						clearEditing(state);
						notifyRefresh();
					});
				});
				setting.addButton((button) => {
					signInBtn = button;
					button
						.setButtonText('Sign in with Google')
						.setCta()
						.onClick(() => {
							if (!googleAuth || state.busyAction === 'waiting-google') return;
							runExclusive(state, async () => {
								state.busyAction = 'waiting-google';
								state.redraw?.();
								try {
									await googleAuth.startSignIn();
								} catch (err: unknown) {
									if (state.busyAction === 'waiting-google') {
										state.busyAction = undefined;
										state.redraw?.();
									}
									const msg = err instanceof Error ? err.message : 'Could not start Google sign-in.';
									new Notice(msg);
								}
							});
						});
				});
				syncGoogleFooter();
				redraws.push(syncGoogleFooter);
			},
		},
	];
}

function buildValidatedCalDavProvider(
	app: App,
	providerPreset: CalendarProviderPreset,
	state?: CalendarSettingsState,
): { provider: CalDavProvider; serverUrl: string; username: string } | null {
	const serverUrl = PROVIDER_PRESET_URLS[providerPreset] ?? activeDraftServerUrl(app, state).trim();
	const username = activeDraftUsername(app, state).trim();
	const password = activeDraftPassword(app, providerPreset, state);
	if (!serverUrl || !username || !password) {
		new Notice('Enter your server, user name, and app password first.');
		return null;
	}
	let parsedUrl: URL;
	try {
		parsedUrl = new URL(serverUrl);
	} catch {
		new Notice('Enter a valid https:// server URL.');
		return null;
	}
	if (parsedUrl.protocol !== 'https:') {
		new Notice('The calendar server URL must start with https://.');
		return null;
	}
	return { provider: new CalDavProvider({ serverUrl, username, password }), serverUrl, username };
}

export async function runTestConnection(app: App, state?: CalendarSettingsState): Promise<boolean> {
	const providerPreset = activeEditingProvider(app, state);
	if (providerPreset === 'google') return false;
	const built = buildValidatedCalDavProvider(app, providerPreset, state);
	if (!built) return false;
	try {
		await built.provider.discover();
		await built.provider.listPrinceListsCalendars();
		new Notice('Connection succeeded.');
		return true;
	} catch (err) {
		const msg = err instanceof Error ? err.message : 'Connection failed.';
		new Notice(msg);
		return false;
	}
}

export async function runSignInFlow(
	app: App,
	syncEngine: CalendarSyncEngine,
	refresh: () => void,
	state?: CalendarSettingsState,
	googleAuth?: GoogleSettingsAuth,
): Promise<void> {
	const providerPreset = activeEditingProvider(app, state);
	if (providerPreset === 'google') return;
	const built = buildValidatedCalDavProvider(app, providerPreset, state);
	if (!built) return;
	const draftPassword = state?.editingAccount ? state.draftPassword : undefined;

	await connectCalendarProvider({
		app,
		syncEngine,
		provider: built.provider,
		providerPreset,
		onClearGoogle: () => {
			googleAuth?.cancelSignIn?.();
			googleAuth?.clearTokens();
		},
		onConnected: () => {
			setCalendarServerUrl(app, built.serverUrl);
			setCalendarUsername(app, built.username);
			if (draftPassword) setCalendarPassword(app, draftPassword, providerPreset);
			if (state) clearEditing(state);
			refresh();
		},
	});
}

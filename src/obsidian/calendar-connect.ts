import { Notice, type App } from 'obsidian';
import type { CalendarRecord, RecordedEvent } from '../core/calendar-diff';
import {
	askChooseCalendar,
	askFirstSignInDiff,
	showCalendarCreated,
} from '../view/calendar-modals';
import type { CalendarProvider } from './calendar-provider';
import {
	clearGoogleRefreshToken,
	getCalendarProvider,
	getCalendarTimeZone,
	getChosenCalendar,
	getGoogleRefreshToken,
	isCalendarEnabled,
	loadCalendarRecord,
	saveCalendarRecord,
	setCalendarEnabled,
	setCalendarProvider,
	setCalendarTimeZone,
	setChosenCalendar,
	type CalendarProviderPreset,
} from './calendar-store';
import type { CalendarSyncEngine } from './calendar-sync';
import {
	GOOGLE_REFRESH_TOKEN_SECRET_ID,
	revokeGoogleToken,
	type GoogleAuthFlow,
	type GoogleTokenManager,
} from './google-auth';
import { GoogleCalendarProvider } from './google-calendar-client';

export const PROVIDER_NAMES: Record<CalendarProviderPreset, string> = {
	icloud: 'Apple iCloud Calendar',
	google: 'Google Calendar',
	fastmail: 'Fastmail',
	nextcloud: 'Nextcloud',
	custom: 'Custom CalDAV server',
};

export interface ConnectProviderOptions {
	app: App;
	syncEngine: CalendarSyncEngine;
	provider: CalendarProvider;
	providerPreset: CalendarProviderPreset;
	onClearGoogle?: () => void;
	onPhase?: (phase: 'connecting' | 'syncing') => void;
	onConnected?: () => void;
	onRollback?: () => void;
	notify?: (message: string) => void;
}

/**
 * Discovers or creates the vault's PrinceLists calendar on `provider`, prompts on first-sign-in
 * diffs, and persists the active provider preset only once connection succeeds.
 */
export async function connectCalendarProvider(options: ConnectProviderOptions): Promise<boolean> {
	const { app, syncEngine, provider, providerPreset } = options;
	const notify = options.notify ?? ((msg: string) => { new Notice(msg); });
	const startEpoch = syncEngine.getStopEpoch();
	if (syncEngine.isAborted(startEpoch)) return false;

	let createdCalendarUrl: string | null = null;
	const cleanupCreatedCalendar = async (): Promise<void> => {
		if (!createdCalendarUrl) return;
		const url = createdCalendarUrl;
		createdCalendarUrl = null;
		if (syncEngine.isDisposed()) return;
		try {
			await provider.deleteCalendar(url);
		} catch {
			// Best-effort cleanup so a failed connect does not leave an orphaned calendar behind.
		}
	};

	try {
		await provider.discover();
		if (syncEngine.isAborted(startEpoch)) return false;
		const existing = await provider.listPrinceListsCalendars();
		if (syncEngine.isAborted(startEpoch)) return false;
		const calendarChoice = existing.length === 0 ? 'create' : await askChooseCalendar(app, existing);
		if (!calendarChoice || syncEngine.isAborted(startEpoch)) return false;
		const isNewCalendar = calendarChoice === 'create';
		const calendar = isNewCalendar
			? await provider.createCalendar(`PrinceLists – ${app.vault.getName()}`)
			: calendarChoice;
		if (isNewCalendar) createdCalendarUrl = calendar.url;
		if (syncEngine.isAborted(startEpoch)) return false;

		const chosenCalendar = { url: calendar.url, id: calendar.id, name: calendar.displayName };
		const inspection = await syncEngine.inspectFirstSignIn(provider, chosenCalendar);
		if (inspection.aborted || syncEngine.isAborted(startEpoch)) return false;
		let mode: 'send' | 'keep' = 'send';
		if (!isNewCalendar && inspection.ops.length > 0) {
			const picked = await askFirstSignInDiff(app, inspection.ops.length);
			if (!picked || syncEngine.isAborted(startEpoch)) return false;
			mode = picked;
		}

		const wasEnabled = isCalendarEnabled(app);
		const previousCalendarUrl = getChosenCalendar(app)?.url ?? null;
		const switchingGoogleCalendar = providerPreset === 'google' && previousCalendarUrl !== null && previousCalendarUrl !== chosenCalendar.url;
		const previousTimeZone = switchingGoogleCalendar ? getCalendarTimeZone(app) : null;
		const savedPending = await syncEngine.pauseAndDrain();
		if (syncEngine.isAborted(startEpoch)) {
			await cleanupCreatedCalendar();
			await syncEngine.waitForTurnOff();
			if (wasEnabled && isCalendarEnabled(app)) {
				syncEngine.restorePending(savedPending);
			}
			return false;
		}
		const previousRecord = cloneCalendarRecord(loadCalendarRecord(app));
		if (switchingGoogleCalendar) {
			// Clear the cached timezone after draining the old sync run and before applyFirstSignIn.
			setCalendarTimeZone(app, null);
		}
		syncEngine.resetHalt();
		const rollback = async (): Promise<void> => {
			let preCleanupPending = { fullReconcile: false, forceDefaultHour: false };
			let restoredBeforeCleanup = false;
			if (wasEnabled && createdCalendarUrl && !syncEngine.isAborted(startEpoch)) {
				preCleanupPending = await syncEngine.pauseAndDrain();
				if (!syncEngine.isAborted(startEpoch) && isCalendarEnabled(app)) {
					saveCalendarRecord(app, previousRecord);
					if (switchingGoogleCalendar) setCalendarTimeZone(app, previousTimeZone);
					restoredBeforeCleanup = true;
				}
			}
			await cleanupCreatedCalendar();
			await syncEngine.waitForTurnOff();
			const rollbackPending = await syncEngine.pauseAndDrain();
			await syncEngine.waitForTurnOff();
			const stillEnabled = isCalendarEnabled(app);
			if (wasEnabled && !stillEnabled) {
				options.onRollback?.();
				return;
			}
			if (!restoredBeforeCleanup || !stillEnabled) {
				saveCalendarRecord(app, stillEnabled ? previousRecord : null);
				if (switchingGoogleCalendar) setCalendarTimeZone(app, stillEnabled ? previousTimeZone : null);
			}
			options.onRollback?.();
			syncEngine.resetHalt();
			if (stillEnabled) {
				const aborted = syncEngine.isAborted(startEpoch);
				syncEngine.restorePending({
					fullReconcile: savedPending.fullReconcile || (aborted && (preCleanupPending.fullReconcile || rollbackPending.fullReconcile)),
					forceDefaultHour: savedPending.forceDefaultHour || preCleanupPending.forceDefaultHour || rollbackPending.forceDefaultHour,
				});
				void syncEngine.syncAll();
			}
		};
		let applied = false;
		options.onPhase?.('syncing');
		try {
			applied = await syncEngine.applyFirstSignIn(mode, inspection, provider, chosenCalendar);
		} catch (err) {
			await rollback();
			throw err;
		}
		if (!applied) {
			await rollback();
			if (!syncEngine.isAborted(startEpoch)) {
				notify("Couldn't finish syncing calendar reminders.");
			}
			return false;
		}
		if (syncEngine.isAborted(startEpoch)) {
			await rollback();
			return false;
		}
		setCalendarProvider(app, providerPreset);
		if (providerPreset !== 'google') {
			// Clear only this device's Google tokens; revoking at Google would disconnect other devices.
			options.onClearGoogle?.();
			clearGoogleRefreshToken(app);
			setCalendarTimeZone(app, null);
		}
		setCalendarEnabled(app, true);
		setChosenCalendar(app, chosenCalendar);
		createdCalendarUrl = null;
		options.onConnected?.();

		if (isNewCalendar) {
			await showCalendarCreated(app, calendar.displayName, PROVIDER_NAMES[providerPreset]);
		} else {
			notify('Calendar sync connected.');
		}
		return true;
	} catch (err) {
		await cleanupCreatedCalendar();
		if (!syncEngine.isAborted(startEpoch)) {
			const msg = err instanceof Error ? err.message : 'Calendar sign-in failed.';
			notify(msg);
		}
		return false;
	} finally {
		await cleanupCreatedCalendar();
	}
}

export function createGoogleProvider(app: App, tokenManager: GoogleTokenManager): GoogleCalendarProvider {
	return new GoogleCalendarProvider({
		tokenManager,
		getTimeZone: (url) => (getChosenCalendar(app)?.url === url ? getCalendarTimeZone(app) : null),
		setTimeZone: (url, tz) => {
			const chosen = getChosenCalendar(app);
			if (!chosen || chosen.url === url) {
				setCalendarTimeZone(app, tz);
			}
		},
	});
}

export interface GoogleCallbackOptions {
	app: App;
	syncEngine: CalendarSyncEngine;
	authFlow: GoogleAuthFlow;
	tokenManager: GoogleTokenManager;
	params: Record<string, string>;
	providerFactory?: () => CalendarProvider;
	onPhase?: (phase: 'connecting' | 'syncing' | 'idle') => void;
	onConnected?: () => void;
	notify?: (message: string) => void;
}

/** Completes Google OAuth callback from `obsidian://princelists-google-auth`, even if Settings was closed. */
export async function completeGoogleAuthCallback(options: GoogleCallbackOptions): Promise<boolean> {
	const { app, syncEngine, authFlow, tokenManager, params } = options;
	const notify = options.notify ?? ((msg: string) => { new Notice(msg); });
	const startEpoch = syncEngine.getStopEpoch();
	if (syncEngine.isAborted(startEpoch)) return false;
	const wasConnectedToGoogle = isCalendarEnabled(app) && getCalendarProvider(app) === 'google';
	const previousRefreshToken = getGoogleRefreshToken(app);

	const matchedPending = !params.error && Boolean(params.code) && authFlow.matchesPendingState(params.state);
	let enteredPhase = false;
	let connected = false;
	try {
		if (matchedPending) {
			enteredPhase = true;
			options.onPhase?.('connecting');
			notify('Signing in to Google Calendar…');
		}

		const result = await authFlow.handleCallback(params);
		if (!result.ok) {
			if (syncEngine.isAborted(startEpoch)) return false;
			if (result.reason === 'unexpected' || result.reason === 'state-mismatch') return false;
			enteredPhase = true;
			if (result.reason === 'cancelled') {
				notify('Google Calendar sign-in was canceled.');
			} else if (result.reason === 'missing-scopes') {
				notify('Google Calendar sign-in needs calendar permissions to sync. Please try again and approve both permissions.');
			} else if (result.reason === 'expired') {
				notify('Google Calendar sign-in expired. Please start sign-in again in PrinceLists settings.');
			} else {
				notify('Google Calendar sign-in failed. Please try again.');
			}
			return false;
		}

		let rolledBack = false;
		const rollbackGoogleTokens = (): void => {
			if (rolledBack) return;
			rolledBack = true;
			tokenManager.clear();
			const stillEnabled = isCalendarEnabled(app);
			if (wasConnectedToGoogle && stillEnabled && previousRefreshToken) {
				app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, previousRefreshToken);
			} else {
				// Intentional: if sign-in fails or the user cancels calendar selection, don't leave an unused token behind.
				if (getGoogleRefreshToken(app)) clearGoogleRefreshToken(app);
				if ((!wasConnectedToGoogle || !stillEnabled) && getCalendarTimeZone(app) !== null) {
					setCalendarTimeZone(app, null);
				}
			}
		};

		if (syncEngine.isAborted(startEpoch)) {
			await syncEngine.waitForTurnOff();
			rollbackGoogleTokens();
			return false;
		}

		enteredPhase = true;
		const provider = options.providerFactory ? options.providerFactory() : createGoogleProvider(app, tokenManager);
		connected = await connectCalendarProvider({
			app,
			syncEngine,
			provider,
			providerPreset: 'google',
			onPhase: (phase) => options.onPhase?.(phase),
			onConnected: options.onConnected,
			onRollback: rollbackGoogleTokens,
			notify,
		});
		if (!connected) {
			await syncEngine.waitForTurnOff();
			rollbackGoogleTokens();
		}
		return connected;
	} finally {
		if (enteredPhase && !connected && !syncEngine.isDisposed()) {
			options.onPhase?.('idle');
		}
	}
}

export interface DisconnectGoogleOptions {
	app: App;
	tokenManager: GoogleTokenManager;
	deleteCalendar: boolean;
	revokeFn?: (refreshToken: string) => Promise<boolean>;
	notify?: (message: string) => void;
	isDisposed?: () => boolean;
}

/**
 * Clears local Google tokens on Keep or Delete. On Delete (after calendar deletion succeeded),
 * attempts best-effort revocation via POST body and notices if manual revocation is needed.
 */
export async function disconnectGoogleAccount(options: DisconnectGoogleOptions): Promise<void> {
	const { app, tokenManager, deleteCalendar } = options;
	const notify = options.notify ?? ((msg: string) => { new Notice(msg); });
	const isDisposed = options.isDisposed ?? (() => false);
	if (isDisposed()) {
		tokenManager.clear();
		return;
	}
	const refreshToken = getGoogleRefreshToken(app);

	try {
		if (deleteCalendar && refreshToken) {
			const revoke = options.revokeFn ?? ((token: string) => revokeGoogleToken(token));
			const revoked = await revoke(refreshToken);
			if (!revoked && !isDisposed()) {
				notify('Calendar deleted, but Google access could not be revoked automatically. You can revoke PrinceLists in your Google Account settings.');
			}
		}
	} catch {
		if (!isDisposed()) {
			notify('Calendar deleted, but Google access could not be revoked automatically. You can revoke PrinceLists in your Google Account settings.');
		}
	} finally {
		tokenManager.clear();
		if (!isDisposed()) {
			clearGoogleRefreshToken(app);
			setCalendarTimeZone(app, null);
		}
	}
}

function cloneCalendarRecord(record: CalendarRecord | null): CalendarRecord | null {
	if (record === null) return null;
	const copy: CalendarRecord = {};
	for (const [path, entries] of Object.entries(record)) {
		const fileCopy: Record<string, RecordedEvent> = {};
		for (const [id, ev] of Object.entries(entries)) {
			fileCopy[id] = { ...ev };
		}
		copy[path] = fileCopy;
	}
	return copy;
}

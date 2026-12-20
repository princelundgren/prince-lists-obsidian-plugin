import { Notice, type App } from 'obsidian';
import { diffFileEvents, diffServerEvents, type CalendarRecord, type SyncOp } from '../core/calendar-diff';
import type { DesiredEvent } from '../core/calendar-items';
import { isMarkerValue } from '../core/frontmatter';
import { dayOf } from '../core/when';
import { CalendarRequestError, MAX_RETRY_DELAY_MS, type CalendarProvider } from './calendar-provider';
import {
	clearCalendarStorage,
	getCalendarProvider,
	getChosenCalendar,
	isCalendarEnabled,
	loadCalendarRecord,
	saveCalendarRecord,
	type CalendarProviderPreset,
	type ChosenCalendar,
} from './calendar-store';
import {
	buildInitialRecord,
	executeCalendarOps,
	InFlightTracker,
	markEventInDoubt,
	readListDesiredEvents,
	sha256Hex,
	type LateReplyEvent,
} from './calendar-sync-ops';

const RETRY_DELAYS_MS = [60_000, 300_000, 900_000] as const;

export interface PendingSyncFlags {
	fullReconcile: boolean;
	forceDefaultHour: boolean;
}

export interface FirstSignInInspection {
	ops: SyncOp[];
	desiredByFile: Map<string, DesiredEvent[]>;
	serverIds?: Set<string>;
	aborted?: boolean;
	reconcileEpoch?: number;
	sessionEpoch?: number;
	pendingTimedOut?: LateReplyEvent[];
}

export interface CalendarSyncDeps {
	app: App;
	getDefaultHour: () => string;
	createProvider: () => CalendarProvider | null;
	notify?: (message: string) => void;
	hash?: (input: string) => Promise<string>;
	now?: () => Date;
	onLostRecord?: (inspection: FirstSignInInspection) => Promise<'send' | 'keep' | null>;
	onTurnOff?: (options: { deleteCalendar: boolean; provider: CalendarProviderPreset }) => Promise<void> | void;
}

export class CalendarSyncEngine {
	private readonly app: App;
	private readonly getDefaultHour: () => string;
	private readonly createProvider: () => CalendarProvider | null;
	private readonly notify: (message: string) => void;
	private readonly hash: (input: string) => Promise<string>;
	private readonly now: () => Date;
	private readonly onLostRecord?: (inspection: FirstSignInInspection) => Promise<'send' | 'keep' | null>;
	private readonly onTurnOff?: (options: { deleteCalendar: boolean; provider: CalendarProviderPreset }) => Promise<void> | void;
	private inFlight = new InFlightTracker();

	private running = false;
	private turningOff = false;
	private stopEpoch = 0;
	private sessionEpoch = 0;
	private fullReconcileEpoch = 0;
	private activeRecord: { calendarUrl: string; record: CalendarRecord } | null = null;
	private inspectingCalendarUrl: string | null = null;
	private readonly lateRepliesDuringInspect = new Map<string, LateReplyEvent>();
	private readonly lateRepliesDuringTurnOff: Array<{ event: LateReplyEvent; calendarUrl: string; sessionEpoch: number }> = [];
	private pendingAll = false;
	private pendingForceDefaultHour = false;
	private pendingFullReconcile = false;
	private readonly pendingFiles = new Set<string>();
	private activeRun: Promise<void> | null = null;
	private activeTurnOff: Promise<boolean> | null = null;
	private retryTimer: number | null = null;
	private retryAttempt = 0;
	private outageNotified = false;
	private storageFailureNotified = false;
	private halted: 'unauthorized' | 'calendar-missing' | 'listing-refused' | null = null;
	private disposed = false;

	constructor(deps: CalendarSyncDeps) {
		this.app = deps.app;
		this.getDefaultHour = deps.getDefaultHour;
		this.createProvider = deps.createProvider;
		this.notify = deps.notify ?? ((msg) => { new Notice(msg); });
		this.hash = deps.hash ?? sha256Hex;
		this.now = deps.now ?? (() => new Date());
		this.onLostRecord = deps.onLostRecord;
		this.onTurnOff = deps.onTurnOff;
	}

	resetHalt(): void {
		this.halted = null;
		this.outageNotified = false;
		this.storageFailureNotified = false;
		this.retryAttempt = 0;
		this.clearRetryTimer();
	}

	/** Clears queued work and waits for any in-flight sync run to finish. */
	pauseAndDrain(): Promise<PendingSyncFlags> {
		return this.drainAndCollectPending();
	}

	/** Restores preserved full-reconcile or default-hour flags after a failed turnOff or switch rollback. */
	restorePending(saved: PendingSyncFlags): void {
		if (this.disposed) return;
		if (saved.fullReconcile) this.pendingFullReconcile = true;
		if (saved.forceDefaultHour) this.pendingForceDefaultHour = true;
	}

	/** Waits for any in-flight `turnOff` call to settle. */
	async waitForTurnOff(): Promise<void> {
		while (this.activeTurnOff) {
			await this.activeTurnOff.catch(() => undefined);
		}
	}

	private async drainAndCollectPending(): Promise<PendingSyncFlags> {
		let fullReconcile = false;
		let forceDefaultHour = false;
		const clearQueued = (): void => {
			fullReconcile ||= this.pendingFullReconcile;
			forceDefaultHour ||= this.pendingForceDefaultHour;
			this.clearRetryTimer();
			this.pendingFiles.clear();
			this.pendingAll = false;
			this.pendingForceDefaultHour = false;
			this.pendingFullReconcile = false;
		};
		clearQueued();
		while (this.activeRun) {
			await this.activeRun.catch(() => undefined);
			clearQueued();
		}
		return { fullReconcile, forceDefaultHour };
	}

	syncFile(path: string): Promise<void> {
		if (!this.canSync()) return Promise.resolve();
		this.pendingFiles.add(path);
		return this.drainQueue();
	}

	syncAll(options?: { forceDefaultHour?: boolean }): Promise<void> {
		if (
			options?.forceDefaultHour
			&& !this.isAborted()
			&& isCalendarEnabled(this.app)
			&& getChosenCalendar(this.app) !== null
		) {
			this.pendingForceDefaultHour = true;
		}
		if (!this.canSync()) return Promise.resolve();
		this.pendingAll = true;
		return this.drainQueue();
	}

	handleRename(oldPath: string, newPath: string, isFolder: boolean): Promise<void> {
		if (!this.canSync()) return Promise.resolve();
		if (!isFolder) {
			this.pendingFiles.add(oldPath);
			this.pendingFiles.add(newPath);
			return this.drainQueue();
		}
		const record = loadCalendarRecord(this.app);
		if (record === null) {
			this.pendingAll = true;
			return this.drainQueue();
		}
		const oldPrefix = `${oldPath}/`;
		const newPrefix = `${newPath}/`;
		for (const path of Object.keys(record)) {
			if (path.startsWith(oldPrefix)) this.pendingFiles.add(path);
		}
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (!file.path.startsWith(newPrefix)) continue;
			const cache = this.app.metadataCache.getFileCache(file);
			if (cache !== null && !isMarkerValue(cache.frontmatter)) continue;
			this.pendingFiles.add(file.path);
		}
		return this.drainQueue();
	}

	handleDelete(path: string): Promise<void> {
		if (!this.canSync()) return Promise.resolve();
		this.pendingFiles.add(path);
		return this.drainQueue();
	}

	async inspectFirstSignIn(
		providerOverride?: CalendarProvider,
		calendarOverride?: ChosenCalendar,
		options?: { forceDefaultHour?: boolean },
	): Promise<FirstSignInInspection> {
		const startEpoch = this.stopEpoch;
		const reconcileEpoch = this.fullReconcileEpoch;
		const abortedInspection = (): FirstSignInInspection => ({
			ops: [],
			desiredByFile: new Map(),
			serverIds: new Set(),
			aborted: true,
		});
		if (this.isAborted(startEpoch)) return abortedInspection();
		const calendar = calendarOverride ?? getChosenCalendar(this.app);
		if (!calendar) throw new CalendarRequestError('unauthorized', 'Calendar sign-in is incomplete.');
		const provider = providerOverride ?? this.createProvider();
		if (!provider) throw new CalendarRequestError('unauthorized', 'Calendar sign-in is incomplete.');
		const sessionEpoch = this.sessionEpoch;
		const pendingTimedOut = this.inFlight.getTimedOut(calendar.url);
		try {
			const desiredByFile = await this.extractAllVaultLists(calendar.id, startEpoch);
			if (this.isAborted(startEpoch)) return abortedInspection();
			const serverEvents = await provider.listEvents(calendar.url);
			if (this.isAborted(startEpoch)) return abortedInspection();
			return {
				ops: diffServerEvents([...desiredByFile.values()].flat(), serverEvents, options),
				desiredByFile,
				serverIds: new Set(serverEvents.map((ev) => ev.id)),
				reconcileEpoch,
				sessionEpoch,
				pendingTimedOut,
			};
		} catch (err) {
			if (this.isAborted(startEpoch)) return abortedInspection();
			throw err;
		}
	}

	applyFirstSignIn(
		mode: 'send' | 'keep',
		inspection?: FirstSignInInspection,
		providerOverride?: CalendarProvider,
		calendarOverride?: ChosenCalendar,
	): Promise<boolean> {
		if (this.isAborted()) return Promise.resolve(false);
		return this.withExclusiveRun(() => {
			if (this.isAborted()) return Promise.resolve(false);
			return this.applyFirstSignInInternal(mode, inspection, providerOverride, calendarOverride);
		});
	}

	private async applyFirstSignInInternal(
		mode: 'send' | 'keep',
		inspection?: FirstSignInInspection,
		providerOverride?: CalendarProvider,
		calendarOverride?: ChosenCalendar,
		forceDefaultHour = false,
	): Promise<boolean> {
		const resolved = this.resolveCalendarAndProviderOrHalt(providerOverride, calendarOverride);
		if (!resolved) return false;
		const { calendar, provider } = resolved;

		const isActiveCalendar = !calendarOverride || calendarOverride.url === getChosenCalendar(this.app)?.url;
		const ownInspection = isActiveCalendar && !inspection;
		const startReconcileEpoch = inspection?.reconcileEpoch ?? this.fullReconcileEpoch;
		let data: FirstSignInInspection;
		let record: CalendarRecord;
		if (ownInspection) this.beginInspection(calendar.url);
		try {
			data = inspection ?? await this.inspectFirstSignIn(provider, calendar, { forceDefaultHour });
			if (this.isAborted() || data.aborted) {
				if (mode === 'send' && isActiveCalendar && this.halted === null) {
					this.pendingFullReconcile = true;
				}
				return false;
			}
			if (mode === 'keep') {
				record = buildInitialRecord(data.desiredByFile, new Set(), data.serverIds);
				this.applyPendingInFlight(record, calendar.url, data);
				if (!saveCalendarRecord(this.app, record)) {
					return this.failWriteAhead();
				}
				const needsMore = hasAnyInDoubt(record) || this.fullReconcileEpoch !== startReconcileEpoch;
				if (needsMore) {
					this.ensureRetryScheduled();
					return !isActiveCalendar;
				}
				this.pendingFullReconcile = false;
				this.resetHalt();
				return true;
			}
			const pendingIds = new Set(data.ops.map((op) => (op.kind === 'delete' ? op.id : op.event.id)));
			record = buildInitialRecord(data.desiredByFile, pendingIds, data.serverIds);
			this.applyPendingInFlight(record, calendar.url, data);
			if (!saveCalendarRecord(this.app, record)) {
				this.failWriteAhead();
				if (this.halted === null) this.pendingFullReconcile = true;
				return false;
			}
		} finally {
			if (ownInspection) this.endInspection(calendar.url);
		}
		const fileMap = new Map<string, string>();
		for (const [path, events] of data.desiredByFile) {
			for (const ev of events) fileMap.set(ev.id, path);
		}
		for (const [path, entries] of Object.entries(record)) {
			for (const id of Object.keys(entries)) {
				if (!fileMap.has(id)) fileMap.set(id, path);
			}
		}
		const capturedSessionEpoch = this.sessionEpoch;
		const failed = await this.withActiveRecord(calendar.url, record, () => executeCalendarOps({
			app: this.app,
			provider,
			calendarUrl: calendar.url,
			ops: data.ops,
			record,
			fileMap,
			forceDefaultHour,
			inFlight: this.inFlight,
			isAborted: () => this.isAborted(),
			onRefused: (summary) => this.notify(`Calendar server refused reminder "${summary}".`),
			onDeleteRefused: (summary) => this.notifyDeleteRefused(summary),
			onError: (err) => this.handleError(err),
			onWriteAheadFailure: () => { this.failWriteAhead(); },
			onInDoubt: () => this.ensureRetryScheduled(),
			onLateReply: (event) => this.handleLateReply(event, calendar.url, capturedSessionEpoch),
		}));
		if (this.isAborted()) {
			if (isActiveCalendar && this.halted === null) {
				this.pendingFullReconcile = true;
			}
			return false;
		}
		if (!failed) {
			if (!saveCalendarRecord(this.app, record)) return this.failWriteAhead();
			const needsMore = hasAnyInDoubt(record) || this.fullReconcileEpoch !== startReconcileEpoch;
			if (needsMore) {
				this.ensureRetryScheduled();
				return !isActiveCalendar;
			}
			this.pendingFullReconcile = false;
			this.resetHalt();
			return true;
		}
		if (this.halted === null) {
			this.pendingFullReconcile = true;
			if (this.retryTimer === null) this.scheduleRetry();
		}
		return false;
	}

	async sendAllAgain(): Promise<void> {
		if (this.isAborted() || !isCalendarEnabled(this.app)) return;
		await this.withExclusiveRun(async () => {
			if (this.isAborted() || !isCalendarEnabled(this.app)) return;
			this.resetHalt();
			const forceDefaultHour = this.pendingForceDefaultHour;
			this.pendingForceDefaultHour = false;
			try {
				const ok = await this.applyFirstSignInInternal('send', undefined, undefined, undefined, forceDefaultHour);
				if (!ok && forceDefaultHour) this.pendingForceDefaultHour = true;
			} catch (err) {
				if (forceDefaultHour) this.pendingForceDefaultHour = true;
				if (this.isAborted()) {
					if (this.halted === null) this.pendingFullReconcile = true;
					return;
				}
				this.handleError(err);
				if (this.halted === null) {
					this.pendingFullReconcile = true;
				}
			}
		});
	}

	turnOff(deleteCalendar: boolean): Promise<boolean> {
		if (this.disposed) return Promise.resolve(false);
		if (this.activeTurnOff) return this.activeTurnOff;
		const run = this.runTurnOff(deleteCalendar);
		const tracked = run.finally(() => {
			if (this.activeTurnOff === tracked) this.activeTurnOff = null;
		});
		this.activeTurnOff = tracked;
		return tracked;
	}

	private async runTurnOff(deleteCalendar: boolean): Promise<boolean> {
		this.stopEpoch++;
		this.turningOff = true;
		const hadRetryTimer = this.retryTimer !== null;
		let turnedOff = false;
		try {
			const saved = await this.drainAndCollectPending();
			if (this.disposed) return false;
			const calendar = getChosenCalendar(this.app);
			const activeProvider = getCalendarProvider(this.app);
			if (deleteCalendar && calendar) {
				const provider = this.createProvider();
				if (!provider) {
					this.restorePending(saved);
					this.notify("Couldn't delete the calendar because sign-in details are missing.");
					return false;
				}
				try {
					await provider.deleteCalendar(calendar.url);
				} catch {
					this.restorePending(saved);
					if (!this.disposed) {
						this.notify("Couldn't delete the calendar. Calendar sync stays on so you can try again.");
					}
					return false;
				}
				if (this.disposed) return false;
			}
			await this.onTurnOff?.({ deleteCalendar, provider: activeProvider });
			if (this.disposed) return false;
			clearCalendarStorage(this.app);
			this.sessionEpoch++;
			this.inFlight = new InFlightTracker();
			this.clearTransientLateState();
			this.resetHalt();
			turnedOff = true;
			return true;
		} finally {
			this.turningOff = false;
			if (!turnedOff && !this.disposed) {
				if (this.lateRepliesDuringTurnOff.length > 0) {
					const buffered = this.lateRepliesDuringTurnOff.splice(0);
					for (const item of buffered) {
						this.handleLateReply(item.event, item.calendarUrl, item.sessionEpoch);
					}
				}
				const activeCalendar = getChosenCalendar(this.app);
				if (
					this.canSync()
					&& (hadRetryTimer || (activeCalendar !== null && this.inFlight.hasTimedOut(activeCalendar.url)))
				) {
					this.ensureRetryScheduled();
				}
			} else {
				this.lateRepliesDuringTurnOff.length = 0;
			}
		}
	}

	dispose(): void {
		this.disposed = true;
		this.stopEpoch++;
		this.sessionEpoch++;
		this.clearTransientLateState();
		this.clearRetryTimer();
	}

	getStopEpoch(): number {
		return this.stopEpoch;
	}

	isDisposed(): boolean {
		return this.disposed;
	}

	isAborted(sinceEpoch?: number): boolean {
		return this.disposed || this.turningOff || (sinceEpoch !== undefined && this.stopEpoch !== sinceEpoch);
	}

	private canSync(): boolean {
		return (
			!this.isAborted()
			&& isCalendarEnabled(this.app)
			&& this.halted === null
			&& getChosenCalendar(this.app) !== null
		);
	}

	private resolveCalendarAndProviderOrHalt(
		providerOverride?: CalendarProvider,
		calendarOverride?: ChosenCalendar,
	): { calendar: ChosenCalendar; provider: CalendarProvider } | null {
		if (this.isAborted()) return null;
		const calendar = calendarOverride ?? getChosenCalendar(this.app);
		if (!calendar) return null;
		const provider = providerOverride ?? this.createProvider();
		if (!provider) {
			if (isCalendarEnabled(this.app)) {
				this.handleError(new CalendarRequestError('unauthorized', 'Calendar sign-in details are missing.'));
			}
			return null;
		}
		return { calendar, provider };
	}

	private async withExclusiveRun<T>(fn: () => Promise<T>): Promise<T> {
		while (this.activeRun) {
			await this.activeRun.catch(() => undefined);
		}
		this.running = true;
		const run = fn();
		const tracked: Promise<void> = run.then(() => undefined, () => undefined).finally(() => {
			if (this.activeRun === tracked) {
				this.running = false;
				this.activeRun = null;
			}
		});
		this.activeRun = tracked;
		try {
			return await run;
		} finally {
			await tracked;
			if (this.canSync() && !this.pendingFullReconcile && (this.pendingAll || this.pendingFiles.size > 0)) {
				void this.drainQueue();
			}
		}
	}

	private drainQueue(): Promise<void> {
		if (this.running && this.activeRun) return this.activeRun;
		this.running = true;
		const tracked = this.runLoop().finally(() => {
			if (this.activeRun === tracked) {
				this.running = false;
				this.activeRun = null;
			}
		});
		this.activeRun = tracked;
		return tracked;
	}

	private async runLoop(): Promise<void> {
		while (
			!this.disposed
			&& this.canSync()
			&& ((this.pendingFullReconcile && this.retryTimer === null) || this.pendingAll || this.pendingFiles.size > 0)
		) {
			if (this.pendingFullReconcile && this.retryTimer === null) {
				const forceDefaultHour = this.pendingForceDefaultHour;
				this.pendingAll = false;
				this.pendingForceDefaultHour = false;
				this.pendingFiles.clear();
				try {
					const ok = await this.applyFirstSignInInternal('send', undefined, undefined, undefined, forceDefaultHour);
					if (!ok && forceDefaultHour) this.pendingForceDefaultHour = true;
					if (this.isAborted() || !ok) break;
				} catch (err) {
					if (forceDefaultHour) this.pendingForceDefaultHour = true;
					if (this.isAborted()) {
						if (this.halted === null) this.pendingFullReconcile = true;
						break;
					}
					this.handleError(err);
					break;
				}
				continue;
			}
			const runAll = this.pendingAll;
			const forceDefaultHour = runAll && this.pendingForceDefaultHour;
			this.pendingAll = false;
			if (runAll) this.pendingForceDefaultHour = false;
			const files = runAll ? null : [...this.pendingFiles];
			this.pendingFiles.clear();
			const ok = runAll ? await this.runFullCheck(forceDefaultHour) : await this.runFilesCheck(files ?? [], false, false);
			if (!ok && runAll && forceDefaultHour) this.pendingForceDefaultHour = true;
			if (this.isAborted() || !ok) break;
		}
	}

	private async runFullCheck(
		forceDefaultHour: boolean,
		resolvedOverride?: { calendar: ChosenCalendar; provider: CalendarProvider },
	): Promise<boolean> {
		const resolved = resolvedOverride ?? this.resolveCalendarAndProviderOrHalt();
		if (!resolved) return false;
		const { calendar, provider } = resolved;

		const record = loadCalendarRecord(this.app);
		if (record === null) {
			if (this.pendingFullReconcile && this.retryTimer !== null) return false;
			this.beginInspection(calendar.url);
			try {
				const inspection = await this.inspectFirstSignIn(provider, calendar, { forceDefaultHour });
				if (!this.canSync() || inspection.aborted) return false;
				if (inspection.ops.length === 0) {
					return await this.applyFirstSignInInternal('keep', inspection, provider, calendar, forceDefaultHour);
				}
				const choice = this.onLostRecord ? await this.onLostRecord(inspection) : 'send';
				if (choice === null || !this.canSync()) return false;
				return await this.applyFirstSignInInternal(choice, inspection, provider, calendar, forceDefaultHour);
			} catch (err) {
				if (this.isAborted()) return false;
				this.handleError(err);
				return false;
			} finally {
				this.endInspection(calendar.url);
			}
		}

		const paths = new Set<string>(Object.keys(record));
		for (const file of this.app.vault.getMarkdownFiles()) {
			const cache = this.app.metadataCache.getFileCache(file);
			if (cache === null || !isMarkerValue(cache.frontmatter)) continue;
			paths.add(file.path);
		}
		return this.runFilesCheck([...paths], forceDefaultHour, true, resolved);
	}

	private async runFilesCheck(
		paths: string[],
		forceDefaultHour: boolean,
		isFullCheck: boolean,
		resolvedOverride?: { calendar: ChosenCalendar; provider: CalendarProvider },
	): Promise<boolean> {
		const resolved = resolvedOverride ?? this.resolveCalendarAndProviderOrHalt();
		if (!resolved) return false;
		const { calendar, provider } = resolved;

		const record = loadCalendarRecord(this.app);
		if (record === null) {
			return this.runFullCheck(forceDefaultHour, resolved);
		}
		return this.withActiveRecord(calendar.url, record, () =>
			this.runFilesCheckWithRecord(paths, calendar, provider, record, forceDefaultHour, isFullCheck),
		);
	}

	private async runFilesCheckWithRecord(
		paths: string[],
		calendar: ChosenCalendar,
		provider: CalendarProvider,
		record: CalendarRecord,
		forceDefaultHour: boolean,
		isFullCheck: boolean,
	): Promise<boolean> {
		const today = dayOf(this.now());
		const defaultHour = this.getDefaultHour();
		const capturedSessionEpoch = this.sessionEpoch;
		let didNetworkWork = false;

		for (const path of paths) {
			if (!this.canSync()) return false;
			let desired: DesiredEvent[];
			let isList: boolean;
			try {
				({ desired, isList } = await readListDesiredEvents({
					app: this.app,
					path,
					calendarId: calendar.id,
					defaultHour,
					today,
					hash: this.hash,
				}));
			} catch (err) {
				if (this.isAborted()) return false;
				this.handleError(err);
				return false;
			}
			if (!this.canSync()) return false;
			if (!isList && !(path in record)) continue;

			const ops = diffFileEvents(desired, record[path], { forceDefaultHour });
			if (ops.length === 0) {
				if (isList && !(path in record)) {
					record[path] = {};
					if (!saveCalendarRecord(this.app, record)) return this.failWriteAhead();
				} else if (!isList && path in record) {
					delete record[path];
					if (!saveCalendarRecord(this.app, record)) return this.failWriteAhead();
				}
				continue;
			}

			record[path] ??= {};
			const fileMap = new Map(ops.map((op) => [op.kind === 'delete' ? op.id : op.event.id, path]));
			const failed = await executeCalendarOps({
				app: this.app,
				provider,
				calendarUrl: calendar.url,
				ops,
				record,
				fileMap,
				forceDefaultHour,
				inFlight: this.inFlight,
				isAborted: () => this.isAborted(),
				onRefused: (summary) => this.notify(`Calendar server refused reminder "${summary}".`),
				onDeleteRefused: (summary) => this.notifyDeleteRefused(summary),
				onError: (err) => this.handleError(err),
				onWriteAheadFailure: () => { this.failWriteAhead(); },
				onInDoubt: () => this.ensureRetryScheduled(),
				onLateReply: (event) => this.handleLateReply(event, calendar.url, capturedSessionEpoch),
			});
			if (failed || !this.canSync()) return false;
			didNetworkWork = true;
			if (!isList && Object.keys(record[path] ?? {}).length === 0) {
				delete record[path];
				saveCalendarRecord(this.app, record);
			}
		}
		if (!this.canSync()) return false;
		if (!hasAnyInDoubt(record) && !this.pendingFullReconcile && (didNetworkWork || isFullCheck)) {
			this.outageNotified = false;
			this.storageFailureNotified = false;
			this.retryAttempt = 0;
			this.clearRetryTimer();
		}
		return true;
	}

	private async withActiveRecord<T>(calendarUrl: string, record: CalendarRecord, fn: () => Promise<T>): Promise<T> {
		this.activeRecord = { calendarUrl, record };
		try {
			return await fn();
		} finally {
			if (this.activeRecord?.record === record) this.activeRecord = null;
		}
	}

	private notifyDeleteRefused(summary: string | null): void {
		this.notify(
			summary
				? `Calendar server refused to remove reminder "${summary}".`
				: 'Calendar server refused to remove a reminder.',
		);
	}

	private failWriteAhead(): false {
		if (this.isAborted()) return false;
		if (!this.storageFailureNotified) {
			this.storageFailureNotified = true;
			this.notify("Couldn't save calendar sync state to local storage.");
		}
		this.scheduleRetry();
		return false;
	}

	private handleError(err: unknown): void {
		if (this.isAborted()) return;
		if (err instanceof CalendarRequestError && err.kind === 'unauthorized') {
			this.halted = 'unauthorized';
			this.clearRetryTimer();
			const message = getCalendarProvider(this.app) === 'google'
				? 'Google Calendar sign-in expired. Disconnect and reconnect in PrinceLists settings.'
				: 'Calendar sync sign-in was rejected. Disconnect and reconnect in PrinceLists settings.';
			this.notify(message);
			return;
		}
		if (err instanceof CalendarRequestError && err.kind === 'calendar-missing') {
			this.halted = 'calendar-missing';
			this.clearRetryTimer();
			this.notify("PrinceLists' calendar was deleted. Disconnect and reconnect in PrinceLists settings.");
			return;
		}
		if (err instanceof CalendarRequestError && err.kind === 'event-refused') {
			this.halted = 'listing-refused';
			this.clearRetryTimer();
			const statusSuffix = err.status !== undefined && Number.isInteger(err.status) && err.status >= 100 && err.status <= 599
				? ` (${err.status})`
				: '';
			this.notify(`Calendar server refused to list reminders${statusSuffix}. Calendar sync paused.`);
			return;
		}
		if (!this.outageNotified) {
			this.outageNotified = true;
			this.notify("Couldn't reach the calendar server. Calendar sync will retry automatically.");
		}
		this.scheduleRetry(err instanceof CalendarRequestError ? err.retryAfterMs : undefined);
	}

	private beginInspection(calendarUrl: string): void {
		this.inspectingCalendarUrl = calendarUrl;
		this.lateRepliesDuringInspect.clear();
	}

	private endInspection(calendarUrl: string): void {
		if (this.inspectingCalendarUrl === calendarUrl) {
			this.inspectingCalendarUrl = null;
			this.lateRepliesDuringInspect.clear();
		}
	}

	private clearTransientLateState(): void {
		this.inspectingCalendarUrl = null;
		this.lateRepliesDuringInspect.clear();
		this.lateRepliesDuringTurnOff.length = 0;
	}

	private requestFullReconcile(): void {
		this.pendingFullReconcile = true;
		this.fullReconcileEpoch++;
	}

	private applyPendingInFlight(
		record: CalendarRecord,
		calendarUrl: string,
		inspection?: FirstSignInInspection,
	): void {
		if (this.inFlight.applyToRecord(record, calendarUrl)) {
			this.requestFullReconcile();
		}
		if (inspection?.sessionEpoch === this.sessionEpoch && inspection.pendingTimedOut) {
			for (const pending of inspection.pendingTimedOut) {
				if (pending.path === undefined || !markEventInDoubt(record, pending.path, pending.id, pending.snapshot)) {
					this.requestFullReconcile();
				}
			}
		}
		if (this.inspectingCalendarUrl === calendarUrl) {
			for (const late of this.lateRepliesDuringInspect.values()) {
				if (late.path === undefined || !markEventInDoubt(record, late.path, late.id, late.snapshot)) {
					this.requestFullReconcile();
				}
			}
			this.lateRepliesDuringInspect.clear();
		}
	}

	private handleLateReply(event: LateReplyEvent, calendarUrl: string, capturedSessionEpoch: number): void {
		if (this.disposed || this.sessionEpoch !== capturedSessionEpoch) {
			return;
		}
		if (this.turningOff) {
			this.lateRepliesDuringTurnOff.push({ event, calendarUrl, sessionEpoch: capturedSessionEpoch });
			return;
		}
		if (!isCalendarEnabled(this.app) || getChosenCalendar(this.app)?.url !== calendarUrl) {
			return;
		}
		if (this.activeRecord !== null && this.activeRecord.calendarUrl !== calendarUrl) {
			return;
		}
		if (event.path === undefined) {
			this.requestFullReconcile();
			this.ensureRetryScheduled();
			return;
		}
		if (this.activeRecord === null && this.inspectingCalendarUrl === calendarUrl) {
			this.lateRepliesDuringInspect.set(event.id, event);
		}
		const record = this.activeRecord?.record ?? loadCalendarRecord(this.app);
		if (record !== null) {
			if (markEventInDoubt(record, event.path, event.id, event.snapshot)) {
				if (!saveCalendarRecord(this.app, record)) {
					this.requestFullReconcile();
					this.failWriteAhead();
					return;
				}
			} else {
				this.requestFullReconcile();
			}
		}
		this.ensureRetryScheduled();
	}

	private ensureRetryScheduled(): void {
		if (this.retryTimer === null) this.scheduleRetry();
	}

	private scheduleRetry(retryAfterMs?: number): void {
		if (this.disposed || this.halted !== null) return;
		this.clearRetryTimer();
		const base = RETRY_DELAYS_MS[Math.min(this.retryAttempt, RETRY_DELAYS_MS.length - 1)] as number;
		const requested = retryAfterMs !== undefined && !Number.isNaN(retryAfterMs)
			? Math.max(base, retryAfterMs)
			: base;
		const delay = Math.min(requested, MAX_RETRY_DELAY_MS);
		this.retryAttempt++;
		this.retryTimer = window.setTimeout(() => {
			this.retryTimer = null;
			void this.syncAll();
		}, delay);
	}

	private clearRetryTimer(): void {
		if (this.retryTimer !== null) {
			window.clearTimeout(this.retryTimer);
			this.retryTimer = null;
		}
	}

	private async extractAllVaultLists(calendarId: string, sinceEpoch?: number): Promise<Map<string, DesiredEvent[]>> {
		const map = new Map<string, DesiredEvent[]>();
		const today = dayOf(this.now());
		const defaultHour = this.getDefaultHour();
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (this.isAborted(sinceEpoch)) return map;
			const cache = this.app.metadataCache.getFileCache(file);
			if (cache !== null && !isMarkerValue(cache.frontmatter)) continue;
			const { desired, isList } = await readListDesiredEvents({
				app: this.app,
				path: file.path,
				calendarId,
				defaultHour,
				today,
				hash: this.hash,
			});
			if (isList) map.set(file.path, desired);
		}
		return map;
	}
}

function hasAnyInDoubt(record: CalendarRecord): boolean {
	for (const entries of Object.values(record)) {
		for (const ev of Object.values(entries)) {
			if (ev.inDoubt) return true;
		}
	}
	return false;
}

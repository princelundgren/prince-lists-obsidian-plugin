import { TFile, type App } from 'obsidian';
import {
	toRecordedEvent,
	type CalendarRecord,
	type RecordedEvent,
	type SyncOp,
} from '../core/calendar-diff';
import { extractCalendarItems, type DesiredEvent } from '../core/calendar-items';
import { CalendarRequestError, type CalendarProvider } from './calendar-provider';
import { saveCalendarRecord } from './calendar-store';
import { contentStartLine, isListText } from './marker';

export interface LateReplyEvent {
	path: string | undefined;
	id: string;
	snapshot: RecordedEvent | null;
}

export interface ExecuteOpsContext {
	app: App;
	provider: CalendarProvider;
	calendarUrl: string;
	ops: SyncOp[];
	record: CalendarRecord;
	fileMap: Map<string, string>;
	forceDefaultHour: boolean;
	inFlight: InFlightTracker;
	isAborted?: () => boolean;
	onRefused: (summary: string) => void;
	onDeleteRefused: (summary: string | null) => void;
	onError: (err: unknown) => void;
	onWriteAheadFailure: () => void;
	onInDoubt: () => void;
	onLateReply?: (event: LateReplyEvent) => void;
}

interface PendingTimedOut {
	calendarUrl: string;
	event: LateReplyEvent;
	count: number;
}

/** Tracks per-event in-flight epochs, counts, and pending timeouts so late replies never clear `inDoubt`. */
export class InFlightTracker {
	private readonly epochs = new Map<string, number>();
	private readonly counts = new Map<string, number>();
	private readonly timedOut = new Map<string, PendingTimedOut>();

	private key(calendarUrl: string, id: string): string {
		return `${calendarUrl}\0${id}`;
	}

	begin(id: string, calendarUrl = ''): number {
		const k = this.key(calendarUrl, id);
		const epoch = (this.epochs.get(k) ?? 0) + 1;
		this.epochs.set(k, epoch);
		this.counts.set(k, (this.counts.get(k) ?? 0) + 1);
		return epoch;
	}

	finish(id: string, epoch: number, calendarUrl = ''): boolean {
		const k = this.key(calendarUrl, id);
		const current = this.counts.get(k) ?? 0;
		const next = Math.max(0, current - 1);
		const settled = next === 0 && this.epochs.get(k) === epoch;
		if (next === 0) {
			this.counts.delete(k);
			this.epochs.delete(k);
		} else {
			this.counts.set(k, next);
		}
		return settled;
	}

	/** Records an abandoned request whose underlying reply has not settled yet. */
	markTimedOut(calendarUrl: string, event: LateReplyEvent): void {
		const k = this.key(calendarUrl, event.id);
		const prev = this.timedOut.get(k);
		this.timedOut.set(k, {
			calendarUrl,
			event,
			count: (prev?.count ?? 0) + 1,
		});
	}

	/**
	 * Completes an abandoned request that answered late. Decrements the in-flight count
	 * and advances the epoch so any request already in flight beside it cannot clear `inDoubt`.
	 */
	finishLate(id: string, calendarUrl = ''): void {
		const k = this.key(calendarUrl, id);
		const current = this.counts.get(k) ?? 0;
		const next = Math.max(0, current - 1);
		if (next === 0) {
			this.counts.delete(k);
			this.epochs.delete(k);
		} else {
			this.counts.set(k, next);
			this.epochs.set(k, (this.epochs.get(k) ?? 0) + 1);
		}
		const pending = this.timedOut.get(k);
		if (pending) {
			if (pending.count <= 1) this.timedOut.delete(k);
			else pending.count--;
		}
	}

	isInFlight(id: string, calendarUrl = ''): boolean {
		return (this.counts.get(this.key(calendarUrl, id)) ?? 0) > 0;
	}

	hasTimedOut(calendarUrl: string): boolean {
		for (const entry of this.timedOut.values()) {
			if (entry.calendarUrl === calendarUrl) return true;
		}
		return false;
	}

	getTimedOut(calendarUrl: string): LateReplyEvent[] {
		const result: LateReplyEvent[] = [];
		for (const entry of this.timedOut.values()) {
			if (entry.calendarUrl === calendarUrl) {
				result.push({
					path: entry.event.path,
					id: entry.event.id,
					snapshot: entry.event.snapshot ? { ...entry.event.snapshot } : null,
				});
			}
		}
		return result;
	}

	/**
	 * Marks any in-flight or still-timed-out events for `calendarUrl` as `inDoubt` in `record`.
	 * Returns true when an unmapped (e.g. orphan delete) timed-out request still needs full reconciliation.
	 */
	applyToRecord(record: CalendarRecord, calendarUrl: string): boolean {
		let needsFullReconcile = false;
		for (const entries of Object.values(record)) {
			for (const [id, ev] of Object.entries(entries)) {
				if (this.isInFlight(id, calendarUrl)) {
					ev.inDoubt = true;
					delete ev.refused;
				}
			}
		}
		for (const entry of this.timedOut.values()) {
			if (entry.calendarUrl !== calendarUrl) continue;
			if (
				entry.event.path === undefined
				|| !markEventInDoubt(record, entry.event.path, entry.event.id, entry.event.snapshot)
			) {
				needsFullReconcile = true;
			}
		}
		return needsFullReconcile;
	}
}

/** Marks `id` under `path` as `inDoubt` in `record`, restoring from `snapshot` when missing. */
export function markEventInDoubt(
	record: CalendarRecord,
	path: string,
	id: string,
	snapshot: RecordedEvent | null,
): boolean {
	const base = record[path]?.[id] ?? snapshot;
	if (!base) return false;
	const next: RecordedEvent = { ...base, inDoubt: true };
	delete next.refused;
	record[path] ??= {};
	record[path][id] = next;
	return true;
}

/** Executes a sequence of sync ops with write-ahead `inDoubt` persistence. Returns true on failure or abort. */
export async function executeCalendarOps(ctx: ExecuteOpsContext): Promise<boolean> {
	const { app, provider, calendarUrl, ops, record, fileMap, forceDefaultHour, inFlight } = ctx;
	const isAborted = ctx.isAborted ?? (() => false);
	let hadInDoubt = false;

	if (isAborted()) return true;

	for (const op of ops) {
		if (isAborted()) return true;
		const id = op.kind === 'delete' ? op.id : op.event.id;
		const path = fileMap.get(id);
		const fileRec = path ? (record[path] ??= {}) : null;
		const epoch = inFlight.begin(id, calendarUrl);
		let snapshot: RecordedEvent | null = null;

		if (fileRec) {
			snapshot = op.kind === 'delete'
				? { ...(fileRec[id] as RecordedEvent), inDoubt: true }
				: toRecordedEvent(op.event, { inDoubt: true });
			fileRec[id] = snapshot;
			if (!saveCalendarRecord(app, record)) {
				inFlight.finish(id, epoch, calendarUrl);
				ctx.onWriteAheadFailure();
				return true;
			}
		}

		try {
			if (op.kind === 'create') await provider.createEvent(calendarUrl, op.event);
			else if (op.kind === 'update') await provider.updateEvent(calendarUrl, op.event, { forceDefaultHour });
			else await provider.deleteEvent(calendarUrl, op.id);

			const settled = inFlight.finish(id, epoch, calendarUrl);
			if (isAborted()) return true;
			if (settled && fileRec) {
				if (op.kind === 'delete') delete fileRec[id];
				else fileRec[id] = toRecordedEvent(op.event);
				saveCalendarRecord(app, record);
			} else if (!settled) {
				hadInDoubt = true;
			}
		} catch (err) {
			if (err instanceof CalendarRequestError && err.settled) {
				const pendingEvent: LateReplyEvent = { path, id, snapshot: snapshot ? { ...snapshot } : null };
				inFlight.markTimedOut(calendarUrl, pendingEvent);
				const onSettled = (): void => {
					inFlight.finishLate(id, calendarUrl);
					ctx.onLateReply?.(pendingEvent);
				};
				void err.settled.then(onSettled, onSettled).catch(() => undefined);
				if (isAborted()) return true;
				ctx.onError(err);
				return true;
			}
			const settled = inFlight.finish(id, epoch, calendarUrl);
			if (isAborted()) return true;
			if (err instanceof CalendarRequestError && err.kind === 'event-refused') {
				if (!settled) {
					hadInDoubt = true;
					continue;
				}
				if (op.kind === 'delete') {
					const summary = fileRec?.[id]?.summary ?? null;
					if (fileRec) {
						delete fileRec[id];
						saveCalendarRecord(app, record);
					}
					ctx.onDeleteRefused(summary);
					continue;
				}
				if (fileRec) {
					fileRec[id] = toRecordedEvent(op.event, { refused: true });
					saveCalendarRecord(app, record);
				}
				ctx.onRefused(op.event.summary);
				continue;
			}
			ctx.onError(err);
			return true;
		}
	}

	if (isAborted()) return true;
	if (hadInDoubt) {
		ctx.onInDoubt();
		return true;
	}
	return false;
}

export async function readListDesiredEvents(params: {
	app: App;
	path: string;
	calendarId: string;
	defaultHour: string;
	today: string;
	hash: (input: string) => Promise<string>;
}): Promise<{ desired: DesiredEvent[]; isList: boolean }> {
	const file = params.app.vault.getAbstractFileByPath(params.path);
	if (!(file instanceof TFile)) return { desired: [], isList: false };
	const text = await params.app.vault.cachedRead(file);
	if (!isListText(text)) return { desired: [], isList: false };
	const desired = await extractCalendarItems({
		filePath: file.path,
		text,
		contentStart: contentStartLine(text),
		defaultHour: params.defaultHour,
		calendarId: params.calendarId,
		vaultName: params.app.vault.getName(),
		today: params.today,
		hash: params.hash,
	});
	return { desired, isList: true };
}

export function buildInitialRecord(
	desiredByFile: Map<string, DesiredEvent[]>,
	skipIds: Set<string>,
	serverIds?: Set<string>,
): CalendarRecord {
	const record: CalendarRecord = {};
	for (const [path, events] of desiredByFile) {
		const fileRec: Record<string, RecordedEvent> = {};
		for (const ev of events) {
			if ((ev.pastDays <= 2 || serverIds?.has(ev.id)) && !skipIds.has(ev.id)) {
				fileRec[ev.id] = toRecordedEvent(ev);
			}
		}
		record[path] = fileRec;
	}
	return record;
}

export async function sha256Hex(input: string): Promise<string> {
	const bytes = new TextEncoder().encode(input);
	const digest = await window.crypto.subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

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
}

/** Tracks per-event in-flight epochs and counts so late replies never clear `inDoubt`. */
export class InFlightTracker {
	private readonly epochs = new Map<string, number>();
	private readonly counts = new Map<string, number>();

	begin(id: string): number {
		const epoch = (this.epochs.get(id) ?? 0) + 1;
		this.epochs.set(id, epoch);
		this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
		return epoch;
	}

	finish(id: string, epoch: number): boolean {
		const next = Math.max(0, (this.counts.get(id) ?? 1) - 1);
		if (next === 0) this.counts.delete(id);
		else this.counts.set(id, next);
		return next === 0 && this.epochs.get(id) === epoch;
	}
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
		const epoch = inFlight.begin(id);

		if (fileRec) {
			fileRec[id] = op.kind === 'delete'
				? { ...(fileRec[id] as RecordedEvent), inDoubt: true }
				: toRecordedEvent(op.event, { inDoubt: true });
			if (!saveCalendarRecord(app, record)) {
				inFlight.finish(id, epoch);
				ctx.onWriteAheadFailure();
				return true;
			}
		}

		try {
			if (op.kind === 'create') await provider.createEvent(calendarUrl, op.event);
			else if (op.kind === 'update') await provider.updateEvent(calendarUrl, op.event, { forceDefaultHour });
			else await provider.deleteEvent(calendarUrl, op.id);

			const settled = inFlight.finish(id, epoch);
			if (isAborted()) return true;
			if (settled && fileRec) {
				if (op.kind === 'delete') delete fileRec[id];
				else fileRec[id] = toRecordedEvent(op.event);
				saveCalendarRecord(app, record);
			} else if (!settled) {
				hadInDoubt = true;
			}
		} catch (err) {
			inFlight.finish(id, epoch);
			if (isAborted()) return true;
			if (err instanceof CalendarRequestError && err.kind === 'event-refused') {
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

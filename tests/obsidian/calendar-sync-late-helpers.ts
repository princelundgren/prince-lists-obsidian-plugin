import { createHash } from 'node:crypto';
import { vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { ServerEventSummary } from '../../src/core/calendar-diff';
import type { DesiredEvent } from '../../src/core/calendar-items';
import { CalendarRequestError, type CalendarProvider } from '../../src/obsidian/calendar-provider';
import { loadCalendarRecord, saveCalendarRecord, setCalendarEnabled, setChosenCalendar } from '../../src/obsidian/calendar-store';
import { CalendarSyncEngine } from '../../src/obsidian/calendar-sync';

export const sha256 = async (input: string): Promise<string> => createHash('sha256').update(input, 'utf8').digest('hex');
export const listText = (...lines: string[]): string => ['---', 'princelists: true', '---', ...lines].join('\n');

export function deferred<T = void>() {
	let resolve!: (value: T | PromiseLike<T>) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
	return { promise, resolve, reject };
}

export function timeoutError(pending: Promise<unknown>): CalendarRequestError {
	return new CalendarRequestError('transient', 'Calendar request timed out.', undefined, undefined, pending.then(() => undefined, () => undefined));
}

export async function createLateReplyHarness() {
	const { TFile: MockedTFile, getFrontMatterInfo, parseYaml } = await import('obsidian');
	const files = new Map<string, string>();
	const storage = new Map<string, unknown>();
	const secrets = new Map<string, string>();
	const events = new Map<string, DesiredEvent>();
	const calls: string[] = [];
	const notices: string[] = [];

	const provider: CalendarProvider = {
		discover: vi.fn(async () => {}),
		listPrinceListsCalendars: vi.fn(async () => []),
		createCalendar: vi.fn(async () => ({ url: 'https://cal.example.com/princelists-1/', id: 'princelists-1', displayName: 'PL' })),
		deleteCalendar: vi.fn(async () => {}),
		calendarExists: vi.fn(async () => true),
		listEvents: vi.fn(async (): Promise<ServerEventSummary[]> => {
			calls.push('listEvents');
			return [...events.values()].map((ev) => ({
				id: ev.id, summary: ev.summary, day: ev.day, time: ev.time, description: ev.description, triggerSeconds: 0, hasAlarm: true,
			}));
		}),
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
		secretStorage: {
			getSecret: (id: string) => secrets.get(id) ?? null,
			setSecret: (id: string, v: string) => { secrets.set(id, v); },
			listSecrets: () => [...secrets.keys()],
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
	const engine = new CalendarSyncEngine({
		app, getDefaultHour: () => '09:00', createProvider: () => provider, notify: (msg) => notices.push(msg),
		hash: sha256, now: () => new Date(2026, 11, 4, 10, 0),
	});
	const homeEntries = () => Object.values(loadCalendarRecord(app)?.['Lists/Home.md'] ?? {});
	return { app, files, events, calls, notices, provider, engine, homeEntries };
}

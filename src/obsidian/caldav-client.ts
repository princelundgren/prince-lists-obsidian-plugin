import { DAVClient } from 'tsdav';
import { isValidEventId, type ServerEventSummary } from '../core/calendar-diff';
import { buildEventIcs, mergeEventIcs, parseEventIcs } from '../core/calendar-ics';
import type { DesiredEvent } from '../core/calendar-items';
import { createRequestUrlFetch } from './caldav-fetch';
import {
	CALENDAR_PREFIX,
	CalendarRequestError,
	ensureTrailingSlash,
	extractCalendarId,
	parseRetryAfter,
	type CalendarProvider,
	type PrinceListsCalendar,
	type UpdateEventOptions,
} from './calendar-provider';

const MAX_UPDATE_RETRIES = 3;
const PROPFIND_EXISTS_BODY = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>';

export interface CalDavConfig {
	serverUrl: string;
	username: string;
	password: string;
	timeoutMs?: number;
}

export class CalDavProvider implements CalendarProvider {
	private readonly fetchFn: typeof fetch;
	private readonly client: DAVClient;
	private readonly authHeader: string;
	private discovered = false;
	private lastStatus: number | null = null;

	constructor(config: CalDavConfig) {
		this.fetchFn = createRequestUrlFetch({
			timeoutMs: config.timeoutMs,
		});
		this.authHeader = `Basic ${encodeBase64Utf8(`${config.username}:${config.password}`)}`;
		this.client = new DAVClient({
			serverUrl: config.serverUrl,
			credentials: {
				username: config.username,
				password: config.password,
			},
			authMethod: 'Basic',
			defaultAccountType: 'caldav',
			fetch: async (input, init) => {
				const res = await this.fetchFn(input, init);
				this.lastStatus = res.status;
				return res;
			},
		});
	}

	async discover(): Promise<void> {
		try {
			await this.client.login();
			this.discovered = true;
		} catch (err) {
			throw signInError(err, this.lastStatus);
		}
	}

	async listPrinceListsCalendars(): Promise<PrinceListsCalendar[]> {
		await this.ensureDiscovered();
		try {
			const calendars = await this.client.fetchCalendars();
			const result: PrinceListsCalendar[] = [];
			for (const cal of calendars) {
				const id = extractCalendarId(cal.url);
				if (!id) continue;
				const name = typeof cal.displayName === 'string' ? cal.displayName : id;
				result.push({ url: ensureTrailingSlash(cal.url), id, displayName: name });
			}
			return result;
		} catch (err) {
			throw mapUnknownError(err);
		}
	}

	async createCalendar(displayName: string): Promise<PrinceListsCalendar> {
		await this.ensureDiscovered();
		const homeUrl = this.client.account?.homeUrl;
		if (!homeUrl) {
			throw new CalendarRequestError('transient', 'Calendar home URL was not found.');
		}
		const id = `${CALENDAR_PREFIX}${randomHex(8)}`;
		const url = `${ensureTrailingSlash(homeUrl)}${id}/`;
		try {
			const responses = await this.client.makeCalendar({
				url,
				props: {
					displayname: displayName,
					'c:supported-calendar-component-set': {
						'c:comp': { _attributes: { name: 'VEVENT' } },
					},
				},
			});
			const failed = responses.find((res) => !res.ok);
			if (failed) throw statusError(failed.status, failed.statusText);
			return { url, id, displayName };
		} catch (err) {
			throw mapUnknownError(err);
		}
	}

	async deleteCalendar(url: string): Promise<void> {
		if (extractCalendarId(url) === null) {
			throw new CalendarRequestError('event-refused', 'Refusing to delete a calendar not created by PrinceLists.');
		}
		const res = await this.fetchFn(ensureTrailingSlash(url), {
			method: 'DELETE',
			headers: { Authorization: this.authHeader },
		});
		if (res.status === 200 || res.status === 204 || res.status === 404 || res.status === 410) return;
		throw statusError(res.status, res.statusText, res.headers);
	}

	async calendarExists(url: string): Promise<boolean> {
		const res = await this.fetchFn(ensureTrailingSlash(url), {
			method: 'PROPFIND',
			headers: {
				Authorization: this.authHeader,
				Depth: '0',
				'Content-Type': 'application/xml; charset=utf-8',
			},
			body: PROPFIND_EXISTS_BODY,
		});
		if (res.status === 200 || res.status === 207) return true;
		if (res.status === 404 || res.status === 410) return false;
		throw statusError(res.status, res.statusText, res.headers);
	}

	async listEvents(calendarUrl: string): Promise<ServerEventSummary[]> {
		const normalized = ensureTrailingSlash(calendarUrl);
		const checkedFetch: typeof fetch = async (input, init) => {
			const res = await this.fetchFn(input, init);
			if (!res.ok) {
				if ((res.status === 404 || res.status === 410) && !(await this.calendarExists(normalized))) {
					throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
				}
				throw statusError(res.status, res.statusText, res.headers);
			}
			return res;
		};
		try {
			const objects = await this.client.fetchCalendarObjects({
				calendar: { url: normalized },
				useMultiGet: false,
				fetch: checkedFetch,
			});
			const summaries: ServerEventSummary[] = [];
			for (const obj of objects) {
				if (typeof obj.data !== 'string') continue;
				const parsed = parseEventIcs(obj.data);
				if (parsed) summaries.push(parsed);
			}
			return summaries;
		} catch (err) {
			if (err instanceof CalendarRequestError) throw err;
			const message = err instanceof Error ? err.message : String(err);
			const match = /^Collection query failed:\s+(\d{3})\b/.exec(message);
			if (match) {
				const status = Number(match[1]);
				if (status >= 400 && status <= 599) {
					if ((status === 404 || status === 410) && !(await this.calendarExists(normalized))) {
						throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
					}
					throw statusError(status);
				}
			}
			const exists = await this.calendarExists(normalized);
			if (!exists) throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
			throw mapUnknownError(err);
		}
	}

	async createEvent(calendarUrl: string, event: DesiredEvent, allowUpdateFallback = true): Promise<void> {
		assertValidEventId(event.id);
		const normalized = ensureTrailingSlash(calendarUrl);
		const res = await this.fetchFn(`${normalized}${encodeURIComponent(event.id)}.ics`, {
			method: 'PUT',
			headers: {
				Authorization: this.authHeader,
				'Content-Type': 'text/calendar; charset=utf-8',
				'If-None-Match': '*',
			},
			body: buildEventIcs(event),
		});
		if (res.status === 200 || res.status === 201 || res.status === 204) return;
		if (res.status === 412) {
			if (!allowUpdateFallback) {
				throw new CalendarRequestError('transient', 'Event conflicted repeatedly during create.');
			}
			await this.updateEvent(normalized, event, undefined, false);
			return;
		}
		if (res.status === 404 || res.status === 409 || res.status === 410) {
			if (!(await this.calendarExists(normalized))) {
				throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
			}
			throw new CalendarRequestError('event-refused', `Server refused event (${res.status}).`, undefined, res.status);
		}
		throw statusError(res.status, res.statusText, res.headers);
	}

	async updateEvent(
		calendarUrl: string,
		event: DesiredEvent,
		options?: UpdateEventOptions,
		allowCreateFallback = true,
	): Promise<void> {
		assertValidEventId(event.id);
		const normalized = ensureTrailingSlash(calendarUrl);
		const url = `${normalized}${encodeURIComponent(event.id)}.ics`;

		for (let attempt = 0; attempt < MAX_UPDATE_RETRIES; attempt++) {
			const getRes = await this.fetchFn(url, {
				method: 'GET',
				headers: { Authorization: this.authHeader },
			});
			if (getRes.status === 404 || getRes.status === 410) {
				if (!(await this.calendarExists(normalized))) {
					throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
				}
				if (!allowCreateFallback) {
					throw new CalendarRequestError('transient', 'Event disappeared repeatedly during update.');
				}
				await this.createEvent(normalized, event, false);
				return;
			}
			if (!getRes.ok) throw statusError(getRes.status, getRes.statusText, getRes.headers);

			const existingIcs = await getRes.text();
			const etag = getRes.headers.get('etag');
			const merged = mergeEventIcs(existingIcs, event, options);
			if (!merged.changed) return;

			const headers: Record<string, string> = {
				Authorization: this.authHeader,
				'Content-Type': 'text/calendar; charset=utf-8',
			};
			if (etag) headers['If-Match'] = etag;

			const putRes = await this.fetchFn(url, {
				method: 'PUT',
				headers,
				body: merged.ics,
			});
			if (putRes.status === 200 || putRes.status === 201 || putRes.status === 204) return;
			if (putRes.status === 412) continue;
			if (putRes.status === 404 || putRes.status === 409 || putRes.status === 410) {
				if (!(await this.calendarExists(normalized))) {
					throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
				}
				if (putRes.status === 404 || putRes.status === 410) continue;
				throw new CalendarRequestError('event-refused', `Server refused event (${putRes.status}).`, undefined, putRes.status);
			}
			throw statusError(putRes.status, putRes.statusText, putRes.headers);
		}

		throw new CalendarRequestError('transient', 'Event changed concurrently too many times.');
	}

	async deleteEvent(calendarUrl: string, id: string): Promise<void> {
		assertValidEventId(id);
		const normalized = ensureTrailingSlash(calendarUrl);
		const res = await this.fetchFn(`${normalized}${encodeURIComponent(id)}.ics`, {
			method: 'DELETE',
			headers: { Authorization: this.authHeader },
		});
		if (res.status === 200 || res.status === 204) return;
		if (res.status === 404 || res.status === 409 || res.status === 410) {
			if (!(await this.calendarExists(normalized))) {
				throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
			}
			return;
		}
		throw statusError(res.status, res.statusText, res.headers);
	}

	private async ensureDiscovered(): Promise<void> {
		if (!this.discovered) await this.discover();
	}
}

function assertValidEventId(id: string): void {
	if (!isValidEventId(id)) {
		throw new CalendarRequestError('event-refused', 'Invalid event ID.');
	}
}

function statusError(status: number, statusText?: string, headers?: Headers): CalendarRequestError {
	const trimmedText = statusText?.trim();
	const detail = trimmedText ? `${status} ${trimmedText}` : `${status}`;
	if (status === 401) {
		return new CalendarRequestError('unauthorized', 'Calendar sign-in was rejected (401).', undefined, status);
	}
	if (status === 429 || status === 503) {
		return new CalendarRequestError(
			'rate-limited',
			`Calendar server asked to retry later (${status}).`,
			parseRetryAfter(headers?.get('retry-after') ?? null),
			status,
		);
	}
	if (status >= 400 && status < 500 && status !== 408) {
		return new CalendarRequestError('event-refused', `Calendar server refused request (${detail}).`, undefined, status);
	}
	return new CalendarRequestError('transient', `Calendar server error (${detail}).`, undefined, status);
}

function signInError(err: unknown, lastStatus: number | null): CalendarRequestError {
	if (err instanceof CalendarRequestError) return err;
	const mapped = mapUnknownError(err);
	// iCloud answers a wrong sign-in with 401 or 403, and tsdav names only a 401 from its first step.
	if (mapped.kind === 'unauthorized' || lastStatus === 401 || lastStatus === 403) {
		return new CalendarRequestError('unauthorized', 'Calendar sign-in was rejected. Check your user name and app password.');
	}
	if (/^cannot find (principal|home)Url$/.test(mapped.message)) {
		return new CalendarRequestError('transient', `Couldn't find your calendars on this server (${lastStatus}). Check your sign-in details, or try again later.`);
	}
	return mapped;
}

function mapUnknownError(err: unknown): CalendarRequestError {
	if (err instanceof CalendarRequestError) return err;
	const message = err instanceof Error ? err.message : String(err);
	if (/\b401\b|unauthorized|invalid credentials/i.test(message)) {
		return new CalendarRequestError('unauthorized', message);
	}
	if (/\b429\b|\b503\b/.test(message)) {
		return new CalendarRequestError('rate-limited', message);
	}
	return new CalendarRequestError('transient', message);
}

function encodeBase64Utf8(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

function randomHex(byteCount: number): string {
	const bytes = new Uint8Array(byteCount);
	window.crypto.getRandomValues(bytes);
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

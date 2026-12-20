import { describe, expect, it, vi } from 'vitest';
import type { DesiredEvent } from '../../src/core/calendar-items';
import { toGoogleEventId } from '../../src/core/google-calendar-map';
import type { GoogleTokenManager } from '../../src/obsidian/google-auth';
import { GoogleCalendarProvider } from '../../src/obsidian/google-calendar-client';
import { parseGoogleCalendarUrl } from '../../src/obsidian/google-calendar-http';

const CALENDAR_URL = 'https://www.googleapis.com/calendar/v3/calendars/abc123%40group.calendar.google.com';
const SAMPLE_PL_ID = `pl1-${'a'.repeat(64)}`;
const SAMPLE_GOOGLE_ID = toGoogleEventId(SAMPLE_PL_ID);

const SAMPLE_EVENT: DesiredEvent = {
	id: SAMPLE_PL_ID,
	summary: 'Buy milk',
	description: 'obsidian://open?vault=Demo&file=Groceries',
	day: '2026-12-06',
	time: '09:00',
	atDefaultHour: true,
	pastDays: 0,
};

function urlOf(input: RequestInfo | URL): string {
	if (typeof input === 'string') return input;
	if (input instanceof URL) return input.toString();
	return input.url;
}

function bodyOf(init?: RequestInit): string {
	return typeof init?.body === 'string' ? init.body : '';
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...headers },
	});
}

function mockTokenManager(tokens: string[] = ['tok-1', 'tok-2']) {
	let idx = 0;
	const getAccessToken = vi.fn(async (opts?: { forceRefresh?: boolean }) => {
		if (opts?.forceRefresh) idx = Math.min(idx + 1, tokens.length - 1);
		return tokens[idx] ?? 'tok-1';
	});
	const tokenManager = {
		getAccessToken,
		primeAccessToken: vi.fn(),
		clear: vi.fn(),
	} as unknown as GoogleTokenManager;
	return { tokenManager, getAccessToken };
}

describe('parseGoogleCalendarUrl', () => {
	it('accepts valid googleapis calendar URLs and normalizes encoding', () => {
		const parsed = parseGoogleCalendarUrl(CALENDAR_URL);
		expect(parsed.calendarId).toBe('abc123@group.calendar.google.com');
		expect(parsed.encodedId).toBe('abc123%40group.calendar.google.com');
		expect(parsed.normalizedUrl).toBe(CALENDAR_URL);
	});

	it.each([
		['wrong origin', 'https://evil.example.com/calendar/v3/calendars/abc'],
		['http scheme', 'http://www.googleapis.com/calendar/v3/calendars/abc'],
		['query string', `${CALENDAR_URL}?foo=bar`],
		['hash fragment', `${CALENDAR_URL}#frag`],
		['literal dot-dot', 'https://www.googleapis.com/calendar/v3/calendars/..'],
		['encoded dot-dot', 'https://www.googleapis.com/calendar/v3/calendars/%2e%2e'],
		['encoded slash traversal', 'https://www.googleapis.com/calendar/v3/calendars/foo%2f..%2fbar'],
		['encoded backslash', 'https://www.googleapis.com/calendar/v3/calendars/foo%5cbar'],
		['extra path segment', `${CALENDAR_URL}/events`],
		['invalid percent encoding', 'https://www.googleapis.com/calendar/v3/calendars/%ZZ'],
		['single dot', 'https://www.googleapis.com/calendar/v3/calendars/.'],
	])('rejects invalid calendarUrl (%s) before sending requests', async (_label, badUrl) => {
		expect(() => parseGoogleCalendarUrl(badUrl)).toThrow();
		const fetchFn = vi.fn<typeof fetch>();
		const provider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn,
			getTimeZone: () => 'Europe/Stockholm',
		});
		await expect(provider.calendarExists(badUrl)).rejects.toMatchObject({ kind: 'event-refused' });
		await expect(provider.deleteCalendar(badUrl)).rejects.toMatchObject({ kind: 'event-refused' });
		await expect(provider.listEvents(badUrl)).rejects.toMatchObject({ kind: 'event-refused' });
		expect(fetchFn).not.toHaveBeenCalled();
	});
});

describe('GoogleCalendarProvider', () => {
	it('discover() requests a valid access token', async () => {
		const { tokenManager, getAccessToken } = mockTokenManager();
		const provider = new GoogleCalendarProvider({ tokenManager, fetchFn: vi.fn<typeof fetch>() });
		await provider.discover();
		expect(getAccessToken).toHaveBeenCalledTimes(1);
	});

	it('listPrinceListsCalendars() paginates with showHidden=true and filters to owned non-primary calendars with marker', async () => {
		const urls: string[] = [];
		const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
			const url = urlOf(input);
			urls.push(url);
			if (!url.includes('pageToken=')) {
				return jsonResponse({
					items: [
						{ id: 'primary-cal', summary: 'Primary', primary: true, accessRole: 'owner', description: 'princelists-0123456789abcdef' },
						{ id: 'shared@group.calendar.google.com', summary: 'Shared', accessRole: 'writer', description: 'princelists-0123456789abcdef' },
						{ id: 'other@group.calendar.google.com', summary: 'Other', accessRole: 'owner', description: 'Personal calendar' },
						{ id: 'pl1@group.calendar.google.com', summary: 'PrinceLists', accessRole: 'owner', description: 'Managed (princelists-0123456789abcdef)' },
					],
					nextPageToken: 'page-2',
				});
			}
			return jsonResponse({
				items: [
					{ id: 'pl2@group.calendar.google.com', summary: 'Work', accessRole: 'owner', description: 'princelists-fedcba9876543210' },
				],
			});
		}) as unknown as typeof fetch;

		const provider = new GoogleCalendarProvider({ tokenManager: mockTokenManager().tokenManager, fetchFn });
		const calendars = await provider.listPrinceListsCalendars();

		expect(calendars).toEqual([
			{
				url: 'https://www.googleapis.com/calendar/v3/calendars/pl1%40group.calendar.google.com',
				id: 'princelists-0123456789abcdef',
				displayName: 'PrinceLists',
			},
			{
				url: 'https://www.googleapis.com/calendar/v3/calendars/pl2%40group.calendar.google.com',
				id: 'princelists-fedcba9876543210',
				displayName: 'Work',
			},
		]);
		expect(fetchFn).toHaveBeenCalledTimes(2);
		expect(urls[0]).toContain('showHidden=true');
		expect(urls[1]).toContain('showHidden=true');
	});

	it('createCalendar() creates a secondary calendar with IANA timeZone and marker', async () => {
		let capturedBody = '';
		const setTimeZone = vi.fn();
		const fetchFn = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
			capturedBody = bodyOf(init);
			return jsonResponse({
				id: 'newcal@group.calendar.google.com',
				summary: 'PrinceLists',
				timeZone: 'Europe/Stockholm',
			});
		}) as unknown as typeof fetch;

		const provider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn,
			defaultTimeZone: () => 'Europe/Stockholm',
			setTimeZone,
			randomBytes: () => new Uint8Array([0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef]),
		});

		const created = await provider.createCalendar('PrinceLists');
		expect(created).toEqual({
			url: 'https://www.googleapis.com/calendar/v3/calendars/newcal%40group.calendar.google.com',
			id: 'princelists-0123456789abcdef',
			displayName: 'PrinceLists',
		});
		expect(JSON.parse(capturedBody)).toEqual({
			summary: 'PrinceLists',
			description: 'Managed by PrinceLists (princelists-0123456789abcdef)',
			timeZone: 'Europe/Stockholm',
		});
		expect(setTimeZone).toHaveBeenCalledWith(
			'https://www.googleapis.com/calendar/v3/calendars/newcal%40group.calendar.google.com',
			'Europe/Stockholm',
		);
	});

	it('deleteCalendar() verifies marker via GET before DELETE and refuses unmarked calendars', async () => {
		const unmarkedFetch = vi.fn(async () =>
			jsonResponse({ id: 'abc', summary: 'Personal', description: 'My personal calendar' }),
		) as unknown as typeof fetch;
		const providerUnmarked = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: unmarkedFetch,
		});
		await expect(providerUnmarked.deleteCalendar(CALENDAR_URL)).rejects.toMatchObject({ kind: 'event-refused' });
		expect(unmarkedFetch).toHaveBeenCalledTimes(1);

		const markedFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
			if ((init?.method ?? 'GET') === 'GET') {
				return jsonResponse({ id: 'abc', description: 'Managed (princelists-0123456789abcdef)' });
			}
			return new Response(null, { status: 204 });
		}) as unknown as typeof fetch;
		const providerMarked = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: markedFetch,
		});
		await providerMarked.deleteCalendar(CALENDAR_URL);
		expect(markedFetch).toHaveBeenCalledTimes(2);
		expect(markedFetch).toHaveBeenNthCalledWith(2, CALENDAR_URL, expect.objectContaining({ method: 'DELETE' }));
	});

	it('listEvents() lazily loads calendar timeZone and paginates events', async () => {
		const setTimeZone = vi.fn();
		const urls: string[] = [];
		const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
			const url = urlOf(input);
			urls.push(url);
			if (url === CALENDAR_URL) {
				return jsonResponse({ id: 'abc', timeZone: 'America/New_York' });
			}
			if (!url.includes('pageToken=')) {
				return jsonResponse({
					items: [
						{
							id: SAMPLE_GOOGLE_ID,
							summary: 'Buy milk',
							description: SAMPLE_EVENT.description,
							start: { dateTime: '2026-12-06T09:00:00-05:00' },
							reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
						},
					],
					nextPageToken: 'p2',
				});
			}
			return jsonResponse({ items: [] });
		}) as unknown as typeof fetch;

		const provider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn,
			getTimeZone: () => null,
			setTimeZone,
		});
		const events = await provider.listEvents(CALENDAR_URL);

		expect(setTimeZone).toHaveBeenCalledWith(CALENDAR_URL, 'America/New_York');
		expect(urls[1]).toContain('singleEvents=false&showDeleted=false&timeZone=America%2FNew_York');
		expect(urls[2]).toContain('pageToken=p2');
		expect(events).toEqual([
			{
				id: SAMPLE_PL_ID,
				summary: 'Buy milk',
				day: '2026-12-06',
				time: '09:00',
				description: SAMPLE_EVENT.description,
				hasAlarm: true,
				triggerSeconds: 0,
			},
		]);
	});

	it('createEvent() handles 409 cancelled tombstone by reviving via PUT with status confirmed', async () => {
		const putBodies: Record<string, unknown>[] = [];
		const putHeaders: Record<string, string>[] = [];
		const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			const method = init?.method ?? 'GET';
			if (method === 'POST') return jsonResponse({ error: { code: 409 } }, 409);
			if (method === 'GET') {
				return jsonResponse({
					id: SAMPLE_GOOGLE_ID,
					etag: '"etag-1"',
					status: 'cancelled',
				});
			}
			if (init?.headers) putHeaders.push(init.headers as Record<string, string>);
			const parsed = JSON.parse(bodyOf(init) || '{}') as Record<string, unknown>;
			putBodies.push(parsed);
			return jsonResponse(parsed, 200);
		}) as unknown as typeof fetch;

		const provider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn,
			getTimeZone: () => 'Europe/Stockholm',
		});
		await provider.createEvent(CALENDAR_URL, SAMPLE_EVENT);

		expect(putBodies[0]?.status).toBe('confirmed');
		expect(putBodies[0]?.summary).toBe('Buy milk');
		expect(putHeaders[0]?.['If-Match']).toBe('"etag-1"');
	});

	it('createEvent() handles 409 live conflict without looping and throws transient on 409 -> GET 404/410', async () => {
		const liveFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			const method = init?.method ?? 'GET';
			if (method === 'POST') return jsonResponse({}, 409);
			if (method === 'GET') {
				return jsonResponse({
					id: SAMPLE_GOOGLE_ID,
					etag: '"etag-live"',
					status: 'confirmed',
					summary: 'Old summary',
					description: SAMPLE_EVENT.description,
					start: { dateTime: '2026-12-06T09:00:00', timeZone: 'Europe/Stockholm' },
					end: { dateTime: '2026-12-06T09:15:00', timeZone: 'Europe/Stockholm' },
					transparency: 'transparent',
					reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
					extendedProperties: { private: { princeListsId: SAMPLE_PL_ID } },
				});
			}
			return jsonResponse({}, 200);
		}) as unknown as typeof fetch;

		const liveProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: liveFetch,
			getTimeZone: () => 'Europe/Stockholm',
		});
		await liveProvider.createEvent(CALENDAR_URL, SAMPLE_EVENT);
		expect(liveFetch).toHaveBeenCalledTimes(3);

		const goneFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const method = init?.method ?? 'GET';
			const url = urlOf(input);
			if (method === 'POST') return jsonResponse({}, 409);
			if (url === CALENDAR_URL) return jsonResponse({ id: 'abc', timeZone: 'Europe/Stockholm' }, 200);
			return jsonResponse({}, 410);
		}) as unknown as typeof fetch;

		const goneProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: goneFetch,
			getTimeZone: () => 'Europe/Stockholm',
		});
		await expect(goneProvider.createEvent(CALENDAR_URL, SAMPLE_EVENT)).rejects.toMatchObject({ kind: 'transient' });
		expect(goneFetch).toHaveBeenCalledTimes(3);
	});

	it('updateEvent() retries If-Match 412 up to 3 times, skips unchanged PUT, and falls back to createEvent on 404', async () => {
		let putAttempts = 0;
		const retryFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			const method = init?.method ?? 'GET';
			if (method === 'GET') {
				return jsonResponse({
					id: SAMPLE_GOOGLE_ID,
					etag: `"etag-${putAttempts}"`,
					status: 'confirmed',
					summary: 'Outdated',
				});
			}
			putAttempts += 1;
			return putAttempts < 3 ? jsonResponse({}, 412) : jsonResponse({}, 200);
		}) as unknown as typeof fetch;

		const retryProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: retryFetch,
			getTimeZone: () => 'Europe/Stockholm',
		});
		await retryProvider.updateEvent(CALENDAR_URL, SAMPLE_EVENT);
		expect(putAttempts).toBe(3);

		const unchangedFetch = vi.fn(async () =>
			jsonResponse({
				id: SAMPLE_GOOGLE_ID,
				etag: '"etag-same"',
				status: 'confirmed',
				summary: SAMPLE_EVENT.summary,
				description: SAMPLE_EVENT.description,
				start: { dateTime: '2026-12-06T09:00:00', timeZone: 'Europe/Stockholm' },
				end: { dateTime: '2026-12-06T09:15:00', timeZone: 'Europe/Stockholm' },
				transparency: 'transparent',
				reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
				extendedProperties: { private: { princeListsId: SAMPLE_PL_ID } },
			}),
		) as unknown as typeof fetch;
		const unchangedProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: unchangedFetch,
			getTimeZone: () => 'Europe/Stockholm',
		});
		await unchangedProvider.updateEvent(CALENDAR_URL, SAMPLE_EVENT);
		expect(unchangedFetch).toHaveBeenCalledTimes(1);

		const always412 = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			if ((init?.method ?? 'GET') === 'GET') {
				return jsonResponse({ id: SAMPLE_GOOGLE_ID, etag: '"e"', status: 'confirmed', summary: 'Outdated' });
			}
			return jsonResponse({}, 412);
		}) as unknown as typeof fetch;
		const failProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: always412,
			getTimeZone: () => 'Europe/Stockholm',
		});
		await expect(failProvider.updateEvent(CALENDAR_URL, SAMPLE_EVENT)).rejects.toMatchObject({ kind: 'transient' });

		const fallbackFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const method = init?.method ?? 'GET';
			const url = urlOf(input);
			if (method === 'POST') return jsonResponse({}, 200);
			if (url === CALENDAR_URL) return jsonResponse({ id: 'abc', timeZone: 'Europe/Stockholm' }, 200);
			return jsonResponse({}, 404);
		}) as unknown as typeof fetch;
		const fallbackProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: fallbackFetch,
			getTimeZone: () => 'Europe/Stockholm',
		});
		await fallbackProvider.updateEvent(CALENDAR_URL, SAMPLE_EVENT);
		expect(fallbackFetch).toHaveBeenCalledWith(
			`${CALENDAR_URL}/events`,
			expect.objectContaining({ method: 'POST' }),
		);
	});

	it('deleteEvent() treats 410/404 as succeeded when calendar exists and throws calendar-missing when calendar is gone', async () => {
		const existsFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			if (init?.method === 'DELETE') return jsonResponse({}, 410);
			if (urlOf(input) === CALENDAR_URL) return jsonResponse({ id: 'abc' }, 200);
			return jsonResponse({}, 404);
		}) as unknown as typeof fetch;
		const existsProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: existsFetch,
		});
		await expect(existsProvider.deleteEvent(CALENDAR_URL, SAMPLE_PL_ID)).resolves.toBeUndefined();

		const missingFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			if (init?.method === 'DELETE') return jsonResponse({}, 410);
			return jsonResponse({}, 404);
		}) as unknown as typeof fetch;
		const missingProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: missingFetch,
		});
		await expect(missingProvider.deleteEvent(CALENDAR_URL, SAMPLE_PL_ID)).rejects.toMatchObject({
			kind: 'calendar-missing',
		});
	});

	it('retries 401 once with forceRefresh and maps 403 insufficientPermissions and rate-limit errors', async () => {
		let calls = 0;
		const seenAuthHeaders: string[] = [];
		const refreshFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			const headers = init?.headers as Record<string, string> | undefined;
			if (headers?.Authorization) seenAuthHeaders.push(headers.Authorization);
			calls += 1;
			return calls === 1 ? jsonResponse({}, 401) : jsonResponse({ id: 'abc' }, 200);
		}) as unknown as typeof fetch;
		const { tokenManager, getAccessToken } = mockTokenManager(['expired-tok', 'fresh-tok']);
		const provider = new GoogleCalendarProvider({ tokenManager, fetchFn: refreshFetch });

		expect(await provider.calendarExists(CALENDAR_URL)).toBe(true);
		expect(getAccessToken).toHaveBeenNthCalledWith(2, { forceRefresh: true });
		expect(seenAuthHeaders).toEqual(['Bearer expired-tok', 'Bearer fresh-tok']);

		const permFetch = vi.fn(async () =>
			jsonResponse({ error: { code: 403, errors: [{ reason: 'insufficientPermissions' }] } }, 403),
		) as unknown as typeof fetch;
		const permProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: permFetch,
		});
		await expect(permProvider.listPrinceListsCalendars()).rejects.toMatchObject({ kind: 'unauthorized' });

		const rateFetch = vi.fn(async () =>
			jsonResponse(
				{ error: { code: 403, errors: [{ reason: 'userRateLimitExceeded' }] } },
				403,
				{ 'Retry-After': '12' },
			),
		) as unknown as typeof fetch;
		const rateProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: rateFetch,
		});
		await expect(rateProvider.listPrinceListsCalendars()).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 12_000,
		});
	});

	it('maps 403 rateLimitExceeded, 429, and 503 to rate-limited including HTTP-date Retry-After', async () => {
		const futureDate = new Date(Date.now() + 60_000).toUTCString();
		const responses = [
			jsonResponse({ error: { code: 403, errors: [{ reason: 'rateLimitExceeded' }] } }, 403, { 'Retry-After': '5' }),
			jsonResponse({}, 429, { 'Retry-After': futureDate }),
			jsonResponse({}, 503),
		];
		const fetchFn = vi.fn(async () => responses.shift()!) as unknown as typeof fetch;
		const provider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn,
		});

		await expect(provider.listPrinceListsCalendars()).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 5_000,
		});

		let dateErr: unknown;
		try {
			await provider.listPrinceListsCalendars();
		} catch (err) {
			dateErr = err;
		}
		expect(dateErr).toMatchObject({ kind: 'rate-limited' });
		const retryAfterMs = (dateErr as { retryAfterMs?: number }).retryAfterMs ?? 0;
		expect(retryAfterMs).toBeGreaterThan(30_000);
		expect(retryAfterMs).toBeLessThanOrEqual(65_000);

		await expect(provider.listPrinceListsCalendars()).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: undefined,
		});
	});

	it('throws transient on malformed 200 JSON, ignores blank Retry-After, and skips redundant setTimeZone', async () => {
		const badJsonFetch = vi.fn(async () => new Response('not-json', { status: 200 })) as unknown as typeof fetch;
		const badJsonProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: badJsonFetch,
			getTimeZone: () => 'Europe/Stockholm',
		});
		await expect(badJsonProvider.listEvents(CALENDAR_URL)).rejects.toMatchObject({ kind: 'transient' });

		const blankRetryFetch = vi.fn(async () =>
			new Response('{}', { status: 429, headers: { 'Retry-After': '   ' } }),
		) as unknown as typeof fetch;
		const blankRetryProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: blankRetryFetch,
		});
		await expect(blankRetryProvider.listPrinceListsCalendars()).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: undefined,
		});

		const setTimeZone = vi.fn();
		const existsFetch = vi.fn(async () => jsonResponse({ id: 'abc', timeZone: 'Europe/Stockholm' })) as unknown as typeof fetch;
		const existsProvider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn: existsFetch,
			setTimeZone,
		});
		expect(await existsProvider.calendarExists(CALENDAR_URL)).toBe(true);
		expect(await existsProvider.calendarExists(CALENDAR_URL)).toBe(true);
		expect(setTimeZone).toHaveBeenCalledTimes(1);
	});

	it('caps huge numeric and far-future HTTP-date Retry-After headers and ignores signed numbers', async () => {
		const responses = [
			jsonResponse({}, 503, { 'Retry-After': '3000000' }),
			jsonResponse({}, 429, { 'Retry-After': 'Wed, 01 Jan 3000 00:00:00 GMT' }),
			jsonResponse({}, 429, { 'Retry-After': '-2050' }),
		];
		const fetchFn = vi.fn(async () => responses.shift()!) as unknown as typeof fetch;
		const provider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn,
		});

		await expect(provider.listPrinceListsCalendars()).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 3_600_000,
		});
		await expect(provider.listPrinceListsCalendars()).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 3_600_000,
		});
		await expect(provider.listPrinceListsCalendars()).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: undefined,
		});
	});

	it('preserves HTTP status on refused listEvents responses (400, 403) and treats 408 as transient', async () => {
		const responses = [
			jsonResponse({ error: { code: 400, errors: [{ reason: 'badRequest' }] } }, 400),
			jsonResponse({ error: { code: 403, errors: [{ reason: 'forbidden' }] } }, 403),
			jsonResponse({ error: { code: 408, errors: [{ reason: 'requestTimeout' }] } }, 408),
		];
		const fetchFn = vi.fn(async () => responses.shift()!) as unknown as typeof fetch;
		const provider = new GoogleCalendarProvider({
			tokenManager: mockTokenManager().tokenManager,
			fetchFn,
			getTimeZone: () => 'Europe/Stockholm',
		});

		await expect(provider.listEvents(CALENDAR_URL)).rejects.toMatchObject({
			kind: 'event-refused',
			status: 400,
			message: 'Google Calendar refused request (400).',
		});
		await expect(provider.listEvents(CALENDAR_URL)).rejects.toMatchObject({
			kind: 'event-refused',
			status: 403,
			message: 'Google Calendar refused request (403).',
		});
		await expect(provider.listEvents(CALENDAR_URL)).rejects.toMatchObject({
			kind: 'transient',
			status: 408,
			message: 'Google Calendar server error (408).',
		});
	});
});

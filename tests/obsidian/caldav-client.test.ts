// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { DesiredEvent } from '../../src/core/calendar-items';
import { buildEventIcs } from '../../src/core/calendar-ics';
import { CalDavProvider } from '../../src/obsidian/caldav-client';
import { CalendarRequestError, extractCalendarId } from '../../src/obsidian/calendar-provider';

interface MockRequest {
	url: string;
	method?: string;
	headers?: Record<string, string>;
	body?: string | ArrayBuffer;
	throw?: boolean;
}

interface MockResponse {
	status: number;
	headers: Record<string, string>;
	text: string;
}

type Handler = (req: MockRequest) => Promise<MockResponse> | MockResponse;

const mockRequestUrl = vi.fn<Handler>();

vi.mock('obsidian', () => ({
	requestUrl: (req: MockRequest) => mockRequestUrl(req),
}));

const VALID_EVENT_ID = `pl1-${'a'.repeat(64)}`;

const sampleEvent = (overrides: Partial<DesiredEvent> = {}): DesiredEvent => ({
	id: VALID_EVENT_ID,
	summary: 'Call dentist',
	day: '2026-12-05',
	time: '14:30',
	atDefaultHour: false,
	description: 'obsidian://open?vault=V&file=List.md',
	pastDays: -1,
	...overrides,
});

const PRINCIPAL_XML = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:href>/</d:href>
    <d:propstat>
      <d:prop>
        <d:current-user-principal><d:href>/123/principal/</d:href></d:current-user-principal>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`;

const HOME_XML = (homeHost: string) => `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:response>
    <d:href>/123/principal/</d:href>
    <d:propstat>
      <d:prop>
        <c:calendar-home-set><d:href>https://${homeHost}/123/calendars/</d:href></c:calendar-home-set>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`;

const CALENDARS_XML = (calUrl: string, displayName: string) => `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:response>
    <d:href>${calUrl}</d:href>
    <d:propstat>
      <d:prop>
        <d:resourcetype><d:collection/><c:calendar/></d:resourcetype>
        <d:displayname>${displayName}</d:displayname>
        <c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`;

const XML_HEADERS = { 'content-type': 'application/xml; charset=utf-8' };

beforeEach(() => {
	mockRequestUrl.mockReset();
});

describe('CalDavProvider', () => {
	test('discovers calendar home on another https host and lists PrinceLists calendars', async () => {
		mockRequestUrl.mockImplementation((req) => {
			const url = new URL(req.url);
			if (url.pathname === '/' || url.pathname === '/.well-known/caldav') return { status: 207, headers: XML_HEADERS, text: PRINCIPAL_XML };
			if (url.pathname === '/123/principal/') return { status: 207, headers: XML_HEADERS, text: HOME_XML('p42-caldav.icloud.com') };
			return { status: 207, headers: XML_HEADERS, text: CALENDARS_XML('/123/calendars/princelists-abc123/', 'PrinceLists – V') };
		});

		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.icloud.com/',
			username: 'user@example.com',
			password: 'app-password',
		});

		const calendars = await provider.listPrinceListsCalendars();
		expect(calendars).toEqual([
			{
				url: 'https://p42-caldav.icloud.com/123/calendars/princelists-abc123/',
				id: 'princelists-abc123',
				displayName: 'PrinceLists – V',
			},
		]);
	});

	test('rejects non-https URLs before calling requestUrl', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'http://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		await expect(provider.discover()).rejects.toBeInstanceOf(CalendarRequestError);
		expect(mockRequestUrl).not.toHaveBeenCalled();
	});

	test.each([401, 403])('discover reports a sign-in the server answers with %i as rejected (#778)', async (status) => {
		mockRequestUrl.mockResolvedValue({ status, headers: {}, text: '' });
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.icloud.com/',
			username: 'user@example.com',
			password: 'wrong-password',
		});
		await expect(provider.discover()).rejects.toMatchObject({
			kind: 'unauthorized',
			message: 'Calendar sign-in was rejected. Check your user name and app password.',
		});
	});

	test.each<{ name: string; reply: MockResponse }>([
		{ name: 'a missing page', reply: { status: 404, headers: {}, text: '' } },
		{ name: 'a server error', reply: { status: 500, headers: {}, text: '' } },
		{ name: 'a web page', reply: { status: 200, headers: { 'content-type': 'text/html' }, text: '<html></html>' } },
	])('discover says what to check when the server answers with $name (#778)', async ({ reply }) => {
		mockRequestUrl.mockResolvedValue(reply);
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		await expect(provider.discover()).rejects.toMatchObject({
			kind: 'transient',
			message: `Couldn't find your calendars on this server (${reply.status}). Check your sign-in details, or try again later.`,
		});
	});

	test('discover reports an unreachable server as that, not as a rejected sign-in (#778)', async () => {
		mockRequestUrl.mockRejectedValue(new Error('net::ERR_INTERNET_DISCONNECTED'));
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		await expect(provider.discover()).rejects.toMatchObject({
			kind: 'transient',
			message: 'net::ERR_INTERNET_DISCONNECTED',
		});
	});

	test('discover reports a connection lost after a 403 as that, not as a rejected sign-in (#778)', async () => {
		mockRequestUrl.mockResolvedValueOnce({ status: 403, headers: {}, text: '' });
		mockRequestUrl.mockRejectedValue(new Error('net::ERR_INTERNET_DISCONNECTED'));
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		await expect(provider.discover()).rejects.toMatchObject({
			kind: 'transient',
			message: 'net::ERR_INTERNET_DISCONNECTED',
		});
	});

	test.each([
		{ status: 401, kind: 'unauthorized', message: 'Calendar sign-in was rejected. Check your user name and app password.' },
		{ status: 403, kind: 'unauthorized', message: 'Calendar sign-in was rejected. Check your user name and app password.' },
		{ status: 404, kind: 'transient', message: "Couldn't find your calendars on this server (404). Check your sign-in details, or try again later." },
	])('discover explains a $status from the account page it was sent to (#778)', async ({ status, kind, message }) => {
		mockRequestUrl.mockImplementation((req) => {
			if (new URL(req.url).pathname === '/123/principal/') return { status, headers: {}, text: '' };
			return { status: 207, headers: XML_HEADERS, text: PRINCIPAL_XML };
		});
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		await expect(provider.discover()).rejects.toMatchObject({ kind, message });
	});

	test('MKCALENDAR creates a VEVENT-only calendar whose id matches extractCalendarId', async () => {
		let mkBody = '';
		mockRequestUrl.mockImplementation((req) => {
			const url = new URL(req.url);
			if (req.method === 'MKCALENDAR') {
				mkBody = typeof req.body === 'string' ? req.body : '';
				return { status: 201, headers: {}, text: '' };
			}
			if (url.pathname === '/' || url.pathname === '/.well-known/caldav') return { status: 207, headers: XML_HEADERS, text: PRINCIPAL_XML };
			return { status: 207, headers: XML_HEADERS, text: HOME_XML('caldav.example.com') };
		});

		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});

		const created = await provider.createCalendar('PrinceLists – Demo');
		expect(created.id.startsWith('princelists-')).toBe(true);
		expect(extractCalendarId(created.url)).toBe(created.id);
		expect(mkBody).toContain('VEVENT');
		expect(mkBody).toContain('PrinceLists – Demo');
	});

	test('createEvent uses If-None-Match: * and falls through to updateEvent on 412, skipping PUT when unchanged (edge 1)', async () => {
		const ev = sampleEvent();
		const ics = buildEventIcs(ev);
		const methods: string[] = [];

		mockRequestUrl.mockImplementation((req): MockResponse => {
			methods.push(`${req.method}:${req.headers?.['If-None-Match'] ?? ''}`);
			if (req.method === 'PUT') return { status: 412, headers: {}, text: '' };
			if (req.method === 'GET') return { status: 200, headers: { etag: '"e1"' }, text: ics };
			return { status: 200, headers: {}, text: '' };
		});

		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});

		await provider.createEvent('https://caldav.example.com/cal/princelists-1/', ev);
		expect(methods).toEqual(['PUT:*', 'GET:']);
	});

	const mockUpdateRetries = (putStatus: (attempt: number) => number): string[] => {
		const oldIcs = buildEventIcs(sampleEvent({ summary: 'Old' }));
		let getAttempts = 0;
		let putAttempts = 0;
		const requests: string[] = [];

		mockRequestUrl.mockImplementation((req): MockResponse => {
			if (req.method === 'GET') {
				getAttempts++;
				requests.push('GET');
				return { status: 200, headers: { etag: `"e${getAttempts}"` }, text: oldIcs };
			}
			if (req.method === 'PUT') {
				putAttempts++;
				requests.push(`PUT:${req.headers?.['If-Match'] ?? ''}`);
				return { status: putStatus(putAttempts), headers: {}, text: '' };
			}
			requests.push(req.method ?? 'UNKNOWN');
			return { status: 400, headers: {}, text: '' };
		});

		return requests;
	};

	test('updateEvent retries If-Match up to 3 times on 412 before throwing transient CalendarRequestError', async () => {
		const ev = sampleEvent({ summary: 'Updated' });
		const requests = mockUpdateRetries(() => 412);

		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});

		const error = await provider
			.updateEvent('https://caldav.example.com/cal/princelists-1/', ev)
			.catch((err: unknown) => err);
		expect(error).toBeInstanceOf(CalendarRequestError);
		expect(error).toMatchObject({ kind: 'transient' });
		expect(requests).toEqual([
			'GET',
			'PUT:"e1"',
			'GET',
			'PUT:"e2"',
			'GET',
			'PUT:"e3"',
		]);
	});

	test('updateEvent succeeds when the third If-Match PUT returns 204 after two 412 responses', async () => {
		const ev = sampleEvent({ summary: 'Updated' });
		const requests = mockUpdateRetries((attempt) => (attempt < 3 ? 412 : 204));

		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});

		await expect(provider.updateEvent('https://caldav.example.com/cal/princelists-1/', ev)).resolves.toBeUndefined();
		expect(requests).toEqual([
			'GET',
			'PUT:"e1"',
			'GET',
			'PUT:"e2"',
			'GET',
			'PUT:"e3"',
		]);
	});

	test('updateEvent handles iCloud Check 11 (412 then 404 -> create)', async () => {
		const ev = sampleEvent({ summary: 'Updated' });
		const oldIcs = buildEventIcs(sampleEvent({ summary: 'Old' }));
		let phase = 0;

		mockRequestUrl.mockImplementation((req): MockResponse => {
			if (req.method === 'GET') {
				phase++;
				if (phase === 1) return { status: 200, headers: { etag: '"e1"' }, text: oldIcs };
				// Second GET finds event deleted (iCloud Check 11).
				return { status: 404, headers: {}, text: '' };
			}
			if (req.method === 'PUT' && req.headers?.['If-Match']) {
				return { status: 412, headers: {}, text: '' };
			}
			if (req.method === 'PROPFIND') return { status: 207, headers: {}, text: '' };
			if (req.method === 'PUT' && req.headers?.['If-None-Match'] === '*') {
				return { status: 201, headers: {}, text: '' };
			}
			return { status: 500, headers: {}, text: '' };
		});

		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});

		await provider.updateEvent('https://caldav.example.com/cal/princelists-1/', ev);
		expect(mockRequestUrl.mock.calls.some(([r]) => r.method === 'PUT' && r.headers?.['If-None-Match'] === '*')).toBe(true);
	});

	test('deleteEvent succeeds on 204 (iCloud Check 12) and checks calendarExists on 404/409', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});

		mockRequestUrl.mockResolvedValueOnce({ status: 204, headers: {}, text: '' });
		await expect(provider.deleteEvent('https://caldav.example.com/cal/princelists-1/', VALID_EVENT_ID)).resolves.toBeUndefined();

		mockRequestUrl
			.mockResolvedValueOnce({ status: 409, headers: {}, text: '' })
			.mockResolvedValueOnce({ status: 404, headers: {}, text: '' });
		await expect(provider.deleteEvent('https://caldav.example.com/cal/princelists-1/', VALID_EVENT_ID))
			.rejects.toMatchObject({ kind: 'calendar-missing' });
	});

	test('maps 401, 429 with Retry-After, 4xx refusal, 5xx, and timeout to CalendarRequestError kinds', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
			timeoutMs: 25,
		});
		const calUrl = 'https://caldav.example.com/cal/princelists-1/';

		mockRequestUrl.mockResolvedValueOnce({ status: 401, headers: {}, text: '' });
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({ kind: 'unauthorized' });

		mockRequestUrl.mockResolvedValueOnce({ status: 429, headers: { 'retry-after': '120' }, text: '' });
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 120_000,
		});

		mockRequestUrl.mockResolvedValueOnce({ status: 400, headers: {}, text: '' });
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({ kind: 'event-refused' });

		mockRequestUrl.mockResolvedValueOnce({ status: 502, headers: {}, text: '' });
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({ kind: 'transient' });

		mockRequestUrl.mockImplementationOnce(() => new Promise(() => {}));
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({ kind: 'transient' });
	});

	test('bounds createEvent <-> updateEvent fallback when PUT returns 412 and GET returns 404', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		const calUrl = 'https://caldav.example.com/cal/princelists-1/';

		mockRequestUrl.mockImplementation((req): MockResponse => {
			if (req.method === 'PUT') return { status: 412, headers: {}, text: '' };
			if (req.method === 'GET') return { status: 404, headers: {}, text: '' };
			if (req.method === 'PROPFIND') return { status: 207, headers: XML_HEADERS, text: '' };
			return { status: 500, headers: {}, text: '' };
		});

		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({ kind: 'transient' });
		expect(mockRequestUrl).toHaveBeenCalledTimes(3);
	});

	test('deleteCalendar refuses non-princelists calendars and calendarExists checks depth-0 PROPFIND', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});

		await expect(provider.deleteCalendar('https://caldav.example.com/cal/personal/')).rejects.toMatchObject({
			kind: 'event-refused',
		});
		expect(mockRequestUrl).not.toHaveBeenCalled();

		mockRequestUrl.mockResolvedValueOnce({ status: 204, headers: {}, text: '' });
		await expect(provider.deleteCalendar('https://caldav.example.com/cal/princelists-1/')).resolves.toBeUndefined();

		mockRequestUrl.mockResolvedValueOnce({ status: 207, headers: XML_HEADERS, text: '' });
		expect(await provider.calendarExists('https://caldav.example.com/cal/princelists-1/')).toBe(true);

		mockRequestUrl.mockResolvedValueOnce({ status: 404, headers: {}, text: '' });
		expect(await provider.calendarExists('https://caldav.example.com/cal/princelists-1/')).toBe(false);
	});

	test('listEvents throws CalendarRequestError on HTTP 401, 403/400/existing-404 refusal, 404 (calendar missing), and 500 instead of returning []', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		const calUrl = 'https://caldav.example.com/cal/princelists-1/';

		mockRequestUrl.mockResolvedValueOnce({ status: 401, headers: {}, text: '' });
		await expect(provider.listEvents(calUrl)).rejects.toMatchObject({ kind: 'unauthorized', status: 401 });

		mockRequestUrl.mockResolvedValueOnce({ status: 403, headers: {}, text: '' });
		await expect(provider.listEvents(calUrl)).rejects.toMatchObject({
			kind: 'event-refused',
			status: 403,
			message: 'Calendar server refused request (403).',
		});

		mockRequestUrl.mockResolvedValueOnce({ status: 400, headers: {}, text: '' });
		await expect(provider.listEvents(calUrl)).rejects.toMatchObject({
			kind: 'event-refused',
			status: 400,
			message: 'Calendar server refused request (400).',
		});

		mockRequestUrl
			.mockResolvedValueOnce({ status: 404, headers: {}, text: '' })
			.mockResolvedValueOnce({ status: 207, headers: XML_HEADERS, text: '' });
		await expect(provider.listEvents(calUrl)).rejects.toMatchObject({
			kind: 'event-refused',
			status: 404,
		});

		mockRequestUrl
			.mockResolvedValueOnce({ status: 404, headers: {}, text: '' })
			.mockResolvedValueOnce({ status: 404, headers: {}, text: '' });
		await expect(provider.listEvents(calUrl)).rejects.toMatchObject({ kind: 'calendar-missing' });

		mockRequestUrl.mockResolvedValueOnce({ status: 408, headers: {}, text: '' });
		await expect(provider.listEvents(calUrl)).rejects.toMatchObject({ kind: 'transient', status: 408 });

		mockRequestUrl.mockResolvedValueOnce({ status: 500, headers: {}, text: '' });
		await expect(provider.listEvents(calUrl)).rejects.toMatchObject({ kind: 'transient', status: 500 });

		const forbiddenMultiStatus = '<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/cal/princelists-1/</d:href><d:status>HTTP/1.1 403 Forbidden</d:status></d:response></d:multistatus>';
		mockRequestUrl.mockClear();
		mockRequestUrl.mockResolvedValueOnce({ status: 207, headers: XML_HEADERS, text: forbiddenMultiStatus });
		await expect(provider.listEvents(calUrl)).rejects.toMatchObject({ kind: 'event-refused', status: 403 });
		expect(mockRequestUrl).toHaveBeenCalledTimes(1);

		const goneMultiStatus = '<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/cal/princelists-1/</d:href><d:status>HTTP/1.1 410 Gone</d:status></d:response></d:multistatus>';
		mockRequestUrl.mockClear();
		mockRequestUrl
			.mockResolvedValueOnce({ status: 207, headers: XML_HEADERS, text: goneMultiStatus })
			.mockResolvedValueOnce({ status: 404, headers: {}, text: '' });
		await expect(provider.listEvents(calUrl)).rejects.toMatchObject({ kind: 'calendar-missing' });
		expect(mockRequestUrl).toHaveBeenCalledTimes(2);
	});

	test('preserves HTTP status on createEvent and updateEvent 409 refusals when the calendar exists', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		const calUrl = 'https://caldav.example.com/cal/princelists-1/';

		mockRequestUrl
			.mockResolvedValueOnce({ status: 409, headers: {}, text: '' })
			.mockResolvedValueOnce({ status: 207, headers: XML_HEADERS, text: '' });
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({
			kind: 'event-refused',
			status: 409,
		});

		const existingIcs = buildEventIcs(sampleEvent({ summary: 'Old title' }));
		mockRequestUrl
			.mockResolvedValueOnce({ status: 200, headers: { etag: '"e1"' }, text: existingIcs })
			.mockResolvedValueOnce({ status: 409, headers: {}, text: '' })
			.mockResolvedValueOnce({ status: 207, headers: XML_HEADERS, text: '' });
		await expect(provider.updateEvent(calUrl, sampleEvent({ summary: 'New title' }))).rejects.toMatchObject({
			kind: 'event-refused',
			status: 409,
		});
	});

	test('rejects invalid event IDs before making network requests', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		const calUrl = 'https://caldav.example.com/cal/princelists-1/';

		await expect(provider.createEvent(calUrl, sampleEvent({ id: '../escape' }))).rejects.toMatchObject({
			kind: 'event-refused',
		});
		await expect(provider.updateEvent(calUrl, sampleEvent({ id: 'pl1-short' }))).rejects.toMatchObject({
			kind: 'event-refused',
		});
		await expect(provider.deleteEvent(calUrl, 'not-a-valid-id')).rejects.toMatchObject({
			kind: 'event-refused',
		});
		expect(mockRequestUrl).not.toHaveBeenCalled();
	});

	test('handles HTTP 410 Gone in deleteCalendar, createEvent, updateEvent, and deleteEvent', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		const calUrl = 'https://caldav.example.com/cal/princelists-1/';

		// deleteCalendar treats 410 as already deleted.
		mockRequestUrl.mockResolvedValueOnce({ status: 410, headers: {}, text: '' });
		await expect(provider.deleteCalendar(calUrl)).resolves.toBeUndefined();

		// createEvent on 410 checks calendarExists and throws calendar-missing when calendar is gone.
		mockRequestUrl
			.mockResolvedValueOnce({ status: 410, headers: {}, text: '' })
			.mockResolvedValueOnce({ status: 410, headers: {}, text: '' });
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({ kind: 'calendar-missing' });

		// updateEvent on GET 410 checks calendarExists and falls back to createEvent when calendar still exists.
		mockRequestUrl
			.mockResolvedValueOnce({ status: 410, headers: {}, text: '' })
			.mockResolvedValueOnce({ status: 207, headers: XML_HEADERS, text: '' })
			.mockResolvedValueOnce({ status: 201, headers: {}, text: '' });
		await expect(provider.updateEvent(calUrl, sampleEvent())).resolves.toBeUndefined();

		// deleteEvent on 410 checks calendarExists and succeeds when calendar still exists.
		mockRequestUrl
			.mockResolvedValueOnce({ status: 410, headers: {}, text: '' })
			.mockResolvedValueOnce({ status: 207, headers: XML_HEADERS, text: '' });
		await expect(provider.deleteEvent(calUrl, VALID_EVENT_ID)).resolves.toBeUndefined();
	});

	test('maps out-of-range HTTP status (e.g. 0) from requestUrl to transient CalendarRequestError', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		mockRequestUrl.mockResolvedValueOnce({ status: 0, headers: {}, text: '' });
		await expect(provider.createEvent('https://caldav.example.com/cal/princelists-1/', sampleEvent()))
			.rejects.toMatchObject({ kind: 'transient' });
	});

	test('caps huge numeric and far-future HTTP-date Retry-After headers and ignores invalid values', async () => {
		const provider = new CalDavProvider({
			serverUrl: 'https://caldav.example.com/',
			username: 'u',
			password: 'p',
		});
		const calUrl = 'https://caldav.example.com/cal/princelists-1/';

		mockRequestUrl.mockResolvedValueOnce({ status: 503, headers: { 'retry-after': '3000000' }, text: '' });
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 3_600_000,
		});

		mockRequestUrl.mockResolvedValueOnce({
			status: 429,
			headers: { 'retry-after': 'Wed, 01 Jan 3000 00:00:00 GMT' },
			text: '',
		});
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 3_600_000,
		});

		mockRequestUrl.mockResolvedValueOnce({ status: 429, headers: { 'retry-after': '-2050' }, text: '' });
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: undefined,
		});

		mockRequestUrl.mockResolvedValueOnce({ status: 429, headers: { 'retry-after': '   ' }, text: '' });
		await expect(provider.createEvent(calUrl, sampleEvent())).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: undefined,
		});
	});
});

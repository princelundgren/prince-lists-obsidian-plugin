import { CalendarRequestError, parseRetryAfter } from './calendar-provider';

export const GOOGLE_CALENDAR_API_ORIGIN = 'https://www.googleapis.com';
export const GOOGLE_CALENDAR_API_BASE = `${GOOGLE_CALENDAR_API_ORIGIN}/calendar/v3`;

const GOOGLE_CALENDAR_PATH_PATTERN = /^\/calendar\/v3\/calendars\/([A-Za-z0-9._~%-]+)$/;
const FORBIDDEN_CALENDAR_ID_CHARS = /[/\\?#]/;

export interface ParsedGoogleCalendarUrl {
	encodedId: string;
	calendarId: string;
	normalizedUrl: string;
}

/**
 * Validates that `calendarUrl` points strictly to a single Google Calendar v3 calendar resource
 * without query strings, fragments, or path-traversal segments before attaching a Bearer token.
 */
export function parseGoogleCalendarUrl(calendarUrl: string): ParsedGoogleCalendarUrl {
	let parsed: URL;
	try {
		parsed = new URL(calendarUrl);
	} catch {
		throw new CalendarRequestError('event-refused', 'Invalid Google Calendar URL.');
	}
	if (
		parsed.origin !== GOOGLE_CALENDAR_API_ORIGIN
		|| parsed.search !== ''
		|| parsed.hash !== ''
		|| parsed.username !== ''
		|| parsed.password !== ''
	) {
		throw new CalendarRequestError('event-refused', 'Invalid Google Calendar URL.');
	}
	const match = GOOGLE_CALENDAR_PATH_PATTERN.exec(parsed.pathname);
	if (!match?.[1]) {
		throw new CalendarRequestError('event-refused', 'Invalid Google Calendar URL.');
	}
	let calendarId: string;
	try {
		calendarId = decodeURIComponent(match[1]);
	} catch {
		throw new CalendarRequestError('event-refused', 'Invalid Google Calendar URL.');
	}
	if (!calendarId || calendarId === '.' || calendarId === '..' || FORBIDDEN_CALENDAR_ID_CHARS.test(calendarId)) {
		throw new CalendarRequestError('event-refused', 'Invalid Google Calendar ID.');
	}
	const encodedId = encodeURIComponent(calendarId);
	return {
		encodedId,
		calendarId,
		normalizedUrl: `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodedId}`,
	};
}

export function buildGoogleCalendarUrl(calendarId: string): string {
	return parseGoogleCalendarUrl(`${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}`).normalizedUrl;
}

export async function mapGoogleError(res: Response): Promise<CalendarRequestError> {
	const data = await readJsonObject(res);
	const reasons = extractGoogleErrorReasons(data);

	if (res.status === 401) {
		return new CalendarRequestError('unauthorized', 'Google Calendar sign-in expired. Please sign in again.', undefined, res.status);
	}
	if (res.status === 403) {
		if (reasons.includes('insufficientPermissions')) {
			return new CalendarRequestError('unauthorized', 'Google Calendar permissions are missing. Please sign in again.', undefined, res.status);
		}
		if (reasons.includes('rateLimitExceeded') || reasons.includes('userRateLimitExceeded')) {
			return new CalendarRequestError(
				'rate-limited',
				'Google Calendar rate limit reached.',
				parseRetryAfter(res.headers.get('retry-after')),
				res.status,
			);
		}
	}
	if (res.status === 429 || res.status === 503) {
		return new CalendarRequestError(
			'rate-limited',
			`Google Calendar asked to retry later (${res.status}).`,
			parseRetryAfter(res.headers.get('retry-after')),
			res.status,
		);
	}
	if (res.status >= 400 && res.status < 500 && res.status !== 408) {
		return new CalendarRequestError('event-refused', `Google Calendar refused request (${res.status}).`, undefined, res.status);
	}
	return new CalendarRequestError('transient', `Google Calendar server error (${res.status}).`, undefined, res.status);
}

export async function readJsonObject(res: Response): Promise<Record<string, unknown> | null> {
	try {
		const parsed: unknown = await res.json();
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
		return null;
	} catch {
		return null;
	}
}

export async function requireJsonObject(res: Response, message: string): Promise<Record<string, unknown>> {
	const data = await readJsonObject(res);
	if (!data) {
		throw new CalendarRequestError('transient', message);
	}
	return data;
}

export function defaultRandomBytes(length: number): Uint8Array {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	return bytes;
}

export function randomHex(byteCount: number, randomBytes: (length: number) => Uint8Array): string {
	return Array.from(randomBytes(byteCount), (b) => b.toString(16).padStart(2, '0')).join('');
}

function extractGoogleErrorReasons(data: Record<string, unknown> | null): string[] {
	const errObj = data?.error;
	if (!errObj || typeof errObj !== 'object') return [];
	const errors = (errObj as { errors?: unknown }).errors;
	if (!Array.isArray(errors)) return [];
	const reasons: string[] = [];
	for (const entry of errors) {
		if (entry && typeof entry === 'object' && typeof (entry as { reason?: unknown }).reason === 'string') {
			reasons.push((entry as { reason: string }).reason);
		}
	}
	return reasons;
}

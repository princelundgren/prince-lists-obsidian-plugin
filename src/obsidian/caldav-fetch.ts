import { requestUrl } from 'obsidian';
import { CalendarRequestError } from './calendar-provider';

export const DEFAULT_TIMEOUT_MS = 30_000;
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

export interface RequestUrlFetchOptions {
	timeoutMs?: number;
}

/**
 * Builds a `fetch`-compatible function backed by Obsidian's `requestUrl({ throw: false })`.
 * Enforces `https://` and races a 30-second timeout.
 */
export function createRequestUrlFetch(options: RequestUrlFetchOptions = {}): typeof fetch {
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const urlString = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
		parseHttpsUrl(urlString);

		const headers = normalizeHeaders(init?.headers);
		const body = normalizeBody(init?.body);
		const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();

		const res = await withTimeout(
			requestUrl({
				url: urlString,
				method,
				headers,
				body,
				throw: false,
			}),
			timeoutMs,
		);

		if (!Number.isInteger(res.status) || res.status < 200 || res.status > 599) {
			throw new CalendarRequestError('transient', `Calendar request failed with status ${res.status}.`);
		}

		const responseBody = NULL_BODY_STATUSES.has(res.status) ? null : res.text;
		return new Response(responseBody, {
			status: res.status,
			headers: res.headers,
		});
	};
}

function parseHttpsUrl(urlString: string): URL {
	let parsed: URL;
	try {
		parsed = new URL(urlString);
	} catch {
		throw new CalendarRequestError('transient', 'Invalid calendar server URL.');
	}
	if (parsed.protocol !== 'https:') {
		throw new CalendarRequestError('transient', 'Calendar server URL must use https://.');
	}
	return parsed;
}

function normalizeHeaders(headersInit?: HeadersInit): Record<string, string> {
	const result: Record<string, string> = {};
	if (!headersInit) return result;
	if (headersInit instanceof Headers) {
		headersInit.forEach((value, key) => {
			result[key] = value;
		});
		return result;
	}
	if (Array.isArray(headersInit)) {
		for (const [key, value] of headersInit) {
			result[key] = value;
		}
		return result;
	}
	for (const [key, value] of Object.entries(headersInit)) {
		if (value !== undefined) result[key] = value;
	}
	return result;
}

function normalizeBody(body?: BodyInit | null): string | ArrayBuffer | undefined {
	if (body === undefined || body === null) return undefined;
	if (typeof body === 'string') return body;
	if (body instanceof ArrayBuffer) return body;
	if (ArrayBuffer.isView(body)) {
		const copy = new Uint8Array(body.byteLength);
		copy.set(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
		return copy.buffer;
	}
	if (body instanceof URLSearchParams) return body.toString();
	return undefined;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
	let timer: number | undefined;
	const pending = Promise.resolve(promise);
	const settled = pending.then(() => undefined, () => undefined);
	const timeout = new Promise<never>((_, reject) => {
		timer = window.setTimeout(() => {
			reject(new CalendarRequestError('transient', 'Calendar request timed out.', undefined, undefined, settled));
		}, timeoutMs);
	});
	try {
		return await Promise.race([pending, timeout]);
	} catch (err) {
		if (err instanceof CalendarRequestError) throw err;
		const message = err instanceof Error ? err.message : 'Calendar request failed.';
		throw new CalendarRequestError('transient', message);
	} finally {
		if (timer !== undefined) window.clearTimeout(timer);
	}
}

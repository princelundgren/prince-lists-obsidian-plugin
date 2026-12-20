import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { CalendarRequestError } from '../../src/obsidian/calendar-provider';
import {
	GOOGLE_OAUTH_CALLBACK_URL,
	GOOGLE_OAUTH_REVOKE_URL,
	GOOGLE_OAUTH_TOKEN_URL,
	GOOGLE_REFRESH_TOKEN_SECRET_ID,
	GOOGLE_REQUIRED_SCOPES,
	GoogleAuthFlow,
	GoogleTokenManager,
	deriveCodeChallenge,
	revokeGoogleToken,
	type GoogleSecretStore,
} from '../../src/obsidian/google-auth';

function memorySecrets(initial: Record<string, string> = {}): GoogleSecretStore & { data: Record<string, string> } {
	const data: Record<string, string> = { ...initial };
	return {
		data,
		getSecret: (id) => (id in data && data[id] !== '' ? data[id]! : null),
		setSecret: (id, value) => {
			data[id] = value;
		},
	};
}

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
}

describe('deriveCodeChallenge', () => {
	it('matches RFC 7636 Appendix B S256 test vector', async () => {
		const challenge = await deriveCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
		expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
	});
});

describe('GoogleTokenManager', () => {
	it('caches access tokens, deduplicates concurrent refreshes, and refreshes within 60s of expiry', async () => {
		let nowMs = 1_000_000;
		const secrets = memorySecrets({ [GOOGLE_REFRESH_TOKEN_SECRET_ID]: 'rt-1' });
		let callCount = 0;
		const fetchFn = vi.fn(async () => {
			callCount += 1;
			return jsonResponse({ access_token: `at-${callCount}`, expires_in: 3600 });
		}) as unknown as typeof fetch;

		const manager = new GoogleTokenManager({ secrets, fetchFn, now: () => nowMs });

		// Concurrent callers share one in-flight refresh.
		const [t1, t2] = await Promise.all([manager.getAccessToken(), manager.getAccessToken()]);
		expect(t1).toBe('at-1');
		expect(t2).toBe('at-1');
		expect(fetchFn).toHaveBeenCalledTimes(1);

		// Still valid (>60s left): uses cache.
		nowMs += 3_500_000;
		expect(await manager.getAccessToken()).toBe('at-1');
		expect(fetchFn).toHaveBeenCalledTimes(1);

		// Within 60s buffer: triggers refresh.
		nowMs += 50_000;
		expect(await manager.getAccessToken()).toBe('at-2');
		expect(fetchFn).toHaveBeenCalledTimes(2);
	});

	it('persists rotated refresh tokens returned by the token endpoint', async () => {
		const secrets = memorySecrets({ [GOOGLE_REFRESH_TOKEN_SECRET_ID]: 'rt-old' });
		const fetchFn = vi.fn(async () =>
			jsonResponse({ access_token: 'at-new', refresh_token: 'rt-rotated', expires_in: 3600 }),
		) as unknown as typeof fetch;

		const manager = new GoogleTokenManager({ secrets, fetchFn });
		expect(await manager.getAccessToken()).toBe('at-new');
		expect(secrets.data[GOOGLE_REFRESH_TOKEN_SECRET_ID]).toBe('rt-rotated');
	});

	it.each([
		[401, { error: 'unauthorized' }],
		[400, { error: 'invalid_grant' }],
		[400, { error: 'invalid_client' }],
		[400, { error: 'unauthorized_client' }],
	])('throws unauthorized CalendarRequestError on HTTP %i (%j) and clears cache', async (status, body) => {
		const secrets = memorySecrets({ [GOOGLE_REFRESH_TOKEN_SECRET_ID]: 'rt-revoked' });
		const fetchFn = vi.fn(async () => jsonResponse(body, status)) as unknown as typeof fetch;
		const manager = new GoogleTokenManager({ secrets, fetchFn });
		manager.primeAccessToken('stale-at', 3600);

		await expect(manager.getAccessToken({ forceRefresh: true })).rejects.toMatchObject({
			name: 'CalendarRequestError',
			kind: 'unauthorized',
		});

		// Cache was cleared, so next call tries to refresh again instead of returning stale-at.
		await expect(manager.getAccessToken()).rejects.toBeInstanceOf(CalendarRequestError);
		expect(fetchFn).toHaveBeenCalledTimes(2);
	});

	it('throws unauthorized when no refresh token is stored and clears cache on clear()', async () => {
		const secrets = memorySecrets();
		const manager = new GoogleTokenManager({ secrets, fetchFn: vi.fn<typeof fetch>() });
		manager.primeAccessToken('cached', 3600);
		manager.clear();
		await expect(manager.getAccessToken()).rejects.toMatchObject({ kind: 'unauthorized' });
	});

	it('prevents an in-flight refresh from re-caching or writing rotated tokens after clear()', async () => {
		const secrets = memorySecrets({ [GOOGLE_REFRESH_TOKEN_SECRET_ID]: 'rt-1' });
		let resolveFetch!: (res: Response) => void;
		const fetchFn = vi.fn(
			() => new Promise<Response>((resolve) => { resolveFetch = resolve; }),
		) as unknown as typeof fetch;

		const manager = new GoogleTokenManager({ secrets, fetchFn });
		const pending = manager.getAccessToken();
		manager.clear();
		secrets.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, '');
		resolveFetch(jsonResponse({ access_token: 'at-late', refresh_token: 'rt-late', expires_in: 3600 }));

		await expect(pending).rejects.toMatchObject({ kind: 'unauthorized' });
		expect(secrets.getSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID)).toBeNull();
	});

	it('maps 429/503 to rate-limited with Retry-After, 500 to transient, and honors forceRefresh over valid cache', async () => {
		const nowMs = Date.parse('2026-12-05T12:00:00Z');
		const secrets = memorySecrets({ [GOOGLE_REFRESH_TOKEN_SECRET_ID]: 'rt-1' });
		const responses = [
			new Response('{}', { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '45' } }),
			new Response('{}', {
				status: 503,
				headers: { 'Content-Type': 'application/json', 'Retry-After': 'Sat, 05 Dec 2026 12:02:00 GMT' },
			}),
			jsonResponse({}, 500),
			jsonResponse({ access_token: 'at-forced', expires_in: 3600 }),
		];
		const fetchFn = vi.fn(async () => responses.shift()!) as unknown as typeof fetch;
		const manager = new GoogleTokenManager({ secrets, fetchFn, now: () => nowMs });
		manager.primeAccessToken('at-valid', 3600);

		await expect(manager.getAccessToken({ forceRefresh: true })).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 45_000,
		});
		await expect(manager.getAccessToken({ forceRefresh: true })).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 120_000,
		});
		await expect(manager.getAccessToken({ forceRefresh: true })).rejects.toMatchObject({ kind: 'transient' });
		expect(await manager.getAccessToken({ forceRefresh: true })).toBe('at-forced');
	});

	it('maps network errors from fetchFn during refresh to transient CalendarRequestError', async () => {
		const secrets = memorySecrets({ [GOOGLE_REFRESH_TOKEN_SECRET_ID]: 'rt-1' });
		const fetchFn = vi.fn(async () => {
			throw new Error('ECONNRESET');
		}) as unknown as typeof fetch;
		const manager = new GoogleTokenManager({ secrets, fetchFn });

		await expect(manager.getAccessToken()).rejects.toMatchObject({
			name: 'CalendarRequestError',
			kind: 'transient',
			message: 'ECONNRESET',
		});
	});

	it('caps huge numeric and far-future HTTP-date Retry-After headers during token refresh', async () => {
		const nowMs = Date.parse('2026-12-05T12:00:00Z');
		const secrets = memorySecrets({ [GOOGLE_REFRESH_TOKEN_SECRET_ID]: 'rt-1' });
		const responses = [
			new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '3000000' } }),
			new Response('{}', {
				status: 429,
				headers: { 'Content-Type': 'application/json', 'Retry-After': 'Wed, 01 Jan 3000 00:00:00 GMT' },
			}),
		];
		const fetchFn = vi.fn(async () => responses.shift()!) as unknown as typeof fetch;
		const manager = new GoogleTokenManager({ secrets, fetchFn, now: () => nowMs });

		await expect(manager.getAccessToken()).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 3_600_000,
		});
		await expect(manager.getAccessToken()).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterMs: 3_600_000,
		});
	});
});

describe('GoogleAuthFlow', () => {
	it('builds a PKCE S256 auth URL, atomically consumes state, exchanges code, and stores refresh token', async () => {
		const secrets = memorySecrets();
		const manager = new GoogleTokenManager({ secrets, fetchFn: vi.fn<typeof fetch>() });
		const randomOutputs: string[] = [];
		const randomBytes = (len: number) => {
			const offset = 0xfa + randomOutputs.length;
			const bytes = Uint8Array.from({ length: len }, (_, i) => (offset + i) & 0xff);
			randomOutputs.push(Buffer.from(bytes).toString('base64url'));
			return bytes;
		};
		const fetchFn = vi.fn<typeof fetch>(async () =>
			jsonResponse({
				access_token: 'at-initial',
				refresh_token: 'rt-initial',
				expires_in: 3600,
				scope: GOOGLE_REQUIRED_SCOPES.join(' '),
			}),
		);

		const flow = new GoogleAuthFlow({ secrets, tokenManager: manager, fetchFn, randomBytes });
		const { authUrl, state } = await flow.startSignIn();

		expect(randomOutputs).toHaveLength(2);
		expect(randomOutputs).toContain(state);
		const expectedVerifier = randomOutputs.find((value) => value !== state) ?? '';
		expect(expectedVerifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
		const expectedChallenge = createHash('sha256').update(expectedVerifier).digest('base64url');

		const parsed = new URL(authUrl);
		expect(parsed.searchParams.get('response_type')).toBe('code');
		expect(parsed.searchParams.get('redirect_uri')).toBe(GOOGLE_OAUTH_CALLBACK_URL);
		expect(parsed.searchParams.get('access_type')).toBe('offline');
		expect(parsed.searchParams.get('prompt')).toBe('consent');
		expect(parsed.searchParams.get('code_challenge')).toBe(expectedChallenge);
		expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
		expect(parsed.searchParams.get('state')).toBe(state);

		const result = await flow.handleCallback({ state, code: 'auth-code-123' });
		expect(result).toEqual({ ok: true });
		expect(secrets.data[GOOGLE_REFRESH_TOKEN_SECRET_ID]).toBe('rt-initial');
		expect(await manager.getAccessToken()).toBe('at-initial');

		// Single-use: replaying the exact same state fails with unexpected.
		const replay = await flow.handleCallback({ state, code: 'auth-code-123' });
		expect(replay).toEqual({ ok: false, reason: 'unexpected' });
		expect(fetchFn).toHaveBeenCalledTimes(1);
		const [tokenUrl, tokenInit] = fetchFn.mock.calls[0] ?? [];
		expect(tokenUrl).toBe(GOOGLE_OAUTH_TOKEN_URL);
		expect(tokenInit).toMatchObject({
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
		});
		const rawBody = tokenInit?.body;
		expect(typeof rawBody).toBe('string');
		const tokenBody: unknown = typeof rawBody === 'string' ? JSON.parse(rawBody) : null;
		expect(tokenBody).toEqual({
			grant_type: 'authorization_code',
			code: 'auth-code-123',
			code_verifier: expectedVerifier,
			redirect_uri: GOOGLE_OAUTH_CALLBACK_URL,
		});
	});

	it.each([
		['calendarlist.readonly omitted', GOOGLE_REQUIRED_SCOPES[0]],
		['calendar.app.created omitted', GOOGLE_REQUIRED_SCOPES[1]],
		['scope missing', undefined],
	])('aborts, stores nothing, and does not revoke consent grant when %s', async (_label, scope) => {
		const secrets = memorySecrets();
		const fetchFn = vi.fn(async () =>
			jsonResponse({
				access_token: 'at-partial',
				refresh_token: 'rt-partial',
				expires_in: 3600,
				...(scope !== undefined ? { scope } : {}),
			}),
		) as unknown as typeof fetch;

		const flow = new GoogleAuthFlow({ secrets, fetchFn });
		const { state } = await flow.startSignIn();
		const result = await flow.handleCallback({ state, code: 'code-partial' });

		expect(result).toEqual({ ok: false, reason: 'missing-scopes' });
		expect(secrets.getSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID)).toBeNull();
		expect(fetchFn).toHaveBeenCalledTimes(1);
		expect(fetchFn).not.toHaveBeenCalledWith(GOOGLE_OAUTH_REVOKE_URL, expect.anything());
	});

	it('rejects an empty access_token from the token exchange response', async () => {
		const secrets = memorySecrets();
		const fetchFn = vi.fn(async () =>
			jsonResponse({
				access_token: '',
				refresh_token: 'rt-empty-at',
				expires_in: 3600,
				scope: GOOGLE_REQUIRED_SCOPES.join(' '),
			}),
		) as unknown as typeof fetch;

		const flow = new GoogleAuthFlow({ secrets, fetchFn });
		const { state } = await flow.startSignIn();
		const result = await flow.handleCallback({ state, code: 'code-empty-at' });

		expect(result).toEqual({ ok: false, reason: 'exchange-failed', error: 'http_200' });
		expect(secrets.getSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID)).toBeNull();
	});

	it('matchesPendingState reflects active, mismatched, expired, and cancelled sign-in attempts', async () => {
		let nowMs = 5_000;
		const flow = new GoogleAuthFlow({ secrets: memorySecrets(), fetchFn: vi.fn<typeof fetch>(), now: () => nowMs });

		expect(flow.matchesPendingState('anything')).toBe(false);

		const { state } = await flow.startSignIn();
		expect(flow.matchesPendingState(state)).toBe(true);
		expect(flow.matchesPendingState('other-state')).toBe(false);
		expect(flow.matchesPendingState(undefined)).toBe(false);

		nowMs += 11 * 60_000;
		expect(flow.matchesPendingState(state)).toBe(false);

		const { state: s2 } = await flow.startSignIn();
		expect(flow.matchesPendingState(s2)).toBe(true);
		flow.cancel();
		expect(flow.matchesPendingState(s2)).toBe(false);
	});

	it('clears in-flight token refresh before storing new credentials on re-sign-in', async () => {
		const secrets = memorySecrets({ [GOOGLE_REFRESH_TOKEN_SECRET_ID]: 'rt-old' });
		let resolveOldRefresh!: (res: Response) => void;
		const refreshFetch = vi.fn(
			() => new Promise<Response>((resolve) => { resolveOldRefresh = resolve; }),
		) as unknown as typeof fetch;
		const manager = new GoogleTokenManager({ secrets, fetchFn: refreshFetch });
		const pendingOldRefresh = manager.getAccessToken();

		const exchangeFetch = vi.fn(async () =>
			jsonResponse({
				access_token: 'at-new',
				refresh_token: 'rt-new',
				expires_in: 3600,
				scope: GOOGLE_REQUIRED_SCOPES.join(' '),
			}),
		) as unknown as typeof fetch;
		const flow = new GoogleAuthFlow({ secrets, tokenManager: manager, fetchFn: exchangeFetch });
		const { state } = await flow.startSignIn();
		const result = await flow.handleCallback({ state, code: 'code-new' });
		expect(result).toEqual({ ok: true });

		resolveOldRefresh(jsonResponse({ access_token: 'at-stale', refresh_token: 'rt-stale', expires_in: 3600 }));
		await expect(pendingOldRefresh).rejects.toMatchObject({ kind: 'unauthorized' });
		expect(secrets.getSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID)).toBe('rt-new');
		expect(await manager.getAccessToken()).toBe('at-new');
	});

	it('handles access_denied, oauth-error, missing-code, exchange-failed, state mismatch, expiry, and cancel', async () => {
		let nowMs = 10_000;
		const secrets = memorySecrets();
		const failFetch = vi.fn(async () => jsonResponse({ error: 'invalid_grant' }, 400)) as unknown as typeof fetch;
		const flow = new GoogleAuthFlow({ secrets, fetchFn: failFetch, now: () => nowMs });

		const { state } = await flow.startSignIn();
		expect(await flow.handleCallback({ state: 'wrong-state', code: 'abc' })).toEqual({
			ok: false,
			reason: 'state-mismatch',
		});
		expect(await flow.handleCallback({ state, error: 'access_denied' })).toEqual({
			ok: false,
			reason: 'cancelled',
			error: 'access_denied',
		});

		const { state: sErr } = await flow.startSignIn();
		expect(await flow.handleCallback({ state: sErr, error: 'server_error' })).toEqual({
			ok: false,
			reason: 'oauth-error',
			error: 'server_error',
		});

		const { state: sNoCode } = await flow.startSignIn();
		expect(await flow.handleCallback({ state: sNoCode })).toEqual({
			ok: false,
			reason: 'missing-code',
		});

		const { state: sFail } = await flow.startSignIn();
		expect(await flow.handleCallback({ state: sFail, code: 'bad-code' })).toEqual({
			ok: false,
			reason: 'exchange-failed',
			error: 'invalid_grant',
		});

		const { state: s2 } = await flow.startSignIn();
		nowMs += 11 * 60_000;
		expect(await flow.handleCallback({ state: s2, code: 'late' })).toEqual({
			ok: false,
			reason: 'expired',
		});

		const { state: s3 } = await flow.startSignIn();
		flow.cancel();
		expect(await flow.handleCallback({ state: s3, code: 'after-cancel' })).toEqual({
			ok: false,
			reason: 'unexpected',
		});
	});
});

describe('revokeGoogleToken', () => {
	it('POSTs token in application/x-www-form-urlencoded body, never in the URL', async () => {
		const fetchFn = vi.fn(async () => new Response('', { status: 200 })) as unknown as typeof fetch;
		expect(await revokeGoogleToken('rt-secret-token', fetchFn)).toBe(true);

		expect(fetchFn).toHaveBeenCalledWith(GOOGLE_OAUTH_REVOKE_URL, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: 'token=rt-secret-token',
		});
	});

	it('returns false on non-200 or network error without throwing', async () => {
		const failFetch = vi.fn(async () => new Response('', { status: 400 })) as unknown as typeof fetch;
		expect(await revokeGoogleToken('rt-bad', failFetch)).toBe(false);

		const throwFetch = vi.fn(async () => {
			throw new Error('offline');
		}) as unknown as typeof fetch;
		expect(await revokeGoogleToken('rt-offline', throwFetch)).toBe(false);
	});
});

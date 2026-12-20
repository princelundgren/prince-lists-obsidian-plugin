import { CalendarRequestError, parseRetryAfter } from './calendar-provider';
import { createRequestUrlFetch } from './caldav-fetch';

export const GOOGLE_OAUTH_CLIENT_ID = '1074314322902-e79556uemueviqte8rvpmfr9gpfa5e4e.apps.googleusercontent.com';
export const GOOGLE_OAUTH_PROXY_ORIGIN = 'https://princelists-auth.princeworks.app';
export const GOOGLE_OAUTH_CALLBACK_URL = `${GOOGLE_OAUTH_PROXY_ORIGIN}/oauth/google/callback`;
export const GOOGLE_OAUTH_TOKEN_URL = `${GOOGLE_OAUTH_PROXY_ORIGIN}/oauth/google/token`;
export const GOOGLE_OAUTH_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_OAUTH_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
export const GOOGLE_REFRESH_TOKEN_SECRET_ID = 'princelists-google-refresh-token';
export const GOOGLE_AUTH_PROTOCOL_ACTION = 'princelists-google-auth';

export const GOOGLE_REQUIRED_SCOPES = [
	'https://www.googleapis.com/auth/calendar.app.created',
	'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;

const REFRESH_BUFFER_MS = 60_000;
const PENDING_AUTH_TTL_MS = 10 * 60_000;
const PKCE_BYTE_LENGTH = 32;
const DEFAULT_EXPIRES_IN_SECONDS = 3600;
const UNAUTHORIZED_ERRORS = new Set(['invalid_grant', 'invalid_client', 'unauthorized_client']);

export interface GoogleSecretStore {
	getSecret(id: string): string | null;
	setSecret(id: string, value: string): void;
}

export interface GoogleTokenManagerOptions {
	secrets: GoogleSecretStore;
	fetchFn?: typeof fetch;
	tokenUrl?: string;
	now?: () => number;
}

export interface GoogleAuthFlowOptions {
	secrets: GoogleSecretStore;
	tokenManager?: GoogleTokenManager;
	fetchFn?: typeof fetch;
	clientId?: string;
	callbackUrl?: string;
	tokenUrl?: string;
	now?: () => number;
	randomBytes?: (length: number) => Uint8Array;
}

export type GoogleAuthCallbackResult =
	| { ok: true }
	| {
		ok: false;
		reason: 'unexpected' | 'expired' | 'state-mismatch' | 'cancelled' | 'oauth-error' | 'missing-code' | 'missing-scopes' | 'exchange-failed';
		error?: string;
	};

interface TokenResponseBody {
	access_token?: unknown;
	refresh_token?: unknown;
	expires_in?: unknown;
	scope?: unknown;
	error?: unknown;
	error_description?: unknown;
}

/** Encodes bytes as unpadded base64url (RFC 4648 section 5). */
export function base64UrlEncode(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** Computes the RFC 7636 S256 PKCE code challenge for `verifier`. */
export async function deriveCodeChallenge(verifier: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
	return base64UrlEncode(new Uint8Array(digest));
}

/**
 * Plugin-owned in-memory access token cache with single-flight refresh deduplication and
 * rotated refresh-token persistence to `secretStorage`.
 */
export class GoogleTokenManager {
	private readonly secrets: GoogleSecretStore;
	private readonly fetchFn: typeof fetch;
	private readonly tokenUrl: string;
	private readonly now: () => number;
	private cached: { accessToken: string; expiresAt: number } | null = null;
	private refreshPromise: Promise<string> | null = null;
	private generation = 0;

	constructor(options: GoogleTokenManagerOptions) {
		this.secrets = options.secrets;
		this.fetchFn = options.fetchFn ?? createRequestUrlFetch();
		this.tokenUrl = options.tokenUrl ?? GOOGLE_OAUTH_TOKEN_URL;
		this.now = options.now ?? (() => Date.now());
	}

	async getAccessToken(options?: { forceRefresh?: boolean }): Promise<string> {
		const forceRefresh = options?.forceRefresh ?? false;
		if (!forceRefresh && this.cached && this.cached.expiresAt - this.now() > REFRESH_BUFFER_MS) {
			return this.cached.accessToken;
		}
		if (this.refreshPromise) return this.refreshPromise;

		const gen = this.generation;
		const promise = this.refreshAccessToken(gen).finally(() => {
			if (this.refreshPromise === promise) this.refreshPromise = null;
		});
		this.refreshPromise = promise;
		return promise;
	}

	primeAccessToken(accessToken: string, expiresInSeconds: number): void {
		const ttlMs = Math.max(0, Number.isFinite(expiresInSeconds) ? expiresInSeconds : DEFAULT_EXPIRES_IN_SECONDS) * 1000;
		this.cached = { accessToken, expiresAt: this.now() + ttlMs };
	}

	clear(): void {
		this.generation += 1;
		this.cached = null;
		this.refreshPromise = null;
	}

	private async refreshAccessToken(gen: number): Promise<string> {
		const refreshToken = this.secrets.getSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID);
		if (!refreshToken) {
			this.cached = null;
			throw new CalendarRequestError('unauthorized', 'Not signed in to Google Calendar.');
		}

		let response: Response;
		try {
			response = await this.fetchFn(this.tokenUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken }),
			});
		} catch (err) {
			if (err instanceof CalendarRequestError) throw err;
			const message = err instanceof Error ? err.message : 'Failed to refresh Google Calendar access token.';
			throw new CalendarRequestError('transient', message);
		}

		const data = await readJsonObject(response);
		if (gen !== this.generation) {
			throw new CalendarRequestError('unauthorized', 'Google Calendar sign-in was cleared.');
		}
		if (response.status === 401 || (response.status === 400 && isUnauthorizedOAuthError(data))) {
			this.cached = null;
			throw new CalendarRequestError('unauthorized', 'Google Calendar sign-in expired. Please sign in again.');
		}
		if (response.status === 429 || response.status === 503) {
			throw new CalendarRequestError(
				'rate-limited',
				'Google Calendar token endpoint is temporarily unavailable.',
				parseRetryAfter(response.headers.get('retry-after'), this.now()),
			);
		}
		if (!response.ok || typeof data?.access_token !== 'string' || data.access_token === '') {
			throw new CalendarRequestError('transient', `Failed to refresh Google Calendar access token (${response.status}).`);
		}

		if (typeof data.refresh_token === 'string' && data.refresh_token !== '') {
			this.secrets.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, data.refresh_token);
		}
		const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : DEFAULT_EXPIRES_IN_SECONDS;
		this.primeAccessToken(data.access_token, expiresIn);
		return data.access_token;
	}
}

/**
 * Manages a single pending PKCE OAuth sign-in attempt, atomic state consumption on protocol
 * callback, token exchange via the proxy, and granular scope verification.
 */
export class GoogleAuthFlow {
	private readonly secrets: GoogleSecretStore;
	private readonly tokenManager?: GoogleTokenManager;
	private readonly fetchFn: typeof fetch;
	private readonly clientId: string;
	private readonly callbackUrl: string;
	private readonly tokenUrl: string;
	private readonly now: () => number;
	private readonly randomBytes: (length: number) => Uint8Array;
	private pending: { state: string; codeVerifier: string; expiresAt: number } | null = null;

	constructor(options: GoogleAuthFlowOptions) {
		this.secrets = options.secrets;
		this.tokenManager = options.tokenManager;
		this.fetchFn = options.fetchFn ?? createRequestUrlFetch();
		this.clientId = options.clientId ?? GOOGLE_OAUTH_CLIENT_ID;
		this.callbackUrl = options.callbackUrl ?? GOOGLE_OAUTH_CALLBACK_URL;
		this.tokenUrl = options.tokenUrl ?? GOOGLE_OAUTH_TOKEN_URL;
		this.now = options.now ?? (() => Date.now());
		this.randomBytes = options.randomBytes ?? ((len) => crypto.getRandomValues(new Uint8Array(len)));
	}

	async startSignIn(): Promise<{ authUrl: string; state: string }> {
		const state = base64UrlEncode(this.randomBytes(PKCE_BYTE_LENGTH));
		const codeVerifier = base64UrlEncode(this.randomBytes(PKCE_BYTE_LENGTH));
		const codeChallenge = await deriveCodeChallenge(codeVerifier);

		this.pending = {
			state,
			codeVerifier,
			expiresAt: this.now() + PENDING_AUTH_TTL_MS,
		};

		const params = new URLSearchParams({
			client_id: this.clientId,
			redirect_uri: this.callbackUrl,
			response_type: 'code',
			scope: GOOGLE_REQUIRED_SCOPES.join(' '),
			access_type: 'offline',
			prompt: 'consent',
			code_challenge: codeChallenge,
			code_challenge_method: 'S256',
			state,
		});

		return { authUrl: `${GOOGLE_OAUTH_AUTH_URL}?${params.toString()}`, state };
	}

	async handleCallback(params: Record<string, string | undefined>): Promise<GoogleAuthCallbackResult> {
		const attempt = this.pending;
		if (!attempt) return { ok: false, reason: 'unexpected' };

		if (this.now() > attempt.expiresAt) {
			this.pending = null;
			return { ok: false, reason: 'expired' };
		}

		if (params.state !== attempt.state) {
			return { ok: false, reason: 'state-mismatch' };
		}

		// Atomically consume the pending attempt before any network call.
		this.pending = null;

		if (params.error) {
			return {
				ok: false,
				reason: params.error === 'access_denied' ? 'cancelled' : 'oauth-error',
				error: params.error,
			};
		}

		if (!params.code) {
			return { ok: false, reason: 'missing-code' };
		}

		try {
			const response = await this.fetchFn(this.tokenUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					grant_type: 'authorization_code',
					code: params.code,
					code_verifier: attempt.codeVerifier,
					redirect_uri: this.callbackUrl,
				}),
			});

			const data = await readJsonObject(response);
			if (
				!response.ok
				|| typeof data?.access_token !== 'string'
				|| data.access_token === ''
				|| typeof data.refresh_token !== 'string'
				|| data.refresh_token === ''
			) {
				const errCode = typeof data?.error === 'string' ? data.error : `http_${response.status}`;
				return { ok: false, reason: 'exchange-failed', error: errCode };
			}

			if (!hasRequiredScopes(data.scope)) {
				return { ok: false, reason: 'missing-scopes' };
			}

			this.tokenManager?.clear();
			this.secrets.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, data.refresh_token);
			const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : DEFAULT_EXPIRES_IN_SECONDS;
			this.tokenManager?.primeAccessToken(data.access_token, expiresIn);
			return { ok: true };
		} catch (err) {
			return {
				ok: false,
				reason: 'exchange-failed',
				error: err instanceof Error ? err.message : 'Network error',
			};
		}
	}

	matchesPendingState(state: string | undefined): boolean {
		return Boolean(this.pending && state && this.pending.state === state && this.now() <= this.pending.expiresAt);
	}

	cancel(): void {
		this.pending = null;
	}
}

/** Best-effort revocation of a Google refresh token via POST form body (never query string). */
export async function revokeGoogleToken(
	refreshToken: string,
	fetchFn: typeof fetch = createRequestUrlFetch(),
): Promise<boolean> {
	if (!refreshToken) return true;
	try {
		const response = await fetchFn(GOOGLE_OAUTH_REVOKE_URL, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ token: refreshToken }).toString(),
		});
		return response.ok;
	} catch {
		return false;
	}
}

async function readJsonObject(response: Response): Promise<TokenResponseBody | null> {
	try {
		const parsed: unknown = await response.json();
		return parsed && typeof parsed === 'object' ? parsed : null;
	} catch {
		return null;
	}
}

function isUnauthorizedOAuthError(data: TokenResponseBody | null): boolean {
	return typeof data?.error === 'string' && UNAUTHORIZED_ERRORS.has(data.error);
}

function hasRequiredScopes(rawScope: unknown): boolean {
	if (typeof rawScope !== 'string') return false;
	const granted = new Set(rawScope.trim().split(/\s+/));
	return GOOGLE_REQUIRED_SCOPES.every((scope) => granted.has(scope));
}

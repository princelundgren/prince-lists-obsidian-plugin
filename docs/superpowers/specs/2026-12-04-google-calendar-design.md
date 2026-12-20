---
status: live
governs:
  - src/core/google-*
  - src/obsidian/google-*
  - src/obsidian/calendar-connect.ts
  - src/obsidian/calendar-store.ts
  - src/obsidian/calendar-settings.ts
  - src/obsidian/calendar-sync.ts
  - src/view/calendar-modals.ts
  - src/main.ts
  - infra/**
  - .github/workflows/oauth-proxy.yml
verified: 2026-12-18
tracking: ["#321", "#322"]
---

# PrinceLists for Obsidian: Google Calendar sync

[Calendar reminders](2026-12-01-calendar-reminders-design.md) shipped CalDAV sync for iCloud,
Fastmail, Nextcloud, and custom CalDAV servers behind a provider-agnostic `CalendarProvider`
interface. Google Calendar's CalDAV endpoint requires OAuth 2.0 Bearer tokens rather than app
passwords, and its REST API v3 supports narrower, safer scopes. This design adds **Google
Calendar** as a first-class option in **Calendar service**, reusing the existing sync engine,
record diffing, and Settings flow.

**How decisions are marked:** **(owner, 2026-12-04)** is the maintainer's decision; **(call)** is
open to a better argument. Step one's and calendar reminders' rules still hold: documented Obsidian
APIs only, no Node.js or Electron APIs in `src/`, no background writes to list files, no `:has()`,
and zero network requests until the user connects an account.

## At a glance

- **One-click sign-in on desktop and mobile (owner, 2026-12-04):** choosing **Google Calendar** in
  **Calendar service** shows a **Sign in with Google** button instead of server/username/password
  fields. Clicking it opens the system browser, completes Google OAuth 2.0 with PKCE (`S256`), and
  returns to Obsidian through `registerObsidianProtocolHandler`.
- **Dedicated calendar only (call):** requests two minimal sensitive scopes:
  - `https://www.googleapis.com/auth/calendar.app.created` — create and delete secondary calendars
    made by PrinceLists, and read, create, update, and delete events on them only. PrinceLists has
    zero access to events on the user's primary or other Google calendars.
  - `https://www.googleapis.com/auth/calendar.calendarlist.readonly` — read-only list of calendar
    metadata (names and descriptions) at sign-in so a second device finds the existing PrinceLists
    calendar instead of creating a duplicate (`calendarList.list` does not accept
    `calendar.app.created` alone).
- **Stateless OAuth proxy in `infra/` (owner, 2026-12-04):** Google's `oauth2.googleapis.com/token`
  endpoint requires `client_secret` for Web Application OAuth clients even when PKCE is used
  (`400 invalid_request: client_secret is missing`), and Google blocks `obsidian://` as a direct
  redirect URI. A small stateless Google Cloud Run service in `infra/proxy/` (zero runtime npm
  dependencies) handles only the OAuth callback redirect and `/token` pass-through. All calendar
  data (events, titles, dates, links) goes directly from Obsidian to
  `https://www.googleapis.com/calendar/v3/...`, never through the proxy.
- **Zero cost and auditable source (owner, 2026-12-04):** Cloud Run, Secret Manager, the Calendar
  API (1,000,000 free requests/day), and Google's sensitive-scope OAuth verification (no paid CASA
  security assessment) all sit on Google's free tiers. Keeping the proxy source and OpenTofu IaC in
  `infra/` inside this public repository lets users audit that it logs nothing and stores no
  tokens.

## OAuth 2.0 flow and stateless proxy

### Why a tiny proxy is required

1. **Redirect URI:** Google OAuth rejects non-reverse-DNS custom schemes such as `obsidian://`, and
   loopback `http://127.0.0.1:<port>` is deprecated on mobile and unavailable without Node.js.
2. **Web Application `client_secret`:** A Web Application OAuth client accepts an `https://`
   redirect URI on both desktop and mobile, but Google's token endpoint still requires
   `client_secret` even with PKCE. Shipping a `client_secret` inside `main.js` would expose it in a
   public repository and violate Google's OAuth policy.

### Proxy routes and hardening (`infra/proxy/`)

A stateless Node.js HTTP service (built-in `node:http` and `fetch`, zero runtime npm dependencies)
on Google Cloud Run behind a verified custom domain, with `GOOGLE_CLIENT_ID` configured as a plain
environment variable and `GOOGLE_CLIENT_SECRET` mounted from Secret Manager, application request
logging disabled, and a Cloud Logging exclusion filter on Cloud Run ingress logs (`infra/tofu/`):

1. **`GET /oauth/google/callback`**
   - Requires `state` (`^[A-Za-z0-9_-]{32,128}$`, matching the 32-byte base64url state) and
     **exactly one** of `code` (`^[A-Za-z0-9/_.-]{1,512}$`) or `error` (`^[a-z0-9_]{1,64}$`),
     returning `400` otherwise. Ignores and drops any other query parameters Google appends (such
     as `scope`, `authuser`, `prompt`, or `hd`) rather than rejecting or forwarding them.
   - Builds the `obsidian://princelists-google-auth` target with `URLSearchParams`, HTML-escapes
     the URI in both `<meta http-equiv="refresh" content="0;url=...">` and the fallback `<a href>`
     "Open Obsidian" link (no query parameters ever interpolated into inline `<script>`).
   - Sets `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`,
     `X-Frame-Options: DENY`, and `Content-Security-Policy: default-src 'none'; style-src
     'sha256-<hash>'; frame-ancestors 'none'` (allowing only the static hashed inline `<style>` for
     the 44px fallback touch target while keeping `script-src` blocked).
2. **`POST /oauth/google/token`**
   - Rejects non-`POST` methods (`405`), requires `Content-Type: application/json`, caps request
     body size at 4 KiB (`413`), and enforces a 10-second upstream timeout.
   - Allows only `grant_type: 'authorization_code'` (requiring `code`, RFC 7636 `code_verifier`
     matching `^[A-Za-z0-9._~-]{43,128}$`, and exact match against the server's single configured
     `CALLBACK_URL`) or `grant_type: 'refresh_token'` (requiring `refresh_token`).
   - Calls `https://oauth2.googleapis.com/token` with `client_id` and `client_secret` and returns
     Google's status code and JSON response directly with `Cache-Control: no-store` and no
     `Access-Control-Allow-Origin` header (Obsidian's `requestUrl` does not use browser CORS).
   - Stores nothing; logs no headers, tokens, query strings, or request bodies; applies lightweight
     per-instance IP rate limiting keyed on the right-most `X-Forwarded-For` entry added by Cloud
     Run (effective ceiling up to `3x` the per-instance limit at `max_instance_count = 3`).
3. **`GET /health`**
   - Returns `200 OK` for Cloud Run startup/liveness probes and uptime checks (Cloud Run reserves
     `/healthz`).

Every proxy response sends `Strict-Transport-Security: max-age=31536000` and
`Cache-Control: no-store`, and `infra/proxy/Dockerfile` pins `node:26-slim` by multi-arch digest
(refreshed by Dependabot).

### Plugin sign-in and token lifecycle (`GoogleTokenManager`)

1. **`GoogleTokenManager` (call):** owned by `PrinceListsPlugin` (not created per sync run), so
   `CalendarSyncEngine`'s per-run `createProvider()` calls share one cached `{ accessToken,
   expiresAt }` in memory and deduplicate concurrent refreshes behind a single in-flight
   `refreshPromise`. Cleared on disconnect and `onunload()`.
2. **Starting sign-in:** user selects **Google Calendar** under **Calendar service** and clicks
   **Sign in with Google**. Plugin generates a 32-byte base64url `state` and 32-byte PKCE
   `code_verifier`, derives `code_challenge = BASE64URL(SHA-256(code_verifier))`, stores `{ state,
   code_verifier, expiresAt }` (10-minute expiry, replacing any earlier pending attempt), and opens
   Google's consent URL in the system browser (`access_type=offline`, `prompt=consent`,
   `code_challenge_method=S256`).
3. **Protocol callback (`registerObsidianProtocolHandler('princelists-google-auth', ...)`):**
   registered in `PrinceListsPlugin.onload()` so sign-in finishes even if the user closed Settings
   while in the browser (refreshing Settings only if still open).
   - Verifies `state` matches the pending attempt and **atomically consumes (deletes)** the pending
     `{ state, code_verifier }` before awaiting network calls (also cleared on error, cancel,
     `error=access_denied`, new sign-in start, or `onunload()`).
   - Calls `POST /oauth/google/token` via `createRequestUrlFetch` to exchange `code` +
     `code_verifier`.
   - **Granular consent check (call):** verifies `response.scope` includes both
     `calendar.app.created` and `calendar.calendarlist.readonly`. If either was unchecked on
     Google's consent screen, aborts sign-in with a clear notice asking the user to grant both
     permissions and stores nothing.
4. **Token storage and refresh:** refresh token stays per device in `app.secretStorage` under
   `princelists-google-refresh-token` (never in `data.json`). Access token refreshes on demand when
   within 60 seconds of expiry or once after a `401`. If a refresh response returns a rotated
   `refresh_token`, it updates `app.secretStorage`.
   - **`400`/`401` token errors (call):** if `/token` returns HTTP `401` or HTTP `400` with
     `error` in `invalid_grant`, `invalid_client`, or `unauthorized_client` (revoked refresh token,
     Google password change, expired 7-day Testing-mode token, or misconfigured/rotated client
     credentials), `GoogleTokenManager` clears its cached access token and throws
     `CalendarRequestError('unauthorized', ...)` so sync halts cleanly with one notice instead of
     retrying forever.
5. **Calendar discovery:** after token exchange, sign-in runs the same calendar discovery and
   first-sign-in reconciliation as CalDAV: 0 PrinceLists calendars -> auto-create and show
   **Calendar created** popup; 1 or more -> choose an existing calendar or create a new calendar for
   this vault.

## Google Calendar API v3 mapping (`GoogleCalendarProvider`)

`GoogleCalendarProvider` implements `CalendarProvider` in `src/obsidian/google-calendar-client.ts`,
talking directly to `https://www.googleapis.com/calendar/v3` through `createRequestUrlFetch`
(reusing `src/obsidian/caldav-fetch.ts`'s `https://` enforcement and 30-second timeout race):

- **`discover()`:** calls `tokenManager.getAccessToken()` to verify credentials before discovery.
- **Recognizing PrinceLists calendars (call):** Google assigns opaque calendar IDs
  (`<random>@group.calendar.google.com`). `createCalendar` writes a stable marker
  `princelists-<16 lowercase hex>` in the calendar's `description`
  (`Managed by PrinceLists (princelists-<hex>)`). Users can freely rename or recolor the calendar in
  Google Calendar.
  - `listPrinceListsCalendars` calls `GET /users/me/calendarList` (paginated), filters to
    `entry.accessRole === 'owner' && !entry.primary` (preventing shared-calendar spoofing), and
    extracts `princelists-[0-9a-f]{16}` from `description`.
  - `PrinceListsCalendar.id` holds `princelists-<16 hex>` (used to hash event IDs), and
    `PrinceListsCalendar.url` holds
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(googleCalendarId)}`.
    Every API path encodes `calendarId` with `encodeURIComponent`. Before attaching
    `Authorization: Bearer <accessToken>` to any `calendarUrl` request, parse `calendarUrl` with
    `new URL()`, require exact `origin === 'https://www.googleapis.com'` and empty `search`/`hash`,
    match `pathname` against `^/calendar/v3/calendars/([A-Za-z0-9._~%-]+)$`, `decodeURIComponent`
    the single `calendarId` segment (rejecting malformed percent-encoding), and reject empty, `.`,
    `..`, or any `/`, `\`, `?`, `#` characters in the decoded ID before re-encoding.
  - `deleteCalendar(calendarUrl)` first calls `GET` on the calendar resource to verify its
    `description` contains `princelists-[0-9a-f]{16}` before issuing `DELETE`.
- **Event IDs (call):** Google Calendar API v3 requires custom `event.id` values to use lowercase
  base32hex (`[a-v0-9]`, 5–1024 chars). PrinceLists' `pl1-<64 hex>` IDs map bijectively to
  `pl1<64 hex>` by stripping the hyphen (`p`, `l`, `1`, and `0-9a-f` are all valid base32hex, 67
  chars). We also write `extendedProperties.private.princeListsId = event.id`.
- **Time zone and midnight rollover (call):** unlike iCloud CalDAV, Google Calendar API v3 does not
  accept floating `dateTime` values without a time zone. `createCalendar` sets the calendar's
  `timeZone` to the creating device's IANA zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`),
  persisted per device via `app.loadLocalStorage` / `app.saveLocalStorage`
  (`princelists-calendar-timezone`) with lazy `GET` fallback if absent. Accepted trade-off vs
  CalDAV floating time: Google Calendar events stay in the calendar's `timeZone` across travel time
  zones. Computing the 15-minute `end` timestamp uses pure calendar-date arithmetic (handling
  `23:50` -> next day `00:05`, including month/year rollovers) without local-`Date` DST shifts.
- **Event fields and alerts:**
  - `summary`: item title without star (`Untitled item` if empty).
  - `description`: `obsidian://` link to the list.
  - `start` / `end`: `{ dateTime: 'YYYY-MM-DDTHH:mm:00', timeZone }` (15 minutes long).
  - `transparency: 'transparent'` (free, never busy).
  - `reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] }`.
- **`createEvent` and `updateEvent` contract (call):**
  - `createEvent` sends `POST /events` with the custom `pl1<64 hex>` ID. On `409 Conflict` (either
    a deleted tombstone or a concurrent create from another device), it delegates once to an
    internal `updateEventInternal(..., allowCreateFallback = false)` helper on
    `GoogleCalendarProvider` (the shared `CalendarProvider.updateEvent` signature stays unchanged).
  - `updateEvent` delegates to `updateEventInternal(..., allowCreateFallback = true)`, which calls
    `GET /events/{googleId}?timeZone=${encodeURIComponent(timeZone)}`:
    - On `404`/`410`, checks `calendarExists` first; if the calendar is gone, throws
      `calendar-missing`. Otherwise, if `allowCreateFallback` is true, falls back to `createEvent`;
      if `allowCreateFallback` is false (entered after a `409` from `createEvent`), throws a
      `transient` error so the next sync cycle retries cleanly.
    - If the returned event has `status === 'cancelled'` (deleted tombstone), revives it via `PUT`
      with `status: 'confirmed'`.
    - Otherwise merges PrinceLists-owned fields: honors `options?.forceDefaultHour` (keeps
      existing start/end when `day` matches, the existing event is timed rather than all-day
      `start.date`, and `desired.atDefaultHour && !forceDefaultHour`), preserves extra user-added
      `reminders.overrides` capped at Google's 5-entry maximum (always keeping
      `{ method: 'popup', minutes: 0 }` plus up to 4 deduplicated user overrides), skips `PUT` when
      nothing changed, and sends `PUT` with `If-Match: <etag>` (retrying up to 3 times on `412`).
- **`listEvents` → `ServerEventSummary`:** calls
  `GET /events?singleEvents=false&showDeleted=false&timeZone=${encodeURIComponent(timeZone)}`
  (paginated via `nextPageToken`). Maps each `pl1<64 hex>` event back to canonical `pl1-<64 hex>`
  (preferring `extendedProperties.private.princeListsId` or re-inserting the hyphen), extracts local
  `day` and `time` in the calendar's `timeZone` (flagging all-day `start.date` events so they get
  restored as timed events), and maps `reminders`: `useDefault === false` with `{ method: 'popup',
  minutes: 0 }` -> `{ hasAlarm: true, triggerSeconds: 0 }`; other popup minutes `m` ->
  `{ hasAlarm: true, triggerSeconds: -m * 60 }`; `useDefault === true` or no popup override ->
  `{ hasAlarm: false, triggerSeconds: null }`.
- **`deleteEvent` and `410 Gone`:** Google returns `410 Gone` when deleting an already-deleted
  event (routine in multi-device sync). On `404` or `410` from any event endpoint, check
  `calendarExists` (`GET /calendars/{calendarId}`) first; only throw `calendar-missing` if the
  calendar itself is gone, otherwise treat `deleteEvent` as succeeded.
- **Disconnect and revocation (call):** Google's `https://oauth2.googleapis.com/revoke` revokes the
  entire user-to-client consent grant across **all** devices.
  - **Keep calendar** (single-device disconnect): clears all calendar sign-in state on this device —
    `princelists-google-refresh-token`, any stored CalDAV secrets, cached access token, `provider`,
    `chosenCalendar`, `timeZone`, `record`, and the rest of PrinceLists' calendar local storage
    **(owner, 2026-12-08)** — so other devices keep syncing; docs note how to revoke all devices in
    Google Account settings.
  - **Delete calendar** (full teardown): deletes the calendar first (only if it carries the
    `princelists-` marker; if delete fails, tokens stay intact for retry), then attempts a
    best-effort POST of `token=<refresh_token>` in an `application/x-www-form-urlencoded` body
    (never in the URL query string) to `https://oauth2.googleapis.com/revoke`, and always clears
    local state afterward (surfacing a notice to revoke in Google Account settings if revocation
    failed). The confirmation modal notes that deleting the calendar disconnects all devices.
  - **Aborted sign-in (owner, 2026-12-20):** if token exchange succeeds but sign-in then stops —
    missing required scopes (`missing-scopes`), or a canceled or failed connection after the
    exchange — PrinceLists drops or clears the new local token (restoring any earlier Google token
    on this device) and does not call `https://oauth2.googleapis.com/revoke`. Leaving it unrevoked
    is deliberate: revoking would invalidate the entire user-to-client grant and sign out every
    other device connected to the same Google account. Users who want to remove the grant can revoke
    PrinceLists in Google Account settings.
- **Error mapping:** `401` (after one refresh retry), missing stored refresh token, `400`/`401`
  `invalid_grant` / `invalid_client` / `unauthorized_client` from `/token`, or
  `403 insufficientPermissions` -> `unauthorized`; `404`/`410` on the calendar itself ->
  `calendar-missing`;
  `403 rateLimitExceeded` / `userRateLimitExceeded`, `429`, or `503` -> `rate-limited` (using
  `Retry-After` when present, capped at one hour); `408` -> `transient`; other `4xx` (with HTTP
  status preserved) -> `event-refused` (skipped per event during event writes/deletes; halts with
  one refusal notice and no automatic retries when refusing a calendar listing).

## Settings UI and devices

- **Calendar service** dropdown gains **Google Calendar** alongside **Apple iCloud Calendar**
  (default), **Fastmail**, **Nextcloud**, and **Custom CalDAV server**.
- **Draft provider state (call):** changing **Calendar service** while editing updates a draft
  `selectedProvider` in `CalendarSettingsState` and persists `setCalendarProvider` only when
  **Save** or **Sign in with Google** succeeds — previewing another provider and clicking
  **Cancel** never corrupts an active connection. Saving a non-Google provider clears
  `GoogleTokenManager`, `princelists-google-refresh-token`, and `princelists-calendar-timezone` so
  unused OAuth credentials are not left in shared `secretStorage`. CalDAV-only rows (`Server URL`,
  username, `App password`, `Test`, `Save`) are gated on `selectedProvider !== 'google'`.
- When **Google Calendar** is selected during setup, the setup footer shows **Cancel** and
  **Sign in with Google** (CTA). No **Test** button is needed because OAuth sign-in verifies the
  account immediately. Clicking **Sign in with Google** disables it and transitions the footer
  through live status text (`Waiting for Google sign-in in your browser…` with **Cancel** enabled,
  then `Signing in to Google Calendar…` and `Syncing reminders with Google Calendar…` with both
  buttons disabled while the callback and initial sync run) **(owner, 2026-12-08)**.
- Once connected, the compact **Calendar sync** row works identically to CalDAV:
  `Connected to Google Calendar. Syncs automatically when lists change.` (never showing the
  calendar's cached display name) with **Manual sync** and **Disconnect** (both disabled with live
  status text while syncing or disconnecting) **(owner, 2026-12-08)**.
- Existing CalDAV-only copy in `calendar-sync.ts` and `calendar-settings.ts` (such as the `401`
  "Check your app password" notice and the disconnected row description) becomes provider-aware or
  provider-neutral.
- **Every device:**
  - **Desktop (macOS, Windows, Linux):** opens the default system browser via
    `window.open(authUrl, '_external')` (keeping OAuth out of Obsidian's built-in Web Viewer, whose
    webview drops `obsidian://` redirects); callback redirects to
    `obsidian://princelists-google-auth`, bringing Obsidian to focus. Standard keyboard focus and
    screen-reader labels on all Settings buttons.
  - **Phone and tablet (iOS, iPadOS, Android):** opens Safari / Chrome; callback redirects to
    `obsidian://princelists-google-auth` (with a tappable 44px-tall "Open Obsidian" fallback link
    on the callback page for browsers that require a user gesture to launch custom schemes). No
    text typing or on-screen keyboard required during Google sign-in.

## Infrastructure (`infra/`) and Google Cloud setup

- **`infra/` inside this repository (owner, 2026-12-04):**
  - `infra/proxy/`: minimal TypeScript/Node HTTP service (zero runtime npm dependencies) + unit
    tests + `Dockerfile`.
  - `infra/tofu/`: OpenTofu root provisioning:
    - Cloud Run service (`min_instance_count = 0`, `max_instance_count = 3`, explicit concurrency,
      public invoker, dedicated least-privilege service account granted only
      `roles/secretmanager.secretAccessor` on the `GOOGLE_CLIENT_SECRET` resource, plain
      `GOOGLE_CLIENT_ID` and `CALLBACK_URL` env vars, and `GOOGLE_CLIENT_SECRET` Secret Manager
      mount).
    - `google_logging_project_exclusion` on the `_Default` sink excluding Cloud Run platform
      ingress logs (`run.googleapis.com/requests`) for this service so OAuth `?code=...&state=...`
      query strings are never retained in Cloud Logging.
    - Artifact Registry Docker repository (cleanup keeping the 3 newest images, 3-build rollback
      depth), Secret Manager secret container, and Cloud Run custom domain mapping.
    - Project ID, region, state bucket, Workload Identity Provider, deploy service account, OAuth
      client ID, and custom domain come from GitHub Environment (`oauth-proxy`) variables, never
      committed files: `GCP_PROJECT_ID`, `GCP_REGION`, `GCP_TOFU_STATE_BUCKET`,
      `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOY_SERVICE_ACCOUNT`, `OAUTH_PROXY_CLIENT_ID`, and
      `OAUTH_PROXY_CUSTOM_DOMAIN`.
  - `.github/workflows/oauth-proxy.yml`: path-filtered (`paths: ['infra/**',
    '.github/workflows/oauth-proxy.yml']`), top-level `permissions: {}`, third-party actions pinned
    by full commit SHA, tests + container image build and `/health` smoke check +
    `tofu fmt`/`validate` (`-lockfile=readonly`) on PRs, and an environment-gated (`oauth-proxy`)
    deploy job on `main` with `id-token: write` scoped only to that job. The deploy job bootstraps
    the Artifact Registry repo and Secret Manager container via `-target`, verifies an `ENABLED`
    secret version exists before rolling out, builds and pushes a digest-pinned image, and applies
    the full OpenTofu config.
  - Ignored by `eslint.config.mts` (plugin `tsconfig.json` already includes only `src/`, `tests/`,
    and `vitest.config.ts`) and excluded from `esbuild.config.mjs` and release artifacts
    (`main.js`, `manifest.json`, `styles.css`).
- **Outside this repository:**
  - Dedicated Google Cloud project, billing budget, pre-existing GCS OpenTofu state bucket,
    Workload Identity Provider, and deploy service account (with roles for Cloud Run, Artifact
    Registry, Secret Manager admin, Logging config writer, Service Usage, IAM service account
    admin/user, and state bucket object admin) provisioned in the maintainer's GCP IaC.
  - GitHub Environment `oauth-proxy` configured with the 7 variables above.
  - OAuth consent screen (External, Production once verified) and Web Application OAuth client
    configured in that project; `client_secret` added out of band as the first Secret Manager
    version (`gcloud secrets versions add`). Rotating `client_secret` requires a Cloud Run redeploy
    so running instances pick up the new `latest` version.
  - DNS CNAME record mapping the verified custom domain to Cloud Run.
  - One-time Google OAuth sensitive-scope verification (hosted privacy policy URL + short unlisted
    demo video showing Sign in with Google and calendar creation).

## Privacy and security disclosure

Per `AGENTS.md` and step one's privacy rule, the new network hosts (`accounts.google.com`,
`www.googleapis.com`, `oauth2.googleapis.com`, and the OAuth proxy domain) are agreed in the
tracking issue before building network code. `README.md` and `SECURITY.md` disclose:
- Connecting **Google Calendar** opens Google's OAuth consent screen and exchanges the OAuth
  authorization code and refresh token through the stateless PrinceLists OAuth proxy (source in
  `infra/proxy/`, stores no tokens, logs no requests, with Cloud Run ingress request logs excluded).
- All calendar events (titles, dates, times, and `obsidian://` links) go directly from Obsidian to
  `https://www.googleapis.com/calendar/v3/...`, never through the proxy.
- PrinceLists requests `calendar.app.created` (read/write events only on PrinceLists' own calendar;
  no event access on any other Google calendar) and `calendar.calendarlist.readonly` (read-only
  calendar names/descriptions at sign-in to locate PrinceLists' calendar).
- The OAuth refresh token stays per device in Obsidian's `secretStorage` (shared across plugins in
  the same vault), never in `data.json`.

## Live verification (2026-12-05)

- **macOS (verified 2026-12-05):** end-to-end sign-in via `window.open(authUrl, '_external')` in
  Brave, automatic redirect through `https://princelists-auth.princeworks.app/oauth/google/callback`
  to `obsidian://princelists-google-auth`, token exchange, secondary calendar creation with
  `calendar.app.created` + `calendar.calendarlist.readonly`, event sync, and **Disconnect → Delete
  calendar** (calendar deletion + token revocation) all succeeded.
- **Remaining before release and Google OAuth public verification:**
  - iOS Safari and Android Chrome sign-in, including both the automatic `obsidian://` redirect and
    the fallback "Open Obsidian" button.
  - Real popup notification delivery (`minutes: 0`) on desktop and mobile Google Calendar apps.
  - Event delete `410` -> `409`/`PUT` revival against the live Google Calendar API.

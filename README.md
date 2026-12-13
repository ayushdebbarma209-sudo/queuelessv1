# Queueless

Queueless is a family health demo with a Node.js API and a React insurance portal. Use fictional records only. MediClaim stores demo claims in the browser and simulates insurer responses.

## Deploy a demo to Vercel

1. For private Vercel Blob authentication, connect a private store to the project, set a production-only sensitive `AUTH_BLOB_KEY` using `openssl rand -hex 32`, and use the generated `BLOB_READ_WRITE_TOKEN`. Keep the key stable. It derives account identifiers and encrypts records. Losing or replacing it makes existing accounts inaccessible. Set the phone client ID and session secret below and omit Supabase variables. Alternatively, create a Supabase project and run [database/auth.sql](database/auth.sql) in its SQL editor. It creates two tables for Queueless accounts and sessions. Existing local JSON accounts stay on your machine.
2. Import the repository root into Vercel. Use the Other preset and Node.js 24. [vercel.json](vercel.json) sets the install command, build, output directory and API routes.
3. For Supabase, set the four variables below for each deployment environment. Use separate Supabase projects and secrets for previews and production.
4. Configure the deployed domain in Phone.email and deploy. Redeploy after changing environment variables.
5. Check `/api/health` for `authReady: true` and `/api/config` for `phoneEmailConfigured: true`. These flags check configuration only. Verify the database and phone integration by signing in, setting an MPIN, reloading, opening Insurance at `/health-claims/`, signing out and signing in again.

| Variable | Value |
| --- | --- |
| `PHONE_EMAIL_CLIENT_ID` | Client ID from Phone.email |
| `SESSION_SECRET` | Stable random secret. Generate one with `openssl rand -hex 32` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only service role key. Keep this out of browser code and Git |

Supabase takes precedence when configured. Missing storage credentials or a short session secret disable sign-in. Optional household and vault syncing requires the separate tables and storage bucket referenced in [server/supabase-client.js](server/supabase-client.js). Leave `SYNC_HEALTH` unset on a fresh project. The auth migration covers only authentication.

## Local development

From the repository root, use Node.js 24 and npm. Copy [.env.example](.env.example) to `.env` only if you do not already have one. Set the phone client ID and session secret. Existing shell variables take precedence over `.env.local` and `.env`.

```sh
npm ci
npm ci --prefix health-claims
npm run build
npm test
npm start
```

Open http://localhost:8000/. Local development uses JSON files under `data/` by default. Set `AUTH_STORE=supabase` to exercise remote authentication. Rebuild after editing MediClaim. The local server serves the main frontend directly from `web/`.

## Project layout

- `web/` contains the main UI, logos and shared navigation styles.
- `health-claims/` contains MediClaim source, tests and its npm lockfile.
- `api/router.js` forwards Vercel requests to the shared API in `server.js`.
- `server/` contains storage and external service clients.
- `scripts/build.js` assembles both frontends in the generated `dist/` directory.
- `tests/` checks API behavior with simulated external services.

## Features

### One-Time Login & Authentication Gate (`#auth-gate`)
- **24-Hour Persistent Session**: Signing in once issues an `HttpOnly` signed cookie (`queueless_sid`) valid for 24 hours, unlocking the app automatically across reloads.
- **Mobile + MPIN Login**: Sign in with a 10-digit mobile number and 4–6 digit numeric MPIN (with password visibility toggle).
- **Phone.email OTP Login**: Opens a morphing pill button (`Sign in With Phone` → spinner → purple `Successful` state) backed by Phone.email's `sign_in_button_v1.js` and `window.phoneEmailListener`.
- **Registration with OTP Verification**: Collects First Name, Last Name, Date of Birth (`YYYY-MM-DD`), 10-digit Mobile Number, and 4–6 digit MPIN, then verifies phone ownership via Phone.email OTP before creating the account.
- **Forgot MPIN**: Resets a registered user's MPIN after verifying phone ownership via Phone.email OTP.

### Main App Views
- **Home**:
  - Bilingual greeting (`Namaste, <Full Name>` / `नमस्ते, <Full Name>`) synced to the signed-in user's profile and computed age.
  - Theme-adaptive Upcoming Hospital Visit card with `Show Check-In QR` (15:00 live countdown pass) and `+ Book Another`.
  - Dynamic **UDID Expiry** and **Matched Scheme** alerts for the active family profile.
  - 2×2 Quick Actions grid (**Book Hospital Visit**, **Reception Check-In QR**, **Encrypted Health Vault**, **Matched Govt Schemes**).
- **Insurance (`/health-claims/`)**:
  - Clicking **Insurance** in the bottom navigation opens the **MediClaim** claims portal on the same origin with a floating `← Back to Queueless` button.
  - Automatically prefills **Name of policy holder**, **Date of birth**, and **Registered mobile number** in memory from `GET /api/auth/autofill` using the active `queueless_sid` session cookie.
- **Vault**:
  - Browse records by category (`All`, `UDID / Disability`, `Prescriptions`, `Reports`, `Insurance`), expand structured metadata, enforce adult self-consent locks, and add new records.
- **Schemes**:
  - Automatically evaluates eligibility for **Ayushman Vay Vandana (70+)**, **UDID Disability Pension & ADIP**, **RBSK & U-WIN**, and **Ayushman Bharat PM-JAY**, plus a **Phase 2: Insurer Claim Verification** preview.
- **Settings**:
  - **One-Time Login Session**: Displays the signed-in user, verification status, inline **Set MPIN** form (if not yet set), and **Logout**.
  - **Text Size**: `A-`, `Reset`, `A+` step buttons, `88%–125%` slider, percentage badge, and live preview.
  - **Look & Feel**: **Reduce Motion** (disables all animations, transitions, hover/swipe transforms, and tab fade delays), **High Contrast**, **Compact Layout**, **Full-Width View**, and **Accent Theme** (`Calm Slate`, `Ocean Blue`), persisted in `localStorage`.
  - **Family Health Account & Consent**: Switch between family members, add new linked members, and manage per-member privacy/consent toggles.
- **Header Controls**:
  - Custom Queueless logo mark and `Space Grotesk` wordmark.
  - Instant `EN | हिन्दी` bilingual language toggle.
  - Minimizable/expandable profile pill (`#active-profile-btn`) with a smooth slide-down family profile switcher (`#profile-drawer`).

---

## Security & Privacy Model

- **MPIN Storage**: MPINs are salted with 16 random bytes (`crypto.randomBytes(16)`) and hashed using `crypto.scryptSync(mpin, salt, 32)`. Verification uses `crypto.timingSafeEqual`.
- **Signed Session Cookies**: Session IDs (`24` random bytes) are stored in Supabase on Vercel or in `data/sessions.json` locally and signed with HMAC-SHA256 (`sid.signature`) in an `HttpOnly; Path=/; SameSite=Lax; Max-Age=86400` cookie.
- **SSRF & Payload Protection**: Phone.email `user_json_url` verification enforces `https:`, checks hostnames against `ALLOWED_PHONE_HOSTS`, applies an `8000ms` request timeout, and caps responses and JSON request bodies at `64 KB`.
- **Scoped Insurance Autofill (`/api/auth/autofill`)**:
  - Requires a valid `queueless_sid` cookie (returns `authenticated: false` otherwise).
  - Rejects `Sec-Fetch-Site: cross-site` requests (`403`) and sets no `Access-Control-Allow-Origin` header.
  - Returns `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, `Vary: Cookie`, and `X-Content-Type-Options: nosniff`.
  - Exposes only `{ name, dateOfBirth, mobile }`—never `id`, `mpinHash`, or session data—and MediClaim keeps prefilled values in React state only (never written to `localStorage` or URL parameters).
- Only frontend assets are copied into the public build.

## API Reference

| Method & Path | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Health check (`{ ok: true, service: "Queueless", version: "1.0.0" }`) |
| `GET /api/config` | Public | Returns `appName`, `phoneEmailClientId`, and `phoneEmailConfigured` |
| `POST /api/setup/phone-email` | Loopback only | Saves `PHONE_EMAIL_CLIENT_ID` to `.env` from localhost |
| `GET /api/auth/session` | Cookie (optional) | Returns `{ authenticated, user }` with sanitized user fields |
| `GET /api/auth/autofill` | Cookie (same-origin) | Returns `{ authenticated, autofill: { name, dateOfBirth, mobile } }` |
| `POST /api/auth/verify-phone` | Public | Verifies Phone.email `user_json_url`, upserts user, and sets `queueless_sid` |
| `POST /api/auth/login-mpin` | Public | Authenticates 10-digit `phoneNumber` + `mpin` and sets `queueless_sid` |
| `POST /api/auth/register` | Public | Registers user (`firstName`, `lastName`, `dob`, `phoneNumber`, `mpin`, `user_json_url` required on Vercel) |
| `POST /api/auth/set-mpin` | Cookie required | Sets or updates the authenticated user's 4–6 digit MPIN |
| `POST /api/auth/reset-mpin` | Public | Resets MPIN using Phone.email `user_json_url` + `newMpin` |
| `POST /api/auth/logout` | Cookie | Revokes the active session and clears `queueless_sid` |
| `POST /api/claims` | Public | Demo MediClaim dispatch receipt endpoint (`202` JSON with reference ID) |

---

## Demo Scope & Notes

- By default in local development, accounts and active sessions persist in JSON files (`data/users.json` and `data/sessions.json`); no external database is required.
- Family profiles, hospital slots, vault documents, scheme rules, and `POST /api/claims` responses are demonstration data and do not contact live hospital, ABDM, or insurer systems.

## Fictional document and Gemini research demo

The Home page's **Preview samples** button opens a consent panel inside Queueless. It creates only fictional document fields. The signed-in Queueless session is reused, so there is no second login. This does not connect to a real DigiLocker account or retrieve real documents.

After previewing samples, a separate checkbox permits sending those fictional fields to Gemini for government-scheme research. The main `server.js` loads `GEMINI_API_KEY` and optional `GEMINI_MODEL` from this project's `.env` at startup. The key stays server-side. Restart `npm start` after changing `.env`. Google Search grounding is attempted with `gemini-3.5-flash` by default. When Google Search quota is unavailable, the flow uses a limited saved PM-JAY reference. Results are guidance for further verification, not eligibility decisions.

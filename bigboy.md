# Queueless + MediClaim — Full Feature & Endpoint Architecture Breakdown

This document maps every user-facing feature in **Queueless** (`web/`) and **MediClaim** (`health-claims/`) to the exact backend routes in `server.js`, storage layers (`server/auth-store.js`, `server/supabase-client.js`), external integrations (`Phone.email`, `Gemini API`, `Supabase`), and browser state.

---

## 1. System Topology & Routing Architecture

Queueless runs two frontends on the **same origin** backed by a single Node.js HTTP API:

| Layer | Local Development (`npm start`) | Vercel Production (`vercel.json`) |
| --- | --- | --- |
| **API Dispatch** | `server.js` (`http.createServer` on `127.0.0.1:8000`) routes `/api/*` to `dispatchApi` | `vercel.json` rewrites `/api/:path*` → `/api/router?route=:path*`; `api/router.js` sets `QUEUELESS_HOSTED=1` and calls `dispatchApi` |
| **Main App (Queueless)** | Served directly from `web/` (`index.html`, `app.js`, `data.js`, `styles.css`, `navigation.css`) | `scripts/build.js` copies `web/` into `dist/` |
| **Insurance Portal (MediClaim)** | Served from `health-claims/dist/client/` at `/health-claims` and `/health-claims/*` | `scripts/build.js` copies `health-claims/dist/client` into `dist/health-claims`; `vercel.json` rewrites `/health-claims` → `/health-claims/index.html` |
| **Auth & Session Store** | Local JSON files in `data/users.json` & `data/sessions.json` (unless `AUTH_STORE=supabase`) | Supabase REST (`queueless_users` & `queueless_sessions` via `server/auth-store.js`) |
| **Health Sync Store** | Enabled when `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` are configured (`syncHealth = true` locally; requires `SYNC_HEALTH=true` when `remoteAuth` is active) | Disabled unless `SYNC_HEALTH=true` and Supabase credentials are set |

### Global API Guards in `server.js`
1. **Response Security Headers (`sendJson`)**: Every JSON response sets `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, `Vary: Cookie`, and `X-Content-Type-Options: nosniff`.
2. **Configuration Gate (`authReady`)**: When running in hosted mode or `AUTH_STORE=supabase`, `authReady` requires `SESSION_SECRET` (length ≥ 32) and Supabase configuration. If `authReady` is `false`, every route **except** `GET /api/health`, `GET /api/config`, `POST /api/setup/phone-email`, and `POST /api/claims` returns `503`.
3. **Graceful Health-Sync Degradation (`syncHealth`)**: All health-sync endpoints (`/api/vault`, `/api/integrations`, `/api/family/members`, `/api/consents`, `/api/appointments`) require a valid session cookie (`401` otherwise), then check `syncHealth`. When `syncHealth` is `false`, they safely return `200` with `{ supabase: false, ... }` so the frontend continues working with local in-memory/browser state.

---

## 2. Complete Endpoint Inventory

| Method & Path | Auth / Gate | Frontend Caller(s) | Backend Handler & Storage/External Calls |
| --- | --- | --- | --- |
| `GET /api/health` | Public | Manual / deployment health check | Returns `{ ok, service, version, authReady, supabase: { configured, url, anonKeyConfigured } }` |
| `GET /api/config` | Public | `web/app.js` (`init`) | Returns `appName`, `phoneEmailClientId`, `phoneEmailConfigured`, `authReady`, `supabase` public config |
| `POST /api/setup/phone-email` | Loopback only (`!hosted && isLoopbackRequest`) | `web/app.js` (`bindClientIdSetupForm`) | Validates `clientId` (`^[a-zA-Z0-9_-]{6,80}$`), writes `PHONE_EMAIL_CLIENT_ID` to `.env`, updates runtime var |
| `GET /api/auth/session` | Optional cookie (`queueless_sid`) | `web/app.js` (`init`) | Verifies HMAC-signed `sid`, loads user via `store.sessionUser` + `store.findUser`, returns `{ authenticated, user }` (sanitized) |
| `GET /api/auth/autofill` | Cookie + same-origin (`Sec-Fetch-Site !== "cross-site"`) | `health-claims/src/views/Apply.tsx` (`useEffect`) | Returns `{ authenticated, mockPolicySlot, autofill: { name, dateOfBirth, mobile } }` using `data/mock-policy-holders.json` for `mockPolicySlot` |
| `POST /api/auth/verify-phone` | Public | `web/app.js` (`window.phoneEmailListener` when `phonePurpose === "login"`) | Validates `user_json_url` via HTTPS + `ALLOWED_PHONE_HOSTS`, upserts user, creates 24h `queueless_sid` cookie, optionally calls `supabase.ensureHouseholdForUser` |
| `POST /api/auth/login-mpin` | Public | `web/app.js` (`#auth-login-form` submit) | Normalizes 10-digit phone, checks `scrypt` MPIN hash (`crypto.timingSafeEqual`), creates 24h `queueless_sid` cookie, optionally calls `supabase.ensureHouseholdForUser` |
| `POST /api/auth/register` | Public (`user_json_url` required when `remoteAuth` is true) | `web/app.js` (`window.phoneEmailListener` when `phonePurpose === "register"`) | Verifies Phone.email URL (if provided), validates `firstName`, `dob`, `mpin` (4–6 digits), checks duplicate MPIN (`409`), hashes MPIN with `scrypt`, saves user, creates 24h session, optionally calls `ensureHouseholdForUser` |
| `POST /api/auth/set-mpin` | Cookie required (`401`) | `web/app.js` (`#settings-set-mpin-form` submit) | Validates 4–6 digit MPIN, hashes and saves `mpinHash` for the authenticated user |
| `POST /api/auth/reset-mpin` | Public (requires `user_json_url`) | `web/app.js` (`window.phoneEmailListener` when `phonePurpose === "reset_mpin"`) | Verifies Phone.email `user_json_url`, finds existing user by phone (`404` if missing), hashes and saves `newMpin` |
| `POST /api/auth/logout` | Optional cookie | `web/app.js` (`#settings-logout-btn` click) | Deletes session via `store.logout(sid)` and clears `queueless_sid` (`Max-Age=0`) |
| `POST /api/demo/documents` | Cookie required (`401`) | `web/app.js` (`#schemes-doc-create` & `runSchemeResearchFlow`) | Validates `consent === true` and 1–6 unique category IDs; returns synthetic fictional fields (never calls DigiLocker) |
| `POST /api/schemes/research` | Cookie required (`401`) | `web/app.js` (`runSchemeResearchFlow`) | Validates `consent === true` and fictional `profile` fields; calls `researchSyntheticSchemes` (`server/gemini-research.js`) with Gemini Interactions API + Google Search grounding + `.gov.in`/`.nic.in` source filter |
| `POST /api/claims` | Public (bypasses `authReady` gate) | `tests/api.test.js` (and documented MediClaim dispatch endpoint) | Validates `insurerCode`, `policyNo`, `amount` (`0 < amount <= 50,000,000`); returns `202` demo dispatch receipt (`DSP-...`) |
| `GET /api/vault` | Cookie required (`401`) | `web/app.js` (`hydrateFromSupabase`) | Ensures household (`ensureHouseholdForUser`), lists rows in `documents`, generates 300s signed URLs from Supabase Storage bucket `health-documents` |
| `POST /api/vault` | Cookie required (`401`) | `web/app.js` (`#rec-upload-save-btn` click) | Parses up to 22 MB JSON body / 15 MB decoded file; uploads binary to `health-documents/{householdId}/{id}.{ext}` and inserts row in `documents` |
| `GET /api/integrations` | Cookie required (`401`) | `web/app.js` (`hydrateFromSupabase`) | Ensures household, queries `identity_connections` for `ctx.memberId` |
| `POST /api/integrations` | Cookie required (`401`) | `web/app.js` (`syncIntegrationToSupabase` from DigiLocker / ABHA modals) | Validates `provider` (`digilocker_demo`, `digilocker_official`, `abdm`, `other`), upserts `identity_connections` row |
| `POST /api/family/members` | Cookie required (`401`) | `web/app.js` (`#save-member-btn` in `openAddMemberModal`) | Ensures household, inserts into `household_members` with `full_name`, `date_of_birth`, `abha_number` |
| `POST /api/consents` | Cookie required (`401`) | `web/app.js` (`[data-consent-profile]` change in Settings) | Ensures household, inserts consent audit row into `consents` (`purpose`, `status`, `scope`) |
| `POST /api/appointments` | Cookie required (`401`) | `web/app.js` (`#confirm-booking-btn` in `openBookingModal`) | Ensures household, inserts encounter row into `encounters` (`hospital_name`, `queueless_visit_token`, `abha_number`, `clinical_summary`) |

---

## 3. Feature-by-Feature Breakdown & Endpoint Wiring

### Feature 1: App Bootstrap, Configuration & Local Phone.email Setup
- **UI & Entry**: `web/index.html` (`#phone-shell.auth-checking`) → `web/app.js` `init()`.
- **How it connects**:
  1. `init()` loads local UI preferences (`queueless_ui_prefs_v1`) and cached integration flags (`queueless_integrations_v1`) from `localStorage` and applies theme/font/motion classes immediately.
  2. Calls `GET /api/config` to populate `state.authConfig` (`phoneEmailClientId`, `phoneEmailConfigured`, `authReady`, `supabase`).
  3. Calls `GET /api/auth/session` with `credentials: "same-origin"`.
     - If `authenticated: true`, calls `enterAppWithUser(session.user)` to unlock `#phone-shell`, render the target tab (from `location.hash` or `"home"`), and trigger `hydrateFromSupabase()`.
     - If `authenticated: false`, calls `lockToAuthGate("login")` to reveal `#auth-gate`.
  4. **Localhost Phone.email Setup**: If `phoneEmailClientId` is empty when a user opens OTP login, registration, or MPIN reset, `renderClientIdSetupBlock()` prompts for the Client ID and submits to `POST /api/setup/phone-email`. `server.js` verifies `isLoopbackRequest(req)` and `!hosted` (`403` otherwise), saves `PHONE_EMAIL_CLIENT_ID` into `.env`, and mounts the Phone.email widget immediately.

---

### Feature 2: One-Time Authentication, MPIN & 24-Hour Persistent Sessions
- **UI & Entry**: `#auth-gate` (`#auth-view-login`, `#auth-view-register`), OTP & Reset MPIN modals, and Settings Account card (`#settings-logout-btn`, `#settings-set-mpin-form`).
- **Security Primitives (`server.js`)**:
  - **Session Cookie**: `queueless_sid` contains `<24-byte-hex-sid>.<hmac-sha256>`, signed with `SESSION_SECRET`, set with `HttpOnly; Path=/; SameSite=Lax; Max-Age=86400` (plus `Secure` when `hosted` is true).
  - **MPIN Hashing**: 16-byte random salt + `crypto.scryptSync(mpin, salt, 32)` stored as `salt:derivedHex`, verified with `crypto.timingSafeEqual`.
  - **Phone.email SSRF Guard (`fetchUserFromPhoneEmail`)**: Enforces `https:`, validates hostname against `ALLOWED_PHONE_HOSTS` (default `user.phone.email`), applies an `8000ms` timeout, and caps response size at `64 KB`.
- **Connected Flows**:
  1. **Mobile + MPIN Login**: `#auth-login-form` submits `POST /api/auth/login-mpin` (`{ phoneNumber, mpin }`). On success, issues `queueless_sid`, optionally runs `supabase.ensureHouseholdForUser(user)`, and enters the app.
  2. **One-Time Phone.email OTP Login**: `#auth-otp-btn` opens `openOtpModal()` (`state.phonePurpose = "login"`), dynamically loads `https://www.phone.email/sign_in_button_v1.js`, and triggers `#btn_ph_login`. Phone.email invokes `window.phoneEmailListener(userObj)` with `user_json_url`, which posts to `POST /api/auth/verify-phone`. Server fetches verified phone/name, upserts the user, issues `queueless_sid`, plays the morphing button animation (`playPhoneButtonSuccess`), and enters the app.
  3. **New Account Registration**: `#auth-register-form` collects `firstName`, `lastName`, `dob` (`DD-MM-YYYY` input synced with native date picker, normalized to `YYYY-MM-DD`), and `mpin`. Submitting launches Phone.email (`state.phonePurpose = "register"`). On OTP completion, `window.phoneEmailListener` sends `{ firstName, lastName, dob, mpin, user_json_url }` to `POST /api/auth/register`, creating the user (`201`), setting `queueless_sid`, and entering the app.
  4. **Forgot / Reset MPIN**: `#auth-forgot-btn` opens `openForgotMpinModal()` (`state.phonePurpose = "reset_mpin"`). After entering `newMpin` and completing Phone.email OTP, `window.phoneEmailListener` posts `{ user_json_url, newMpin }` to `POST /api/auth/reset-mpin`, updating `mpinHash`.
  5. **Post-Login Set MPIN**: If a user signed in via OTP without an MPIN (`!authUser.hasMpin`), Settings renders `#settings-set-mpin-form`, which posts `{ mpin }` to `POST /api/auth/set-mpin`.
  6. **Sign Out**: `#settings-logout-btn` calls `POST /api/auth/logout`, deletes the session record in `store.logout(sid)`, clears `queueless_sid`, and calls `lockToAuthGate("login")`.

---

### Feature 3: Home Dashboard, Bilingual Toggle & Family Profile Switcher
- **UI & Entry**: `renderHome()` in `web/app.js`, sticky header in `web/index.html` (`#header-lang-switch`, `#active-profile-btn`, `#profile-drawer`).
- **How it works & connects**:
  - **User Profile Sync**: `syncSignedInProfile(user)` maps the signed-in user's `firstName`, `lastName`, and computed age from `dob` onto `DATA.profiles` (`p_self`).
  - **Bilingual (`EN | हिन्दी`)**: Header switch (`[data-header-lang]`) and auth screen button (`#auth-lang-btn`) toggle `state.lang` between `"en"` and `"hi"`, persist to `localStorage` (`queueless_ui_prefs_v1`), update `[data-i18n]` elements via `DATA.i18n`, and re-render the current view.
  - **Family Profile Switcher**: Clicking `#active-profile-btn` toggles `#profile-drawer`, listing `DATA.profiles` (Self, Adult Spouse, Dependent Child, Elderly Father, plus any added members). Switching updates `state.activeProfileId` and re-renders Home, Vault, Schemes, and Bookings for that member.
  - **Home Cards**:
    - **Upcoming Visit Panel**: Shows the active member's next unchecked-in appointment from `DATA.appointments` with `Show check-in QR` (`[data-open-qr]`) and `+ Book another visit` (`[data-goto="book"]`).
    - **Health Services List**: Quick navigation cards to **Vault** (`vault`), **Insurance** (`insurance` → navigates to `/health-claims/`), and **Schemes** (`schemes`).
    - **Persistent Connection Banners**: Displays live connection status for **DigiLocker** and **ABHA (ABDM Health ID)** for the active profile, opening `openIntegrationModal`.

---

### Feature 4: Digital Health Connections (DigiLocker & ABHA / ABDM)
- **UI & Entry**: Home persistent notification cards (`[data-connect-integration="digilocker" | "abha"]`) → `openIntegrationModal(kind)`.
- **How it connects**:
  1. **Hydration on Sign-In**: `hydrateFromSupabase()` calls `GET /api/integrations`. If `supabase: true`, it maps `digilocker_official` / `digilocker_demo` and `abdm` rows in `identity_connections` onto `p_self` in `state.integrationsByProfile` and saves to `localStorage` (`queueless_integrations_v1`).
  2. **Connecting / Disconnecting**:
     - **DigiLocker**: Collects mobile/Aadhaar handle + read-only consent checkbox, updates `state.integrationsByProfile`, and calls `POST /api/integrations` with `{ provider: "digilocker_official", connected: true/false, providerSubject: handle, scopes: ["documents.read"] }`.
     - **ABHA (ABDM)**: Collects 14-digit ABHA number + `@abdm` address + consent checkbox, updates local state, and calls `POST /api/integrations` with `{ provider: "abdm", connected: true/false, providerSubject: abhaId, scopes: ["abdm.health_records"], metadata: { abhaAddress } }`.
  3. **Backend (`server.js` + `server/supabase-client.js`)**: `upsertIdentityConnection` resolves the user's `household_members` ID via `ensureHouseholdForUser` and inserts or patches `identity_connections`.

---

### Feature 5: Hospital Appointment Booking & One-Time Tokenized QR Check-In
- **UI & Entry**: `renderBook()`, `openBookingModal(hospitalId, slot)`, and `openQrCheckInModal(aptId)`.
- **How it connects**:
  1. **Discovery & Filtering**: Searches `DATA.hospitals` by name, city, or specialty (`#hospital-search-input`) and filters by `all`, `nearby` (`<= 5 km`), `pmjay`, or `govt` (`[data-hfilter]`).
  2. **Booking Confirmation**: Clicking any slot (`[data-book-hospital][data-book-slot]`) opens `openBookingModal`, letting the user choose a specialty and pre-attach the active member's Vault records.
  3. **Backend Persistence**: Confirming (`#confirm-booking-btn`) generates a visit token (`QL-OTK-XXXX-DL`), prepends to `DATA.appointments`, and—when `isSupabaseSyncEnabled()`—calls `POST /api/appointments` (`{ hospitalName, visitToken, abhaNumber, clinicalSummary: { specialty, slot, attachedRecords } }`), which inserts a row into Supabase's `encounters` table via `supabase.createEncounter`.
  4. **One-Time QR Check-In**: Immediately opens `openQrCheckInModal`, which generates a deterministic 21×21 SVG QR matrix (`generateQrSvg`) seeded with `ticketCode:abhaId:timestamp`, runs a live `15:00` countdown timer (`state.qrSecondsRemaining = 900`), lists consent-scoped fields shared on scan, and provides `#simulate-scan-btn` to mark `apt.checkedIn = true` and simulate issuing `#OPD-14`.

---

### Feature 6: Encrypted Health Vault & Document Uploads
- **UI & Entry**: `renderVault()` and `openAddRecordModal()`.
- **How it connects**:
  1. **Adult Self-Consent Lock**: If `p.selfManaged && !p.accessGrantedByOwner` (e.g., `Meera Sharma`), `renderVault()` hides all records and displays a lock card with `#request-adult-access-btn` to simulate approval.
  2. **Category Filtering & Collapsibles**: Filters `DATA.vaultRecords` by `all`, `disability`, `prescription`, `report`, or `insurance` (`[data-vfilter]`); `enhanceCollapsibles()` turns each record's metadata grid into an accessible expandable panel.
  3. **Hydration (`GET /api/vault`)**: On login, `hydrateFromSupabase()` fetches `GET /api/vault`. `server.js` calls `supabase.ensureHouseholdForUser` + `supabase.listVaultDocuments`, returning rows from `documents` paired with 5-minute (`300s`) signed URLs from Supabase Storage bucket `health-documents`. Records are unshifted into `DATA.vaultRecords` with image/PDF preview embeds.
  4. **Adding Records (`openAddRecordModal`)**:
     - **Photos / PDF Picker** (`#rec-photos-input`): Stages up to 20 files.
     - **Live Camera Capture** (`#upload-from-camera-btn`): Opens `navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } })`, captures frames via `<canvas>.toBlob()` into `File` objects, or falls back to `#rec-camera-fallback-input`.
     - **Upload Persistence (`POST /api/vault`)**: `#rec-upload-save-btn` creates local object-URL previews immediately and—if `isSupabaseSyncEnabled()`—converts the primary file to base64 (`fileToBase64`) and posts `{ title, docType, inputMethod, pageCount, mimeType, originalFilename, fileBase64 }` to `POST /api/vault`. `server.js` enforces a `22 MB` JSON limit and `15 MB` decoded binary limit, uploads to `health-documents/{householdId}/{uuid}.{ext}`, and inserts the metadata row into `documents` (rolling back the storage object on DB failure).
     - **Manual Structured Entry**: `#toggle-manual-record-btn` reveals manual fields (`#save-record-btn`) stored in `DATA.vaultRecords` in memory.

---

### Feature 7: Government Schemes, Fictional Document Demo & Gemini AI Research
- **UI & Entry**: `renderSchemes()` with 5 sub-tabs (`[data-schemes-tab]`):
  1. **`research` (Suggestions & research)**:
     - User checks 1–6 categories (`DEMO_DOC_OPTIONS`: `aadhaar`, `pan`, `ration`, `bpl`, `disability`, `voter`), checks sample consent (`#schemes-doc-consent`), and clicks `#schemes-doc-create` → `POST /api/demo/documents`. Server requires an authenticated session (`401` otherwise) and `consent === true`, returning fictional sample fields (`synthetic: true`) without touching DigiLocker.
     - User checks Gemini consent (`#schemes-gemini-consent`) and clicks `#schemes-gemini-research` → `runSchemeResearchFlow()` (auto-creates sample docs if needed, merges their `parsedJson` into `profile`, and posts `{ profile, consent: true }` to `POST /api/schemes/research`).
     - **Gemini Pipeline (`server/gemini-research.js`)**:
       - Validates that `GEMINI_API_KEY` is configured (`503` if not) and every profile value contains `"(fictional"` (`400` otherwise).
       - Deduplicates in-flight requests (`pendingResearch`), caches `200` results for 15 minutes (`recentResearch`), and enforces global `429` cooldown (`geminiCooldownUntil`).
       - Calls `https://generativelanguage.googleapis.com/v1beta/interactions` (default model `gemini-3.5-flash`) with `tools: [{ type: "google_search" }]`.
       - On `429` quota error for Google Search grounding, automatically retries once without search grounding (`fallbackUsed = true`) constrained to a saved NHA PM-JAY senior-citizen PDF reference.
       - Strictly filters returned `sources` to `https:` URLs on `gov.in` / `*.gov.in` / `nic.in` / `*.nic.in` (`officialSources`), discarding any result without verified official links.
  2. **`matched` (Matched for you)**: Runs `evaluateSchemesForProfile(p)` in `web/app.js` against `p.age` and `DATA.vaultRecords` to evaluate **Ayushman Vay Vandana (70+)**, **UDID Disability Pension & ADIP** (`>= 40%` disability), **RBSK & U-WIN** (`age < 18`), and **Ayushman Bharat PM-JAY**.
  3. **`govt` (Govt & state schemes)**: Renders 9 national & state schemes (CGHS, ESIC, ECHS, RELHS, Gopabandhu Jan Arogya Yojana, Swasthya Sathi, MJPJAY, CMCHIS, MAAY) from `DATA.additionalSchemes`.
  4. **`plans` (Insurance plan types)**: Renders 7 private/group health insurance categories from `DATA.additionalSchemes`.
  5. **`verification` (Visit verification)**: Lists `DATA.appointments` and opens `openInsurerVerifyModal(aptId)` to simulate NHCX / Insurer cryptographic ticket verification against Hospital HFR ID & ABHA ID.

---

### Feature 8: Family Profiles, Consent Management & Display Settings
- **UI & Entry**: `renderSettings()` and `openAddMemberModal()`.
- **How it connects**:
  - **Display & Accessibility Preferences** (`localStorage` key `queueless_ui_prefs_v1`):
    - Text Size (`A-`, `Reset`, `A+`, slider `88%–125%` → CSS `--font-scale`).
    - Toggles: **Reduce Motion** (`body.reduce-motion`), **High Contrast** (`body.high-contrast`), **Compact Layout** (`body.compact-ui`), **Full-Width View** (`#phone-shell.expanded`), and **Accent Color** (`Calm Slate`, `Ocean Blue` → `body.dataset.theme`).
  - **Add Family Member**: `#add-member-btn` opens `openAddMemberModal()`. Submitting appends to `DATA.profiles`, switches `state.activeProfileId`, and—if `isSupabaseSyncEnabled()`—posts `{ fullName, abhaNumber }` to `POST /api/family/members` (`supabase.addFamilyMember` → `household_members`).
  - **Per-Member Consent Toggles**: For non-self-managed profiles, toggling `qrReception`, `doctorVault`, `schemeMatching`, or `insurerVerify` (`[data-consent-profile]`) updates `prof.consent` and—if `isSupabaseSyncEnabled()`—posts `{ purpose, status: "granted" | "revoked", scope: { profileName } }` to `POST /api/consents` (`supabase.upsertConsent` → `consents`).

---

### Feature 9: MediClaim Insurance Portal (`/health-claims/`) & Scoped Autofill Bridge
- **Navigation Bridge**:
  - Clicking **Insurance** in Queueless's bottom nav (`switchTab("insurance")`) or Home's Insurance service link calls `window.location.assign("/health-claims/")`.
  - MediClaim's `health-claims/src/components/Nav.tsx` uses shared `/navigation.css` and links back to `/` (Home), `/#vault` (Vault), `/#schemes` (Schemes), and `/#settings` (Settings).
- **MediClaim Hash Routes (`health-claims/src/App.tsx` + `lib/router.ts`)**:
  - `#/` (`Home.tsx`): Insurance landing page with quick actions to `#/apply`, `#/track`, `#/insurers`, `#/scheme`, and `#/desk`.
  - `#/apply` (`Apply.tsx`): 3-step policy verification wizard (`Identity` → `One-time code` → `Policy match`):
    1. **Scoped Autofill (`GET /api/auth/autofill`)**: On mount, `Apply.tsx` fetches `/api/auth/autofill` with `credentials: "same-origin"` and `cache: "no-store"`. `server.js` blocks `Sec-Fetch-Site: cross-site` (`403`), reads `queueless_sid`, checks `data/mock-policy-holders.json` for `mockPolicySlot`, and returns **only** `{ name, dateOfBirth, mobile }` (never `id`, `mpinHash`, or session data). `Apply.tsx` stores prefilled fields strictly in React state (`draft` + `autofilledRef`), never `localStorage` or URL params. If `mockPolicySlot` is set, selecting any insurer populates `SH/2024/0088231` and constructs a matching mock policy for verification.
    2. **Identity Match & Demo OTP (`lib/claims.ts`)**: `verifyIdentity()` checks insurer, policy number, normalized holder name, exact `YYYY-MM-DD` DOB, and last 4 digits of the 10-digit mobile against `reference.ts` `policies` (plus the session mock policy if present). Passing generates a 6-digit in-browser OTP (`createOtp`, 5-minute TTL, max 3 attempts) shown in a yellow "Demo inbox" box, then `checkOtp()` unlocks Step 2 (**Policy match**) displaying masked Aadhaar and remaining cover.
  - `#/track` & `#/track/:id` (`Track.tsx`): Looks up claims in `localStorage` (`mediclaim.claims.v1` via `lib/store.ts`, seeded with 3 sample claims) by claim ID + last 4 mobile digits and renders the 5-stage `Stepper` (`submitted` → `verifying` → `insurer_review` → `approved` → `settled`, or `rejected`).
  - `#/desk` (`Desk.tsx`): Insurer back-office view over `mediclaim.claims.v1` in `localStorage` to filter by status, advance claims stage-by-stage (`updateClaim`), or reject claims.
  - `#/insurers` (`Insurers.tsx`): Searchable, filterable, sortable directory of 31 Indian health insurers (`reference.ts`) with FY 2024-25 net earned premium, claims incurred, and ICR%.
  - `#/scheme` (`Scheme.tsx`): Ayushman Bharat PM-JAY overview, benefits, eligibility groups, application steps, 8 sample HBP packages, and searchable list of 12 sample hospitals.
- **Note on `POST /api/claims`**: `server.js` exposes `POST /api/claims` (returning `202` with a `DSP-...` demo dispatch receipt and `slaHours: 24`, verified by `tests/api.test.js`), while the current 3-step `Apply.tsx` stops at **Policy match** and does not submit a new claim to `POST /api/claims`.

---

## 4. End-to-End Architecture & Endpoint Connection Diagram

```mermaid
flowchart LR
  subgraph Client["Browser (Same Origin)"]
    WEB["Queueless SPA (web/app.js)"]
    MC["MediClaim Portal (health-claims/src)"]
    LS["localStorage (prefs, integrations, mediclaim.claims.v1)"]
  end

  subgraph API["Node.js API (server.js / api/router.js)"]
    CFG["/api/health, /api/config, /api/setup/phone-email"]
    AUTH["/api/auth/* (session, login-mpin, verify-phone, register, set-mpin, reset-mpin, logout)"]
    AUTO["/api/auth/autofill"]
    DEMO["/api/demo/documents & /api/schemes/research"]
    HEALTH["/api/vault, /api/integrations, /api/family/members, /api/consents, /api/appointments"]
    CLAIMS["/api/claims"]
  end

  subgraph Backends["Storage & External Services"]
    ASTORE["Auth Store (data/*.json OR Supabase queueless_users/sessions)"]
    PE["Phone.email HTTPS Verification"]
    GEM["Gemini Interactions API + Google Search"]
    SUPA["Supabase Health Schema + Storage (health-documents)"]
  end

  WEB --> CFG
  WEB --> AUTH
  WEB --> DEMO
  WEB --> HEALTH
  WEB <--> LS
  MC --> AUTO
  MC <--> LS
  CLAIMS -. "tested via tests/api.test.js" .-> API

  AUTH --> ASTORE
  AUTH --> PE
  AUTH --> SUPA
  AUTO --> ASTORE
  DEMO --> GEM
  HEALTH --> SUPA
```

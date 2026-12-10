# Klikilig

**Magkalayo man, isang klik lang.** A private online photo booth for two people in different places. Two people take photos together, each writes a secret note, and they turn the finished postcard over together.

Stack: Next.js 16 (App Router) on Vercel · Supabase Auth, Postgres (RLS) and private Realtime · WebRTC (peer-to-peer video and data) · Canvas filters · Three.js effects and postcard.

---

## 1. Run it locally (Windows PowerShell)

Requires Node.js 22 or newer (CI uses 24) and npm.

```powershell
cd C:\path\to\klikilig
npm ci
Copy-Item .env.example .env.local
notepad .env.local          # fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
npm run dev                 # http://localhost:3000
```

Checks:

```powershell
npm run lint
npm run typecheck
npm test                    # unit tests + the real migration run in PGlite (no Docker needed)
npm run build
npx playwright install chromium
npm run test:e2e            # builds must exist: runs `npm run start` on port 3100
npm run check               # lint + typecheck + test + build
```

> The camera needs a secure origin. `http://localhost` counts as secure. To test from a phone on your LAN, use the deployed HTTPS site or an HTTPS tunnel.

## 2. Supabase setup

### 2.1 Apply the migration

Check that you are linked to the intended project **before** pushing. Migrations are never run by the app build.

```powershell
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase projects list            # confirm the ● linked project is the one you mean
npx supabase db push                  # applies supabase/migrations/*.sql
```

(Alternative: paste `supabase/migrations/20261209000001_klikilig_core.sql` into the SQL editor of a fresh project.)

### 2.2 Authentication → URL Configuration

| Field | Value |
|---|---|
| Site URL | `https://YOUR-PRODUCTION-DOMAIN` |
| Redirect URLs | `https://YOUR-PRODUCTION-DOMAIN/auth/confirm/**` |
| | `http://localhost:3000/auth/confirm/**` |
| | Preview (optional, deliberate): `https://klikilig-git-*-YOUR-TEAM.vercel.app/auth/confirm/**` |

### 2.3 Authentication → Emails (templates)

Paste the HTML from `supabase/templates/`. The links they must contain:

| Template | Subject | Link `href` |
|---|---|---|
| Confirm signup | Confirm your Klikilig account | `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email` |
| Reset password | Reset your Klikilig password | `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` |

Keep **Confirm email** enabled (Authentication → Providers → Email).

### 2.4 How email confirmation works (the Android/Gmail fix)

**What was going wrong.** With Supabase's default template, the link goes to Supabase, which then redirects to the **Site URL** (`/`). This happens whenever the app's redirect isn't allow-listed, or when PKCE can't complete because Gmail opened the link in a different browser. The result arrives as `?code=…` or `#error_code=…`, and nothing on `/` reads it, so the user saw the public landing page with no explanation.

**The flow now** (one strategy: `token_hash`, verified server-side):

1. Signup sends `emailRedirectTo = <origin>/auth/confirm/<intent>`. The intent is `dashboard`, `create` or `invite` and contains no secrets.
2. The email link is `<origin>/auth/confirm/<intent>?token_hash=…&type=email`.
3. `src/lib/auth-confirm.ts` calls `verifyOtp({ token_hash, type })` on the server, writes the session cookies on the redirect response, and chooses the destination:

| Situation | Destination |
|---|---|
| Verified, normal signup | `/dashboard?verified=1` → "Email verified. Welcome to Klikilig!" |
| Verified, signup started from Create a room | `/create?verified=1`: the saved form is restored once |
| Verified, signup started from an invite | `/invite?verified=1`: the invitation review; the user still taps **Join this room** |
| Invite continuation missing (link opened in another browser) | `/invite`: "reopen the invitation link your person sent you — it still works" |
| Verified but no session (PKCE verifier missing) | `/login?verified=1` → "Email verified. Log in to continue." |
| Expired link | `/auth/status?state=expired`, with a working "Send a new confirmation email" |
| Invalid or used link, already signed in | Continues with the existing session (`notice=signed-in`) |
| Invalid link, not signed in | `/auth/status?state=invalid`, offering log in or resend (success is never claimed) |
| Password recovery | `/auth/confirm/recovery` → `/reset-password` (separate flow) |

Safety nets for old templates and misconfiguration:

- `src/proxy.ts` forwards `/?code=…` or `/?token_hash=…` to `/auth/confirm`.
- `AuthFragmentHandler` turns `#error_code=otp_expired` into the recovery page.

Raw URLs, codes, tokens and passwords are never logged.

### 2.5 Google sign-in

The "Continue with Google" button (log in, sign up and the invitation page) is off until Google is enabled in Supabase. Until then, clicking it returns to the login page with "Google sign-in didn't finish".

1. **Google Cloud console → Google Auth Platform → Clients → Create client**, type **Web application**.
   - Authorized JavaScript origins: `https://YOUR-PRODUCTION-DOMAIN` (and `http://localhost:3000` while developing).
   - Authorized redirect URIs: the **Callback URL** shown on Supabase's Google provider page (`https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`).
   - Branding: set the app name **Klikilig** and logo so the consent screen doesn't show the project ID.
2. **Supabase → Authentication → Sign In / Providers → Google**: enable it and paste the Client ID and Client Secret.
3. **Supabase → Authentication → URL Configuration**: the `/auth/confirm/**` redirect URLs from 2.2 already cover Google. Nothing new to add.
4. Apply the new migration (`npx supabase db push`). It gives Google accounts their real name (`full_name`) instead of a blank display name.

How it works: the button calls `signInWithOAuth` with `redirectTo = <origin>/auth/confirm/<intent>?via=google`. That's the same handler as the email links, so the PKCE code exchange, the pending-invitation and "Create a room" continuations, and the `next` page all work unchanged. Cancelled or failed Google sign-ins go to `/login?error=google`. In Messenger/Instagram in-app browsers, which Google blocks, the button is replaced by an "Open in browser" hint.

If someone signs in with Google using the same email as an existing email/password account, Supabase links the two (the email is verified by Google).

## 3. Invitations

- **Link shape:** `https://YOUR-DOMAIN/invite#<43-char opaque token>`. Only its SHA-256 digest is stored (`room_invites.token_digest`), and the fragment is never sent in HTTP requests, logs or `Referer` headers.
- **Previews never consume the seat:** opening the page, link previews, QR scans, signing in and verifying email do not use up the invitation. Only `accept_invite` does, which redeems the invite and claims the guest seat in one transaction.
- **Surviving login/signup:** the token is held in a short-lived **HttpOnly cookie** (`kl_continue`, 1 hour). It never appears in auth return URLs. The fragment is cleared only after that cookie is set (except in Messenger/Instagram in-app browsers, so "Open in browser" still carries it).
- **Recovering the link after a refresh:** the host's own device remembers the link it created (`localStorage`). On another device the host is offered **Create replacement link**. Nothing is ever silently replaced.
- **Social previews are generic:** the logo plus "You're invited to a private photo booth." Previews never include names, titles, mode or photos.

## 4. Vercel

1. Import the GitHub repository in Vercel. Framework preset: **Next.js**, with the default build command. No `vercel.json` is needed.
2. Set environment variables per scope:

| Variable | Development | Preview | Production |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | dev project | **separate staging project** | production project |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | *unset* (uses the preview origin) | `https://YOUR-PRODUCTION-DOMAIN` |
| `TURN_URLS`, `TURN_SHARED_SECRET` | optional | staging TURN | production TURN |
| `SUPABASE_SECRET_KEY` | optional | staging only if needed | only when adult mode is enabled |
| `ADULT_PRIVATE_ENABLED`, `NEXT_PUBLIC_ADULT_PRIVATE_ENABLED` | `false` | `false` | `false` until prerequisites are met |

3. Keep Preview isolated from production data by pointing it at a separate Supabase project.
4. **Deployment Protection:** if Vercel Authentication is on for Preview, a partner opening a preview invite link hits a Vercel login wall. For preview testing, either share a Protection Bypass link, test with two accounts that both have access to the Vercel team, or use the production domain (which is unprotected by default).
5. Apply migrations separately (section 2.1). Never run them from the Vercel build.

## 5. TURN (cross-network connections)

STUN alone often fails between mobile data and home Wi-Fi. `/api/turn` (authenticated) issues **short-lived** TURN credentials using the TURN REST API convention:

```
username   = "<unix-expiry>:<opaque-user-ref>"
credential = base64(HMAC-SHA1(TURN_SHARED_SECRET, username))
```

This works with coturn (`use-auth-secret`, `static-auth-secret=<TURN_SHARED_SECRET>`) and hosted TURN services that support the same scheme. Set `TURN_URLS` and `TURN_SHARED_SECRET` (server-only).

- **Force a relay connection:** open the booth as `/room/<id>?relay=1` on both devices. This sets `iceTransportPolicy: "relay"`, so the call connects only if TURN works.
- **Real cross-network test:** laptop on Wi-Fi plus phone on mobile data (Wi-Fi off), both on the deployed HTTPS production URL, two different accounts. Go through landing → signup → email confirm → create room → share via Messenger → accept → connect → capture → retake → reveal → download.

## 6. Adult private mode (off by default)

It is enabled only when **all** of these are true:

- `ADULT_PRIVATE_ENABLED=true` (server) and `NEXT_PUBLIC_ADULT_PRIVATE_ENABLED=true` (UI hint).
- `app_config.adult_private_enabled = true` in the database. This is the real authority, checked inside the SQL functions.
- Both users have a current row in `age_eligibility`, which can only be written by the server through the provider webhook. Users cannot write it.

What's implemented:

- Separate consent for admission, live media, each capture (per shot and attempt) and each export (per editor revision). One person can't consent for the other.
- A one-tap **Stop sharing** control stops local tracks immediately, even offline.
- Disconnecting withdraws consent.
- Block/report: no media is ever attached to a report.
- Nothing is saved to My Strips or IndexedDB, and there are no automatic downloads.
- The warning "Your partner can still take screenshots or record their screen" appears before joining and at download.

**Remaining before enabling in production:**

1. Choose an age-assurance provider suitable for your regions and adapt `src/app/api/eligibility/webhook/route.ts` to its documented payload and signature scheme.
2. Set `SUPABASE_SECRET_KEY`, `AGE_PROVIDER_NAME` and `AGE_PROVIDER_WEBHOOK_SECRET`.
3. Legal and terms review for your jurisdiction, plus a moderation process for reports.

The local test adapter (`POST /api/eligibility/test`, needs `ADULT_TEST_ELIGIBILITY=true`) is disabled in production builds. Test only with synthetic camera input (Chrome `--use-fake-device-for-media-stream`).

## 7. Data, privacy and retention

- Postgres stores accounts' display names, rooms, membership, invite digests, capture timing and frozen settings, consent metadata, blocks and reports.
- Postgres **never** stores photo bytes, live media, captions or secret notes. Those travel only over the WebRTC data channel and live in browser memory.
- **My Strips** is device-local IndexedDB and is never backed up to the account. The page says so.
- **Cleanup:** schedule `select public.cleanup_expired();` daily (Supabase → Database → Cron/pg_cron). It ends expired rooms and deletes rooms (with their invites, rounds and consents) 7 days after they end, plus lapsed eligibility rows.

## 8. Project layout

```
src/app/                 pages and route handlers (auth/confirm, api/invite/*, api/turn, …)
src/components/booth/    live booth: Booth, CameraTile, Trays, StripEditor, InviteSheet
src/components/PostcardFlip3D.tsx  Three.js postcard (landing preview + booth reveal)
src/lib/filters/         31 filter definitions (Original + 30), one pixel pipeline
src/lib/booth/           peer.ts (WebRTC), transfer.ts (chunked/acked transfer), compose.ts, effects.ts
supabase/migrations/     schema, RLS, SQL operations, Realtime authorization
supabase/templates/      confirmation + recovery email HTML
tests/unit/              filters, auth helpers, transfer protocol, database (PGlite)
tests/e2e/               Playwright: public site, auth-link safety nets, overflow, metadata
```

## 9. Assets and licences

| Asset | Source | Licence |
|---|---|---|
| DM Serif Text, DM Sans, Caveat | Google Fonts via `next/font` | SIL Open Font License 1.1 |
| Stamp logo, sample strip illustration, sample postcard faces, OG image | Drawn in code for this project (SVG/Canvas) | Project-owned |
| 3D hearts, stars, postcard | Procedural Three.js geometry | Project-owned |
| three.js | npm | MIT |
| qrcode | npm | MIT |

The landing page has no photography of real people. The sample art is labelled "Sample illustration — not a real photo".

# Zync

Stay in sync with your circle — prove activities happened, and share the health context that helps you support each other.

**Platforms:** iOS and Android  
**Full product spec:** [PRD.md](./PRD.md)  
**Builder brief wins** where it cuts PRD scope (no HealthKit/location/Selected-members in v1).

## Stack

- **Client:** Expo SDK 54 + TypeScript + Expo Router + React Native Paper
- **Backend:** Supabase (Auth, Postgres + RLS, Storage, Realtime, Edge Functions)
- **Push:** Expo Push API (via Edge Function `send-push`)

## Setup

### 1. Environment

```bash
cp .env.example .env
```

Set:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` (**anon only** — never the service-role key in the app)
- Optional: `EXPO_PUBLIC_EAS_PROJECT_ID` for Expo push tokens

### 2. Supabase migrations (apply in order)

1. `supabase/migrations/20260815120000_init.sql` — schema, RPCs, RLS
2. `supabase/migrations/20260815120100_storage.sql` — `activity-proofs` bucket
3. `supabase/migrations/20260815120200_patches.sql` — soft-delete loop + nudge update patch
4. `supabase/migrations/20260815120300_realtime.sql` — feed/inbox realtime
5. `supabase/migrations/20260815130000_challenger_fixes.sql` — verified integrity, health RLS, invite/nudge/goals hardening
6. `supabase/migrations/20260815140000_builder_polish.sql` — owner invite lock, delete_group + storage GC, avatars, vibe, soft-miss
6. `supabase/migrations/20260815140000_conditional_accept_residuals.sql` — R1–R6 residuals (proof delete lock, zombie writes, invite fail-closed, purge grants)

Also: Auth → enable **Email** (magic link), **Google**, **Apple**. Redirect URLs: `zync://auth/callback` (+ Expo Go URL if needed).

### 3. Edge Functions (auth requirements)

```bash
supabase functions deploy send-push
supabase functions deploy anonymize-account
supabase functions deploy purge-deleted-accounts
supabase secrets set CRON_SECRET=<long-random-secret>
```

| Function | Auth | Rules |
|----------|------|--------|
| `send-push` | User JWT required (`verify_jwt`) | Caller must be active member of `group_id`; each `user_id` must be in that group; honors `notification_prefs`. |
| `anonymize-account` | User JWT required | Self-only; requires `profiles.deleted_at` already set. |
| `purge-deleted-accounts` | **Cron secret** (`CRON_SECRET` via `Authorization: Bearer` or `x-cron-secret`). `verify_jwt=false`. | Lists soft-deleted accounts older than 30 days (default) via `list_accounts_pending_purge`, then wipes PII + storage + auth user. **Schedule daily** in Dashboard → Edge Functions → Schedules (or external cron). |

Service-role key is used **only inside** Edge Functions (Supabase runtime). It must never appear in Expo env or client code. `CRON_SECRET` is server-only (not an `EXPO_PUBLIC_` var).

### 4. App

```bash
npm install
npx expo start -c
```

Without `.env` credentials the app routes to the setup screen.

## Local scripts

| Script | Purpose |
|--------|---------|
| `npm start` | Expo dev server (`expo start -c`) |
| `npm run ios` / `android` | Platform targets |
| `npm run lint` | `tsc --noEmit` |

## Architecture

Expo app at repo root; `supabase/` sibling:

```
app/                 # Expo Router screens
src/                 # components, contexts, lib, services, types
supabase/
  migrations/        # apply all six SQL files in order
  functions/         # send-push, anonymize-account
```

## v1 scope notes

- Groups: solo OK, max 6; invites code+link, 48h, max 5 uses (counted on successful join/approval)
- Activity: in-app camera, 120s window; Verified only via `finalize_activity` RPC
- Privacy: mood/cycle **Private | Entire group**; cycle symptoms via owner select / shared RPC only
- Deferred: HealthKit/Health Connect, location ping, Selected-members sharing

## Disclaimer

Zync is not a medical device and does not provide diagnostic or treatment advice.

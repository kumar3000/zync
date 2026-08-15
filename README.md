# Zync

Stay in sync with your circle — prove activities happened, and share the health context that helps you support each other.

**Platforms:** iOS and Android  
**Full product spec:** [PRD.md](./PRD.md)

## What it is

Zync is a small-group (2–6) accountability and health companion:

- **Accountability** — BeReal-style photo proof when logging workouts and activities
- **Health sync** — mood and menstrual cycle tracking with explicit, opt-in sharing
- **Group habits** — weekly goals, streaks, nudges, and a shared activity feed

## MVP (summary)

- Invite-only groups (2–6 members)
- Verified activity logs via in-app camera
- Optional HealthKit / Health Connect pre-fill
- Mood + cycle logging with per-field privacy
- Weekly verified-activity goals, streaks, and nudges
- Manual “headed out” status (not live GPS tracking)

## Stack (planned)

- **Client:** Expo (React Native) + TypeScript
- **Backend:** Supabase (Auth, Postgres + RLS, Storage, Realtime, Edge Functions)
- **Push:** Expo Push (APNs + FCM)

## Out of scope for v1

Real-money wagers, continuous location tracking, food tracking, and structured “punishment” flows — see the PRD for the full later backlog.

## Original notes

Early brainstorm (superseded by the PRD): workouts, location notify, BeReal-style pics, wagers/challenges, punishments, nudges, running, cycle, mood, food tracking.

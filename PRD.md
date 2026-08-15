# Zync — Product Requirements Document

**Status:** v1.0 (draft locked from product discovery)  
**Platforms:** iOS and Android  
**Last updated:** 2026-08-15

---

## 1. Vision

Zync helps small trusted groups stay accountable to workouts and activities, and share selected health context, so members can prove they showed up and support each other’s wellbeing.

## 2. Problem

Close friends, partners, and roommates want to push each other to stay active, but:

- Verbal check-ins are easy to fake or forget.
- Fitness apps are personal, not social in a meaningful way.
- Health context (mood, cycle, energy) is siloed, so support is guesswork.
- Life360-style location awareness exists for safety, not for healthy habits.

Zync combines **proof of activity** with **opt-in health sharing** inside a small, private group.

## 3. Goals and non-goals

### Goals (v1)

- Make activity accountability feel real via timed, camera-captured proof.
- Let members share workouts, mood, and cycle data with explicit per-field privacy controls.
- Support groups of 2–6 with simple invites and a shared activity feed.
- Ship one polished cross-platform app (iOS + Android).

### Non-goals (v1)

- Public social network, discovery, or large communities.
- Real-money gambling or payment of wagers.
- Continuous real-time GPS tracking (Life360 clone).
- Full nutrition / calorie / meal coaching (deferred).
- Wearable SDK deep integrations beyond HealthKit / Health Connect reads.

## 4. Target users

| Persona | Description | Primary need |
|---------|-------------|--------------|
| Accountability duo | Partners or best friends who train together remotely | Proof + gentle pressure |
| Household pod | 2–4 roommates or family members | Shared habits + mood awareness |
| Small training circle | Up to 6 friends with a weekly activity goal | Feed + nudges + streaks |

**Assumption:** Users already trust each other. Zync is not for strangers.

## 5. Core product definition (locked)

| Decision | Choice |
|----------|--------|
| Platforms | iOS and Android |
| Social unit | Private groups of **2–6** members (Life360-style circles) |
| Primary jobs | (1) **Accountability** — prove activities via BeReal-style photo + logs; (2) **Health sync** — cycle, mood, and workouts as a shared companion |
| Multiplicity | A user may belong to **multiple groups**; each group has its own feed, goals, and share settings |
| Trust model | Invite-only; no public profiles or open join |

---

## 6. Activity proof model

### 6.1 What counts as an activity

An **activity** is a member-initiated log of something they committed to do (workout, run, walk, gym session, custom habit). Each activity has:

- Type (preset or custom)
- Optional duration / notes
- Optional metrics from health platforms (steps, workout minutes, distance)
- **Required proof photo** for “verified” status (MVP)

### 6.2 BeReal-style proof (MVP)

1. Member starts or completes an activity log.
2. App opens an **in-app camera** (no gallery pick for verified proof).
3. Capture **front + back** (or single rear shot if dual unavailable) with a short capture window (default **2 minutes** once “Log now” is tapped).
4. Photo(s) + timestamp + optional coarse place label are attached to the activity post.
5. Post appears in the group feed as **Verified**.

**Unverified logs** (photo skipped or window expired) are allowed but clearly labeled, and do not count toward streak / weekly goal by default.

### 6.3 Health platform import (MVP, optional enhancement)

- **iOS:** HealthKit workout / running samples (read).
- **Android:** Health Connect equivalent (read).
- Import can **pre-fill** type, duration, and metrics; **photo proof is still required** for Verified status.
- User must grant OS permissions; Zync never writes medical records in v1.

### 6.4 Anti-abuse (lightweight, v1)

- No gallery upload for Verified.
- Server stores capture timestamp; client shows “taken at”.
- No deep liveness / ML fraud detection in v1 (post-MVP).

---

## 7. Health data and privacy

Health data is **opt-in per field, per group**. Default for all sensitive fields: **Private (only me)**.

### 7.1 Data categories

| Category | Examples | Default visibility |
|----------|----------|--------------------|
| Activity proofs | Photos, workout logs | Shared with group(s) where posted |
| Mood | Daily mood check-in (emoji/scale + optional note) | Private |
| Cycle | Period start/end, fertile window estimate, symptoms | Private |
| Workout metrics | Duration, distance, calories (if available) | Follows activity post |
| Location | Manual “headed to gym” ping (not continuous track) | Off until user sends |

### 7.2 Visibility levels (per field)

1. **Private** — only the owner  
2. **Selected members** — subset of a group  
3. **Entire group** — all members of that group  

Cycle and mood **never** auto-broadcast. Sharing is explicit.

### 7.3 Cycle tracker (MVP)

- Manual logging of period start/end and optional symptoms.
- Simple prediction for next period (local heuristic; not a medical device).
- Shared view (if enabled): high-level status only (e.g. “period window”, “low energy”) — not raw symptom dumps unless user chooses.

### 7.4 Mood tracker (MVP)

- Once-daily mood prompt (skippable).
- Optional note visible only at the visibility level chosen.
- Group “vibe” summary aggregates only from members who shared mood with that group.

### 7.5 Compliance posture

- Treat cycle/mood as sensitive personal data.
- Encrypt in transit (TLS) and at rest (provider defaults + least privilege).
- Clear in-app copy: Zync is not a medical device; not diagnostic advice.
- Account deletion removes personal health data within a documented window (target ≤ 30 days).

---

## 8. Groups, invites, roles, nudges

### 8.1 Groups

- Create group → name + optional emoji/cover.
- Capacity: **2–6** members.
- One shared **Activity Feed** + **Goals** tab + **Health** tab (respecting privacy).

### 8.2 Invites

- Invite via **link** and/or **code** (expires in 48 hours, single-use or max N uses).
- Invitee creates/signs in → joins pending → **any existing member** can approve (v1), or auto-join if creator enabled “open invite for this link”.
- Default: **approval required**.

### 8.3 Roles (v1)

| Role | Powers |
|------|--------|
| Owner | Transfer ownership, delete group, edit settings, remove members, manage goals |
| Member | Post activities, nudge, manage own share settings, leave group |

No complex admin tiers in v1. If owner leaves, ownership transfers to longest-tenured member; if alone, group is deleted after confirmation.

### 8.4 Goals (MVP)

- Group sets a **weekly activity target** (e.g. 3 verified activities per member).
- Personal streak of consecutive weeks meeting the target.
- Missed week → soft consequence only in MVP: badge break + optional group-visible “miss” mark (see §9).

### 8.5 Nudge

- Member sends a **nudge** to one person in the group (“Time to move”).
- Rate limit: **3 nudges per sender per day** per group.
- Recipient gets push + in-app inbox item; can reply with a one-tap “On it” or log activity.
- No public shaming feed for nudges in v1.

### 8.6 Location notify (MVP-lite)

- **Manual** status: “Heading to the gym” / “Out for a run” with optional place name.
- Optional one-shot share of approximate location at send time (not continuous background tracking).
- Full geofencing / live map → **post-MVP**.

---

## 9. Challenges, wagers, punishments

### MVP

- **Weekly group challenge:** hit the shared verified-activity target.
- **Soft accountability:** missed target breaks streak and shows on the weekly recap.

### Post-MVP

- Custom challenges (type-specific, e.g. run 10km).
- **Wagers** as points / bragging rights / chores defined by the group (no real money).
- Stronger “punishment” flows (group-defined dares, loser tasks) with consent toggles.
- Food tracking.

---

## 10. MVP vs later

### MVP (ship)

| Area | Scope |
|------|--------|
| Auth | Email/Apple/Google sign-in |
| Groups | Create, invite, join (2–6), roles as above |
| Activity proof | BeReal-style camera log + feed |
| Health import | Optional HealthKit / Health Connect pre-fill |
| Mood | Daily check-in + per-group share |
| Cycle | Manual log + optional share |
| Goals | Weekly verified count + streaks |
| Nudge | Push + rate limits |
| Location | Manual “headed out” ping |
| Notifications | Activity posted, nudge, invite, weekly recap |

### Post-MVP

- Live/continuous location and geofenced gym arrival
- Weekly wagers and structured punishments
- Advanced running routes / maps
- Food tracking
- Fraud / liveness hardening
- Widgets, Apple Watch / Wear OS companions
- Multi-language beyond English (if needed)

---

## 11. Key user flows

### 11.1 Onboarding

1. Sign up / sign in  
2. Create a group **or** redeem invite  
3. Set display name + avatar  
4. Grant optional health permissions  
5. Set default privacy for mood / cycle  
6. Land on group feed  

### 11.2 Log verified activity

1. Tap **Log activity**  
2. Choose type → optional metrics  
3. Capture proof in-camera within window  
4. Post to selected group(s)  
5. Members see feed item + optional push  

### 11.3 Share mood / cycle

1. Open Health tab  
2. Log mood or cycle event  
3. Choose visibility (defaults respected)  
4. Eligible members see update on Health / feed card  

### 11.4 Nudge

1. Open member profile in group  
2. Tap **Nudge**  
3. Push sent; cooldown / remaining daily count shown  

---

## 12. Information architecture (app)

```
Home (selected group feed)
├── Goals / weekly progress
├── Members
├── Health (mood, cycle — filtered by share rules)
└── Settings
    ├── Account
    ├── Privacy defaults
    ├── Notifications
    └── Groups (create / switch / leave)
```

Camera / log flow is a modal stack from Home.

---

## 13. Notifications

| Event | Default |
|-------|---------|
| Member posted verified activity | On |
| You were nudged | On (high priority) |
| Invite received / accepted | On |
| Weekly recap | On |
| Mood/cycle shared with you (first time / daily digest) | Digest |
| Marketing | Off |

Users can toggle per category.

---

## 14. Success metrics

| Metric | Target (directional) |
|--------|----------------------|
| Time-to-first verified post | < 10 minutes after group join |
| D7 group retention (group with ≥1 post in week) | Track; aim ≥ 40% for activated groups |
| Verified posts / active member / week | ≥ 2 |
| % members who configure mood or cycle | Track; no hard gate |
| Nudge → activity within 2 hours | Track conversion |

---

## 15. Risks and constraints

- **Sensitive data:** cycle/mood misuse within groups — mitigate with defaults Private + clear controls.
- **Camera proof friction:** too hard → drop-off; too easy → fake accountability — tune capture window.
- **Store review:** health claims, camera/mic, location — accurate privacy nutrition labels and permission strings.
- **Cross-platform health APIs:** feature parity may lag on Android Health Connect vs HealthKit.
- **Trust assumption:** product breaks socially if used with untrusted members — copy should reinforce “small trusted circle”.

---

## 16. Technical approach (locked for build)

### 16.1 Client

**Expo (React Native) + TypeScript**

- One codebase for iOS and Android.
- Expo Router for navigation.
- Native capabilities via Expo modules / config plugins: camera, image, secure store, notifications, and health (HealthKit / Health Connect) through maintained modules or thin native bridges.
- UI: consistent design system (e.g. Tamagui or React Native Paper — finalize at scaffold time).

**Why not Flutter:** team/Cursor workflow and JS/TS ecosystem fit this repo better; Expo’s OTA updates and module ecosystem speed MVP.  
**Why not fully native two apps:** doubles cost; PRD is explicitly cross-platform.

### 16.2 Backend

**Supabase** (Postgres + Auth + Storage + Realtime + Edge Functions)

- Auth: email + Apple + Google via Supabase Auth.
- Groups, memberships, activities, moods, cycle events as relational tables with RLS.
- Activity photos in **Supabase Storage** (private buckets; signed URLs).
- Realtime for feed updates.
- Edge Functions for invite validation, weekly recap jobs, push fan-out hooks.

**Push:** Expo Push Notifications (APNs + FCM).

### 16.3 High-level architecture

```mermaid
flowchart LR
  subgraph clients [Clients]
    iOS[iOS_Expo]
    Android[Android_Expo]
  end
  subgraph supabase [Supabase]
    Auth[Auth]
    DB[(Postgres_RLS)]
    Storage[Storage]
    Realtime[Realtime]
    Edge[Edge_Functions]
  end
  APNs[APNs]
  FCM[FCM]
  HealthKit[HealthKit]
  HealthConnect[Health_Connect]

  iOS --> Auth
  Android --> Auth
  iOS --> DB
  Android --> DB
  iOS --> Storage
  Android --> Storage
  iOS --> Realtime
  Android --> Realtime
  Edge --> APNs
  Edge --> FCM
  iOS -.-> HealthKit
  Android -.-> HealthConnect
```

### 16.4 Security baseline

- Row Level Security on all user data tables.
- Storage paths scoped by `user_id` / `group_id` with policy checks.
- No service-role keys in the client.
- Privacy fields enforced server-side (never trust client-only hide).

---

## 17. Milestones (implementation order)

1. **Scaffold** — Expo app, Supabase project, auth, empty shell IA  
2. **Groups** — create / invite / join / switch  
3. **Activity proof** — camera log + feed + storage  
4. **Goals & streaks** — weekly target + recap  
5. **Nudge + push**  
6. **Mood + cycle** — logging + RLS share rules  
7. **Health import** — HealthKit / Health Connect pre-fill  
8. **Polish** — permissions copy, empty states, store checklist  

---

## 18. Open product decisions (non-blocking)

These can be decided during design without blocking engineering start:

- Exact dual-camera UX when hardware differs across Android devices  
- Whether one activity can post to multiple groups in one submit  
- Streak forgiveness (1 skip day per month) — default **no** for MVP  
- Brand visual direction (separate from this PRD)  

---

## Document history

| Version | Notes |
|---------|--------|
| 0.1 | README feature list |
| 1.0 | Full PRD: groups 2–6, accountability + health sync, MVP cut, Expo + Supabase |

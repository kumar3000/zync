# Supabase

Apply migrations **in filename order**:

1. `migrations/20260815120000_init.sql` — schema, RPCs, RLS
2. `migrations/20260815120100_storage.sql` — `activity-proofs` bucket policies
3. `migrations/20260815120200_patches.sql` — soft-delete + early nudge patch
4. `migrations/20260815120300_realtime.sql` — feed/inbox realtime publication
5. `migrations/20260815130000_challenger_fixes.sql` — C1–C4 / H1–H6 hardening
6. `migrations/20260815140000_builder_polish.sql` — owner invite lock, delete_group + storage GC, avatars, vibe, soft-miss

## Edge Functions

### `send-push`

- **Auth:** JWT required (`config.toml` `verify_jwt = true`)
- Validates caller is an active member of `group_id`
- Recipients must be active members of the same group
- Filters by `notification_prefs` for `kind`
- Uses service role only after JWT checks (never exposed to client)
- **Note:** Pending join-request push cannot be sent by the requester (not a member yet) — inbox + Realtime cover that path. Approve push works.

### `anonymize-account`

- **Auth:** JWT required
- `auth.getUser()`; `user.id === body.user_id`
- Requires `profiles.deleted_at IS NOT NULL` (soft-delete first)
- Rejects arbitrary UUID wipe
- Purges mood/cycle/tokens/inbox/share settings + storage paths; deletes auth user

### Ops: ≤30-day purge

`list_accounts_pending_purge(days)` (service role / SQL editor only) lists soft-deleted profiles older than N days for retry/cron if anonymize failed.

Never put the service-role key in the Expo client.

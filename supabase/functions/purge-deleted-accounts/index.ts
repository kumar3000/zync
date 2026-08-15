/**
 * R4 — ≤30-day purge cron.
 *
 * Auth: Bearer CRON_SECRET (or x-cron-secret header). Not callable with user JWT.
 * Uses service role to list soft-deleted accounts older than N days and wipe PII + auth.
 *
 * Schedule (Supabase Dashboard → Edge Functions → Schedules, or external cron):
 *   POST /functions/v1/purge-deleted-accounts
 *   Authorization: Bearer <CRON_SECRET>
 *   Recommended: daily
 *
 * Set secret: `supabase secrets set CRON_SECRET=...`
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-cron-secret',
};

async function wipeUser(
  admin: ReturnType<typeof createClient>,
  user_id: string,
): Promise<{ user_id: string; ok: boolean; error?: string }> {
  try {
    await admin.from('mood_entries').delete().eq('user_id', user_id);
    await admin.from('cycle_events').delete().eq('user_id', user_id);
    await admin.from('push_tokens').delete().eq('user_id', user_id);
    await admin.from('inbox_items').delete().eq('user_id', user_id);
    await admin.from('share_settings').delete().eq('user_id', user_id);

    const { data: acts } = await admin
      .from('activities')
      .select('id')
      .eq('user_id', user_id);
    const actIds = (acts ?? []).map((a: { id: string }) => a.id);
    if (actIds.length) {
      const { data: media } = await admin
        .from('activity_media')
        .select('storage_path')
        .in('activity_id', actIds);
      const paths = (media ?? []).map((m: { storage_path: string }) => m.storage_path);
      if (paths.length) {
        await admin.storage.from('activity-proofs').remove(paths);
      }
    }

    await admin
      .from('profiles')
      .update({
        display_name: 'Deleted user',
        avatar_url: null,
      })
      .eq('id', user_id);

    const { error: delAuthError } = await admin.auth.admin.deleteUser(user_id);
    if (delAuthError) {
      // User may already be deleted by immediate anonymize-account
      const msg = delAuthError.message ?? String(delAuthError);
      if (/not found|user not found/i.test(msg)) {
        return { user_id, ok: true };
      }
      return { user_id, ok: false, error: msg };
    }
    return { user_id, ok: true };
  } catch (e) {
    return { user_id, ok: false, error: String(e) };
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors });
  }

  try {
    const cronSecret = Deno.env.get('CRON_SECRET');
    if (!cronSecret) {
      return new Response(JSON.stringify({ error: 'CRON_SECRET not configured' }), {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const auth = req.headers.get('Authorization') ?? '';
    const headerSecret = req.headers.get('x-cron-secret') ?? '';
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (bearer !== cronSecret && headerSecret !== cronSecret) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json().catch(() => ({}))) as {
      older_than_days?: number;
    };
    const olderThan = Math.max(0, Math.min(body.older_than_days ?? 30, 365));

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Prefer RPC; fall back to direct query if RPC missing
    let pending: { user_id: string; deleted_at: string }[] = [];
    const { data: rpcData, error: rpcError } = await admin.rpc(
      'list_accounts_pending_purge',
      { p_older_than_days: olderThan },
    );

    if (!rpcError && rpcData) {
      pending = (rpcData as { user_id: string; deleted_at: string }[]).map((r) => ({
        user_id: r.user_id,
        deleted_at: r.deleted_at,
      }));
    } else {
      const cutoff = new Date();
      cutoff.setUTCDate(cutoff.getUTCDate() - olderThan);
      const { data: rows, error } = await admin
        .from('profiles')
        .select('id, deleted_at')
        .not('deleted_at', 'is', null)
        .lte('deleted_at', cutoff.toISOString());
      if (error) {
        return new Response(JSON.stringify({ error: error.message }), {
          status: 500,
          headers: { ...cors, 'Content-Type': 'application/json' },
        });
      }
      pending = (rows ?? []).map((r: { id: string; deleted_at: string }) => ({
        user_id: r.id,
        deleted_at: r.deleted_at,
      }));
    }

    const results = [];
    for (const row of pending) {
      results.push(await wipeUser(admin, row.user_id));
    }

    const ok = results.filter((r) => r.ok).length;
    const failed = results.filter((r) => !r.ok);

    return new Response(
      JSON.stringify({
        scanned: pending.length,
        purged: ok,
        failed,
        older_than_days: olderThan,
      }),
      { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } },
    );
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }
});

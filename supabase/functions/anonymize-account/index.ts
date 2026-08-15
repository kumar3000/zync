// Anonymize after soft-delete. JWT required; caller may only wipe self;
// profile.deleted_at must already be set. Service-role used only after auth checks.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: 'Invalid JWT' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json().catch(() => ({}))) as { user_id?: string };
    const user_id = body.user_id;
    if (!user_id || user_id !== user.id) {
      return new Response(
        JSON.stringify({ error: 'Forbidden: can only anonymize own account' }),
        { status: 403, headers: { ...cors, 'Content-Type': 'application/json' } },
      );
    }

    const admin = createClient(supabaseUrl, serviceKey);

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id, deleted_at')
      .eq('id', user_id)
      .maybeSingle();

    if (profileError) {
      return new Response(JSON.stringify({ error: profileError.message }), {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
    if (!profile?.deleted_at) {
      return new Response(
        JSON.stringify({
          error: 'Account must be soft-deleted first (profiles.deleted_at required)',
        }),
        { status: 400, headers: { ...cors, 'Content-Type': 'application/json' } },
      );
    }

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
    let paths: string[] = [];
    if (actIds.length) {
      const { data: media } = await admin
        .from('activity_media')
        .select('storage_path')
        .in('activity_id', actIds);
      paths = (media ?? []).map((m: { storage_path: string }) => m.storage_path);
    }
    if (paths.length) {
      await admin.storage.from('activity-proofs').remove(paths);
    }

    await admin
      .from('profiles')
      .update({
        display_name: 'Deleted user',
        avatar_url: null,
        deleted_at: profile.deleted_at,
      })
      .eq('id', user_id);

    const { error: delAuthError } = await admin.auth.admin.deleteUser(user_id);
    if (delAuthError) {
      return new Response(
        JSON.stringify({
          error: `PII purged but auth delete failed: ${delAuthError.message}`,
          partial: true,
        }),
        { status: 500, headers: { ...cors, 'Content-Type': 'application/json' } },
      );
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }
});

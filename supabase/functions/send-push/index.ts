// Expo Push fan-out. JWT required. Caller must share a group with every recipient.
// Honors notification_prefs. Service-role key never leaves this function.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type Kind = 'nudge' | 'activity' | 'invite' | 'weekly_recap';

type Payload = {
  user_ids: string[];
  title: string;
  body: string;
  group_id: string;
  kind: Kind;
  data?: Record<string, unknown>;
};

function prefKey(kind: Kind): 'nudged' | 'activity_posted' | 'invite' | 'weekly_recap' {
  switch (kind) {
    case 'nudge':
      return 'nudged';
    case 'activity':
      return 'activity_posted';
    case 'invite':
      return 'invite';
    case 'weekly_recap':
      return 'weekly_recap';
  }
}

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

    const payload = (await req.json()) as Payload;
    if (
      !payload.user_ids?.length ||
      !payload.title ||
      !payload.group_id ||
      !payload.kind
    ) {
      return new Response(
        JSON.stringify({ error: 'Invalid payload: user_ids, title, group_id, kind required' }),
        { status: 400, headers: { ...cors, 'Content-Type': 'application/json' } },
      );
    }

    const admin = createClient(supabaseUrl, serviceKey);

    const { data: callerMembership } = await admin
      .from('group_members')
      .select('id')
      .eq('group_id', payload.group_id)
      .eq('user_id', user.id)
      .eq('status', 'active')
      .maybeSingle();

    if (!callerMembership) {
      return new Response(JSON.stringify({ error: 'Caller not in group' }), {
        status: 403,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const { data: recipientRows } = await admin
      .from('group_members')
      .select('user_id')
      .eq('group_id', payload.group_id)
      .eq('status', 'active')
      .in('user_id', payload.user_ids);

    const allowed = new Set((recipientRows ?? []).map((r: { user_id: string }) => r.user_id));
    const targets = payload.user_ids.filter((id) => allowed.has(id) && id !== user.id);
    if (targets.length === 0) {
      return new Response(JSON.stringify({ sent: 0, reason: 'no eligible recipients' }), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const prefColumn = prefKey(payload.kind);
    const { data: prefs } = await admin
      .from('notification_prefs')
      .select(`user_id, ${prefColumn}`)
      .in('user_id', targets);

    const optedIn = new Set(
      (prefs ?? [])
        .filter((p: Record<string, unknown>) => p[prefColumn] !== false)
        .map((p: { user_id: string }) => p.user_id),
    );
    // Default-on if no prefs row
    const finalTargets = targets.filter((id) => {
      const hasRow = (prefs ?? []).some((p: { user_id: string }) => p.user_id === id);
      return !hasRow || optedIn.has(id);
    });

    if (finalTargets.length === 0) {
      return new Response(JSON.stringify({ sent: 0, reason: 'prefs opted out' }), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const { data: tokens, error } = await admin
      .from('push_tokens')
      .select('token, user_id')
      .in('user_id', finalTargets);

    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const messages = (tokens ?? []).map((t: { token: string }) => ({
      to: t.token,
      sound: 'default',
      title: payload.title,
      body: payload.body,
      data: {
        ...(payload.data ?? {}),
        group_id: payload.group_id,
        kind: payload.kind,
      },
    }));

    if (messages.length === 0) {
      return new Response(JSON.stringify({ sent: 0 }), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    });

    const result = await res.json();
    return new Response(JSON.stringify({ sent: messages.length, result }), {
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

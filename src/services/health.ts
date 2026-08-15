import { supabase } from '@/lib/supabase';
import { localCalendarDay } from '@/lib/time';
import type {
  CycleCoarseStatus,
  CycleEvent,
  MoodEntry,
  ShareSetting,
  VisibilityLevel,
} from '@/types';

export async function getTodayMood(): Promise<MoodEntry | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const day = localCalendarDay();
  const { data, error } = await supabase
    .from('mood_entries')
    .select('*')
    .eq('user_id', user.id)
    .eq('entry_date', day)
    .maybeSingle();
  if (error) throw error;
  return data as MoodEntry | null;
}

export async function upsertMood(input: {
  mood_score: number;
  note?: string | null;
  visibility: VisibilityLevel;
  group_id?: string | null;
}) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const day = localCalendarDay();

  const row = {
    user_id: user.id,
    mood_score: input.mood_score,
    note: input.note ?? null,
    entry_date: day,
    visibility: input.visibility,
    group_id: input.visibility === 'group' ? input.group_id ?? null : null,
  };

  const { data, error } = await supabase
    .from('mood_entries')
    .upsert(row, { onConflict: 'user_id,entry_date' })
    .select()
    .single();
  if (error) throw error;
  return data as MoodEntry;
}

export async function listSharedMoods(groupId: string) {
  const { data, error } = await supabase
    .from('mood_entries')
    .select('*, profile:profiles(*)')
    .eq('group_id', groupId)
    .eq('visibility', 'group')
    .order('entry_date', { ascending: false })
    .limit(30);
  if (error) throw error;
  return (data ?? []) as MoodEntry[];
}

/** Aggregate of shared moods for a calendar day (group vibe). */
export async function getGroupVibe(groupId: string, entryDate?: string) {
  const { data, error } = await supabase.rpc('group_vibe', {
    p_group_id: groupId,
    p_entry_date: entryDate ?? localCalendarDay(),
  });
  if (error) throw error;
  return data as {
    entry_date: string;
    shared_count: number;
    average_score: number | null;
  };
}

export async function upsertCycleEvent(input: {
  started_on: string;
  ended_on?: string | null;
  coarse_status: CycleCoarseStatus;
  symptoms?: string | null;
  share_low_energy_only?: boolean;
  visibility: VisibilityLevel;
  group_id?: string | null;
  id?: string;
}) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');

  const payload = {
    user_id: user.id,
    started_on: input.started_on,
    ended_on: input.ended_on ?? null,
    coarse_status: input.coarse_status,
    symptoms: input.symptoms ?? null,
    share_low_energy_only: input.share_low_energy_only ?? true,
    visibility: input.visibility,
    group_id: input.visibility === 'group' ? input.group_id ?? null : null,
  };

  if (input.id) {
    const { data, error } = await supabase
      .from('cycle_events')
      .update(payload)
      .eq('id', input.id)
      .select()
      .single();
    if (error) throw error;
    return data as CycleEvent;
  }

  const { data, error } = await supabase
    .from('cycle_events')
    .insert(payload)
    .select()
    .single();
  if (error) throw error;
  return data as CycleEvent;
}

export async function listMyCycleEvents() {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];
  const { data, error } = await supabase
    .from('cycle_events')
    .select('*')
    .eq('user_id', user.id)
    .order('started_on', { ascending: false })
    .limit(20);
  if (error) throw error;
  return (data ?? []) as CycleEvent[];
}

/**
 * Shared cycle via security-definer RPC (C3/H1).
 * Symptoms never exposed to non-owners; share_low_energy_only applied server-side.
 */
export async function listSharedCycle(groupId: string, _viewerId?: string) {
  const { data, error } = await supabase.rpc('list_group_cycle_share', {
    p_group_id: groupId,
  });
  if (error) throw error;

  return ((data ?? []) as Array<CycleEvent & { display_name?: string | null }>).map(
    (ev) =>
      ({
        ...ev,
        profile: { display_name: ev.display_name ?? null },
      }) as CycleEvent,
  );
}

export async function getShareSettings(groupId: string) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];
  const { data, error } = await supabase
    .from('share_settings')
    .select('*')
    .eq('user_id', user.id)
    .eq('group_id', groupId);
  if (error) throw error;
  return (data ?? []) as ShareSetting[];
}

export async function setShareSetting(
  groupId: string,
  field: 'mood' | 'cycle',
  visibility: VisibilityLevel,
) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { error } = await supabase.from('share_settings').upsert(
    {
      user_id: user.id,
      group_id: groupId,
      field_key: field,
      visibility,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,group_id,field_key' },
  );
  if (error) throw error;
}

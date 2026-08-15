import { supabase } from '@/lib/supabase';
import type { Streak } from '@/types';

export async function getStreak(groupId: string, userId: string) {
  const { data, error } = await supabase
    .from('streaks')
    .select('*')
    .eq('group_id', groupId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as Streak | null;
}

export async function listGroupStreaks(groupId: string) {
  const { data, error } = await supabase
    .from('streaks')
    .select('*, profile:profiles(*)')
    .eq('group_id', groupId);
  if (error) throw error;
  return data ?? [];
}

/** Server-side count in group timezone (H5). */
export async function countVerifiedThisWeek(groupId: string, userId?: string) {
  const { data, error } = await supabase.rpc('verified_count_this_week', {
    p_group_id: groupId,
    p_user_id: userId ?? undefined,
  });
  if (error) throw error;
  return (data as number) ?? 0;
}

export async function recomputeMyStreak(groupId: string) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { data, error } = await supabase.rpc('recompute_streak', {
    p_group_id: groupId,
    p_user_id: user.id,
  });
  if (error) throw error;
  return data as Streak;
}

/** Count + streak with on-read decay (H5/H6). */
export async function goalsSnapshot(groupId: string) {
  const { data, error } = await supabase.rpc('goals_snapshot', {
    p_group_id: groupId,
  });
  if (error) throw error;
  return data as {
    verified_count: number;
    weekly_target: number;
    streak: Streak;
    previous_week_start?: string;
    previous_week_count?: number;
    soft_miss?: boolean;
  };
}

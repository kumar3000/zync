import { decode } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';
import { ACTIVITY_BUCKET, supabase } from '@/lib/supabase';
import type { Activity, ActivityMedia, ActivityType, CameraFacing } from '@/types';

export async function startActivityDraft(input: {
  group_id: string;
  activity_type: ActivityType;
  custom_label?: string | null;
  notes?: string | null;
  duration_minutes?: number | null;
}) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');

  const logStartedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from('activities')
    .insert({
      group_id: input.group_id,
      user_id: user.id,
      activity_type: input.activity_type,
      custom_label: input.custom_label ?? null,
      notes: input.notes ?? null,
      duration_minutes: input.duration_minutes ?? null,
      verified: false,
      log_started_at: logStartedAt,
    })
    .select()
    .single();
  if (error) throw error;
  return data as Activity;
}

export async function uploadProofPhoto(input: {
  groupId: string;
  activityId: string;
  uri: string;
  facing: CameraFacing;
}) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');

  const path = `${input.groupId}/${user.id}/${input.activityId}/${input.facing}.jpg`;
  const base64 = await FileSystem.readAsStringAsync(input.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { error: uploadError } = await supabase.storage
    .from(ACTIVITY_BUCKET)
    .upload(path, decode(base64), {
      contentType: 'image/jpeg',
      upsert: true,
    });
  if (uploadError) throw uploadError;

  const { data, error } = await supabase
    .from('activity_media')
    .insert({
      activity_id: input.activityId,
      storage_path: path,
      camera_facing: input.facing,
    })
    .select()
    .single();
  if (error) throw error;
  return data as ActivityMedia;
}

export async function finalizeActivity(activityId: string, verified: boolean) {
  const capturedAt = verified ? new Date().toISOString() : null;
  const { data, error } = await supabase.rpc('finalize_activity', {
    p_activity_id: activityId,
    p_verified: verified,
    p_captured_at: capturedAt,
  });
  if (error) throw error;

  if (verified && data?.group_id && data?.user_id) {
    await supabase.rpc('recompute_streak', {
      p_group_id: data.group_id,
      p_user_id: data.user_id,
    });

    // Push fan-out (edge enforces membership + prefs)
    try {
      const { data: ids } = await supabase.rpc('active_member_ids', {
        p_group_id: data.group_id,
        p_exclude: data.user_id,
      });
      const userIds = (ids as string[]) ?? [];
      if (userIds.length) {
        await supabase.functions.invoke('send-push', {
          body: {
            user_ids: userIds,
            title: 'New verified activity',
            body: 'A member posted verified proof.',
            group_id: data.group_id,
            kind: 'activity',
            data: { group_id: data.group_id, kind: 'activity', activity_id: activityId },
          },
        });
      }
    } catch {
      // Inbox already written server-side
    }
  }

  return data as Activity;
}

export async function discardActivity(activityId: string) {
  const { error } = await supabase.from('activities').delete().eq('id', activityId);
  if (error) throw error;
}

export async function listFeed(groupId: string): Promise<Activity[]> {
  const { data, error } = await supabase
    .from('activities')
    .select('*, profile:profiles(*), media:activity_media(*)')
    .eq('group_id', groupId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;

  const activities = (data ?? []) as Activity[];
  for (const act of activities) {
    if (!act.media?.length) continue;
    for (const m of act.media) {
      const { data: signed } = await supabase.storage
        .from(ACTIVITY_BUCKET)
        .createSignedUrl(m.storage_path, 3600);
      m.signed_url = signed?.signedUrl ?? null;
    }
  }
  return activities;
}

export function subscribeFeed(
  groupId: string,
  onChange: () => void,
) {
  const channel = supabase
    .channel(`feed:${groupId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'activities',
        filter: `group_id=eq.${groupId}`,
      },
      () => onChange(),
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

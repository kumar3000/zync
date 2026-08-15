import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { supabase } from '@/lib/supabase';
import type { InboxItem, Nudge, NotificationPrefs } from '@/types';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function registerForPushNotifications(): Promise<string | null> {
  if (!Device.isDevice) return null;

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') return null;

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  const token = (
    await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    )
  ).data;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return token;

  await supabase.from('push_tokens').upsert({
    user_id: user.id,
    token,
    platform: Platform.OS,
    updated_at: new Date().toISOString(),
  });

  return token;
}

export async function sendNudge(
  groupId: string,
  toUserId: string,
  message = 'Time to move',
) {
  const { data, error } = await supabase.rpc('send_nudge', {
    p_group_id: groupId,
    p_to_user_id: toUserId,
    p_message: message,
  });
  if (error) throw error;

  // Push via Edge Function (JWT + same-group + prefs enforced server-side)
  try {
    await supabase.functions.invoke('send-push', {
      body: {
        user_ids: [toUserId],
        title: 'You were nudged',
        body: message,
        group_id: groupId,
        kind: 'nudge',
        data: { group_id: groupId, kind: 'nudge', nudge_id: (data as Nudge)?.id },
      },
    });
  } catch {
    // Inbox row still created server-side
  }

  return data as Nudge;
}

/** Recipient-only; server RPC enforces to_user_id (H4). */
export async function respondOnIt(nudgeId: string) {
  const { data, error } = await supabase.rpc('respond_to_nudge', {
    p_nudge_id: nudgeId,
  });
  if (error) throw error;
  return data as Nudge;
}

export async function listInbox(): Promise<InboxItem[]> {
  const { data, error } = await supabase
    .from('inbox_items')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as InboxItem[];
}

export async function markInboxRead(id: string) {
  const { error } = await supabase
    .from('inbox_items')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
}

export async function getNotificationPrefs() {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('notification_prefs')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) throw error;
  return data as NotificationPrefs | null;
}

export async function updateNotificationPrefs(patch: Partial<NotificationPrefs>) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { error } = await supabase
    .from('notification_prefs')
    .upsert({ user_id: user.id, ...patch });
  if (error) throw error;
}

/** Invite pending / accepted push (edge enforces membership + prefs). */
export async function notifyInviteEvent(input: {
  groupId: string;
  userIds: string[];
  title: string;
  body: string;
  relatedId?: string;
}) {
  if (!input.userIds.length) return;
  try {
    await supabase.functions.invoke('send-push', {
      body: {
        user_ids: input.userIds,
        title: input.title,
        body: input.body,
        group_id: input.groupId,
        kind: 'invite',
        data: {
          group_id: input.groupId,
          kind: 'invite',
          related_id: input.relatedId ?? null,
        },
      },
    });
  } catch {
    // Inbox rows are source of truth when push fails
  }
}

export async function nudgesRemainingToday(groupId: string) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return 0;
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const { count, error } = await supabase
    .from('nudges')
    .select('*', { count: 'exact', head: true })
    .eq('group_id', groupId)
    .eq('from_user_id', user.id)
    .gte('created_at', start.toISOString());
  if (error) throw error;
  return Math.max(0, 3 - (count ?? 0));
}

import { supabase } from '@/lib/supabase';
import { notifyInviteEvent } from '@/services/notifications';
import type { Group, GroupMember, Invite, JoinRequest } from '@/types';

export async function listMyGroups(): Promise<Group[]> {
  const { data: memberships, error } = await supabase
    .from('group_members')
    .select('group_id, groups(*)')
    .eq('status', 'active');
  if (error) throw error;
  return (memberships ?? [])
    .map((m) => m.groups as unknown as Group)
    .filter(Boolean);
}

export async function createGroup(name: string, emoji?: string) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const { data, error } = await supabase.rpc('create_group', {
    p_name: name,
    p_emoji: emoji ?? null,
    p_timezone: tz,
  });
  if (error) throw error;
  return data as Group;
}

export async function getGroup(groupId: string) {
  const { data, error } = await supabase
    .from('groups')
    .select('*')
    .eq('id', groupId)
    .single();
  if (error) throw error;
  return data as Group;
}

export async function listMembers(groupId: string): Promise<GroupMember[]> {
  const { data, error } = await supabase
    .from('group_members')
    .select('*, profile:profiles(*)')
    .eq('group_id', groupId)
    .eq('status', 'active')
    .order('joined_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as GroupMember[];
}

export async function createInvite(
  groupId: string,
  opts?: { open_invite?: boolean; max_uses?: number },
) {
  const { data, error } = await supabase.rpc('create_invite', {
    p_group_id: groupId,
    p_open_invite: opts?.open_invite ?? null,
    p_max_uses: opts?.max_uses ?? 5,
  });
  if (error) throw error;
  return data as Invite;
}

export async function redeemInvite(code: string) {
  const { data, error } = await supabase.rpc('redeem_invite', {
    p_code: code,
  });
  if (error) throw error;
  // Pending join: inbox is written server-side. Push is not invoked here because
  // the requester is not yet a member (send-push requires membership).
  return data as { status: string; group_id: string; request_id?: string };
}

export async function listPendingJoinRequests(groupId: string) {
  const { data, error } = await supabase
    .from('join_requests')
    .select('*, profile:profiles(*)')
    .eq('group_id', groupId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as JoinRequest[];
}

export async function resolveJoinRequest(requestId: string, approve: boolean) {
  const { data, error } = await supabase.rpc('resolve_join_request', {
    p_request_id: requestId,
    p_approve: approve,
  });
  if (error) throw error;
  const result = data as { status: string; group_id: string; user_id?: string };

  // Approver is a member; after approve the joiner is too — push works.
  // Deny: recipient is not a member, so inbox-only (push would be filtered).
  if (approve && result.group_id && result.user_id) {
    await notifyInviteEvent({
      groupId: result.group_id,
      userIds: [result.user_id],
      title: 'Request approved',
      body: 'You were approved to join a group.',
      relatedId: requestId,
    });
  }

  return result;
}

export async function leaveGroup(groupId: string) {
  const { data, error } = await supabase.rpc('leave_group', {
    p_group_id: groupId,
  });
  if (error) throw error;
  return data;
}

export async function deleteGroup(groupId: string) {
  const { data, error } = await supabase.rpc('delete_group', {
    p_group_id: groupId,
  });
  if (error) throw error;
  return data;
}

export async function listActiveMemberIds(
  groupId: string,
  excludeSelf = true,
): Promise<string[]> {
  const { data, error } = await supabase.rpc('active_member_ids', {
    p_group_id: groupId,
    p_exclude: excludeSelf
      ? (await supabase.auth.getUser()).data.user?.id ?? null
      : null,
  });
  if (error) throw error;
  return (data as string[]) ?? [];
}

export async function removeMember(groupId: string, userId: string) {
  const { error } = await supabase.rpc('remove_member', {
    p_group_id: groupId,
    p_user_id: userId,
  });
  if (error) throw error;
}

export async function transferOwnership(groupId: string, newOwnerId: string) {
  const { error } = await supabase.rpc('transfer_ownership', {
    p_group_id: groupId,
    p_new_owner: newOwnerId,
  });
  if (error) throw error;
}

export async function updateGroupSettings(
  groupId: string,
  patch: Partial<Pick<Group, 'name' | 'emoji' | 'open_invite_default' | 'weekly_target' | 'timezone'>>,
) {
  const { data, error } = await supabase
    .from('groups')
    .update(patch)
    .eq('id', groupId)
    .select()
    .single();
  if (error) throw error;
  return data as Group;
}

export function inviteDeepLink(code: string) {
  return `zync://invite/${code}`;
}

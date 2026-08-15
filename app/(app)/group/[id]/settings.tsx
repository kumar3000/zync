import React, { useCallback, useState } from 'react';
import { Alert, Share, StyleSheet, View } from 'react-native';
import { Button, Switch, Text, TextInput } from 'react-native-paper';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import {
  createInvite,
  deleteGroup,
  getGroup,
  inviteDeepLink,
  leaveGroup,
  listMembers,
  updateGroupSettings,
} from '@/services/groups';
import type { Group, GroupMember } from '@/types';
import { WEEKLY_TARGET_DEFAULT } from '@/types';
import { colors } from '@/lib/theme';

export default function GroupSettingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [target, setTarget] = useState(String(WEEKLY_TARGET_DEFAULT));
  const [openInvite, setOpenInvite] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);

  const isOwner = members.find((m) => m.user_id === user?.id)?.role === 'owner';

  const load = useCallback(async () => {
    if (!id) return;
    const g = await getGroup(id);
    setGroup(g);
    setTarget(String(g.weekly_target));
    setOpenInvite(g.open_invite_default);
    setMembers(await listMembers(id));
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load().catch(() => undefined);
    }, [load]),
  );

  return (
    <View style={styles.wrap}>
      <Text variant="titleLarge">
        {group?.emoji} {group?.name}
      </Text>
      <Text variant="bodySmall" style={styles.muted}>
        Timezone: {group?.timezone}
      </Text>

      {isOwner ? (
        <>
          <TextInput
            label="Weekly verified target (1–14)"
            value={target}
            onChangeText={setTarget}
            keyboardType="number-pad"
            mode="outlined"
          />
          <View style={styles.row}>
            <Text>Open invite default (auto-join)</Text>
            <Switch value={openInvite} onValueChange={setOpenInvite} />
          </View>
          <Button
            mode="contained"
            onPress={async () => {
              if (!id) return;
              const n = Number(target);
              if (n < 1 || n > 14) {
                Alert.alert('Target must be 1–14');
                return;
              }
              await updateGroupSettings(id, {
                weekly_target: n,
                open_invite_default: openInvite,
              });
              Alert.alert('Settings saved');
              await load();
            }}
          >
            Save settings
          </Button>
        </>
      ) : (
        <Text style={styles.muted}>Only the owner can edit goals & invite defaults.</Text>
      )}

      <Button
        mode="outlined"
        onPress={async () => {
          if (!id) return;
          try {
            const invite = await createInvite(id, {
              // Only owner override is honored server-side; members get group default.
              open_invite: isOwner ? openInvite : undefined,
              max_uses: 5,
            });
            setInviteCode(invite.code);
            const link = inviteDeepLink(invite.code);
            await Share.share({
              message: `Join my Zync group: ${link} (code ${invite.code}, expires in 48h)`,
            });
          } catch (e) {
            Alert.alert('Invite failed', e instanceof Error ? e.message : String(e));
          }
        }}
      >
        Create invite (48h / max 5 uses)
      </Button>
      {inviteCode ? (
        <Text selectable>
          Code: {inviteCode} · {inviteDeepLink(inviteCode)}
        </Text>
      ) : null}

      <Button
        mode="contained"
        buttonColor={colors.error}
        onPress={() => {
          Alert.alert(
            'Leave group?',
            'If you are owner, ownership transfers to the earliest joined member. If you are last, the group is deleted.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Leave',
                style: 'destructive',
                onPress: async () => {
                  if (!id) return;
                  await leaveGroup(id);
                  router.replace('/(app)');
                },
              },
            ],
          );
        }}
      >
        Leave group
      </Button>

      {isOwner ? (
        <Button
          mode="outlined"
          textColor={colors.error}
          onPress={() => {
            Alert.alert(
              'Delete group?',
              'Removes the group for everyone and purges activity proof storage. This cannot be undone.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete',
                  style: 'destructive',
                  onPress: async () => {
                    if (!id) return;
                    await deleteGroup(id);
                    router.replace('/(app)');
                  },
                },
              ],
            );
          }}
        >
          Delete group
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 16, gap: 12, backgroundColor: colors.background },
  muted: { color: colors.muted },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});

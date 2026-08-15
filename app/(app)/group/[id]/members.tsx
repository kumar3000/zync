import React, { useCallback, useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { Button, List, Text } from 'react-native-paper';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import {
  listMembers,
  listPendingJoinRequests,
  removeMember,
  resolveJoinRequest,
  transferOwnership,
} from '@/services/groups';
import { nudgesRemainingToday, sendNudge } from '@/services/notifications';
import type { GroupMember, JoinRequest } from '@/types';
import { colors } from '@/lib/theme';

export default function MembersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [remaining, setRemaining] = useState(3);
  const [refreshing, setRefreshing] = useState(false);

  const me = members.find((m) => m.user_id === user?.id);
  const isOwner = me?.role === 'owner';

  const load = useCallback(async () => {
    if (!id) return;
    setRefreshing(true);
    try {
      setMembers(await listMembers(id));
      setRequests(await listPendingJoinRequests(id));
      setRemaining(await nudgesRemainingToday(id));
    } finally {
      setRefreshing(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <FlatList
      style={styles.flex}
      data={members}
      keyExtractor={(m) => m.id}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text variant="bodySmall" style={styles.muted}>
            {members.length}/6 members · {remaining} nudges left today (UTC)
          </Text>
          {requests.length ? (
            <View style={styles.reqBox}>
              <Text variant="titleSmall">Pending requests</Text>
              {requests.map((r) => (
                <View key={r.id} style={styles.reqRow}>
                  <Text>{r.profile?.display_name ?? 'User'}</Text>
                  <View style={styles.reqActions}>
                    <Button
                      compact
                      onPress={() =>
                        void resolveJoinRequest(r.id, true).then(load)
                      }
                    >
                      Approve
                    </Button>
                    <Button
                      compact
                      onPress={() =>
                        void resolveJoinRequest(r.id, false).then(load)
                      }
                    >
                      Deny
                    </Button>
                  </View>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      }
      renderItem={({ item }) => (
        <List.Item
          title={item.profile?.display_name ?? 'Member'}
          description={item.role}
          right={() =>
            item.user_id !== user?.id ? (
              <View style={styles.actions}>
                <Button
                  compact
                  disabled={remaining <= 0}
                  onPress={() => {
                    if (!id) return;
                    void sendNudge(id, item.user_id)
                      .then(() => {
                        Alert.alert('Nudge sent');
                        return load();
                      })
                      .catch((e) =>
                        Alert.alert(
                          'Nudge failed',
                          e instanceof Error ? e.message : String(e),
                        ),
                      );
                  }}
                >
                  Nudge
                </Button>
                {isOwner ? (
                  <>
                    <Button
                      compact
                      onPress={() => {
                        if (!id) return;
                        void transferOwnership(id, item.user_id).then(load);
                      }}
                    >
                      Make owner
                    </Button>
                    <Button
                      compact
                      textColor={colors.error}
                      onPress={() => {
                        if (!id) return;
                        void removeMember(id, item.user_id).then(load);
                      }}
                    >
                      Remove
                    </Button>
                  </>
                ) : null}
              </View>
            ) : (
              <Text style={{ alignSelf: 'center' }}>You</Text>
            )
          }
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  header: { padding: 12, gap: 8 },
  muted: { color: colors.muted },
  reqBox: { gap: 8, padding: 8, backgroundColor: '#fff', borderRadius: 8 },
  reqRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  reqActions: { flexDirection: 'row' },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
});

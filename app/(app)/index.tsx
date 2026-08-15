import React, { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { Appbar, Button, FAB, List, Text } from 'react-native-paper';
import { useFocusEffect, useRouter } from 'expo-router';
import { listMyGroups } from '@/services/groups';
import type { Group } from '@/types';
import { EmptyState } from '@/components/EmptyState';
import { colors } from '@/lib/theme';
import { useAuth } from '@/contexts/AuthContext';

export default function GroupsHome() {
  const router = useRouter();
  const { signOut, profile } = useAuth();
  const [groups, setGroups] = useState<Group[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setGroups(await listMyGroups());
    } catch {
      setGroups([]);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <View style={styles.flex}>
      <Appbar.Header>
        <Appbar.Content title="Zync" subtitle={profile?.display_name ?? undefined} />
        <Appbar.Action icon="bell-outline" onPress={() => router.push('/(app)/inbox')} />
        <Appbar.Action icon="account" onPress={() => router.push('/(app)/account')} />
        <Appbar.Action icon="logout" onPress={() => void signOut()} />
      </Appbar.Header>

      <FlatList
        data={groups}
        keyExtractor={(g) => g.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={load} />
        }
        contentContainerStyle={groups.length ? styles.list : styles.empty}
        ListEmptyComponent={
          <EmptyState
            title="No groups yet"
            body="Create a solo circle or invite friends (up to 6). Weekly goals and proof live here."
            actionLabel="Create group"
            onAction={() => router.push('/(app)/create-group')}
          />
        }
        renderItem={({ item }) => (
          <List.Item
            title={`${item.emoji ? `${item.emoji} ` : ''}${item.name}`}
            description={`Target ${item.weekly_target}/week · ${item.timezone}`}
            left={(props) => <List.Icon {...props} icon="account-group" />}
            onPress={() => router.push(`/(app)/group/${item.id}`)}
          />
        )}
        ListFooterComponent={
          groups.length ? (
            <View style={styles.footer}>
              <Button mode="outlined" onPress={() => router.push('/(app)/join')}>
                Join with invite code
              </Button>
            </View>
          ) : null
        }
      />

      <FAB
        icon="plus"
        style={styles.fab}
        onPress={() => router.push('/(app)/create-group')}
        label="New group"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  list: { paddingBottom: 96 },
  empty: { flexGrow: 1, justifyContent: 'center' },
  footer: { padding: 16 },
  fab: { position: 'absolute', right: 16, bottom: 24, backgroundColor: colors.primary },
});

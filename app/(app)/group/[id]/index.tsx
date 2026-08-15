import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { FAB } from 'react-native-paper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { listFeed, subscribeFeed } from '@/services/activities';
import type { Activity } from '@/types';
import { ActivityCard } from '@/components/ActivityCard';
import { EmptyState } from '@/components/EmptyState';
import { colors } from '@/lib/theme';

export default function FeedScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [items, setItems] = useState<Activity[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setRefreshing(true);
    try {
      setItems(await listFeed(id));
    } catch {
      setItems([]);
    } finally {
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
    if (!id) return;
    return subscribeFeed(id, () => {
      void load();
    });
  }, [id, load]);

  return (
    <View style={styles.flex}>
      <FlatList
        data={items}
        keyExtractor={(a) => a.id}
        contentContainerStyle={items.length ? styles.list : styles.empty}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
        ListEmptyComponent={
          <EmptyState
            title="No activity yet"
            body="Log a verified proof with the in-app camera. Unverified logs never count toward goals."
            actionLabel="Log activity"
            onAction={() => router.push(`/(app)/log/${id}`)}
          />
        }
        renderItem={({ item }) => <ActivityCard activity={item} />}
      />
      <FAB
        icon="camera"
        label="Log"
        style={styles.fab}
        onPress={() => router.push(`/(app)/log/${id}`)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  list: { padding: 12, paddingBottom: 96 },
  empty: { flexGrow: 1, justifyContent: 'center' },
  fab: { position: 'absolute', right: 16, bottom: 24, backgroundColor: colors.primary },
});

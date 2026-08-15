import React, { useCallback, useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { Button, List, Text } from 'react-native-paper';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  listInbox,
  markInboxRead,
  respondOnIt,
} from '@/services/notifications';
import type { InboxItem } from '@/types';
import { EmptyState } from '@/components/EmptyState';
import { colors } from '@/lib/theme';

export default function InboxScreen() {
  const router = useRouter();
  const [items, setItems] = useState<InboxItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setItems(await listInbox());
    } catch {
      setItems([]);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const onIt = async (item: InboxItem) => {
    if (!item.related_id || !item.group_id) return;
    try {
      await respondOnIt(item.related_id);
      if (!item.read_at) await markInboxRead(item.id);
      router.push(`/(app)/log/${item.group_id}`);
    } catch (e) {
      Alert.alert('Could not respond', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <FlatList
      style={styles.flex}
      data={items}
      keyExtractor={(i) => i.id}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
      ListEmptyComponent={
        <EmptyState title="Inbox empty" body="Nudges, invites, and activity alerts land here." />
      }
      renderItem={({ item }) => (
        <List.Item
          title={item.title}
          description={item.body}
          left={(props) => (
            <List.Icon {...props} icon={item.read_at ? 'email-open' : 'email'} />
          )}
          right={() =>
            item.kind === 'nudge' && item.related_id && item.group_id ? (
              <View style={styles.actions}>
                <Button compact mode="contained-tonal" onPress={() => void onIt(item)}>
                  On it
                </Button>
              </View>
            ) : (
              <Text variant="labelSmall" style={{ alignSelf: 'center', color: colors.muted }}>
                {item.kind}
              </Text>
            )
          }
          onPress={() => {
            if (!item.read_at) void markInboxRead(item.id).then(load);
          }}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  actions: { justifyContent: 'center' },
});

import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Button, ProgressBar, Text } from 'react-native-paper';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { getGroup } from '@/services/groups';
import { goalsSnapshot, listGroupStreaks, recomputeMyStreak } from '@/services/goals';
import type { Group, Streak } from '@/types';
import { colors } from '@/lib/theme';

export default function GoalsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [group, setGroup] = useState<Group | null>(null);
  const [count, setCount] = useState(0);
  const [streak, setStreak] = useState<Streak | null>(null);
  const [softMiss, setSoftMiss] = useState(false);
  const [prevCount, setPrevCount] = useState(0);
  const [all, setAll] = useState<Array<Streak & { profile?: { display_name?: string } }>>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setRefreshing(true);
    try {
      const g = await getGroup(id);
      setGroup(g);
      const snap = await goalsSnapshot(id);
      setCount(snap.verified_count);
      setStreak(snap.streak);
      setSoftMiss(Boolean(snap.soft_miss));
      setPrevCount(snap.previous_week_count ?? 0);
      setAll((await listGroupStreaks(id)) as typeof all);
    } finally {
      setRefreshing(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const target = group?.weekly_target ?? 3;
  const progress = Math.min(1, count / Math.max(target, 1));

  return (
    <ScrollView
      contentContainerStyle={styles.wrap}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
    >
      <Text variant="titleLarge">This week</Text>
      <Text variant="bodyMedium" style={styles.muted}>
        Mon–Sun in group timezone ({group?.timezone ?? 'UTC'}). Counted server-side. Only Verified
        counts.
      </Text>
      <Text variant="headlineMedium">
        {count} / {target}
      </Text>
      <ProgressBar progress={progress} color={colors.primary} style={styles.bar} />
      <Text variant="titleMedium" style={styles.mt}>
        Your streak: {streak?.current_streak ?? 0}
      </Text>
      <Text variant="bodySmall" style={styles.muted}>
        Longest: {streak?.longest_streak ?? 0}
      </Text>

      {softMiss ? (
        <View style={styles.missBox}>
          <Text variant="titleSmall">Weekly recap — soft miss</Text>
          <Text variant="bodySmall" style={styles.muted}>
            Last week: {prevCount} / {target} verified. Streak may reset; no hard punishment in v1.
          </Text>
        </View>
      ) : (
        <Text variant="bodySmall" style={styles.muted}>
          Last week: {prevCount} / {target} verified — on track.
        </Text>
      )}

      <Button
        mode="outlined"
        onPress={async () => {
          if (!id) return;
          await recomputeMyStreak(id);
          await load();
        }}
      >
        Refresh streak
      </Button>

      <Text variant="titleMedium" style={styles.mt}>
        Group streaks
      </Text>
      {all.map((s) => (
        <View key={`${s.user_id}-${s.group_id}`} style={styles.row}>
          <Text>
            {(s as { profile?: { display_name?: string } }).profile?.display_name ?? 'Member'}
          </Text>
          <Text>{s.current_streak} wk</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, gap: 10, backgroundColor: colors.background },
  muted: { color: colors.muted },
  bar: { height: 10, borderRadius: 6 },
  mt: { marginTop: 12 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  missBox: {
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#FEF3C7',
    gap: 4,
  },
});

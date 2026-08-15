import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Card, Chip, Text } from 'react-native-paper';
import { ACTIVITY_TYPE_LABELS, type Activity } from '@/types';
import { colors } from '@/lib/theme';

export function ActivityCard({ activity }: { activity: Activity }) {
  const rear = activity.media?.find((m) => m.camera_facing === 'rear');
  const front = activity.media?.find((m) => m.camera_facing === 'front');
  const label =
    activity.activity_type === 'custom' && activity.custom_label
      ? activity.custom_label
      : ACTIVITY_TYPE_LABELS[activity.activity_type];

  return (
    <Card style={styles.card}>
      <Card.Content>
        <View style={styles.row}>
          <Text variant="titleMedium">
            {activity.profile?.display_name ?? 'Member'} · {label}
          </Text>
          <Chip
            compact
            style={{
              backgroundColor: activity.verified
                ? colors.verified
                : colors.unverified,
            }}
            textStyle={{ color: '#fff' }}
          >
            {activity.verified ? 'Verified' : 'Unverified'}
          </Chip>
        </View>
        {activity.notes ? (
          <Text variant="bodyMedium" style={styles.notes}>
            {activity.notes}
          </Text>
        ) : null}
        <Text variant="labelSmall" style={styles.meta}>
          {new Date(activity.created_at).toLocaleString()}
          {activity.captured_at
            ? ` · taken ${new Date(activity.captured_at).toLocaleTimeString()}`
            : ''}
        </Text>
        <View style={styles.mediaRow}>
          {rear?.signed_url ? (
            <Image source={{ uri: rear.signed_url }} style={styles.thumb} />
          ) : null}
          {front?.signed_url ? (
            <Image source={{ uri: front.signed_url }} style={styles.thumb} />
          ) : null}
        </View>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 12 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  notes: { marginTop: 6, color: colors.muted },
  meta: { marginTop: 6, color: colors.muted },
  mediaRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  thumb: { width: 96, height: 96, borderRadius: 8, backgroundColor: '#E2E8F0' },
});

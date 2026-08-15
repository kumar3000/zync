import React, { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Button, SegmentedButtons, Text, TextInput } from 'react-native-paper';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { MedicalDisclaimerBanner } from '@/components/MedicalDisclaimer';
import {
  getGroupVibe,
  getShareSettings,
  getTodayMood,
  listSharedCycle,
  listSharedMoods,
  setShareSetting,
  upsertCycleEvent,
  upsertMood,
} from '@/services/health';
import { localCalendarDay } from '@/lib/time';
import type { CycleEvent, MoodEntry, VisibilityLevel } from '@/types';
import { colors } from '@/lib/theme';

export default function HealthScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [moodScore, setMoodScore] = useState('3');
  const [note, setNote] = useState('');
  const [visibility, setVisibility] = useState<VisibilityLevel>('private');
  const [today, setToday] = useState<MoodEntry | null>(null);
  const [sharedMoods, setSharedMoods] = useState<MoodEntry[]>([]);
  const [sharedCycle, setSharedCycle] = useState<CycleEvent[]>([]);
  const [vibe, setVibe] = useState<{ shared_count: number; average_score: number | null } | null>(
    null,
  );
  const [status, setStatus] = useState('period_window');

  const load = useCallback(async () => {
    if (!id || !user) return;
    const m = await getTodayMood();
    setToday(m);
    if (m) {
      setMoodScore(String(m.mood_score));
      setNote(m.note ?? '');
      setVisibility(m.visibility);
    }
    const settings = await getShareSettings(id);
    const moodSetting = settings.find((s) => s.field_key === 'mood');
    if (moodSetting && !m) setVisibility(moodSetting.visibility);
    setSharedMoods(await listSharedMoods(id));
    setSharedCycle(await listSharedCycle(id, user.id));
    setVibe(await getGroupVibe(id));
  }, [id, user]);

  useFocusEffect(
    useCallback(() => {
      void load().catch(() => undefined);
    }, [load]),
  );

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <MedicalDisclaimerBanner />
      <Text variant="titleMedium">Today&apos;s mood ({localCalendarDay()})</Text>
      <Text variant="bodySmall" style={styles.muted}>
        One entry per local day. Editable same day. Skippable.
      </Text>
      <TextInput
        label="Mood score (1–5)"
        value={moodScore}
        onChangeText={setMoodScore}
        keyboardType="number-pad"
        mode="outlined"
      />
      <TextInput
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        mode="outlined"
      />
      <Text variant="labelLarge">Visibility</Text>
      <SegmentedButtons
        value={visibility}
        onValueChange={(v) => setVisibility(v as VisibilityLevel)}
        buttons={[
          { value: 'private', label: 'Private' },
          { value: 'group', label: 'Entire group' },
        ]}
      />
      <Button
        mode="contained"
        onPress={async () => {
          if (!id) return;
          try {
            await upsertMood({
              mood_score: Number(moodScore),
              note,
              visibility,
              group_id: id,
            });
            await setShareSetting(id, 'mood', visibility);
            Alert.alert('Mood saved');
            await load();
          } catch (e) {
            Alert.alert('Error', e instanceof Error ? e.message : String(e));
          }
        }}
      >
        {today ? 'Update mood' : 'Save mood'}
      </Button>

      <Text variant="titleMedium" style={styles.mt}>
        Group vibe today
      </Text>
      {vibe && vibe.shared_count > 0 ? (
        <Text>
          Avg {vibe.average_score?.toFixed(1) ?? '—'} from {vibe.shared_count} shared mood
          {vibe.shared_count === 1 ? '' : 's'}
        </Text>
      ) : (
        <Text style={styles.muted}>No shared moods yet for today.</Text>
      )}

      <Text variant="titleMedium" style={styles.mt}>
        Cycle (manual)
      </Text>
      <SegmentedButtons
        value={status}
        onValueChange={setStatus}
        buttons={[
          { value: 'period_window', label: 'Period' },
          { value: 'low_energy', label: 'Low energy' },
          { value: 'none', label: 'None' },
        ]}
      />
      <Button
        mode="outlined"
        onPress={async () => {
          if (!id) return;
          try {
            await upsertCycleEvent({
              started_on: localCalendarDay(),
              coarse_status: status as CycleEvent['coarse_status'],
              share_low_energy_only: true,
              visibility,
              group_id: id,
            });
            await setShareSetting(id, 'cycle', visibility);
            Alert.alert('Cycle status saved');
            await load();
          } catch (e) {
            Alert.alert('Error', e instanceof Error ? e.message : String(e));
          }
        }}
      >
        Log cycle status
      </Button>

      <Text variant="titleMedium" style={styles.mt}>
        Shared with group
      </Text>
      {sharedMoods.map((m) => (
        <View key={m.id} style={styles.row}>
          <Text>
            {m.profile?.display_name ?? 'Member'}: mood {m.mood_score}
          </Text>
        </View>
      ))}
      {sharedCycle.map((c) => (
        <View key={c.id} style={styles.row}>
          <Text>
            {c.profile?.display_name ?? 'Member'}: {c.coarse_status}
          </Text>
        </View>
      ))}
      {!sharedMoods.length && !sharedCycle.length ? (
        <Text style={styles.muted}>Nothing shared yet (default is Private).</Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, gap: 10, backgroundColor: colors.background },
  muted: { color: colors.muted },
  mt: { marginTop: 16 },
  row: { paddingVertical: 4 },
});

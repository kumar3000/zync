import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, StyleSheet, View } from 'react-native';
import { Button, SegmentedButtons, Text, TextInput } from 'react-native-paper';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  discardActivity,
  finalizeActivity,
  startActivityDraft,
  uploadProofPhoto,
} from '@/services/activities';
import { captureWindowRemainingSec, formatCountdown } from '@/lib/time';
import type { Activity, ActivityType, CameraFacing } from '@/types';
import { ACTIVITY_TYPE_LABELS } from '@/types';
import { colors } from '@/lib/theme';

type Phase = 'form' | 'camera' | 'done';

export default function LogActivityScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);

  const [phase, setPhase] = useState<Phase>('form');
  const [type, setType] = useState<ActivityType>('workout');
  const [custom, setCustom] = useState('');
  const [notes, setNotes] = useState('');
  const [activity, setActivity] = useState<Activity | null>(null);
  const [facing, setFacing] = useState<CameraFacing>('rear');
  const [remaining, setRemaining] = useState(120);
  const [busy, setBusy] = useState(false);
  const [hasRear, setHasRear] = useState(false);
  const [hasFront, setHasFront] = useState(false);

  // Timer: continues while backgrounded (brief: background doesn't pause).
  useEffect(() => {
    if (phase !== 'camera' || !activity) return;
    const tick = () => {
      const left = captureWindowRemainingSec(activity.log_started_at);
      setRemaining(left);
      if (left <= 0) {
        Alert.alert(
          'Window expired',
          'Post as Unverified (does not count toward goals) or discard?',
          [
            {
              text: 'Discard',
              style: 'destructive',
              onPress: async () => {
                await discardActivity(activity.id);
                router.back();
              },
            },
            {
              text: 'Post Unverified',
              onPress: async () => {
                await finalizeActivity(activity.id, false);
                router.back();
              },
            },
          ],
        );
      }
    };
    tick();
    const id = setInterval(tick, 500);
    const sub = AppState.addEventListener('change', () => tick());
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [phase, activity, router]);

  const begin = async () => {
    if (!groupId) return;
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert('Camera permission required for verified proof');
        return;
      }
    }
    setBusy(true);
    try {
      const draft = await startActivityDraft({
        group_id: groupId,
        activity_type: type,
        custom_label: type === 'custom' ? custom : null,
        notes: notes || null,
      });
      setActivity(draft);
      setPhase('camera');
      setFacing('rear');
    } catch (e) {
      Alert.alert('Could not start', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const snap = async () => {
    if (!cameraRef.current || !activity) return;
    if (remaining <= 0) return;
    setBusy(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.7,
        skipProcessing: true,
      });
      if (!photo?.uri) throw new Error('No photo');
      await uploadProofPhoto({
        groupId: activity.group_id,
        activityId: activity.id,
        uri: photo.uri,
        facing,
      });
      if (facing === 'rear') {
        setHasRear(true);
        setFacing('front');
        Alert.alert('Rear captured', 'Optional: take a front shot, or finish.');
      } else {
        setHasFront(true);
      }
    } catch (e) {
      Alert.alert('Capture failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const finishVerified = async () => {
    if (!activity || !hasRear) {
      Alert.alert('Need at least a rear proof photo for Verified');
      return;
    }
    setBusy(true);
    try {
      await finalizeActivity(activity.id, true);
      setPhase('done');
      router.back();
    } catch (e) {
      Alert.alert('Post failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (phase === 'form') {
    return (
      <View style={styles.wrap}>
        <Text variant="titleMedium">Activity type</Text>
        <SegmentedButtons
          value={type}
          onValueChange={(v) => setType(v as ActivityType)}
          buttons={(Object.keys(ACTIVITY_TYPE_LABELS) as ActivityType[]).map(
            (k) => ({ value: k, label: ACTIVITY_TYPE_LABELS[k] }),
          )}
        />
        {type === 'custom' ? (
          <TextInput label="Custom label" value={custom} onChangeText={setCustom} mode="outlined" />
        ) : null}
        <TextInput label="Notes (optional)" value={notes} onChangeText={setNotes} mode="outlined" />
        <Text variant="bodySmall" style={styles.muted}>
          Starting starts a 120s camera window. Gallery is not allowed for Verified.
          Backgrounding does not pause the timer.
        </Text>
        <Button mode="contained" loading={busy} onPress={begin}>
          Log now — open camera
        </Button>
        <Button
          mode="outlined"
          onPress={async () => {
            if (!groupId) return;
            setBusy(true);
            try {
              const draft = await startActivityDraft({
                group_id: groupId,
                activity_type: type,
                custom_label: type === 'custom' ? custom : null,
                notes: notes || null,
              });
              await finalizeActivity(draft.id, false);
              router.back();
            } catch (e) {
              Alert.alert('Error', e instanceof Error ? e.message : String(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Post Unverified (no photo)
        </Button>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <CameraView
        ref={cameraRef}
        style={styles.camera}
        facing={facing === 'rear' ? 'back' : 'front'}
      />
      <View style={styles.overlay}>
        <Text variant="headlineSmall" style={styles.timer}>
          {formatCountdown(remaining)}
        </Text>
        <Text style={styles.overlayText}>
          Facing: {facing} · rear {hasRear ? '✓' : '…'} · front {hasFront ? '✓' : 'optional'}
        </Text>
        <View style={styles.row}>
          <Button mode="contained" loading={busy} onPress={snap}>
            Capture
          </Button>
          <Button
            mode="outlined"
            textColor="#fff"
            onPress={() => setFacing((f) => (f === 'rear' ? 'front' : 'rear'))}
          >
            Flip
          </Button>
          <Button mode="contained" disabled={!hasRear || busy} onPress={finishVerified}>
            Post Verified
          </Button>
        </View>
        <Button
          textColor="#fff"
          onPress={async () => {
            if (!activity) return;
            await finalizeActivity(activity.id, false);
            router.back();
          }}
        >
          Post Unverified
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 16, gap: 12, backgroundColor: colors.background },
  flex: { flex: 1, backgroundColor: '#000' },
  camera: { flex: 1 },
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  timer: { color: '#fff', textAlign: 'center' },
  overlayText: { color: '#fff', textAlign: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-around', flexWrap: 'wrap', gap: 8 },
  muted: { color: colors.muted },
});

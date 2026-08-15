import React, { useState } from 'react';
import { Alert, Image, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Divider, Switch, Text, TextInput } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { pickAndUploadAvatar, updateProfile } from '@/services/auth';
import { deleteAccount } from '@/services/account';
import {
  getNotificationPrefs,
  updateNotificationPrefs,
} from '@/services/notifications';
import { MEDICAL_DISCLAIMER } from '@/types';
import { colors } from '@/lib/theme';

export default function AccountScreen() {
  const { profile, refreshProfile, signOut } = useAuth();
  const router = useRouter();
  const [name, setName] = useState(profile?.display_name ?? '');
  const [busy, setBusy] = useState(false);
  const [prefs, setPrefs] = useState({
    activity_posted: true,
    nudged: true,
    invite: true,
    weekly_recap: true,
  });

  React.useEffect(() => {
    void getNotificationPrefs().then((p) => {
      if (p) {
        setPrefs({
          activity_posted: p.activity_posted,
          nudged: p.nudged,
          invite: p.invite,
          weekly_recap: p.weekly_recap,
        });
      }
    });
  }, []);

  const saveProfile = async () => {
    setBusy(true);
    try {
      await updateProfile({ display_name: name, onboarding_complete: true });
      await refreshProfile();
      Alert.alert('Saved');
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = () => {
    Alert.alert(
      'Delete account?',
      'Soft-delete is immediate. Full anonymization runs next (target ≤30 days). You will be signed out.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              const result = await deleteAccount();
              if (!result.anonymized) {
                Alert.alert(
                  'Account deactivated',
                  `You are signed out. Full data purge did not complete yet: ${result.anonymizeError ?? 'unknown error'}. Contact support if this persists; purge target remains ≤30 days.`,
                );
              }
              router.replace('/(auth)/sign-in');
            } catch (e) {
              Alert.alert('Delete failed', e instanceof Error ? e.message : String(e));
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Text variant="titleMedium">Profile</Text>
      {profile?.avatar_url ? (
        <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
      ) : null}
      <Button
        mode="outlined"
        onPress={async () => {
          try {
            await pickAndUploadAvatar();
            await refreshProfile();
          } catch (e) {
            if (e instanceof Error && e.message.includes('cancelled')) return;
            Alert.alert('Avatar', e instanceof Error ? e.message : String(e));
          }
        }}
      >
        {profile?.avatar_url ? 'Change avatar' : 'Add avatar'}
      </Button>
      <TextInput label="Display name" value={name} onChangeText={setName} mode="outlined" />
      <Button mode="contained" loading={busy} onPress={saveProfile}>
        Save profile
      </Button>

      <Divider style={styles.div} />
      <Text variant="titleMedium">Notifications</Text>
      {(
        [
          ['activity_posted', 'Activity posted'],
          ['nudged', 'Nudges'],
          ['invite', 'Invites'],
          ['weekly_recap', 'Weekly recap'],
        ] as const
      ).map(([key, label]) => (
        <View key={key} style={styles.row}>
          <Text>{label}</Text>
          <Switch
            value={prefs[key]}
            onValueChange={(v) => {
              const next = { ...prefs, [key]: v };
              setPrefs(next);
              void updateNotificationPrefs(next);
            }}
          />
        </View>
      ))}

      <Divider style={styles.div} />
      <Text variant="bodySmall" style={styles.disclaimer}>
        {MEDICAL_DISCLAIMER}
      </Text>
      <Button mode="outlined" onPress={() => void signOut()}>
        Sign out
      </Button>
      <Button mode="contained" buttonColor={colors.error} loading={busy} onPress={confirmDelete}>
        Delete account
      </Button>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, gap: 12, backgroundColor: colors.background },
  div: { marginVertical: 8 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  disclaimer: { color: colors.muted },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.primaryContainer,
  },
});

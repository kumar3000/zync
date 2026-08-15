import React, { useState } from 'react';
import { Alert, Image, StyleSheet, View } from 'react-native';
import { Button, Text, TextInput } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { pickAndUploadAvatar, updateProfile } from '@/services/auth';
import { MEDICAL_DISCLAIMER } from '@/types';
import { colors } from '@/lib/theme';

export default function OnboardingScreen() {
  const { refreshProfile } = useAuth();
  const router = useRouter();
  const [name, setName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim()) {
      Alert.alert('Display name required');
      return;
    }
    setBusy(true);
    try {
      await updateProfile({
        display_name: name,
        avatar_url: avatarUrl,
        onboarding_complete: true,
      });
      await refreshProfile();
      router.replace('/(app)');
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text variant="headlineSmall">Welcome to Zync</Text>
      <Text variant="bodyMedium" style={styles.sub}>
        Choose a display name your circle will see. Avatar is optional.
      </Text>
      {avatarUrl ? (
        <Image source={{ uri: avatarUrl }} style={styles.avatar} />
      ) : null}
      <Button
        mode="outlined"
        onPress={async () => {
          try {
            const url = await pickAndUploadAvatar();
            setAvatarUrl(url);
          } catch (e) {
            if (e instanceof Error && e.message.includes('cancelled')) return;
            Alert.alert('Avatar', e instanceof Error ? e.message : String(e));
          }
        }}
      >
        {avatarUrl ? 'Change avatar' : 'Add avatar'}
      </Button>
      <TextInput
        label="Display name"
        value={name}
        onChangeText={setName}
        mode="outlined"
      />
      <Text variant="bodySmall" style={styles.disclaimer}>
        {MEDICAL_DISCLAIMER}
      </Text>
      <Button mode="contained" loading={busy} onPress={save}>
        Continue
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 24, justifyContent: 'center', gap: 12 },
  sub: { color: colors.muted },
  disclaimer: { color: colors.muted, marginVertical: 8 },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignSelf: 'center',
    backgroundColor: colors.primaryContainer,
  },
});

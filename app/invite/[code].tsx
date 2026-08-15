import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { redeemInvite } from '@/services/groups';
import { useAuth } from '@/contexts/AuthContext';
import { colors } from '@/lib/theme';

export default function InviteDeepLinkScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { session, loading } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && !session) {
      router.replace('/(auth)/sign-in');
    }
  }, [loading, session, router]);

  const join = async () => {
    if (!code) return;
    setBusy(true);
    try {
      const result = await redeemInvite(String(code));
      if (result.status === 'joined' || result.status === 'already_member') {
        router.replace(`/(app)/group/${result.group_id}`);
      } else {
        Alert.alert('Request pending', 'A member must approve your join.');
        router.replace('/(app)');
      }
    } catch (e) {
      Alert.alert('Invite failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text variant="headlineSmall">Join group</Text>
      <Text variant="bodyLarge">Code: {code}</Text>
      <Button mode="contained" loading={busy} onPress={join}>
        Join
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 24, gap: 12, justifyContent: 'center', backgroundColor: colors.background },
});

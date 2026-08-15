import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Button, Text, TextInput } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { redeemInvite } from '@/services/groups';
import { colors } from '@/lib/theme';

export default function JoinScreen() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const result = await redeemInvite(code);
      if (result.status === 'joined' || result.status === 'already_member') {
        router.replace(`/(app)/group/${result.group_id}`);
      } else {
        Alert.alert(
          'Request sent',
          'Waiting for a member to approve your join request.',
        );
        router.back();
      }
    } catch (e) {
      Alert.alert('Join failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text variant="bodyMedium" style={styles.hint}>
        Invites expire in 48 hours and allow up to 5 uses. Default requires approval.
      </Text>
      <TextInput
        label="Invite code"
        value={code}
        onChangeText={setCode}
        autoCapitalize="characters"
        mode="outlined"
      />
      <Button mode="contained" loading={busy} disabled={!code.trim()} onPress={submit}>
        Redeem
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 16, gap: 12, backgroundColor: colors.background },
  hint: { color: colors.muted },
});

import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Button, Text, TextInput } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { createGroup } from '@/services/groups';
import { colors } from '@/lib/theme';

export default function CreateGroupScreen() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('⚡');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) {
      Alert.alert('Name required');
      return;
    }
    setBusy(true);
    try {
      const g = await createGroup(name.trim(), emoji.trim() || undefined);
      router.replace(`/(app)/group/${g.id}`);
    } catch (e) {
      Alert.alert('Could not create', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text variant="bodyMedium" style={styles.hint}>
        Solo groups are OK. Max 6 members. Default weekly target: 3 verified activities.
      </Text>
      <TextInput label="Group name" value={name} onChangeText={setName} mode="outlined" />
      <TextInput label="Emoji (optional)" value={emoji} onChangeText={setEmoji} mode="outlined" />
      <Button mode="contained" loading={busy} onPress={submit}>
        Create
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 16, gap: 12, backgroundColor: colors.background },
  hint: { color: colors.muted },
});

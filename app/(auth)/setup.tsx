import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { colors } from '@/lib/theme';

export default function SetupScreen() {
  return (
    <View style={styles.wrap}>
      <Text variant="headlineSmall" style={{ color: colors.primary }}>
        Setup required
      </Text>
      <Text variant="bodyMedium" style={styles.body}>
        1. Create a Supabase project{'\n'}
        2. Run migrations in `supabase/migrations`{'\n'}
        3. Copy `.env.example` → `.env` and set:{'\n'}
        {'   '}EXPO_PUBLIC_SUPABASE_URL{'\n'}
        {'   '}EXPO_PUBLIC_SUPABASE_ANON_KEY{'\n'}
        4. Enable Email, Google, and Apple providers in Supabase Auth{'\n'}
        5. Restart Expo (`npx expo start`)
      </Text>
      <Text variant="labelSmall" style={styles.warn}>
        Never put the service-role key in the mobile app.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 24, justifyContent: 'center', gap: 12 },
  body: { color: colors.muted, lineHeight: 22 },
  warn: { color: colors.error, marginTop: 16 },
});

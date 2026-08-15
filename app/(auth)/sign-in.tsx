import React, { useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useAuth } from '@/contexts/AuthContext';
import {
  signInWithApple,
  signInWithGoogle,
  signInWithMagicLink,
} from '@/services/auth';
import { colors } from '@/lib/theme';

export default function SignInScreen() {
  const { configured } = useAuth();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      Alert.alert('Sign-in failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!configured) {
    return (
      <View style={styles.wrap}>
        <Text variant="headlineSmall">Configure Supabase</Text>
        <HelperText type="info">
          Copy `.env.example` to `.env` and set EXPO_PUBLIC_SUPABASE_URL and
          EXPO_PUBLIC_SUPABASE_ANON_KEY (anon key only — never the service role).
        </HelperText>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <Text variant="headlineMedium" style={styles.brand}>
        Zync
      </Text>
      <Text variant="bodyLarge" style={styles.sub}>
        Stay accountable with your circle.
      </Text>

      <TextInput
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        mode="outlined"
        style={styles.input}
      />
      <Button
        mode="contained"
        loading={busy}
        disabled={busy || !email.trim()}
        onPress={() =>
          run(async () => {
            await signInWithMagicLink(email);
            setSent(true);
          })
        }
      >
        Email magic link
      </Button>
      {sent ? (
        <HelperText type="info">Check your email for the sign-in link.</HelperText>
      ) : null}

      <View style={styles.divider}>
        <Text variant="labelMedium" style={{ color: colors.muted }}>
          or
        </Text>
      </View>

      <Button
        mode="outlined"
        disabled={busy}
        onPress={() => run(signInWithGoogle)}
        style={styles.btn}
      >
        Continue with Google
      </Button>

      {Platform.OS === 'ios' ? (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={8}
          style={styles.apple}
          onPress={() => run(signInWithApple)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 24, justifyContent: 'center', gap: 12 },
  brand: { color: colors.primary, fontWeight: '700' },
  sub: { color: colors.muted, marginBottom: 12 },
  input: { marginBottom: 4 },
  divider: { alignItems: 'center', marginVertical: 8 },
  btn: { marginTop: 4 },
  apple: { width: '100%', height: 44, marginTop: 8 },
});

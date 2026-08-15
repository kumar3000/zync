import React, { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { PaperProvider } from 'react-native-paper';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { theme } from '@/lib/theme';
import { registerForPushNotifications } from '@/services/notifications';

function AuthGate({ children }: { children: React.ReactNode }) {
  const { session, profile, loading, configured, signOut } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const inAuth = segments[0] === '(auth)';
    const inInvite = segments[0] === 'invite';

    if (!configured) {
      if (!inAuth) router.replace('/(auth)/setup');
      return;
    }

    if (!session) {
      if (!inAuth && !inInvite) router.replace('/(auth)/sign-in');
      return;
    }

    // C4: soft-deleted accounts cannot use the app
    if (profile?.deleted_at) {
      void signOut().then(() => router.replace('/(auth)/sign-in'));
      return;
    }

    if (profile && !profile.onboarding_complete) {
      const onOnboarding = segments[0] === '(auth)' && segments[1] === 'onboarding';
      if (!onOnboarding) router.replace('/(auth)/onboarding');
      return;
    }

    if (session && profile?.onboarding_complete && inAuth) {
      router.replace('/(app)');
    }
  }, [session, profile, loading, configured, segments, router, signOut]);

  useEffect(() => {
    if (session && profile?.onboarding_complete && !profile.deleted_at) {
      void registerForPushNotifications();
    }
  }, [session, profile?.onboarding_complete, profile?.deleted_at]);

  return <>{children}</>;
}

export default function RootLayout() {
  return (
    <PaperProvider theme={theme}>
      <AuthProvider>
        <StatusBar style="dark" />
        <AuthGate>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="(app)" />
            <Stack.Screen name="invite/[code]" options={{ headerShown: true, title: 'Join group' }} />
            <Stack.Screen name="auth/callback" />
          </Stack>
        </AuthGate>
      </AuthProvider>
    </PaperProvider>
  );
}

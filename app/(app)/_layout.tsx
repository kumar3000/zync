import { Stack } from 'expo-router';

export default function AppLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'Your groups' }} />
      <Stack.Screen name="create-group" options={{ title: 'Create group' }} />
      <Stack.Screen name="join" options={{ title: 'Join with code' }} />
      <Stack.Screen name="inbox" options={{ title: 'Inbox' }} />
      <Stack.Screen name="account" options={{ title: 'Account' }} />
      <Stack.Screen name="group/[id]" options={{ headerShown: false }} />
      <Stack.Screen
        name="log/[groupId]"
        options={{ title: 'Log activity', presentation: 'modal' }}
      />
    </Stack>
  );
}

import * as AppleAuthentication from 'expo-apple-authentication';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { makeRedirectUri } from 'expo-auth-session';
import { decode } from 'base64-arraybuffer';
import { Platform } from 'react-native';
import { AVATAR_BUCKET, supabase } from '@/lib/supabase';

WebBrowser.maybeCompleteAuthSession();

export async function signInWithMagicLink(email: string) {
  const redirectTo = makeRedirectUri({ scheme: 'zync', path: 'auth/callback' });
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: { emailRedirectTo: redirectTo },
  });
  if (error) throw error;
}

export async function signInWithApple() {
  if (Platform.OS !== 'ios') {
    throw new Error('Apple Sign-In is only available on iOS');
  }
  const credential = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
  });
  if (!credential.identityToken) {
    throw new Error('No Apple identity token');
  }
  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
  });
  if (error) throw error;
}

export async function signInWithGoogle() {
  const redirectTo = makeRedirectUri({ scheme: 'zync', path: 'auth/callback' });
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: true,
    },
  });
  if (error) throw error;
  if (!data.url) throw new Error('No OAuth URL');

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success' || !result.url) {
    throw new Error('Google sign-in cancelled');
  }

  const url = Linking.parse(result.url);
  const params = url.queryParams ?? {};
  // PKCE: exchange code if present
  const code = typeof params.code === 'string' ? params.code : null;
  if (code) {
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) throw exchangeError;
    return;
  }

  const access_token =
    typeof params.access_token === 'string' ? params.access_token : null;
  const refresh_token =
    typeof params.refresh_token === 'string' ? params.refresh_token : null;
  if (access_token && refresh_token) {
    const { error: sessionError } = await supabase.auth.setSession({
      access_token,
      refresh_token,
    });
    if (sessionError) throw sessionError;
  }
}

export async function updateProfile(input: {
  display_name: string;
  avatar_url?: string | null;
  onboarding_complete?: boolean;
}) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');

  const patch: Record<string, unknown> = {
    display_name: input.display_name.trim(),
    onboarding_complete: input.onboarding_complete ?? true,
  };
  if (input.avatar_url !== undefined) {
    patch.avatar_url = input.avatar_url;
  }

  const { error } = await supabase.from('profiles').update(patch).eq('id', user.id);
  if (error) throw error;
}

/** Avatar from library/camera — never used for Verified activity proof. */
export async function pickAndUploadAvatar(): Promise<string> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');

  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Photo library permission is required for your avatar');
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.7,
  });
  if (result.canceled || !result.assets[0]?.uri) {
    throw new Error('Avatar pick cancelled');
  }

  const path = `${user.id}/avatar.jpg`;
  const base64 = await FileSystem.readAsStringAsync(result.assets[0].uri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, decode(base64), {
      contentType: 'image/jpeg',
      upsert: true,
    });
  if (uploadError) throw uploadError;

  const { data: signed, error: signedError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .createSignedUrl(path, 60 * 60 * 24 * 365);
  if (signedError) throw signedError;

  const avatarUrl = signed.signedUrl;
  const { error } = await supabase
    .from('profiles')
    .update({ avatar_url: avatarUrl })
    .eq('id', user.id);
  if (error) throw error;
  return avatarUrl;
}

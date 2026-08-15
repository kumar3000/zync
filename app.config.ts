import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig =>
  ({
    ...config,
    name: 'Zync',
    slug: 'zync',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    scheme: 'zync',
    splash: {
      image: './assets/splash-icon.png',
      resizeMode: 'contain',
      backgroundColor: '#0F766E',
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'com.zync.app',
      usesAppleSignIn: true,
      infoPlist: {
        NSCameraUsageDescription:
          'Zync needs the camera to capture in-app activity proof photos. Gallery uploads are not allowed for verified logs.',
        NSMicrophoneUsageDescription:
          'Zync does not record audio for activity proof; microphone access is unused in v1.',
        NSPhotoLibraryUsageDescription:
          'Zync does not use your photo library for verified activity proof.',
      },
    },
    android: {
      package: 'com.zync.app',
      adaptiveIcon: {
        backgroundColor: '#0F766E',
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      permissions: ['CAMERA', 'POST_NOTIFICATIONS'],
      predictiveBackGestureEnabled: false,
    },
    web: {
      favicon: './assets/favicon.png',
      bundler: 'metro',
    },
    plugins: [
      'expo-router',
      'expo-secure-store',
      'expo-font',
      'expo-web-browser',
      'expo-apple-authentication',
      [
        'expo-camera',
        {
          cameraPermission:
            'Zync needs the camera to capture in-app activity proof photos.',
          microphonePermission: false,
          recordAudioAndroid: false,
        },
      ],
      [
        'expo-image-picker',
        {
          photosPermission:
            'Zync uses your photo library only for your profile avatar — not for verified activity proof.',
        },
      ],
      [
        'expo-notifications',
        {
          icon: './assets/icon.png',
          color: '#0F766E',
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      eas: {
        projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID ?? 'zync-local-dev',
      },
    },
  }) as ExpoConfig;

import { MD3LightTheme, configureFonts } from 'react-native-paper';

const fontConfig = configureFonts({ config: { fontFamily: 'System' } });

export const colors = {
  primary: '#0F766E',
  primaryContainer: '#CCFBF1',
  secondary: '#0E7490',
  background: '#F8FAFC',
  surface: '#FFFFFF',
  error: '#B91C1C',
  verified: '#15803D',
  unverified: '#A16207',
  muted: '#64748B',
};

export const theme = {
  ...MD3LightTheme,
  fonts: fontConfig,
  colors: {
    ...MD3LightTheme.colors,
    primary: colors.primary,
    primaryContainer: colors.primaryContainer,
    secondary: colors.secondary,
    background: colors.background,
    surface: colors.surface,
    error: colors.error,
  },
};

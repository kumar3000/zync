import React from 'react';
import { StyleSheet } from 'react-native';
import { Banner, Text } from 'react-native-paper';
import { MEDICAL_DISCLAIMER } from '@/types';

export function MedicalDisclaimerBanner({ visible = true }: { visible?: boolean }) {
  if (!visible) return null;
  return (
    <Banner visible icon="information" style={styles.banner}>
      <Text variant="bodySmall">{MEDICAL_DISCLAIMER}</Text>
    </Banner>
  );
}

const styles = StyleSheet.create({
  banner: { marginBottom: 8 },
});

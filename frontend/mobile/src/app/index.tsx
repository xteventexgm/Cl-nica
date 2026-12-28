import React from 'react';
import { Redirect } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '@/auth/auth.context';
import { LoadingView } from '@/components/ui';
import { colors } from '@/theme/tokens';

export default function EntryIndex() {
  const { session, isHydrating } = useAuth();

  if (isHydrating) {
    return (
      <View style={styles.center}>
        <LoadingView label="Restaurando sesión segura..." />
      </View>
    );
  }

  return session ? <Redirect href="/(tabs)" /> : <Redirect href="/(auth)/login" />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: colors.canvas,
    justifyContent: 'center',
  },
});

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { colors, spacing } from '@/theme/tokens';

/**
 * Muestra aviso inmediato cuando el dispositivo pierde conectividad de red (degradación controlada).
 */
export function NetworkBanner() {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      setIsOffline(state.isConnected === false);
    });
    return () => unsub();
  }, []);

  if (!isOffline) return null;

  return (
    <View style={styles.container}>
      <Text style={styles.text}>
        Sin conexión a red — Operando en modo degradado. Los retiros pendientes conservan su
        Idempotency-Key para reintento seguro.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.warnSoft,
    borderBottomWidth: 1,
    borderBottomColor: colors.warnBorder,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  text: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.warn,
    textAlign: 'center',
  },
});

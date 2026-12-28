import React from 'react';
import { Redirect, Tabs, useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/auth/auth.context';
import { useSseAlerts } from '@/hooks/use-sse';
import { colors } from '@/theme/tokens';

export default function TabsLayout() {
  const router = useRouter();
  const { session, permissions, logout } = useAuth();
  const { liveAlerts } = useSseAlerts();

  if (!session || !permissions) {
    return <Redirect href="/(auth)/login" />;
  }

  async function handleLogout() {
    await logout();
    router.replace('/(auth)/login');
  }

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.inkSecondary,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
        },
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.inkPrimary,
        headerTitleStyle: { fontWeight: '600', fontSize: 16 },
        headerRight: () => (
          <Pressable
            onPress={() => void handleLogout()}
            style={styles.logoutBtn}
            accessibilityRole="button"
            accessibilityLabel="Cambiar de usuario o cerrar sesión"
          >
            <Ionicons name="log-out-outline" size={18} color={colors.accent} />
            <Text style={styles.logoutText}>{session.user.role}</Text>
          </Pressable>
        ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Inicio',
          tabBarBadge: liveAlerts.length > 0 ? liveAlerts.length : undefined,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="pulse-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="withdrawals"
        options={{
          title: 'Retiros',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="shield-checkmark-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="encounters"
        options={{
          title: 'Expedientes',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="people-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="approvals"
        options={{
          title: 'Aprobaciones',
          href: permissions.canViewApprovals ? '/(tabs)/approvals' : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="checkmark-done-circle-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="inventory"
        options={{
          title: 'Inventario',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="cube-outline" size={size} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginRight: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: colors.accentSoft,
  },
  logoutText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.accent,
    fontFamily: 'monospace',
  },
});

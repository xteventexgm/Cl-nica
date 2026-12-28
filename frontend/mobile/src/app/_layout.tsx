import React, { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '@/auth/auth.context';
import { NetworkBanner } from '@/components/NetworkBanner';
import { SseProvider } from '@/hooks/use-sse';
import { colors } from '@/theme/tokens';

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 15_000,
          },
        },
      }),
  );

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <SseProvider>
            <StatusBar style="dark" />
            <NetworkBanner />
            <Stack
              screenOptions={{
                headerStyle: { backgroundColor: colors.surface },
                headerTintColor: colors.inkPrimary,
                headerTitleStyle: { fontWeight: '600', fontSize: 16 },
                contentStyle: { backgroundColor: colors.canvas },
              }}
            >
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen
                name="withdrawals/[id]"
                options={{ title: 'Detalle del Retiro' }}
              />
              <Stack.Screen
                name="patients/[id]"
                options={{ title: 'Historial Paciente 360°' }}
              />
              <Stack.Screen
                name="modals/scanner"
                options={{ presentation: 'modal', title: 'Escáner RFID / QR' }}
              />
              <Stack.Screen
                name="modals/kpis-ai"
                options={{ presentation: 'modal', title: 'KPIs y Asistente IA' }}
              />
              <Stack.Screen
                name="modals/document-upload"
                options={{ presentation: 'modal', title: 'Adjuntar Evidencia (MinIO)' }}
              />
            </Stack>
          </SseProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

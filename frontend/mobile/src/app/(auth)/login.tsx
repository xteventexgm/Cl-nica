import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { formatApiErrorForUser } from '@/api/client';
import { createApiClient } from '@/api/endpoints';
import { MOBILE_SEED_ACCOUNTS, useAuth } from '@/auth/auth.context';
import { ActionButton, Card, FeedbackBanner, StatusBadge } from '@/components/ui';
import { colors, radius, spacing, typography } from '@/theme/tokens';

const URL_PRESETS = [
  { label: 'Emulador Android', url: 'http://10.0.2.2:3001/api/v1' },
  { label: 'Localhost / iOS', url: 'http://localhost:3001/api/v1' },
];

export default function LoginScreen() {
  const router = useRouter();
  const { apiUrl, setApiUrl, loginWithDevAccount, loginWithKeycloakOidc } = useAuth();

  const [urlDraft, setUrlDraft] = useState(apiUrl);
  const [showUrlConfig, setShowUrlConfig] = useState(false);
  const [loadingEmail, setLoadingEmail] = useState<string | null>(null);
  const [oidcLoading, setOidcLoading] = useState(false);
  const [healthStatus, setHealthStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<{ title: string; message: string; traceId: string | null } | null>(null);

  const authMode = process.env.EXPO_PUBLIC_AUTH_MODE || 'hybrid';

  async function saveAndCheckHealth() {
    setErrorMsg(null);
    await setApiUrl(urlDraft);
    try {
      const res = await createApiClient(urlDraft).getHealthReady();
      setHealthStatus(`${res.status} (PG: ${res.dependencies.postgres.latencyMs}ms)`);
    } catch (err) {
      setHealthStatus('down');
      setErrorMsg(formatApiErrorForUser(err));
    }
  }

  async function handleDevLogin(email: string) {
    setErrorMsg(null);
    setLoadingEmail(email);
    try {
      if (urlDraft.trim() !== apiUrl) {
        await setApiUrl(urlDraft);
      }
      await loginWithDevAccount(email);
      router.replace('/(tabs)');
    } catch (err) {
      setErrorMsg(formatApiErrorForUser(err));
    } finally {
      setLoadingEmail(null);
    }
  }

  async function handleOidcLogin() {
    setErrorMsg(null);
    setOidcLoading(true);
    try {
      if (urlDraft.trim() !== apiUrl) {
        await setApiUrl(urlDraft);
      }
      await loginWithKeycloakOidc();
      router.replace('/(tabs)');
    } catch (err) {
      setErrorMsg(formatApiErrorForUser(err));
    } finally {
      setOidcLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={styles.logoMark}>
            <Text style={styles.logoText}>SL</Text>
          </View>
          <Text style={typography.title}>Clínica Santa Lucía</Text>
          <Text style={[typography.caption, styles.subtitle]}>
            App Móvil SIG · Custodia de Medicamentos Controlados (Expo SDK 57)
          </Text>
        </View>

        {errorMsg ? (
          <FeedbackBanner
            kind="error"
            title={errorMsg.title}
            message={errorMsg.message}
            traceId={errorMsg.traceId}
          />
        ) : null}

        {/* Bloque OIDC estándar Keycloak */}
        <Card style={styles.section}>
          <Text style={typography.heading}>Acceso Corporativo (OIDC / OAuth 2.0)</Text>
          <Text style={[typography.caption, styles.mtXs]}>
            Inicia sesión con tu cuenta institucional de Keycloak (PKCE + almacenamiento cifrado
            SecureStore).
          </Text>
          <View style={styles.mtMd}>
            <ActionButton
              label="Iniciar sesión con Keycloak OIDC"
              onPress={() => void handleOidcLogin()}
              loading={oidcLoading}
            />
          </View>
        </Card>

        {/* Selector rápido de desarrollo (solo AUTH_MODE=hybrid) */}
        {authMode === 'hybrid' ? (
          <Card style={styles.section}>
            <Text style={typography.heading}>Acceso Rápido de Pruebas (7 roles semilla)</Text>
            <Text style={[typography.caption, styles.mtXs]}>
              Usa <Text style={typography.mono}>POST /api/v1/auth/dev-token</Text> para probar
              aislamiento por sede, RBAC y Segregación de Funciones.
            </Text>

            <View style={styles.roleList}>
              {MOBILE_SEED_ACCOUNTS.map((acc) => {
                const busy = loadingEmail === acc.email;
                return (
                  <Pressable
                    key={acc.email}
                    onPress={() => void handleDevLogin(acc.email)}
                    disabled={loadingEmail !== null}
                    style={({ pressed }) => [
                      styles.accountRow,
                      pressed ? styles.accountPressed : null,
                    ]}
                  >
                    <View style={styles.accountMeta}>
                      <Text style={typography.subheading}>{acc.label}</Text>
                      <Text style={typography.caption}>
                        {acc.scope} · {acc.email}
                      </Text>
                    </View>
                    <StatusBadge value={busy ? '...' : acc.role} />
                  </Pressable>
                );
              })}
            </View>
          </Card>
        ) : null}

        {/* Configuración de servidor Backend (Emulador / IP LAN) */}
        <Card style={styles.section}>
          <Pressable
            onPress={() => setShowUrlConfig((s) => !s)}
            style={styles.configToggle}
          >
            <View style={styles.rowCenter}>
              <Ionicons name="server-outline" size={18} color={colors.accent} />
              <Text style={[typography.subheading, styles.mlSm]}>
                Servidor API ({apiUrl})
              </Text>
            </View>
            <Ionicons
              name={showUrlConfig ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={colors.inkSecondary}
            />
          </Pressable>

          {showUrlConfig ? (
            <View style={styles.mtMd}>
              <Text style={typography.caption}>
                Si pruebas en un celular físico Android/iOS, coloca la IP LAN de tu PC (ej.
                http://192.168.1.25:3001/api/v1).
              </Text>
              <TextInput
                value={urlDraft}
                onChangeText={setUrlDraft}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="http://192.168.1.10:3001/api/v1"
                style={styles.input}
              />
              <View style={styles.presetRow}>
                {URL_PRESETS.map((p) => (
                  <Pressable
                    key={p.url}
                    onPress={() => setUrlDraft(p.url)}
                    style={styles.presetChip}
                  >
                    <Text style={styles.presetText}>{p.label}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.mtMd}>
                <ActionButton
                  label="Guardar y probar /health/ready"
                  variant="secondary"
                  onPress={() => void saveAndCheckHealth()}
                />
              </View>
              {healthStatus ? (
                <Text style={[typography.mono, styles.healthText]}>
                  Estado backend: {healthStatus}
                </Text>
              ) : null}
            </View>
          ) : null}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  scroll: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  header: {
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  logoMark: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  logoText: {
    color: colors.inkInverse,
    fontSize: 22,
    fontWeight: '700',
  },
  subtitle: {
    textAlign: 'center',
    marginTop: 4,
  },
  section: {
    gap: spacing.xs,
  },
  mtXs: { marginTop: spacing.xs },
  mtMd: { marginTop: spacing.md },
  mlSm: { marginLeft: spacing.sm },
  roleList: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.canvas,
    minHeight: 54,
  },
  accountPressed: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accent,
  },
  accountMeta: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  configToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  input: {
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    backgroundColor: colors.canvas,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 13,
    fontFamily: 'monospace',
    color: colors.inkPrimary,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  presetChip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: colors.surfaceMuted,
  },
  presetText: {
    fontSize: 12,
    color: colors.inkPrimary,
    fontWeight: '500',
  },
  healthText: {
    marginTop: spacing.sm,
    color: colors.accent,
  },
});

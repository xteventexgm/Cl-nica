import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/auth/auth.context';
import {
  ActionButton,
  Card,
  EmptyState,
  FeedbackBanner,
  StatusBadge,
} from '@/components/ui';
import { useApi } from '@/hooks/use-api';
import { useSseAlerts } from '@/hooks/use-sse';
import { colors, radius, spacing, typography } from '@/theme/tokens';
import { formatDateTime } from '@/utils/formatters';

export default function HomeTab() {
  const router = useRouter();
  const api = useApi();
  const { session, permissions } = useAuth();
  const { connected, liveAlerts, clearAlerts } = useSseAlerts();

  const branchesQuery = useQuery({
    queryKey: ['branches', session?.user.id],
    queryFn: () => api.listBranches(),
    enabled: Boolean(session),
  });

  const approvalsQuery = useQuery({
    queryKey: ['approvals-pending', session?.user.id],
    queryFn: () => api.listApprovals('PENDIENTE'),
    enabled: Boolean(session && permissions?.canViewApprovals),
  });

  const iotAlertsQuery = useQuery({
    queryKey: ['iot-alerts', session?.user.id],
    queryFn: () => api.listIotAlerts(),
    enabled: Boolean(session),
  });

  const refreshing =
    branchesQuery.isRefetching || approvalsQuery.isRefetching || iotAlertsQuery.isRefetching;

  function onRefresh() {
    void branchesQuery.refetch();
    if (permissions?.canViewApprovals) void approvalsQuery.refetch();
    void iotAlertsQuery.refetch();
  }

  const branches = branchesQuery.data ?? [];
  const allCabinets = branches.flatMap((b) =>
    b.cabinets.map((c) => ({ ...c, branchCode: b.code })),
  );
  const offlineCabinets = allCabinets.filter((c) => c.status === 'OFFLINE');

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {/* Tarjeta de identidad y alcance por sede */}
      <Card>
        <View style={styles.rowBetween}>
          <View style={styles.flex1}>
            <Text style={typography.heading}>{session?.user.fullName}</Text>
            <Text style={[typography.caption, styles.mtXs]}>
              {session?.user.isGlobalScope
                ? 'Alcance Global (Sede Norte + Sede Sur)'
                : `Sede autorizada: ${session?.user.branchCodes.join(', ')}`}
            </Text>
          </View>
          <StatusBadge value={session?.user.role ?? '—'} />
        </View>

        <View style={styles.sseRow}>
          <Ionicons
            name={connected ? 'radio' : 'radio-outline'}
            size={16}
            color={connected ? colors.ok : colors.warn}
          />
          <Text style={styles.sseText}>
            Stream SSE IoT: {connected ? 'Conectado en vivo' : 'Reconectando...'}
          </Text>
        </View>
      </Card>

      {offlineCabinets.length > 0 ? (
        <FeedbackBanner
          kind="warning"
          title="Modo contingencia manual habilitado (Regla R4)"
          message={`Gabinete(s) sin conexión: ${offlineCabinets.map((c) => `${c.branchCode}/${c.code}`).join(', ')}. Los retiros desde el móvil se marcarán como MANUAL_CONTINGENCY.`}
        />
      ) : null}

      {/* Acciones operativas principales */}
      <View style={styles.actionsGrid}>
        {permissions?.canCreateWithdrawal ? (
          <View style={styles.actionHalf}>
            <ActionButton
              label="Escanear RFID / QR"
              onPress={() => router.push('/modals/scanner')}
            />
          </View>
        ) : null}
        <View style={styles.actionHalf}>
          <ActionButton
            label="KPIs y Asistente IA"
            variant="secondary"
            onPress={() => router.push('/modals/kpis-ai')}
          />
        </View>
      </View>

      {/* Alertas SSE recibidas en tiempo real */}
      {liveAlerts.length > 0 ? (
        <Card>
          <View style={styles.rowBetween}>
            <Text style={typography.heading}>Alertas en vivo SSE ({liveAlerts.length})</Text>
            <ActionButton label="Limpiar" variant="ghost" onPress={clearAlerts} />
          </View>
          <View style={styles.gapSm}>
            {liveAlerts.slice(0, 4).map((a) => (
              <View key={a.id} style={styles.alertBox}>
                <View style={styles.rowBetween}>
                  <StatusBadge value={a.eventType} />
                  <Text style={typography.mono}>{formatDateTime(a.timestamp)}</Text>
                </View>
                <Text style={[typography.body, styles.mtXs]}>{a.message}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {/* Estado de gabinetes por sede */}
      <Card>
        <Text style={typography.heading}>Gabinetes de custodia ({allCabinets.length})</Text>
        <View style={styles.gapSm}>
          {allCabinets.map((cab) => (
            <View key={cab.id} style={styles.cabinetRow}>
              <View style={styles.flex1}>
                <Text style={typography.subheading}>
                  {cab.branchCode} / {cab.code}
                </Text>
                <Text style={typography.caption}>
                  {cab.name} · Rango {cab.tempMinC}–{cab.tempMaxC} °C
                </Text>
              </View>
              <View style={styles.badgeCol}>
                <StatusBadge value={cab.status} />
                {cab.isLocked ? <StatusBadge value="LOCKED" /> : null}
              </View>
            </View>
          ))}
          {allCabinets.length === 0 ? (
            <EmptyState title="Sin gabinetes cargados" subtitle="Desliza hacia abajo para actualizar." />
          ) : null}
        </View>
      </Card>

      {/* Resumen rápido de aprobaciones y alertas históricas */}
      <View style={styles.kpiRow}>
        {permissions?.canViewApprovals ? (
          <Card style={styles.flex1}>
            <Text style={typography.caption}>Aprobaciones pendientes</Text>
            <Text style={styles.bigMetric}>{(approvalsQuery.data ?? []).length}</Text>
          </Card>
        ) : null}
        <Card style={styles.flex1}>
          <Text style={typography.caption}>Alertas IoT registradas</Text>
          <Text style={styles.bigMetric}>{(iotAlertsQuery.data ?? []).length}</Text>
        </Card>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, gap: spacing.lg },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  flex1: { flex: 1 },
  mtXs: { marginTop: 4 },
  sseRow: {
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sseText: { fontSize: 12, color: colors.inkSecondary, fontWeight: '500' },
  actionsGrid: { flexDirection: 'row', gap: spacing.sm },
  actionHalf: { flex: 1 },
  gapSm: { marginTop: spacing.md, gap: spacing.sm },
  alertBox: {
    borderWidth: 1,
    borderColor: colors.critBorder,
    backgroundColor: colors.critSoft,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  cabinetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.md,
    backgroundColor: colors.canvas,
  },
  badgeCol: { gap: 4, alignItems: 'flex-end' },
  kpiRow: { flexDirection: 'row', gap: spacing.md },
  bigMetric: { fontSize: 26, fontWeight: '700', color: colors.accent, marginTop: 4 },
});

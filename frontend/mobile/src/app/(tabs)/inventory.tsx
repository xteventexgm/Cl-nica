import React, { useCallback, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatApiErrorForUser } from '@/api/client';
import { MobileBatchItem } from '@/api/endpoints';
import { useAuth } from '@/auth/auth.context';
import {
  ActionButton,
  Card,
  EmptyState,
  FeedbackBanner,
  StatusBadge,
} from '@/components/ui';
import { useApi } from '@/hooks/use-api';
import { colors, radius, spacing, typography } from '@/theme/tokens';
import { daysUntil, formatDate, formatUsd } from '@/utils/formatters';

export default function InventoryTab() {
  const router = useRouter();
  const api = useApi();
  const queryClient = useQueryClient();
  const { session, permissions } = useAuth();
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error' | 'warning';
    title?: string;
    message: string;
    traceId?: string | null;
  } | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['batches', session?.user.id],
    queryFn: () => api.listBatches(),
    enabled: Boolean(session),
  });

  const devicesQuery = useQuery({
    queryKey: ['iot-devices', session?.user.id],
    queryFn: () => api.listIotDevices(),
    enabled: Boolean(session),
  });

  const wastageMutation = useMutation({
    mutationFn: (batch: MobileBatchItem) =>
      api.createWastage({
        batchId: batch.id,
        quantity: 1,
        cause: batch.status === 'CUARENTENA' ? 'CADENA_FRIO' : 'DANO_FISICO',
        notes: 'Merma solicitada desde app móvil',
      }),
    onSuccess: (res, batch) => {
      setFeedback({
        kind: 'success',
        title: `Merma solicitada (${batch.batchNumber})`,
        message: `Aprobación SoD #${res.approvalRequestId.slice(0, 10)} enviada a GERENCIA.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
    },
    onError: (err) => {
      const f = formatApiErrorForUser(err);
      setFeedback({ kind: 'error', title: f.title, message: f.message, traceId: f.traceId });
    },
  });

  const lockMutation = useMutation({
    mutationFn: ({ cabinetId, accion }: { cabinetId: string; accion: 'bloquear' | 'desbloquear' }) =>
      api.sendCabinetLockCommand({
        cabinetId,
        accion,
        motivo: `Comando ${accion} ejecutado desde móvil (${session?.user.role})`,
      }),
    onSuccess: (res, vars) => {
      setFeedback({
        kind: 'success',
        message: `Comando ${vars.accion} encolado a ${res.topic} (QoS 1).`,
      });
      void queryClient.invalidateQueries({ queryKey: ['iot-devices'] });
      void queryClient.invalidateQueries({ queryKey: ['branches'] });
    },
    onError: (err) => {
      const f = formatApiErrorForUser(err);
      setFeedback({ kind: 'error', title: f.title, message: f.message, traceId: f.traceId });
    },
  });

  const tempSimMutation = useMutation({
    mutationFn: (deviceId: string) =>
      api.simulateTemperature({
        msgId: `mob-r3-${Date.now()}`,
        deviceId,
        valorC: 14.5,
        humedadPct: 68,
        ts: new Date().toISOString(),
      }),
    onSuccess: (res) => {
      setFeedback({
        kind: 'warning',
        title: 'Regla R3 disparada (14.5 °C)',
        message: `Lotes en cuarentena: ${res.quarantinedBatches.length} · Alertas reposición SCM: ${res.replenishmentAlertsCreated}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['batches'] });
      void queryClient.invalidateQueries({ queryKey: ['iot-alerts'] });
    },
    onError: (err) => {
      const f = formatApiErrorForUser(err);
      setFeedback({ kind: 'error', title: f.title, message: f.message, traceId: f.traceId });
    },
  });

  const renderBatch = useCallback(
    ({ item }: { item: MobileBatchItem }) => {
      const days = daysUntil(item.expiresAt);
      return (
        <Card>
          <View style={styles.rowBetween}>
            <Text style={[typography.mono, styles.batchCode]}>{item.batchNumber}</Text>
            <StatusBadge value={item.status} />
          </View>
          <Text style={[typography.subheading, styles.mtXs]}>{item.product.name}</Text>
          <Text style={typography.caption}>
            {item.branch.code} / {item.cabinet.code} · Stock: {item.quantityAvailable} u. · Costo:{' '}
            {formatUsd(item.unitCostUsd)}
          </Text>
          <View style={[styles.rowBetween, styles.mtXs]}>
            <Text style={typography.caption}>
              Vence: {formatDate(item.expiresAt)} ({days >= 0 ? `en ${days} d` : `vencido hace ${Math.abs(days)} d`})
            </Text>
            {item.product.requiresColdChain ? (
              <Text style={styles.coldTag}>2–8 °C</Text>
            ) : null}
          </View>
          {item.quarantineReason ? (
            <Text style={styles.quarantineText}>{item.quarantineReason}</Text>
          ) : null}

          <View style={styles.actionRow}>
            {permissions?.canRequestWastage && item.quantityAvailable > 0 ? (
              <View style={styles.flex1}>
                <ActionButton
                  label="Solicitar merma (-1)"
                  variant="secondary"
                  loading={wastageMutation.isPending}
                  onPress={() => wastageMutation.mutate(item)}
                />
              </View>
            ) : null}
            {permissions?.canUploadDocuments ? (
              <View style={styles.flex1}>
                <ActionButton
                  label="Evidencia foto"
                  variant="ghost"
                  onPress={() =>
                    router.push({
                      pathname: '/modals/document-upload',
                      params: {
                        branchId: item.branchId,
                        entityType: 'InventoryBatch',
                        entityId: item.id,
                      },
                    })
                  }
                />
              </View>
            ) : null}
          </View>
        </Card>
      );
    },
    [permissions?.canRequestWastage, permissions?.canUploadDocuments, wastageMutation, router],
  );

  const devices = devicesQuery.data ?? [];
  const tempSensor = devices.find((d) => d.deviceType === 'TEMP_HUMIDITY') ?? devices[0];

  const header = (
    <View style={styles.headerBlock}>
      {feedback ? (
        <FeedbackBanner
          kind={feedback.kind}
          title={feedback.title}
          message={feedback.message}
          traceId={feedback.traceId}
        />
      ) : null}

      {/* Control IoT de Gabinetes */}
      {permissions?.canLockCabinet && devices.length > 0 ? (
        <Card>
          <Text style={typography.heading}>Control IoT de Gabinetes (QoS 1)</Text>
          <View style={styles.gapSm}>
            {devices.slice(0, 3).map((dev) => (
              <View key={dev.id} style={styles.devRow}>
                <View style={styles.flex1}>
                  <Text style={typography.mono}>{dev.cabinet.code} ({dev.branch.code})</Text>
                  <Text style={typography.caption}>
                    {dev.deviceId} · {dev.cabinet.isLocked ? 'BLOQUEADO' : dev.cabinet.status}
                  </Text>
                </View>
                <ActionButton
                  label={dev.cabinet.isLocked ? 'Desbloquear' : 'Bloquear'}
                  variant={dev.cabinet.isLocked ? 'secondary' : 'danger'}
                  loading={lockMutation.isPending}
                  onPress={() =>
                    lockMutation.mutate({
                      cabinetId: dev.cabinet.id,
                      accion: dev.cabinet.isLocked ? 'desbloquear' : 'bloquear',
                    })
                  }
                />
              </View>
            ))}

            {permissions.canSimulateIot && tempSensor ? (
              <ActionButton
                label="Simular Alerta Térmica R3 (14.5 °C → Cuarentena)"
                variant="danger"
                loading={tempSimMutation.isPending}
                onPress={() => tempSimMutation.mutate(tempSensor.deviceId)}
              />
            ) : null}
          </View>
        </Card>
      ) : null}

      <Text style={typography.heading}>
        Lotes ordenados por FEFO ({(batchesQuery.data ?? []).length})
      </Text>
    </View>
  );

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={batchesQuery.data ?? []}
      keyExtractor={(item) => item.id}
      renderItem={renderBatch}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <EmptyState title="Sin lotes en inventario" subtitle="Verifica la conexión con el backend." />
      }
      refreshControl={
        <RefreshControl
          refreshing={batchesQuery.isRefetching}
          onRefresh={() => {
            void batchesQuery.refetch();
            void devicesQuery.refetch();
          }}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, gap: spacing.md },
  headerBlock: { gap: spacing.md },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  flex1: { flex: 1 },
  batchCode: { fontWeight: '700', color: colors.inkPrimary },
  mtXs: { marginTop: 4 },
  gapSm: { marginTop: spacing.sm, gap: spacing.sm },
  coldTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.info,
    backgroundColor: colors.infoSoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  quarantineText: {
    marginTop: 6,
    fontSize: 12,
    color: colors.crit,
    fontWeight: '500',
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  devRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.sm,
    backgroundColor: colors.canvas,
  },
});

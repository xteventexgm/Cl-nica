import React, { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatApiErrorForUser } from '@/api/client';
import { useAuth } from '@/auth/auth.context';
import {
  ActionButton,
  Card,
  FeedbackBanner,
  LoadingView,
  StatusBadge,
} from '@/components/ui';
import { useApi } from '@/hooks/use-api';
import { colors, radius, spacing, typography } from '@/theme/tokens';
import { formatDateTime, formatUsd } from '@/utils/formatters';

export default function WithdrawalDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const api = useApi();
  const queryClient = useQueryClient();
  const { permissions } = useAuth();

  const [usedQtyText, setUsedQtyText] = useState<string>('');
  const [simulateBillingFail, setSimulateBillingFail] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error' | 'warning' | 'info';
    title?: string;
    message: string;
    traceId?: string | null;
  } | null>(null);

  const detailQuery = useQuery({
    queryKey: ['withdrawal-detail', id],
    queryFn: () => api.getWithdrawalById(id),
    enabled: Boolean(id),
  });

  const activeEncountersQuery = useQuery({
    queryKey: ['encounters-active'],
    queryFn: () => api.listEncounters('ACTIVO'),
    enabled: detailQuery.data?.status === 'PENDIENTE_EXPEDIENTE',
  });

  const docsQuery = useQuery({
    queryKey: ['documents', 'Withdrawal', id],
    queryFn: () => api.listDocuments('Withdrawal', id),
    enabled: Boolean(id),
  });

  const linkMutation = useMutation({
    mutationFn: (encounterId: string) => api.linkEncounter(id, { encounterId }),
    onSuccess: () => {
      setFeedback({ kind: 'success', message: 'Expediente activo vinculado correctamente.' });
      void queryClient.invalidateQueries({ queryKey: ['withdrawal-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
    },
    onError: (err) => {
      const f = formatApiErrorForUser(err);
      setFeedback({ kind: 'error', title: f.title, message: f.message, traceId: f.traceId });
    },
  });

  const closeMutation = useMutation({
    mutationFn: () => {
      const w = detailQuery.data;
      const first = w?.items[0];
      const used =
        usedQtyText.trim() !== ''
          ? Math.max(0, Number(usedQtyText) || 0)
          : first?.quantityRequested ?? 0;
      return api.closeWithdrawal(
        id,
        first ? { usages: [{ withdrawalItemId: first.id, quantityUsed: used }] } : {},
      );
    },
    onSuccess: () => {
      setFeedback({
        kind: 'success',
        message: 'Retiro cerrado. Las unidades no utilizadas regresaron automáticamente al lote.',
      });
      void queryClient.invalidateQueries({ queryKey: ['withdrawal-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
      void queryClient.invalidateQueries({ queryKey: ['batches'] });
    },
    onError: (err) => {
      const f = formatApiErrorForUser(err);
      setFeedback({ kind: 'error', title: f.title, message: f.message, traceId: f.traceId });
    },
  });

  const billMutation = useMutation({
    mutationFn: () =>
      api.billWithdrawal(id, { simulateFailure: simulateBillingFail }),
    onSuccess: (inv) => {
      setFeedback({
        kind: 'success',
        title: `Factura ${inv.invoiceNumber} emitida`,
        message: `Total cobrado sobre consumo real: ${formatUsd(inv.totalUsd)}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['withdrawal-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
    },
    onError: (err) => {
      const f = formatApiErrorForUser(err);
      setFeedback({
        kind: f.code === 'BILLING_FAILED_COMPENSATED' ? 'warning' : 'error',
        title: f.title,
        message: f.message,
        traceId: f.traceId,
      });
      void queryClient.invalidateQueries({ queryKey: ['withdrawal-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
    },
  });

  if (detailQuery.isLoading || !detailQuery.data) {
    return <LoadingView label="Cargando detalle del retiro..." />;
  }

  const w = detailQuery.data;
  const firstItem = w.items[0];
  const sameBranchEncounters = (activeEncountersQuery.data ?? []).filter(
    (e) => e.branchId === w.branchId,
  );

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      {feedback ? (
        <FeedbackBanner
          kind={feedback.kind}
          title={feedback.title}
          message={feedback.message}
          traceId={feedback.traceId}
        />
      ) : null}

      <Card>
        <View style={styles.rowBetween}>
          <Text style={[typography.mono, styles.codeTitle]}>{w.code}</Text>
          <StatusBadge value={w.status} />
        </View>
        <Text style={[typography.caption, styles.mtXs]}>
          {w.branch.name} · Gabinete {w.cabinet.code} · Origen: {w.origin}
        </Text>
        <Text style={[typography.caption, styles.mtXs]}>
          Solicitado por {w.requestedBy.fullName} ({w.requestedBy.role}) ·{' '}
          {formatDateTime(w.createdAt)}
        </Text>
        <Text style={[typography.body, styles.mtSm]}>
          Expediente:{' '}
          {w.encounter
            ? `${w.encounter.code} (${w.encounter.patient.fullName})`
            : 'Sin expediente vinculado (Regla R1)'}
        </Text>
      </Card>

      <Card>
        <Text style={typography.heading}>Medicamentos / Insumos retirados</Text>
        <View style={styles.gapSm}>
          {w.items.map((it) => (
            <View key={it.id} style={styles.itemBox}>
              <Text style={typography.subheading}>{it.product.name}</Text>
              <Text style={typography.mono}>Lote: {it.batch.batchNumber}</Text>
              <Text style={typography.caption}>
                Solicitado: {it.quantityRequested} · Usado: {it.quantityUsed} · Devuelto:{' '}
                {it.quantityReturned} · Precio u.: {formatUsd(it.unitPriceUsd)}
              </Text>
            </View>
          ))}
        </View>
      </Card>

      {/* Vincular expediente (PENDIENTE_EXPEDIENTE -> VINCULADO) */}
      {w.status === 'PENDIENTE_EXPEDIENTE' && permissions?.canCreateWithdrawal ? (
        <Card>
          <Text style={typography.heading}>Vincular a expediente activo</Text>
          <View style={styles.gapSm}>
            {sameBranchEncounters.map((enc) => (
              <ActionButton
                key={enc.id}
                label={`Vincular a ${enc.code} (${enc.patient.fullName})`}
                variant="secondary"
                loading={linkMutation.isPending}
                onPress={() => linkMutation.mutate(enc.id)}
              />
            ))}
          </View>
        </Card>
      ) : null}

      {/* Cerrar retiro con devolución parcial (VINCULADO -> CERRADO) */}
      {w.status === 'VINCULADO' && permissions?.canCloseWithdrawal && firstItem ? (
        <Card>
          <Text style={typography.heading}>Cerrar retiro (cobrar solo lo usado)</Text>
          <Text style={[typography.caption, styles.mtXs]}>
            Indica cuántas unidades de {firstItem.quantityRequested} se utilizaron realmente. El
            sobrante retorna automáticamente al lote.
          </Text>
          <TextInput
            value={usedQtyText}
            onChangeText={setUsedQtyText}
            keyboardType="number-pad"
            placeholder={String(firstItem.quantityRequested)}
            style={styles.input}
          />
          <ActionButton
            label="Confirmar cierre de retiro"
            loading={closeMutation.isPending}
            onPress={() => closeMutation.mutate()}
          />
        </Card>
      ) : null}

      {/* Facturación simulada + prueba de compensación BillingFailed */}
      {(w.status === 'CERRADO' || w.status === 'PENDIENTE_CONCILIACION') &&
      permissions?.canBillWithdrawal ? (
        <Card>
          <Text style={typography.heading}>Facturación simulada</Text>
          <View style={styles.switchRow}>
            <Text style={[typography.caption, styles.flex1]}>
              Simular fallo de facturación (demuestra compensación BillingFailed → 503)
            </Text>
            <Switch value={simulateBillingFail} onValueChange={setSimulateBillingFail} />
          </View>
          <ActionButton
            label={simulateBillingFail ? 'Emitir con fallo simulado' : 'Emitir factura'}
            variant={simulateBillingFail ? 'danger' : 'primary'}
            loading={billMutation.isPending}
            onPress={() => billMutation.mutate()}
          />
        </Card>
      ) : null}

      {/* Evidencias documentales en MinIO */}
      <Card>
        <View style={styles.rowBetween}>
          <Text style={typography.heading}>Evidencias MinIO ({(docsQuery.data ?? []).length})</Text>
          {permissions?.canUploadDocuments ? (
            <ActionButton
              label="Adjuntar foto"
              variant="secondary"
              onPress={() =>
                router.push({
                  pathname: '/modals/document-upload',
                  params: { branchId: w.branchId, entityType: 'Withdrawal', entityId: w.id },
                })
              }
            />
          ) : null}
        </View>
        {(docsQuery.data ?? []).map((doc) => (
          <View key={doc.id} style={styles.docRow}>
            <Text style={typography.subheading}>{doc.fileName}</Text>
            <Text style={typography.mono}>SHA-256: {doc.sha256.slice(0, 18)}...</Text>
          </View>
        ))}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, gap: spacing.md },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  flex1: { flex: 1 },
  codeTitle: { fontSize: 15, fontWeight: '700', color: colors.inkPrimary },
  mtXs: { marginTop: 4 },
  mtSm: { marginTop: spacing.sm },
  gapSm: { marginTop: spacing.sm, gap: spacing.sm },
  itemBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.md,
    backgroundColor: colors.canvas,
    gap: 3,
  },
  input: {
    marginVertical: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: 'monospace',
    backgroundColor: colors.canvas,
    color: colors.inkPrimary,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginVertical: spacing.md,
  },
  docRow: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});

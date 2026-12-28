import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { formatApiErrorForUser } from '@/api/client';
import { MobileWithdrawalItem } from '@/api/endpoints';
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
import { formatDate, formatDateTime } from '@/utils/formatters';
import { createIdempotencyKey } from '@/utils/idempotency';

const WithdrawalRow = React.memo(function WithdrawalRow({
  item,
  onPress,
}: {
  item: MobileWithdrawalItem;
  onPress: (id: string) => void;
}) {
  const first = item.items[0];
  return (
    <Pressable
      onPress={() => onPress(item.id)}
      style={({ pressed }) => [styles.listItem, pressed ? styles.pressed : null]}
    >
      <View style={styles.rowBetween}>
        <Text style={[typography.mono, styles.boldCode]}>{item.code}</Text>
        <StatusBadge value={item.status} />
      </View>
      <Text style={[typography.caption, styles.mtXs]}>
        {item.branch.code} / {item.cabinet.code} · {formatDateTime(item.createdAt)} ·{' '}
        {item.origin}
      </Text>
      {first ? (
        <Text style={[typography.body, styles.mtXs]} numberOfLines={1}>
          {first.product.name} ({first.batch.batchNumber}) · {first.quantityRequested} u.
        </Text>
      ) : null}
      <View style={[styles.rowBetween, styles.mtXs]}>
        <Text style={typography.caption}>
          {item.encounter ? `Exp: ${item.encounter.code}` : 'Sin expediente (Regla R1)'}
        </Text>
        <Text style={[typography.caption, { color: item.fefoCompliant ? colors.ok : colors.warn }]}>
          FEFO: {item.fefoCompliant ? 'Cumple' : 'No óptimo'}
        </Text>
      </View>
    </Pressable>
  );
});

export default function WithdrawalsTab() {
  const router = useRouter();
  const params = useLocalSearchParams<{ scannedBatchId?: string; scanSource?: string }>();
  const api = useApi();
  const queryClient = useQueryClient();
  const { session, permissions } = useAuth();

  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [selectedEncounterId, setSelectedEncounterId] = useState<string>('');
  const [quantityText, setQuantityText] = useState('1');
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey('mob'));
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error' | 'warning' | 'info';
    title?: string;
    message: string;
    traceId?: string | null;
  } | null>(null);
  const [fefoRecommendedBatchId, setFefoRecommendedBatchId] = useState<string | null>(null);
  const [fefoBanner, setFefoBanner] = useState<string | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['batches', session?.user.id],
    queryFn: () => api.listBatches(),
    enabled: Boolean(session),
  });

  const encountersQuery = useQuery({
    queryKey: ['encounters-active', session?.user.id],
    queryFn: () => api.listEncounters('ACTIVO'),
    enabled: Boolean(session),
  });

  const withdrawalsQuery = useQuery({
    queryKey: ['withdrawals', session?.user.id],
    queryFn: () => api.listWithdrawals(),
    enabled: Boolean(session),
  });

  const branchesQuery = useQuery({
    queryKey: ['branches', session?.user.id],
    queryFn: () => api.listBranches(),
    enabled: Boolean(session),
  });

  const batches = batchesQuery.data ?? [];
  const encounters = encountersQuery.data ?? [];
  const withdrawals = withdrawalsQuery.data ?? [];

  // Aplicar lote seleccionado desde el modal Escáner RFID/QR
  useEffect(() => {
    if (params.scannedBatchId) {
      setSelectedBatchId(params.scannedBatchId);
      setFeedback({
        kind: 'info',
        title: `Lectura ${params.scanSource ?? 'RFID'} aplicada`,
        message: 'Lote cargado desde el escáner. Verifica sugerencia FEFO y expediente antes de confirmar.',
      });
    }
  }, [params.scannedBatchId, params.scanSource]);

  // Seleccionar primer lote disponible si no hay selección
  useEffect(() => {
    if (!selectedBatchId && batches.length > 0) {
      const firstAvail = batches.find((b) => b.status === 'DISPONIBLE') ?? batches[0];
      setSelectedBatchId(firstAvail.id);
    }
  }, [selectedBatchId, batches]);

  const activeBatch = useMemo(
    () => batches.find((b) => b.id === selectedBatchId) ?? null,
    [batches, selectedBatchId],
  );

  const activeCabinet = useMemo(() => {
    if (!activeBatch) return null;
    for (const br of branchesQuery.data ?? []) {
      const found = br.cabinets.find((c) => c.id === activeBatch.cabinetId);
      if (found) return found;
    }
    return null;
  }, [activeBatch, branchesQuery.data]);

  const isContingencyMode = activeCabinet?.status === 'OFFLINE';

  // Consultar sugerencia FEFO automáticamente al cambiar de lote
  useEffect(() => {
    if (!activeBatch || !permissions?.canCreateWithdrawal) {
      setFefoBanner(null);
      setFefoRecommendedBatchId(null);
      return;
    }
    let cancelled = false;
    const qty = Math.max(1, Number(quantityText) || 1);
    api
      .suggestFefo(activeBatch.productId, activeBatch.branchId, qty)
      .then((res) => {
        if (cancelled) return;
        setFefoRecommendedBatchId(res.recommendedPrimaryBatchId);
        if (res.allocations.length === 0) {
          setFefoBanner('Sin stock elegible FEFO para este producto en la sede.');
        } else if (res.recommendedPrimaryBatchId === activeBatch.id) {
          setFefoBanner(`FEFO óptimo: ${activeBatch.batchNumber} es el lote más próximo a vencer.`);
        } else {
          const rec = res.allocations[0];
          setFefoBanner(
            `Sugerencia FEFO: conviene usar ${rec.batchNumber} (vence ${formatDate(rec.expiresAt)}).`,
          );
        }
      })
      .catch(() => {
        if (!cancelled) setFefoBanner(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeBatch, quantityText, api, permissions?.canCreateWithdrawal]);

  const createMutation = useMutation({
    mutationFn: async (opts: { reuseKey: boolean }) => {
      if (!activeBatch) {
        throw new Error('Selecciona o escanea un lote antes de registrar el retiro.');
      }
      const keyToUse = opts.reuseKey ? idempotencyKey : createIdempotencyKey('mob');
      if (!opts.reuseKey) {
        setIdempotencyKey(keyToUse);
      }
      const qty = Math.max(1, Number(quantityText) || 1);
      return api.createWithdrawal(
        {
          branchId: activeBatch.branchId,
          cabinetId: activeBatch.cabinetId,
          ...(selectedEncounterId ? { encounterId: selectedEncounterId } : {}),
          origin: isContingencyMode ? 'MANUAL_CONTINGENCY' : 'MOBILE',
          items: [{ batchId: activeBatch.id, quantity: qty }],
        },
        keyToUse,
      );
    },
    onSuccess: (res) => {
      const replayNote = res.idempotentReplay ? ' [REPLAY IDEMPOTENTE: stock intacto]' : '';
      const r1Note =
        res.ruleTriggered === 'R1'
          ? ' · Regla R1 activada: solicitud enviada a Aprobaciones.'
          : '';
      setFeedback({
        kind: res.ruleTriggered === 'R1' ? 'warning' : 'success',
        title: `Retiro ${res.data.code} registrado`,
        message: `Estado: ${res.data.status}${replayNote}${r1Note}`,
      });
      void queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
      void queryClient.invalidateQueries({ queryKey: ['batches'] });
      void queryClient.invalidateQueries({ queryKey: ['approvals-pending'] });
    },
    onError: (err) => {
      const parsed = formatApiErrorForUser(err);
      setFeedback({
        kind: 'error',
        title: parsed.title,
        message: parsed.message,
        traceId: parsed.traceId,
      });
    },
  });

  const handleOpenDetail = useCallback(
    (id: string) => {
      router.push(`/withdrawals/${id}`);
    },
    [router],
  );

  const renderItem = useCallback(
    ({ item }: { item: MobileWithdrawalItem }) => (
      <WithdrawalRow item={item} onPress={handleOpenDetail} />
    ),
    [handleOpenDetail],
  );

  const branchEncounters = useMemo(
    () =>
      activeBatch
        ? encounters.filter((e) => e.branchId === activeBatch.branchId)
        : encounters,
    [encounters, activeBatch],
  );

  const headerComponent = (
    <View style={styles.headerBlock}>
      {feedback ? (
        <FeedbackBanner
          kind={feedback.kind}
          title={feedback.title}
          message={feedback.message}
          traceId={feedback.traceId}
        />
      ) : null}

      {permissions?.canCreateWithdrawal ? (
        <Card>
          <View style={styles.rowBetween}>
            <Text style={typography.heading}>Nuevo retiro controlado</Text>
            <Pressable
              onPress={() => router.push('/modals/scanner')}
              style={styles.scanChip}
              accessibilityRole="button"
            >
              <Ionicons name="scan-outline" size={16} color={colors.inkInverse} />
              <Text style={styles.scanChipText}>Escanear RFID / QR</Text>
            </Pressable>
          </View>

          {isContingencyMode ? (
            <View style={styles.mtSm}>
              <FeedbackBanner
                kind="warning"
                message="Gabinete OFFLINE: el retiro se guardará con origen MANUAL_CONTINGENCY."
              />
            </View>
          ) : null}

          {/* Selector horizontal rápido de lotes */}
          <Text style={[typography.caption, styles.label]}>
            Lote seleccionado (toca para cambiar o escanea RFID):
          </Text>
          <View style={styles.chipWrap}>
            {batches.slice(0, 8).map((lot) => {
              const selected = lot.id === selectedBatchId;
              return (
                <Pressable
                  key={lot.id}
                  onPress={() => setSelectedBatchId(lot.id)}
                  style={[styles.choiceChip, selected ? styles.choiceChipSelected : null]}
                >
                  <Text
                    style={[
                      styles.choiceText,
                      selected ? styles.choiceTextSelected : null,
                    ]}
                  >
                    {lot.batchNumber} ({lot.status} · {lot.quantityAvailable})
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {fefoBanner ? (
            <View style={styles.fefoBox}>
              <Text style={styles.fefoText}>{fefoBanner}</Text>
              {fefoRecommendedBatchId && fefoRecommendedBatchId !== selectedBatchId ? (
                <Pressable
                  onPress={() => setSelectedBatchId(fefoRecommendedBatchId)}
                  style={styles.fefoBtn}
                >
                  <Text style={styles.fefoBtnText}>Usar lote FEFO recomendado</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* Selector de expediente activo (o sin expediente para R1) */}
          <Text style={[typography.caption, styles.label]}>
            Expediente activo (dejar &ldquo;Sin expediente&rdquo; para probar Regla R1):
          </Text>
          <View style={styles.chipWrap}>
            <Pressable
              onPress={() => setSelectedEncounterId('')}
              style={[
                styles.choiceChip,
                selectedEncounterId === '' ? styles.choiceChipWarn : null,
              ]}
            >
              <Text style={styles.choiceText}>Sin expediente (R1)</Text>
            </Pressable>
            {branchEncounters.map((enc) => {
              const sel = enc.id === selectedEncounterId;
              return (
                <Pressable
                  key={enc.id}
                  onPress={() => setSelectedEncounterId(enc.id)}
                  style={[styles.choiceChip, sel ? styles.choiceChipSelected : null]}
                >
                  <Text style={[styles.choiceText, sel ? styles.choiceTextSelected : null]}>
                    {enc.code} · {enc.patient.fullName}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Cantidad + Idempotency-Key */}
          <View style={styles.qtyRow}>
            <View style={styles.qtyCol}>
              <Text style={typography.caption}>Cantidad</Text>
              <TextInput
                value={quantityText}
                onChangeText={setQuantityText}
                keyboardType="number-pad"
                style={styles.qtyInput}
              />
            </View>
            <View style={styles.flex1}>
              <Text style={typography.caption}>Idempotency-Key activa</Text>
              <Text style={[typography.mono, styles.idemText]} numberOfLines={1}>
                {idempotencyKey}
              </Text>
            </View>
          </View>

          <View style={styles.btnRow}>
            <View style={styles.flex1}>
              <ActionButton
                label="Reenviar clave"
                variant="secondary"
                loading={createMutation.isPending}
                onPress={() => createMutation.mutate({ reuseKey: true })}
              />
            </View>
            <View style={styles.flex1}>
              <ActionButton
                label="Registrar retiro"
                loading={createMutation.isPending}
                onPress={() => createMutation.mutate({ reuseKey: false })}
              />
            </View>
          </View>
        </Card>
      ) : (
        <FeedbackBanner
          kind="info"
          message={`El rol ${session?.user.role} tiene vista de consulta/seguimiento de retiros.`}
        />
      )}

      <Text style={[typography.heading, styles.listTitle]}>
        Retiros recientes ({withdrawals.length})
      </Text>
    </View>
  );

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.listContent}
      data={withdrawals}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      ListHeaderComponent={headerComponent}
      ListEmptyComponent={
        <EmptyState
          title="Sin retiros registrados"
          subtitle="Escanea una etiqueta RFID o crea un retiro controlado."
        />
      }
      refreshControl={
        <RefreshControl
          refreshing={withdrawalsQuery.isRefetching}
          onRefresh={() => {
            void withdrawalsQuery.refetch();
            void batchesQuery.refetch();
          }}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  listContent: { padding: spacing.lg, gap: spacing.sm },
  headerBlock: { gap: spacing.md, marginBottom: spacing.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  flex1: { flex: 1 },
  mtXs: { marginTop: 4 },
  mtSm: { marginTop: spacing.sm },
  label: { marginTop: spacing.md, marginBottom: 6, fontWeight: '600' },
  scanChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  scanChipText: { color: colors.inkInverse, fontSize: 12, fontWeight: '600' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choiceChip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.canvas,
  },
  choiceChipSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  choiceChipWarn: {
    borderColor: colors.warnBorder,
    backgroundColor: colors.warnSoft,
  },
  choiceText: { fontSize: 12, color: colors.inkPrimary },
  choiceTextSelected: { color: colors.accentDark, fontWeight: '600' },
  fefoBox: {
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: '#B6DFDF',
    backgroundColor: colors.accentSoft,
    borderRadius: radius.sm,
    padding: spacing.sm,
    gap: 6,
  },
  fefoText: { fontSize: 12, color: colors.accentDark },
  fefoBtn: {
    alignSelf: 'flex-start',
    backgroundColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  fefoBtnText: { color: colors.inkInverse, fontSize: 12, fontWeight: '600' },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  qtyCol: { width: 84 },
  qtyInput: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    fontFamily: 'monospace',
    backgroundColor: colors.canvas,
    color: colors.inkPrimary,
  },
  idemText: {
    marginTop: 6,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: radius.sm,
    color: colors.inkPrimary,
  },
  btnRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  listTitle: { marginTop: spacing.xs },
  listItem: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  pressed: { backgroundColor: colors.accentSoft },
  boldCode: { fontWeight: '700', color: colors.inkPrimary },
});

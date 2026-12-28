import React, { useCallback, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatApiErrorForUser } from '@/api/client';
import { MobileApprovalItem } from '@/api/endpoints';
import { useAuth } from '@/auth/auth.context';
import { checkApprovalEligibility } from '@/auth/permissions';
import {
  ActionButton,
  Card,
  EmptyState,
  FeedbackBanner,
  StatusBadge,
} from '@/components/ui';
import { useApi } from '@/hooks/use-api';
import { colors, radius, spacing, typography } from '@/theme/tokens';
import { formatDateTime, formatUsd } from '@/utils/formatters';

export default function ApprovalsTab() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { session, permissions } = useAuth();
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error' | 'warning';
    title?: string;
    message: string;
    traceId?: string | null;
  } | null>(null);

  const approvalsQuery = useQuery({
    queryKey: ['approvals', session?.user.id],
    queryFn: () => api.listApprovals(),
    enabled: Boolean(session && permissions?.canViewApprovals),
  });

  const decideMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approve' | 'reject' }) =>
      decision === 'approve'
        ? api.approveRequest(id, {
            notes: notes.trim() || `Aprobado desde app móvil (${session?.user.role})`,
          })
        : api.rejectRequest(id, {
            notes: notes.trim() || `Rechazado desde app móvil (${session?.user.role})`,
          }),
    onSuccess: (_, vars) => {
      setNotes('');
      setFeedback({
        kind: 'success',
        message:
          vars.decision === 'approve'
            ? 'Solicitud aprobada y efectos de dominio aplicados.'
            : 'Solicitud rechazada correctamente.',
      });
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
      void queryClient.invalidateQueries({ queryKey: ['approvals-pending'] });
      void queryClient.invalidateQueries({ queryKey: ['batches'] });
      void queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
    },
    onError: (err) => {
      const f = formatApiErrorForUser(err);
      setFeedback({
        kind: 'error',
        title: f.title,
        message: f.message,
        traceId: f.traceId,
      });
    },
  });

  const renderItem = useCallback(
    ({ item }: { item: MobileApprovalItem }) => {
      if (!session) return null;
      const open = item.status === 'PENDIENTE' || item.status === 'ESCALADA';
      const sod = checkApprovalEligibility({
        approvalType: item.type,
        requestedById: item.requestedBy.id,
        currentUserId: session.user.id,
        currentUserRole: session.user.role,
      });

      return (
        <Card>
          <View style={styles.rowBetween}>
            <Text style={[typography.mono, styles.typeLabel]}>
              {item.type} · {item.branch.code}
            </Text>
            <StatusBadge value={item.status} />
          </View>

          <Text style={[typography.body, styles.mtSm]}>{item.reason}</Text>

          <Text style={[typography.caption, styles.mtXs]}>
            Solicitó: {item.requestedBy.fullName} ({item.requestedBy.role}) · Rol destino:{' '}
            {item.assignedRole}
          </Text>
          {item.amountUsd ? (
            <Text style={[typography.mono, styles.mtXs]}>
              Monto: {formatUsd(item.amountUsd)}
            </Text>
          ) : null}
          <Text style={[typography.caption, styles.mtXs]}>
            Creada: {formatDateTime(item.createdAt)} · Escala: {formatDateTime(item.escalateAt)}
          </Text>

          {open && sod.isSelfRequest ? (
            <View style={styles.sodNotice}>
              <Text style={styles.sodText}>
                Regla SoD activa: fuiste quien creó esta solicitud. Si presionas Aprobar, el backend
                bloqueará con 403 SEGREGATION_OF_DUTIES_VIOLATION.
              </Text>
            </View>
          ) : null}

          {open && permissions?.canDecideApprovals ? (
            <View style={styles.btnRow}>
              <View style={styles.flex1}>
                <ActionButton
                  label={sod.isSelfRequest ? 'Probar 403 SoD' : 'Aprobar'}
                  variant={sod.isSelfRequest ? 'secondary' : 'primary'}
                  loading={decideMutation.isPending}
                  onPress={() => decideMutation.mutate({ id: item.id, decision: 'approve' })}
                />
              </View>
              <View style={styles.flex1}>
                <ActionButton
                  label="Rechazar"
                  variant="danger"
                  loading={decideMutation.isPending}
                  onPress={() => decideMutation.mutate({ id: item.id, decision: 'reject' })}
                />
              </View>
            </View>
          ) : !open ? (
            <Text style={[typography.caption, styles.mtSm]}>
              Decidido por: {item.decidedBy?.fullName ?? '—'}
            </Text>
          ) : null}
        </Card>
      );
    },
    [session, permissions?.canDecideApprovals, decideMutation],
  );

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={approvalsQuery.data ?? []}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      ListHeaderComponent={
        <View style={styles.headerBlock}>
          {feedback ? (
            <FeedbackBanner
              kind={feedback.kind}
              title={feedback.title}
              message={feedback.message}
              traceId={feedback.traceId}
            />
          ) : null}
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Nota opcional de auditoría para la aprobación/rechazo..."
            placeholderTextColor={colors.inkSecondary}
            style={styles.notesInput}
          />
        </View>
      }
      ListEmptyComponent={
        <EmptyState
          title="Sin solicitudes de aprobación"
          subtitle="Las aprobaciones por retiro sin expediente (R1), mermas y OC aparecen aquí."
        />
      }
      refreshControl={
        <RefreshControl
          refreshing={approvalsQuery.isRefetching}
          onRefresh={() => void approvalsQuery.refetch()}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, gap: spacing.md },
  headerBlock: { gap: spacing.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  typeLabel: { fontWeight: '700', color: colors.inkPrimary, flex: 1 },
  mtXs: { marginTop: 4 },
  mtSm: { marginTop: spacing.sm },
  sodNotice: {
    marginTop: spacing.sm,
    backgroundColor: colors.warnSoft,
    borderWidth: 1,
    borderColor: colors.warnBorder,
    borderRadius: radius.sm,
    padding: spacing.sm,
  },
  sodText: { fontSize: 12, color: colors.warn, fontWeight: '600' },
  btnRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  flex1: { flex: 1 },
  notesInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 13,
    color: colors.inkPrimary,
  },
});

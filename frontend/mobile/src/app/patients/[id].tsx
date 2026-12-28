import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { formatApiErrorForUser } from '@/api/client';
import {
  Card,
  FeedbackBanner,
  LoadingView,
  StatusBadge,
} from '@/components/ui';
import { useApi } from '@/hooks/use-api';
import { colors, radius, spacing, typography } from '@/theme/tokens';
import { formatDateTime, formatUsd } from '@/utils/formatters';

export default function Patient360Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useApi();

  const query = useQuery({
    queryKey: ['patient-360', id],
    queryFn: () => api.getPatient360(id),
    enabled: Boolean(id),
  });

  if (query.isLoading) {
    return <LoadingView label="Cargando ficha 360° del paciente..." />;
  }

  if (query.error || !query.data) {
    const f = formatApiErrorForUser(query.error);
    return (
      <View style={styles.padded}>
        <FeedbackBanner kind="error" title={f.title} message={f.message} traceId={f.traceId} />
      </View>
    );
  }

  const p = query.data;

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Card>
        <View style={styles.rowBetween}>
          <View style={styles.flex1}>
            <Text style={typography.title}>{p.fullName}</Text>
            <Text style={typography.caption}>
              CI: {p.documentNumber} · {p.branch.name}
            </Text>
          </View>
          <StatusBadge value={p.segment} />
        </View>
      </Card>

      {p.allergies ? (
        <FeedbackBanner
          kind="error"
          title="Alergias registradas"
          message={p.allergies}
        />
      ) : null}

      <View style={styles.summaryRow}>
        <Card style={styles.flex1}>
          <Text style={typography.caption}>Exp. activos</Text>
          <Text style={styles.metric}>{p.summary360.activeEncounters}</Text>
        </Card>
        <Card style={styles.flex1}>
          <Text style={typography.caption}>Alertas abiertas</Text>
          <Text style={styles.metric}>{p.summary360.unresolvedAlerts}</Text>
        </Card>
        <Card style={styles.flex1}>
          <Text style={typography.caption}>Facturado</Text>
          <Text style={styles.metricSmall}>{formatUsd(p.summary360.totalBilledUsd)}</Text>
        </Card>
      </View>

      <Card>
        <Text style={typography.heading}>Expedientes y retiros ({p.encounters.length})</Text>
        <View style={styles.gapSm}>
          {p.encounters.map((enc) => (
            <View key={enc.id} style={styles.subBox}>
              <View style={styles.rowBetween}>
                <Text style={typography.mono}>{enc.code}</Text>
                <StatusBadge value={enc.status} />
              </View>
              <Text style={[typography.subheading, styles.mtXs]}>{enc.procedureName}</Text>
              <Text style={typography.caption}>
                Ingreso: {formatDateTime(enc.admittedAt)} · Retiros vinculados:{' '}
                {enc.withdrawals.length}
              </Text>
            </View>
          ))}
        </View>
      </Card>

      {p.opportunities.length > 0 ? (
        <Card>
          <Text style={typography.heading}>Oportunidades / Tratamientos ({p.opportunities.length})</Text>
          <View style={styles.gapSm}>
            {p.opportunities.map((opp) => (
              <View key={opp.id} style={styles.subBox}>
                <View style={styles.rowBetween}>
                  <Text style={typography.subheading}>{opp.title}</Text>
                  <StatusBadge value={opp.stage} />
                </View>
                <Text style={typography.caption}>
                  Estimado: {formatUsd(opp.estimatedCostUsd)}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, gap: spacing.md },
  padded: { padding: spacing.lg },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  flex1: { flex: 1 },
  mtXs: { marginTop: 4 },
  gapSm: { marginTop: spacing.sm, gap: spacing.sm },
  summaryRow: { flexDirection: 'row', gap: spacing.sm },
  metric: { fontSize: 22, fontWeight: '700', color: colors.accent, marginTop: 4 },
  metricSmall: { fontSize: 16, fontWeight: '700', color: colors.accent, marginTop: 6 },
  subBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.md,
    backgroundColor: colors.canvas,
  },
});

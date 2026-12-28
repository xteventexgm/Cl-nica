import React, { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { MobileEncounterItem } from '@/api/endpoints';
import { useAuth } from '@/auth/auth.context';
import { EmptyState, StatusBadge } from '@/components/ui';
import { useApi } from '@/hooks/use-api';
import { colors, radius, spacing, typography } from '@/theme/tokens';
import { formatDateTime } from '@/utils/formatters';

const EncounterRow = React.memo(function EncounterRow({
  item,
  onPress,
}: {
  item: MobileEncounterItem;
  onPress: (patientId: string) => void;
}) {
  return (
    <Pressable
      onPress={() => onPress(item.patientId)}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
    >
      <View style={styles.rowBetween}>
        <Text style={[typography.mono, styles.code]}>{item.code}</Text>
        <StatusBadge value={item.status} />
      </View>
      <Text style={[typography.subheading, styles.mtXs]}>{item.patient.fullName}</Text>
      <Text style={typography.caption}>
        CI: {item.patient.documentNumber} · Segmento: {item.patient.segment}
      </Text>
      <Text style={[typography.caption, styles.mtXs]}>
        {item.procedureName} · {item.attendingDoctor.fullName} · {formatDateTime(item.admittedAt)}
      </Text>
    </Pressable>
  );
});

export default function EncountersTab() {
  const router = useRouter();
  const api = useApi();
  const { session } = useAuth();
  const [search, setSearch] = useState('');

  const encountersQuery = useQuery({
    queryKey: ['encounters-all', session?.user.id],
    queryFn: () => api.listEncounters(),
    enabled: Boolean(session),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = encountersQuery.data ?? [];
    if (!q) return list;
    return list.filter(
      (e) =>
        e.code.toLowerCase().includes(q) ||
        e.patient.fullName.toLowerCase().includes(q) ||
        e.patient.documentNumber.includes(q),
    );
  }, [encountersQuery.data, search]);

  const openPatient = useCallback(
    (patientId: string) => {
      router.push(`/patients/${patientId}`);
    },
    [router],
  );

  const renderItem = useCallback(
    ({ item }: { item: MobileEncounterItem }) => (
      <EncounterRow item={item} onPress={openPatient} />
    ),
    [openPatient],
  );

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={filtered}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      ListHeaderComponent={
        <View style={styles.searchBox}>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Buscar expediente, paciente o cédula..."
            placeholderTextColor={colors.inkSecondary}
            style={styles.searchInput}
          />
          <Text style={[typography.caption, styles.mtXs]}>
            Toca un expediente para abrir el Historial CRM 360° del paciente.
          </Text>
        </View>
      }
      ListEmptyComponent={
        <EmptyState
          title="Sin expedientes visibles"
          subtitle="No hay expedientes que coincidan con el filtro en tus sedes autorizadas."
        />
      }
      refreshControl={
        <RefreshControl
          refreshing={encountersQuery.isRefetching}
          onRefresh={() => void encountersQuery.refetch()}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, gap: spacing.sm },
  searchBox: { marginBottom: spacing.sm },
  searchInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    fontSize: 14,
    color: colors.inkPrimary,
  },
  row: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  pressed: { backgroundColor: colors.accentSoft },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  code: { fontWeight: '700', color: colors.inkPrimary },
  mtXs: { marginTop: 4 },
});

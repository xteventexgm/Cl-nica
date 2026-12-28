import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { formatApiErrorForUser } from '@/api/client';
import { ActionButton, Card, FeedbackBanner } from '@/components/ui';
import { useApi } from '@/hooks/use-api';
import { colors, spacing, typography } from '@/theme/tokens';

export default function DocumentUploadModal() {
  const { branchId, entityType, entityId } = useLocalSearchParams<{
    branchId: string;
    entityType: string;
    entityId: string;
  }>();
  const router = useRouter();
  const api = useApi();
  const queryClient = useQueryClient();

  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<{
    kind: 'success' | 'error';
    title: string;
    message: string;
    traceId?: string | null;
  } | null>(null);

  async function pickAndUpload(useCamera: boolean) {
    setResult(null);
    const perm = useCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!perm.granted) {
      setResult({
        kind: 'error',
        title: 'Permiso requerido',
        message: 'Debes autorizar acceso a cámara o galería para adjuntar evidencias.',
      });
      return;
    }

    const picked = useCamera
      ? await ImagePicker.launchCameraAsync({ base64: true, quality: 0.65 })
      : await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.65 });

    if (picked.canceled || !picked.assets[0]?.base64) {
      return;
    }

    const asset = picked.assets[0];
    const mimeType = asset.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
    const ext = mimeType === 'image/png' ? 'png' : 'jpg';
    const fileName = `evidencia-${entityType || 'sig'}-${Date.now()}.${ext}`;

    setUploading(true);
    try {
      const doc = await api.uploadDocument({
        branchId: branchId || '',
        entityType: entityType || 'Withdrawal',
        entityId: entityId || '',
        fileName,
        mimeType,
        contentBase64: asset.base64!, // Base64 puro exigido por el backend
      });
      setResult({
        kind: 'success',
        title: 'Evidencia almacenada en MinIO',
        message: `Archivo ${doc.fileName} (${Math.round(doc.sizeBytes / 1024)} KB) guardado con SHA-256: ${doc.sha256}`,
      });
      void queryClient.invalidateQueries({ queryKey: ['documents', entityType, entityId] });
    } catch (err) {
      const f = formatApiErrorForUser(err);
      setResult({ kind: 'error', title: f.title, message: f.message, traceId: f.traceId });
    } finally {
      setUploading(false);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Card>
        <Text style={typography.heading}>Evidencia documental verificada (MinIO S3 + SHA-256)</Text>
        <Text style={[typography.caption, styles.mtXs]}>
          Entidad: {entityType} ({entityId})
        </Text>
        <Text style={[typography.caption, styles.mtXs]}>
          Las fotos se comprimen automáticamente y se suben a MinIO registrando su hash SHA-256 en
          PostgreSQL y auditoría.
        </Text>

        <View style={styles.gapSm}>
          <ActionButton
            label="Tomar foto con cámara"
            loading={uploading}
            onPress={() => void pickAndUpload(true)}
          />
          <ActionButton
            label="Elegir desde galería"
            variant="secondary"
            loading={uploading}
            onPress={() => void pickAndUpload(false)}
          />
        </View>
      </Card>

      {result ? (
        <FeedbackBanner
          kind={result.kind}
          title={result.title}
          message={result.message}
          traceId={result.traceId}
        />
      ) : null}

      <ActionButton label="Cerrar" variant="ghost" onPress={() => router.back()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, gap: spacing.md },
  mtXs: { marginTop: 4 },
  gapSm: { marginTop: spacing.md, gap: spacing.sm },
});

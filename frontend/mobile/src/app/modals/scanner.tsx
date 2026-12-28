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
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/auth/auth.context';
import { ActionButton, Card, FeedbackBanner, StatusBadge } from '@/components/ui';
import { useApi } from '@/hooks/use-api';
import {
  isNativeNfcAvailable,
  resolveScannedCodeToBatch,
  SIMULATED_RFID_CARDS,
} from '@/services/rfid-scanner';
import { colors, radius, spacing, typography } from '@/theme/tokens';

export default function ScannerModal() {
  const router = useRouter();
  const api = useApi();
  const { session } = useAuth();
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const [mode, setMode] = useState<'SIMULATOR' | 'QR_CAMERA'>('SIMULATOR');
  const [manualCode, setManualCode] = useState('');
  const [scanMessage, setScanMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(
    null,
  );
  const [scannedOnce, setScannedOnce] = useState(false);

  const nfcReady = isNativeNfcAvailable();

  const batchesQuery = useQuery({
    queryKey: ['batches', session?.user.id],
    queryFn: () => api.listBatches(),
    enabled: Boolean(session),
  });

  function applyCode(rawCode: string, source: 'NFC' | 'QR_CAMERA' | 'SIMULATOR') {
    const result = resolveScannedCodeToBatch(rawCode, batchesQuery.data ?? [], source);
    if (!result.matched || !result.batch) {
      setScanMessage({ kind: 'error', text: result.message });
      return;
    }
    router.replace({
      pathname: '/(tabs)/withdrawals',
      params: { scannedBatchId: result.batch.id, scanSource: source },
    });
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <FeedbackBanner
        kind={nfcReady ? 'success' : 'info'}
        title={nfcReady ? 'Lector NFC nativo disponible (Dev Build)' : 'Modo híbrido QR + Simulador RFID'}
        message={
          nfcReady
            ? 'Acerca una etiqueta RFID/NFC al teléfono o utiliza los modos de respaldo.'
            : 'Sin módulo NFC físico en esta sesión (Expo Go / Emulador). Usa el escáner QR con cámara o una etiqueta RFID simulada.'
        }
      />

      <View style={styles.tabRow}>
        <View style={styles.flex1}>
          <ActionButton
            label="Tarjetas RFID simuladas"
            variant={mode === 'SIMULATOR' ? 'primary' : 'secondary'}
            onPress={() => setMode('SIMULATOR')}
          />
        </View>
        <View style={styles.flex1}>
          <ActionButton
            label="Cámara QR / Lote"
            variant={mode === 'QR_CAMERA' ? 'primary' : 'secondary'}
            onPress={() => {
              setScannedOnce(false);
              setMode('QR_CAMERA');
            }}
          />
        </View>
      </View>

      {scanMessage ? (
        <FeedbackBanner kind={scanMessage.kind} message={scanMessage.text} />
      ) : null}

      {mode === 'QR_CAMERA' ? (
        <Card>
          <Text style={typography.heading}>Escáner QR / Código de Barras</Text>
          {!cameraPermission?.granted ? (
            <View style={styles.mtMd}>
              <Text style={typography.caption}>
                Se requiere permiso de cámara para escanear códigos de lotes o etiquetas RFID.
              </Text>
              <View style={styles.mtMd}>
                <ActionButton
                  label="Conceder permiso de cámara"
                  onPress={() => void requestCameraPermission()}
                />
              </View>
            </View>
          ) : (
            <View style={styles.cameraBox}>
              <CameraView
                style={styles.camera}
                facing="back"
                barcodeScannerSettings={{
                  barcodeTypes: ['qr', 'code128', 'ean13'],
                }}
                onBarcodeScanned={(scan) => {
                  if (scannedOnce) return;
                  setScannedOnce(true);
                  applyCode(scan.data, 'QR_CAMERA');
                }}
              />
            </View>
          )}
        </Card>
      ) : (
        <Card>
          <Text style={typography.heading}>Etiquetas RFID semilla (Clínica Santa Lucía)</Text>
          <Text style={[typography.caption, styles.mtXs]}>
            Toca cualquier tarjeta para simular la lectura del gabinete y regresar al formulario de
            retiro con el lote preseleccionado.
          </Text>
          <View style={styles.cardList}>
            {SIMULATED_RFID_CARDS.map((card) => (
              <Pressable
                key={card.tagId}
                onPress={() => applyCode(card.tagId, 'SIMULATOR')}
                style={({ pressed }) => [styles.rfidRow, pressed ? styles.pressed : null]}
              >
                <Ionicons
                  name="pricetag-outline"
                  size={20}
                  color={card.expectRuleR2 ? colors.crit : colors.accent}
                />
                <View style={styles.flex1}>
                  <Text style={typography.subheading}>{card.label}</Text>
                  <Text style={typography.mono}>{card.tagId} → {card.batchNumberHint}</Text>
                  <Text style={typography.caption}>{card.description}</Text>
                </View>
                {card.expectRuleR2 ? <StatusBadge value="R2" /> : null}
              </Pressable>
            ))}
          </View>
        </Card>
      )}

      {/* Entrada manual de código */}
      <Card>
        <Text style={typography.subheading}>Ingreso manual de código de lote o SKU</Text>
        <View style={styles.manualRow}>
          <TextInput
            value={manualCode}
            onChangeText={setManualCode}
            placeholder="Ej. LOT-PRO-2026-A o MED-PRO-200"
            autoCapitalize="characters"
            style={styles.input}
          />
          <ActionButton
            label="Aplicar"
            onPress={() => applyCode(manualCode, 'SIMULATOR')}
          />
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, gap: spacing.md },
  tabRow: { flexDirection: 'row', gap: spacing.sm },
  flex1: { flex: 1 },
  mtXs: { marginTop: 4 },
  mtMd: { marginTop: spacing.md },
  cameraBox: {
    marginTop: spacing.md,
    height: 260,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  camera: { flex: 1 },
  cardList: { marginTop: spacing.md, gap: spacing.sm },
  rfidRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.canvas,
  },
  pressed: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  manualRow: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 13,
    fontFamily: 'monospace',
    backgroundColor: colors.canvas,
    color: colors.inkPrimary,
  },
});

import { MobileBatchItem } from '@/api/endpoints';

export interface SimulatedRfidCard {
  tagId: string;
  batchNumberHint: string;
  label: string;
  description: string;
  expectRuleR2?: boolean;
}

/**
 * Etiquetas semilla alineadas con backend/prisma/seed.ts para pruebas rápidas y demo
 * cuando no hay lector NFC físico disponible (ADR-IoT-5 / mitigación Plan Equipo 2 v2.0).
 */
export const SIMULATED_RFID_CARDS: SimulatedRfidCard[] = [
  {
    tagId: 'RFID-PRO-A-001',
    batchNumberHint: 'LOT-PRO-2026-A',
    label: 'Propofol 200 mg (FEFO · Cadena de Frío)',
    description: 'Lote más próximo a vencer en Sede Norte / gab-01',
  },
  {
    tagId: 'RFID-FEN-L10-001',
    batchNumberHint: 'LOT-FEN-2026-LOAD10',
    label: 'Fentanilo 0.05 mg/mL (Sede Norte)',
    description: 'Lote disponible controlado en gab-01',
  },
  {
    tagId: 'RFID-FEN-EXP-DEMO',
    batchNumberHint: 'LOT-FEN-EXP-001',
    label: 'Lote Vencido (Demo Regla R2 → 422)',
    description: 'Etiqueta de lote caducado para comprobar el bloqueo obligatorio R2',
    expectRuleR2: true,
  },
  {
    tagId: 'RFID-STE-SUR-001',
    batchNumberHint: 'LOT-STE-SUR-01',
    label: 'Stent Coronario (Sede Sur / gab-02)',
    description: 'Insumo de alto costo en Sede Sur',
  },
];

export interface ScanResolutionResult {
  matched: boolean;
  rawCode: string;
  source: 'NFC' | 'QR_CAMERA' | 'SIMULATOR';
  batch?: MobileBatchItem;
  message: string;
}

/**
 * Detecta si la app corre dentro de un Development Build con módulo nativo NFC compilado.
 * En Expo Go o emulador sin NFC responde false sin lanzar excepciones.
 */
export function isNativeNfcAvailable(): boolean {
  try {
    // En un Development Build con react-native-nfc-manager compilado existiría en NativeModules
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NativeModules } = require('react-native') as {
      NativeModules?: Record<string, unknown>;
    };
    return Boolean(NativeModules?.NfcManager);
  } catch {
    return false;
  }
}

/**
 * Resuelve un código escaneado (tag RFID, código de lote o SKU) contra los lotes del inventario.
 */
export function resolveScannedCodeToBatch(
  rawCode: string,
  batches: MobileBatchItem[],
  source: 'NFC' | 'QR_CAMERA' | 'SIMULATOR',
): ScanResolutionResult {
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized) {
    return {
      matched: false,
      rawCode,
      source,
      message: 'Código vacío o ilegible.',
    };
  }

  // 1. Coincidencia por tarjeta simulada semilla
  const simCard = SIMULATED_RFID_CARDS.find(
    (c) =>
      c.tagId.toUpperCase() === normalized ||
      c.batchNumberHint.toUpperCase() === normalized,
  );
  if (simCard) {
    const exactBatch = batches.find(
      (b) => b.batchNumber.toUpperCase() === simCard.batchNumberHint.toUpperCase(),
    );
    if (exactBatch) {
      return {
        matched: true,
        rawCode,
        source,
        batch: exactBatch,
        message: `Etiqueta ${simCard.tagId} vinculada al lote ${exactBatch.batchNumber}.`,
      };
    }
  }

  // 2. Coincidencia directa por batchNumber, ID de lote o SKU de producto
  const direct = batches.find(
    (b) =>
      b.batchNumber.toUpperCase() === normalized ||
      b.id.toUpperCase() === normalized ||
      b.product.sku.toUpperCase() === normalized,
  );

  if (direct) {
    return {
      matched: true,
      rawCode,
      source,
      batch: direct,
      message: `Código resuelto al lote ${direct.batchNumber} (${direct.product.name}).`,
    };
  }

  return {
    matched: false,
    rawCode,
    source,
    message: `No se encontró ningún lote autorizado en tu sede para el código "${rawCode}".`,
  };
}

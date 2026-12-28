import { MobileBatchItem } from '@/api/endpoints';
import {
  isNativeNfcAvailable,
  resolveScannedCodeToBatch,
  SIMULATED_RFID_CARDS,
} from '@/services/rfid-scanner';

const SAMPLE_BATCHES: MobileBatchItem[] = [
  {
    id: 'batch-pro-1',
    branchId: 'br-norte',
    cabinetId: 'cab-01',
    productId: 'prod-pro',
    batchNumber: 'LOT-PRO-2026-A',
    expiresAt: '2026-12-31T00:00:00.000Z',
    quantityInitial: 10,
    quantityAvailable: 8,
    unitCostUsd: '18.50',
    status: 'DISPONIBLE',
    product: {
      id: 'prod-pro',
      sku: 'MED-CTRL-001',
      name: 'Propofol 200 mg',
      requiresColdChain: true,
    },
    branch: { id: 'br-norte', code: 'NORTE', name: 'Sede Norte' },
    cabinet: { id: 'cab-01', code: 'gab-01', name: 'Gabinete Quirófano Norte' },
  },
  {
    id: 'batch-exp-1',
    branchId: 'br-norte',
    cabinetId: 'cab-01',
    productId: 'prod-fen',
    batchNumber: 'LOT-FEN-EXP-001',
    expiresAt: '2025-01-01T00:00:00.000Z',
    quantityInitial: 5,
    quantityAvailable: 2,
    unitCostUsd: '25.00',
    status: 'VENCIDO',
    product: {
      id: 'prod-fen',
      sku: 'MED-CTRL-002',
      name: 'Fentanilo 0.05 mg/mL',
      requiresColdChain: false,
    },
    branch: { id: 'br-norte', code: 'NORTE', name: 'Sede Norte' },
    cabinet: { id: 'cab-01', code: 'gab-01', name: 'Gabinete Quirófano Norte' },
  },
];

describe('RFID / QR scanner resolution', () => {
  it('resolves seeded simulated RFID card tag to matching FEFO batch', () => {
    const result = resolveScannedCodeToBatch('RFID-PRO-A-001', SAMPLE_BATCHES, 'SIMULATOR');
    expect(result.matched).toBe(true);
    expect(result.batch?.id).toBe('batch-pro-1');
    expect(result.batch?.batchNumber).toBe('LOT-PRO-2026-A');
  });

  it('resolves expired RFID card so backend can enforce Rule R2 (422)', () => {
    const expiredCard = SIMULATED_RFID_CARDS.find((c) => c.expectRuleR2);
    expect(expiredCard).toBeDefined();

    const result = resolveScannedCodeToBatch(
      expiredCard!.tagId,
      SAMPLE_BATCHES,
      'SIMULATOR',
    );
    expect(result.matched).toBe(true);
    expect(result.batch?.status).toBe('VENCIDO');
  });

  it('resolves direct SKU or batchNumber scanned via QR camera', () => {
    const bySku = resolveScannedCodeToBatch('med-ctrl-001', SAMPLE_BATCHES, 'QR_CAMERA');
    expect(bySku.matched).toBe(true);
    expect(bySku.batch?.id).toBe('batch-pro-1');

    const byBatch = resolveScannedCodeToBatch('LOT-PRO-2026-A', SAMPLE_BATCHES, 'QR_CAMERA');
    expect(byBatch.matched).toBe(true);
    expect(byBatch.batch?.id).toBe('batch-pro-1');
  });

  it('returns unmatched result for unknown or empty codes', () => {
    const unknown = resolveScannedCodeToBatch('UNKNOWN-TAG-999', SAMPLE_BATCHES, 'NFC');
    expect(unknown.matched).toBe(false);
    expect(unknown.batch).toBeUndefined();

    const empty = resolveScannedCodeToBatch('   ', SAMPLE_BATCHES, 'QR_CAMERA');
    expect(empty.matched).toBe(false);
  });

  it('detects NFC availability safely without throwing in Expo Go / Jest', () => {
    expect(typeof isNativeNfcAvailable()).toBe('boolean');
    expect(isNativeNfcAvailable()).toBe(false);
  });
});

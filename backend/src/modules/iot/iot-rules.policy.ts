export interface TelemetryValidationResult {
  valid: boolean;
  isLate: boolean;
  outOfClinicalRange: boolean;
  reason?: string;
}

/**
 * Validación de telemetría térmica y Reglas R3/R4 del subsistema IoT (v2.0).
 */
export function evaluateTemperatureTelemetry(params: {
  valueC: number;
  humidityPct?: number;
  ts: Date;
  receivedAt?: Date;
  minClinicalC?: number;
  maxClinicalC?: number;
  lateThresholdMs?: number;
}): TelemetryValidationResult {
  const receivedAt = params.receivedAt ?? new Date();
  const minClinical = params.minClinicalC ?? 2;
  const maxClinical = params.maxClinicalC ?? 8;
  const lateThresholdMs = params.lateThresholdMs ?? 120_000; // 2 min

  // Rango físico plausible del sensor (evitar lecturas corruptas)
  if (!Number.isFinite(params.valueC) || params.valueC < -40 || params.valueC > 85) {
    return {
      valid: false,
      isLate: false,
      outOfClinicalRange: false,
      reason: 'TEMPERATURE_OUT_OF_PHYSICAL_RANGE',
    };
  }

  if (
    params.humidityPct !== undefined &&
    (!Number.isFinite(params.humidityPct) || params.humidityPct < 0 || params.humidityPct > 100)
  ) {
    return {
      valid: false,
      isLate: false,
      outOfClinicalRange: false,
      reason: 'HUMIDITY_OUT_OF_PHYSICAL_RANGE',
    };
  }

  const delayMs = receivedAt.getTime() - params.ts.getTime();
  const isLate = delayMs > lateThresholdMs;
  const outOfClinicalRange = params.valueC < minClinical || params.valueC > maxClinical;

  return {
    valid: true,
    isLate,
    outOfClinicalRange,
  };
}

export function isDeviceConsideredOffline(
  lastSeenAt: Date | null,
  now: Date = new Date(),
  timeoutSeconds = 180,
): boolean {
  if (!lastSeenAt) return true;
  return now.getTime() - lastSeenAt.getTime() > timeoutSeconds * 1000;
}

export function buildCabinetLockTopic(branchCode: string, cabinetCode: string): string {
  return `clinic/csl/${branchCode}/${cabinetCode}/cmd/bloqueo`;
}

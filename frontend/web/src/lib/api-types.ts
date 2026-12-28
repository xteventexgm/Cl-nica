/**
 * ============================================================================
 * SIG Clínica Santa Lucía — Contratos TypeScript Oficiales del Backend (/api/v1)
 * Archivo compartido para Frontend Web (Next.js 16), App Móvil (Expo SDK 57) e IAs.
 * Sincronizado 100 % con backend/prisma/schema.prisma y los DTOs de NestJS 11.
 * ============================================================================
 */

// ----------------------------------------------------------------------------
// 1. ENUMS OFICIALES
// ----------------------------------------------------------------------------

export type RoleCode =
  | 'MEDICO'
  | 'ENFERMERIA'
  | 'FARMACIA'
  | 'FACTURACION'
  | 'GERENCIA'
  | 'AUDITORIA'
  | 'ADMIN_TI';

export type CabinetStatus = 'ONLINE' | 'OFFLINE' | 'LOCKED' | 'MAINTENANCE';
export type PatientSegment = 'ESTANDAR' | 'CRONICO' | 'ALTO_RIESGO' | 'VIP';
export type OpportunityStage =
  | 'PROSPECTO'
  | 'EVALUACION'
  | 'PROGRAMADO'
  | 'EN_TRATAMIENTO'
  | 'GANADO'
  | 'PERDIDO';
export type EncounterStatus = 'ACTIVO' | 'CERRADO' | 'CANCELADO';
export type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';
export type BatchStatus = 'DISPONIBLE' | 'CUARENTENA' | 'VENCIDO' | 'AGOTADO';
export type MovementType =
  | 'ENTRADA'
  | 'RETIRO'
  | 'DEVOLUCION'
  | 'MERMA'
  | 'CUARENTENA'
  | 'LIBERACION'
  | 'AJUSTE';
export type WastageCause =
  | 'VENCIMIENTO'
  | 'CADENA_FRIO'
  | 'DANO_FISICO'
  | 'FALTANTE'
  | 'OTRO';
export type WastageStatus = 'PENDIENTE_APROBACION' | 'APROBADA' | 'RECHAZADA';
export type WithdrawalOrigin = 'WEB' | 'MOBILE' | 'RFID' | 'MANUAL_CONTINGENCY';
export type WithdrawalStatus =
  | 'PENDIENTE_EXPEDIENTE'
  | 'VINCULADO'
  | 'CERRADO'
  | 'FACTURADO'
  | 'RECHAZADO'
  | 'PENDIENTE_CONCILIACION';
export type InvoiceStatus = 'EMITIDA' | 'ANULADA' | 'FALLIDA';
export type PurchaseOrderStatus =
  | 'BORRADOR'
  | 'PENDIENTE_APROBACION'
  | 'APROBADA'
  | 'ENVIADA'
  | 'RECIBIDA_PARCIAL'
  | 'RECIBIDA'
  | 'CANCELADA';
export type ReplenishmentTrigger =
  | 'STOCK_MINIMO'
  | 'CUARENTENA_IOT'
  | 'VENCIMIENTO_PROXIMO'
  | 'MANUAL';
export type ReplenishmentStatus =
  | 'ABIERTA'
  | 'ORDEN_GENERADA'
  | 'RESUELTA'
  | 'DESCARTADA';
export type ApprovalType =
  | 'WITHDRAWAL_NO_ENCOUNTER'
  | 'WASTAGE_APPROVAL'
  | 'PURCHASE_ORDER_APPROVAL'
  | 'QUARANTINE_RELEASE';
export type ApprovalStatus = 'PENDIENTE' | 'ESCALADA' | 'APROBADA' | 'RECHAZADA';
export type IotDeviceType = 'RFID_READER' | 'TEMP_HUMIDITY' | 'DOOR_SENSOR' | 'GATEWAY_ESP32';
export type DeviceStatus = 'ONLINE' | 'OFFLINE' | 'ERROR';
export type CommandStatus = 'PENDING' | 'SENT' | 'ACKED' | 'FAILED';

export type AllowedDocumentMimeType =
  | 'application/pdf'
  | 'image/png'
  | 'image/jpeg'
  | 'text/csv'
  | 'application/json';

// ----------------------------------------------------------------------------
// 2. RESPUESTA ESTÁNDAR DE ERROR
// ----------------------------------------------------------------------------

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
    traceId: string | null;
    timestamp: string;
  };
}

// ----------------------------------------------------------------------------
// 3. HEALTH
// ----------------------------------------------------------------------------

export interface HealthLiveResponse {
  status: 'ok';
  service: string;
  environment: 'development' | 'test' | 'production';
  timestamp: string;
  uptimeSeconds: number;
}

export interface DependencyHealth {
  status: 'up' | 'down' | 'degraded';
  latencyMs: number;
  detail?: string;
}

export interface HealthReadyResponse {
  status: 'ok' | 'degraded' | 'down';
  timestamp: string;
  dependencies: {
    postgres: DependencyHealth;
    redis: DependencyHealth;
    rabbitmq: DependencyHealth;
    emqx: DependencyHealth;
    minio: DependencyHealth;
  };
}

// ----------------------------------------------------------------------------
// 4. IDENTITY, SEDES, GABINETES Y CONFIGURACIÓN
// ----------------------------------------------------------------------------

export interface DevTokenRequest {
  email: string;
}

export interface DevTokenResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: RoleCode;
    isGlobalScope: boolean;
    branches: Array<{ id: string; code: string; name: string }>;
  };
}

export interface AuthMeResponse {
  data: {
    id: string;
    oidcSub: string;
    email: string;
    fullName: string;
    role: RoleCode;
    isGlobalScope: boolean;
    branchIds: string[];
    branchCodes: string[];
  };
}

export interface CabinetDto {
  id: string;
  branchId: string;
  code: string;
  name: string;
  location: string | null;
  tempMinC: string;
  tempMaxC: string;
  status: CabinetStatus;
  isLocked: boolean;
  lastSeenAt: string | null;
}

export interface BranchDto {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  address: string | null;
  isActive: boolean;
  cabinets: CabinetDto[];
}

export interface CreateBranchRequest {
  code: string;
  name: string;
  address?: string;
}

export interface CreateCabinetRequest {
  branchId: string;
  code: string;
  name: string;
  location?: string;
  tempMinC?: number;
  tempMaxC?: number;
}

export interface UpdateCabinetStatusRequest {
  status: CabinetStatus;
}

export interface CreateUserRequest {
  oidcSub: string;
  email: string;
  fullName: string;
  role: RoleCode;
  isGlobalScope?: boolean;
  branchIds: string[];
}

export interface SystemSettingDto {
  key: string;
  value: string;
  valueType: string;
  description: string | null;
  updatedById: string | null;
  updatedAt: string;
}

export interface UpdateSettingRequest {
  value: string;
  description?: string;
}

// ----------------------------------------------------------------------------
// 5. CRM 360°
// ----------------------------------------------------------------------------

export interface CreatePatientRequest {
  branchId: string;
  documentNumber: string;
  fullName: string;
  email?: string;
  phone?: string;
  birthDate?: string; // ISO date
  segment?: PatientSegment;
  allergies?: string;
  notes?: string;
}

export interface CreateOpportunityRequest {
  branchId: string;
  patientId: string;
  title: string;
  stage?: OpportunityStage;
  estimatedCostUsd?: number;
  assignedDoctorId?: string;
  expectedDate?: string; // ISO datetime
  notes?: string;
}

export interface UpdateOpportunityStageRequest {
  stage: OpportunityStage;
  notes?: string;
}

export interface CreateEncounterRequest {
  branchId: string;
  patientId: string;
  code: string;
  procedureName: string;
  attendingDoctorId?: string;
  notes?: string;
}

export interface CreatePatientAlertRequest {
  branchId: string;
  patientId: string;
  severity: AlertSeverity;
  category: string;
  message: string;
}

export interface Patient360Summary {
  activeEncounters: number;
  openOpportunities: number;
  unresolvedAlerts: number;
  totalBilledUsd: number;
}

// ----------------------------------------------------------------------------
// 6. ERP & FEFO
// ----------------------------------------------------------------------------

export interface CreateProductRequest {
  sku: string;
  name: string;
  category: string;
  unitOfMeasure: string;
  isControlled?: boolean;
  requiresColdChain?: boolean;
  tempMinC?: number;
  tempMaxC?: number;
  unitCostUsd: number;
  unitPriceUsd: number;
  minStockThreshold?: number;
  reorderQuantity?: number;
}

export interface CreateBatchRequest {
  branchId: string;
  cabinetId: string;
  productId: string;
  batchNumber: string;
  expiresAt: string; // ISO datetime futuro
  quantityInitial: number;
  unitCostUsd: number;
}

export interface FefoSuggestionResponse {
  allocations: Array<{
    batchId: string;
    batchNumber: string;
    expiresAt: string;
    quantityToTake: number;
  }>;
  totalAllocated: number;
  shortfall: number;
  recommendedPrimaryBatchId: string | null;
}

export interface CreateWastageRequest {
  batchId: string;
  quantity: number;
  cause: WastageCause;
  notes?: string;
}

// ----------------------------------------------------------------------------
// 7. WITHDRAWALS (RETIROS CONTROLADOS)
// ----------------------------------------------------------------------------

export interface CreateWithdrawalRequest {
  branchId: string;
  cabinetId: string;
  encounterId?: string; // Omitir para activar Regla R1
  specialistId?: string;
  origin?: WithdrawalOrigin;
  notes?: string;
  items: Array<{
    batchId: string;
    quantity: number;
  }>;
}

export interface CreateWithdrawalResponse {
  data: {
    id: string;
    code: string;
    branchId: string;
    cabinetId: string;
    encounterId: string | null;
    status: WithdrawalStatus;
    fefoCompliant: boolean;
    origin: WithdrawalOrigin;
    items: Array<{
      id: string;
      batchId: string;
      productId: string;
      quantityRequested: number;
      quantityUsed: number;
      quantityReturned: number;
      fefoCompliant: boolean;
    }>;
  };
  approvalRequestId: string | null;
  ruleTriggered: 'R1' | null;
  idempotentReplay?: boolean;
}

export interface LinkEncounterRequest {
  encounterId: string;
}

export interface CloseWithdrawalRequest {
  usages?: Array<{
    withdrawalItemId: string;
    quantityUsed: number;
  }>;
  notes?: string;
}

export interface RejectWithdrawalRequest {
  reason: string;
}

// ----------------------------------------------------------------------------
// 8. BILLING (FACTURACIÓN SIMULADA + COMPENSACIÓN)
// ----------------------------------------------------------------------------

export interface BillWithdrawalRequest {
  taxRate?: number;
  simulateFailure?: boolean; // Solo dev/test: dispara compensación BillingFailed (503)
}

// ----------------------------------------------------------------------------
// 9. SCM (PROVEEDORES, OC, RECEPCIÓN Y REPOSICIÓN)
// ----------------------------------------------------------------------------

export interface CreateSupplierRequest {
  code: string;
  name: string;
  taxId: string;
  contactEmail: string;
  contactPhone?: string;
  leadTimeDays?: number;
}

export interface CreatePurchaseOrderRequest {
  branchId: string;
  supplierId: string;
  expectedDelivery?: string;
  notes?: string;
  replenishmentAlertId?: string;
  items: Array<{
    productId: string;
    quantityOrdered: number;
    unitCostUsd: number;
  }>;
}

export interface ReceivePurchaseOrderRequest {
  arrivalTempC?: number;
  notes?: string;
  items: Array<{
    purchaseOrderItemId: string;
    cabinetId: string;
    batchNumber: string;
    expiresAt: string;
    quantityReceived: number;
  }>;
}

// ----------------------------------------------------------------------------
// 10. WORKFLOW (APROBACIONES CON SoD)
// ----------------------------------------------------------------------------

export interface ApprovalDecisionRequest {
  notes?: string;
}

// ----------------------------------------------------------------------------
// 11. DOCUMENTS (MINIO S3 + SHA-256)
// ----------------------------------------------------------------------------

export interface UploadDocumentRequest {
  branchId: string;
  entityType: string;
  entityId: string;
  fileName: string;
  mimeType: AllowedDocumentMimeType;
  contentBase64: string; // Base64 puro (sin prefijo "data:application/pdf;base64,")
}

export interface DocumentDownloadUrlResponse {
  id: string;
  fileName: string;
  mimeType: string;
  sha256: string;
  downloadUrl: string;
  expiresInSeconds: number;
}

// ----------------------------------------------------------------------------
// 12. IoT & SSE EN TIEMPO REAL
// ----------------------------------------------------------------------------

export interface CabinetLockCommandRequest {
  cabinetId: string;
  accion: 'bloquear' | 'desbloquear';
  motivo: string;
}

export interface IngestTemperatureRequest {
  msgId: string;
  deviceId: string;
  valorC: number;
  humedadPct?: number;
  ts: string; // ISO datetime
}

export interface IngestDeviceOfflineRequest {
  msgId: string;
  deviceId: string;
  reason?: string;
  ts: string; // ISO datetime
}

export interface SseAlertEnvelope {
  branchId: string;
  branchCode?: string;
  eventType: 'TemperatureOutOfRange' | 'DeviceOffline' | string;
  severity: AlertSeverity | string;
  message: string;
  data: Record<string, unknown>;
  timestamp: string;
}

// ----------------------------------------------------------------------------
// 13. ANALYTICS (10 KPIs + DRILL-DOWN + FORECAST) & ASISTENTE IA
// ----------------------------------------------------------------------------

export interface AnalyticsKpisResponse {
  generatedAt: string;
  branchScope: string[] | 'ALL_BRANCHES';
  kpis: {
    kpi01_merma_vencimiento: unknown[];
    kpi02_capital_en_riesgo: unknown[];
    kpi03_costo_especialista: unknown[];
    kpi04_retiros_expediente: unknown[];
    kpi05_conciliacion_cobro: unknown[];
    kpi06_cumplimiento_fefo: unknown[];
    kpi07_cumplimiento_proveedores: unknown[];
    kpi08_aprobaciones_criticas: unknown[];
    kpi09_iot_rango_termico: unknown[];
    kpi10_iot_latencia_disponibilidad: unknown[];
  };
}

export interface AskAiRequest {
  question: string; // 4..600 chars
  branchId?: string;
}

export interface AskAiResponse {
  queryId: string;
  answer: string;
  provider: string;
  model: string;
  degraded: boolean;
  branchScope: string;
  citations: Array<{
    tool: string;
    sourceView: string;
    executedAt: string;
  }>;
  verifiedData: Record<string, unknown>;
}

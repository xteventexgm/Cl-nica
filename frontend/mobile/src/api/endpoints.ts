import {
  AnalyticsKpisResponse,
  ApprovalDecisionRequest,
  ApprovalStatus,
  AskAiRequest,
  AskAiResponse,
  AuthMeResponse,
  BatchStatus,
  BillWithdrawalRequest,
  BranchDto,
  CabinetLockCommandRequest,
  CloseWithdrawalRequest,
  CreatePatientAlertRequest,
  CreateWastageRequest,
  CreateWithdrawalRequest,
  CreateWithdrawalResponse,
  DevTokenResponse,
  DocumentDownloadUrlResponse,
  EncounterStatus,
  FefoSuggestionResponse,
  HealthReadyResponse,
  IngestDeviceOfflineRequest,
  IngestTemperatureRequest,
  LinkEncounterRequest,
  Patient360Summary,
  RoleCode,
  UploadDocumentRequest,
  WithdrawalStatus,
} from './api-types';
import { apiFetch } from './client';

export interface MobileBatchItem {
  id: string;
  branchId: string;
  cabinetId: string;
  productId: string;
  batchNumber: string;
  expiresAt: string;
  quantityInitial: number;
  quantityAvailable: number;
  unitCostUsd: string;
  status: BatchStatus;
  expiringSoon?: boolean;
  warningWindowDays?: number;
  quarantineReason?: string | null;
  product: { id: string; sku: string; name: string; requiresColdChain: boolean };
  branch: { id: string; code: string; name: string };
  cabinet: { id: string; code: string; name: string };
}

export interface MobileEncounterItem {
  id: string;
  branchId: string;
  patientId: string;
  code: string;
  procedureName: string;
  status: EncounterStatus;
  admittedAt: string;
  patient: { id: string; documentNumber: string; fullName: string; segment: string };
  attendingDoctor: { id: string; fullName: string };
}

export interface MobileWithdrawalItem {
  id: string;
  code: string;
  branchId: string;
  cabinetId: string;
  encounterId: string | null;
  status: WithdrawalStatus;
  origin: string;
  fefoCompliant: boolean;
  notes?: string | null;
  createdAt: string;
  branch: { id: string; code: string; name: string };
  cabinet: { id: string; code: string; name: string };
  encounter?: { id: string; code: string; status: string; patient: { id: string; fullName: string } } | null;
  requestedBy: { id: string; fullName: string; role: RoleCode };
  items: Array<{
    id: string;
    batchId: string;
    productId: string;
    quantityRequested: number;
    quantityUsed: number;
    quantityReturned: number;
    unitPriceUsd: string;
    fefoCompliant: boolean;
    product: { id: string; sku: string; name: string };
    batch: { id: string; batchNumber: string; expiresAt: string };
  }>;
  invoices?: Array<{ id: string; invoiceNumber: string; totalUsd: string; status: string }>;
  compensations?: Array<{ id: string; reason: string; createdAt: string }>;
}

export interface MobileApprovalItem {
  id: string;
  branchId: string;
  type: 'WITHDRAWAL_NO_ENCOUNTER' | 'WASTAGE_APPROVAL' | 'PURCHASE_ORDER_APPROVAL' | 'QUARANTINE_RELEASE';
  resourceType: string;
  resourceId: string;
  assignedRole: RoleCode;
  status: ApprovalStatus;
  reason: string;
  amountUsd: string | null;
  escalateAt: string;
  createdAt: string;
  branch: { id: string; code: string; name: string };
  requestedBy: { id: string; fullName: string; role: RoleCode };
  decidedBy?: { id: string; fullName: string; role: RoleCode } | null;
}

export interface MobileIotDevice {
  id: string;
  deviceId: string;
  deviceType: string;
  firmwareVersion: string;
  status: string;
  lastSeenAt: string | null;
  branch: { id: string; code: string; name: string };
  cabinet: { id: string; code: string; name: string; status: string; isLocked: boolean };
}

export interface MobileIotAlert {
  id: string;
  ruleCode: string;
  eventType: string;
  severity: string;
  message: string;
  latencyMs: number | null;
  createdAt: string;
  branch: { id: string; code: string };
  cabinet: { id: string; code: string; name: string };
}

export interface MobilePatient360 {
  id: string;
  documentNumber: string;
  fullName: string;
  segment: string;
  allergies: string | null;
  phone: string | null;
  branch: { id: string; code: string; name: string };
  encounters: Array<{
    id: string;
    code: string;
    procedureName: string;
    status: string;
    admittedAt: string;
    withdrawals: Array<{ id: string; code: string; status: string; createdAt: string }>;
  }>;
  opportunities: Array<{ id: string; title: string; stage: string; estimatedCostUsd: string }>;
  alerts: Array<{ id: string; severity: string; category: string; message: string; isResolved: boolean }>;
  summary360: Patient360Summary;
}

export interface MobileDocumentItem {
  id: string;
  entityType: string;
  entityId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
}

export function createApiClient(baseUrl: string, token?: string | null) {
  return {
    getHealthReady: () => apiFetch<HealthReadyResponse>({ baseUrl, path: '/health/ready' }),

    devToken: (email: string) =>
      apiFetch<DevTokenResponse>({
        baseUrl,
        method: 'POST',
        path: '/auth/dev-token',
        body: { email },
      }),

    getMe: () => apiFetch<AuthMeResponse>({ baseUrl, token, path: '/auth/me' }),

    listBranches: () => apiFetch<BranchDto[]>({ baseUrl, token, path: '/branches' }),

    listBatches: (params?: { branchId?: string; status?: BatchStatus }) => {
      const q = new URLSearchParams();
      if (params?.branchId) q.set('branchId', params.branchId);
      if (params?.status) q.set('status', params.status);
      const suffix = q.toString() ? `?${q.toString()}` : '';
      return apiFetch<MobileBatchItem[]>({ baseUrl, token, path: `/erp/batches${suffix}` });
    },

    suggestFefo: (productId: string, branchId: string, qty = 1) =>
      apiFetch<FefoSuggestionResponse>({
        baseUrl,
        token,
        path: `/erp/batches/fefo-suggestion?productId=${encodeURIComponent(productId)}&branchId=${encodeURIComponent(branchId)}&qty=${qty}`,
      }),

    createWastage: (body: CreateWastageRequest) =>
      apiFetch<{ wastage: { id: string }; approvalRequestId: string }>({
        baseUrl,
        token,
        method: 'POST',
        path: '/erp/wastage',
        body,
      }),

    listEncounters: (status?: EncounterStatus) =>
      apiFetch<MobileEncounterItem[]>({
        baseUrl,
        token,
        path: status ? `/crm/encounters?status=${status}` : '/crm/encounters',
      }),

    getPatient360: (patientId: string) =>
      apiFetch<MobilePatient360>({ baseUrl, token, path: `/crm/patients/${patientId}/360` }),

    createPatientAlert: (body: CreatePatientAlertRequest) =>
      apiFetch({ baseUrl, token, method: 'POST', path: '/crm/alerts', body }),

    listWithdrawals: (status?: WithdrawalStatus) =>
      apiFetch<MobileWithdrawalItem[]>({
        baseUrl,
        token,
        path: status ? `/withdrawals?status=${status}` : '/withdrawals',
      }),

    getWithdrawalById: (id: string) =>
      apiFetch<MobileWithdrawalItem>({ baseUrl, token, path: `/withdrawals/${id}` }),

    createWithdrawal: (body: CreateWithdrawalRequest, idempotencyKey: string) =>
      apiFetch<CreateWithdrawalResponse>({
        baseUrl,
        token,
        method: 'POST',
        path: '/withdrawals',
        headers: { 'Idempotency-Key': idempotencyKey },
        body,
      }),

    linkEncounter: (id: string, body: LinkEncounterRequest) =>
      apiFetch<MobileWithdrawalItem>({
        baseUrl,
        token,
        method: 'PATCH',
        path: `/withdrawals/${id}/link-encounter`,
        body,
      }),

    closeWithdrawal: (id: string, body: CloseWithdrawalRequest) =>
      apiFetch<MobileWithdrawalItem>({
        baseUrl,
        token,
        method: 'POST',
        path: `/withdrawals/${id}/close`,
        body,
      }),

    billWithdrawal: (withdrawalId: string, body: BillWithdrawalRequest) =>
      apiFetch<{ id: string; invoiceNumber: string; totalUsd: string }>({
        baseUrl,
        token,
        method: 'POST',
        path: `/billing/invoices/from-withdrawal/${withdrawalId}`,
        body,
      }),

    listApprovals: (status?: ApprovalStatus) =>
      apiFetch<MobileApprovalItem[]>({
        baseUrl,
        token,
        path: status ? `/workflow/approvals?status=${status}` : '/workflow/approvals',
      }),

    approveRequest: (id: string, body: ApprovalDecisionRequest) =>
      apiFetch({
        baseUrl,
        token,
        method: 'POST',
        path: `/workflow/approvals/${id}/approve`,
        body,
      }),

    rejectRequest: (id: string, body: ApprovalDecisionRequest) =>
      apiFetch({
        baseUrl,
        token,
        method: 'POST',
        path: `/workflow/approvals/${id}/reject`,
        body,
      }),

    uploadDocument: (body: UploadDocumentRequest) =>
      apiFetch<MobileDocumentItem>({
        baseUrl,
        token,
        method: 'POST',
        path: '/documents',
        body,
        timeoutMs: 25000,
      }),

    listDocuments: (entityType: string, entityId: string) =>
      apiFetch<MobileDocumentItem[]>({
        baseUrl,
        token,
        path: `/documents?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}`,
      }),

    getDocumentDownloadUrl: (id: string) =>
      apiFetch<DocumentDownloadUrlResponse>({
        baseUrl,
        token,
        path: `/documents/${id}/download-url`,
      }),

    listIotDevices: () => apiFetch<MobileIotDevice[]>({ baseUrl, token, path: '/iot/devices' }),

    listIotAlerts: () => apiFetch<MobileIotAlert[]>({ baseUrl, token, path: '/iot/alerts' }),

    sendCabinetLockCommand: (body: CabinetLockCommandRequest) =>
      apiFetch<{ topic: string }>({
        baseUrl,
        token,
        method: 'POST',
        path: '/iot/commands/lock',
        body,
      }),

    simulateTemperature: (body: IngestTemperatureRequest) =>
      apiFetch<{
        ruleTriggered: string | null;
        quarantinedBatches: string[];
        replenishmentAlertsCreated: number;
      }>({
        baseUrl,
        token,
        method: 'POST',
        path: '/iot/events/temperature',
        body,
      }),

    simulateDeviceOffline: (body: IngestDeviceOfflineRequest) =>
      apiFetch({
        baseUrl,
        token,
        method: 'POST',
        path: '/iot/events/offline',
        body,
      }),

    getKpis: () => apiFetch<AnalyticsKpisResponse>({ baseUrl, token, path: '/analytics/kpis' }),

    askAi: (body: AskAiRequest) =>
      apiFetch<AskAiResponse>({
        baseUrl,
        token,
        method: 'POST',
        path: '/ai/ask',
        body,
        timeoutMs: 15000,
      }),
  };
}

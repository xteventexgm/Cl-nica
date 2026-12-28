import { ApprovalType, RoleCode } from '@/api/api-types';

export interface RolePermissions {
  canCreateWithdrawal: boolean;
  canCloseWithdrawal: boolean;
  canBillWithdrawal: boolean;
  canViewApprovals: boolean;
  canDecideApprovals: boolean;
  canRequestWastage: boolean;
  canLockCabinet: boolean;
  canSimulateIot: boolean;
  canViewKpis: boolean;
  canUploadDocuments: boolean;
  canViewPatient360: boolean;
  canCreateAlert: boolean;
  isReadOnly: boolean;
}

const ROLE_MATRIX: Record<RoleCode, RolePermissions> = {
  MEDICO: {
    canCreateWithdrawal: true,
    canCloseWithdrawal: true,
    canBillWithdrawal: false,
    canViewApprovals: true,
    canDecideApprovals: false,
    canRequestWastage: false,
    canLockCabinet: false,
    canSimulateIot: false,
    canViewKpis: false,
    canUploadDocuments: true,
    canViewPatient360: true,
    canCreateAlert: true,
    isReadOnly: false,
  },
  ENFERMERIA: {
    canCreateWithdrawal: true,
    canCloseWithdrawal: true,
    canBillWithdrawal: false,
    canViewApprovals: true,
    canDecideApprovals: false,
    canRequestWastage: false,
    canLockCabinet: false,
    canSimulateIot: false,
    canViewKpis: false,
    canUploadDocuments: true,
    canViewPatient360: true,
    canCreateAlert: true,
    isReadOnly: false,
  },
  FARMACIA: {
    canCreateWithdrawal: true,
    canCloseWithdrawal: true,
    canBillWithdrawal: false,
    canViewApprovals: true,
    canDecideApprovals: true,
    canRequestWastage: true,
    canLockCabinet: true,
    canSimulateIot: true,
    canViewKpis: true,
    canUploadDocuments: true,
    canViewPatient360: false,
    canCreateAlert: false,
    isReadOnly: false,
  },
  FACTURACION: {
    canCreateWithdrawal: false,
    canCloseWithdrawal: false,
    canBillWithdrawal: true,
    canViewApprovals: false,
    canDecideApprovals: false,
    canRequestWastage: false,
    canLockCabinet: false,
    canSimulateIot: false,
    canViewKpis: true,
    canUploadDocuments: true,
    canViewPatient360: false,
    canCreateAlert: false,
    isReadOnly: false,
  },
  GERENCIA: {
    canCreateWithdrawal: false,
    canCloseWithdrawal: false,
    canBillWithdrawal: false,
    canViewApprovals: true,
    canDecideApprovals: true,
    canRequestWastage: false,
    canLockCabinet: true,
    canSimulateIot: true,
    canViewKpis: true,
    canUploadDocuments: true,
    canViewPatient360: true,
    canCreateAlert: false,
    isReadOnly: false,
  },
  AUDITORIA: {
    canCreateWithdrawal: false,
    canCloseWithdrawal: false,
    canBillWithdrawal: false,
    canViewApprovals: true,
    canDecideApprovals: false,
    canRequestWastage: false,
    canLockCabinet: false,
    canSimulateIot: false,
    canViewKpis: true,
    canUploadDocuments: false,
    canViewPatient360: true,
    canCreateAlert: false,
    isReadOnly: true,
  },
  ADMIN_TI: {
    canCreateWithdrawal: false,
    canCloseWithdrawal: false,
    canBillWithdrawal: false,
    canViewApprovals: false,
    canDecideApprovals: false,
    canRequestWastage: false,
    canLockCabinet: true,
    canSimulateIot: true,
    canViewKpis: false,
    canUploadDocuments: false,
    canViewPatient360: false,
    canCreateAlert: false,
    isReadOnly: false,
  },
};

export function getPermissionsForRole(role: RoleCode): RolePermissions {
  return ROLE_MATRIX[role];
}

const APPROVER_ROLES_BY_TYPE: Record<ApprovalType, RoleCode[]> = {
  WITHDRAWAL_NO_ENCOUNTER: ['FARMACIA', 'GERENCIA'],
  WASTAGE_APPROVAL: ['GERENCIA'],
  PURCHASE_ORDER_APPROVAL: ['GERENCIA'],
  QUARANTINE_RELEASE: ['FARMACIA', 'GERENCIA'],
};

/**
 * Evalúa si el usuario actual puede aprobar una solicitud sin violar Segregación de Funciones (SoD).
 */
export function checkApprovalEligibility(params: {
  approvalType: ApprovalType;
  requestedById: string;
  currentUserId: string;
  currentUserRole: RoleCode;
}): { allowed: boolean; isSelfRequest: boolean; reason?: string } {
  const isSelfRequest = params.requestedById === params.currentUserId;
  if (isSelfRequest) {
    return {
      allowed: false,
      isSelfRequest: true,
      reason: 'Segregación de Funciones (SoD): no puedes aprobar tu propia solicitud.',
    };
  }
  const allowedRoles = APPROVER_ROLES_BY_TYPE[params.approvalType] ?? [];
  if (!allowedRoles.includes(params.currentUserRole)) {
    return {
      allowed: false,
      isSelfRequest: false,
      reason: `Solo ${allowedRoles.join(' o ')} puede resolver solicitudes de tipo ${params.approvalType}.`,
    };
  }
  return { allowed: true, isSelfRequest: false };
}

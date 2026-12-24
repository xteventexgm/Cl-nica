import { ApprovalType, RoleCode } from '@prisma/client';

export interface SodCheckResult {
  allowed: boolean;
  code?: 'SEGREGATION_OF_DUTIES_VIOLATION' | 'APPROVER_ROLE_NOT_ALLOWED';
  message?: string;
}

const ALLOWED_APPROVERS_BY_TYPE: Record<ApprovalType, RoleCode[]> = {
  [ApprovalType.WITHDRAWAL_NO_ENCOUNTER]: [RoleCode.FARMACIA, RoleCode.GERENCIA],
  [ApprovalType.WASTAGE_APPROVAL]: [RoleCode.GERENCIA],
  [ApprovalType.PURCHASE_ORDER_APPROVAL]: [RoleCode.GERENCIA],
  [ApprovalType.QUARANTINE_RELEASE]: [RoleCode.FARMACIA, RoleCode.GERENCIA],
};

/**
 * Política pura de Segregación de Funciones (SoD):
 * 1. Ningún usuario puede aprobar o rechazar su propia solicitud (requestedById !== actorId).
 * 2. Solo los roles autorizados para el tipo de solicitud pueden decidir.
 */
export function evaluateSegregationOfDuties(params: {
  approvalType: ApprovalType;
  requestedById: string;
  actorId: string;
  actorRole: RoleCode;
}): SodCheckResult {
  if (params.requestedById === params.actorId) {
    return {
      allowed: false,
      code: 'SEGREGATION_OF_DUTIES_VIOLATION',
      message:
        'Violación de Segregación de Funciones (SoD): quien crea una solicitud crítica no puede aprobarla ni rechazarla.',
    };
  }

  const allowedRoles = ALLOWED_APPROVERS_BY_TYPE[params.approvalType] ?? [];
  if (!allowedRoles.includes(params.actorRole)) {
    return {
      allowed: false,
      code: 'APPROVER_ROLE_NOT_ALLOWED',
      message: `El rol ${params.actorRole} no está autorizado para decidir solicitudes de tipo ${params.approvalType}.`,
    };
  }

  return { allowed: true };
}

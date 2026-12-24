import { ForbiddenException } from '@nestjs/common';
import { AuthUser } from '../types/auth-user.type';

/**
 * Garantiza aislamiento estricto por sede (branchId).
 * Solo usuarios con isGlobalScope (gerencia, auditoria, admin_ti) pueden operar multi-sede.
 */
export function assertBranchAccess(user: AuthUser, targetBranchId: string): void {
  if (user.isGlobalScope) {
    return;
  }
  if (!user.branchIds.includes(targetBranchId)) {
    throw new ForbiddenException({
      code: 'BRANCH_ACCESS_DENIED',
      message: 'No tiene autorización para acceder o modificar recursos de esta sede.',
    });
  }
}

/**
 * Resuelve el filtro de sedes aplicable a consultas de listado o analítica.
 * Si el usuario pide explícitamente una sede no autorizada, responde 403.
 */
export function resolveAuthorizedBranchIds(
  user: AuthUser,
  requestedBranchId?: string,
): string[] | undefined {
  if (requestedBranchId) {
    assertBranchAccess(user, requestedBranchId);
    return [requestedBranchId];
  }
  if (user.isGlobalScope) {
    return undefined; // sin filtro: todas las sedes
  }
  if (user.branchIds.length === 0) {
    throw new ForbiddenException({
      code: 'NO_BRANCH_ASSIGNED',
      message: 'El usuario no tiene ninguna sede asignada.',
    });
  }
  return user.branchIds;
}

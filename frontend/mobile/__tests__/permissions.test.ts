import { RoleCode } from '@/api/api-types';
import { checkApprovalEligibility, getPermissionsForRole } from '@/auth/permissions';

describe('RBAC permissions matrix & SoD rules', () => {
  it('covers all 7 SIG roles with expected capabilities', () => {
    const roles: RoleCode[] = [
      'MEDICO',
      'ENFERMERIA',
      'FARMACIA',
      'FACTURACION',
      'GERENCIA',
      'AUDITORIA',
      'ADMIN_TI',
    ];

    for (const role of roles) {
      const perms = getPermissionsForRole(role);
      expect(perms).toBeDefined();
    }

    expect(getPermissionsForRole('MEDICO').canCreateWithdrawal).toBe(true);
    expect(getPermissionsForRole('MEDICO').canBillWithdrawal).toBe(false);
    expect(getPermissionsForRole('ENFERMERIA').canCreateWithdrawal).toBe(true);
    expect(getPermissionsForRole('ENFERMERIA').canDecideApprovals).toBe(false);
    expect(getPermissionsForRole('FARMACIA').canDecideApprovals).toBe(true);
    expect(getPermissionsForRole('FARMACIA').canRequestWastage).toBe(true);
    expect(getPermissionsForRole('FACTURACION').canBillWithdrawal).toBe(true);
    expect(getPermissionsForRole('FACTURACION').canCreateWithdrawal).toBe(false);
    expect(getPermissionsForRole('GERENCIA').canViewKpis).toBe(true);
    expect(getPermissionsForRole('GERENCIA').canDecideApprovals).toBe(true);
    expect(getPermissionsForRole('AUDITORIA').isReadOnly).toBe(true);
    expect(getPermissionsForRole('AUDITORIA').canUploadDocuments).toBe(false);
    expect(getPermissionsForRole('ADMIN_TI').canLockCabinet).toBe(true);
    expect(getPermissionsForRole('ADMIN_TI').canViewKpis).toBe(false);
  });

  it('blocks self-approval regardless of role (Segregation of Duties)', () => {
    const result = checkApprovalEligibility({
      approvalType: 'WITHDRAWAL_NO_ENCOUNTER',
      requestedById: 'user-farmacia-1',
      currentUserId: 'user-farmacia-1',
      currentUserRole: 'FARMACIA',
    });

    expect(result.allowed).toBe(false);
    expect(result.isSelfRequest).toBe(true);
    expect(result.reason).toContain('SoD');
  });

  it('restricts WASTAGE_APPROVAL strictly to GERENCIA', () => {
    const farmaciaAttempt = checkApprovalEligibility({
      approvalType: 'WASTAGE_APPROVAL',
      requestedById: 'user-other',
      currentUserId: 'user-farmacia-1',
      currentUserRole: 'FARMACIA',
    });
    expect(farmaciaAttempt.allowed).toBe(false);
    expect(farmaciaAttempt.isSelfRequest).toBe(false);

    const gerenciaAttempt = checkApprovalEligibility({
      approvalType: 'WASTAGE_APPROVAL',
      requestedById: 'user-farmacia-1',
      currentUserId: 'user-gerencia-1',
      currentUserRole: 'GERENCIA',
    });
    expect(gerenciaAttempt.allowed).toBe(true);
    expect(gerenciaAttempt.isSelfRequest).toBe(false);
  });

  it('allows FARMACIA or GERENCIA to resolve WITHDRAWAL_NO_ENCOUNTER from another user', () => {
    const farmaciaOk = checkApprovalEligibility({
      approvalType: 'WITHDRAWAL_NO_ENCOUNTER',
      requestedById: 'user-medico-1',
      currentUserId: 'user-farmacia-1',
      currentUserRole: 'FARMACIA',
    });
    expect(farmaciaOk.allowed).toBe(true);

    const enfermeriaDenied = checkApprovalEligibility({
      approvalType: 'WITHDRAWAL_NO_ENCOUNTER',
      requestedById: 'user-medico-1',
      currentUserId: 'user-enf-1',
      currentUserRole: 'ENFERMERIA',
    });
    expect(enfermeriaDenied.allowed).toBe(false);
  });
});

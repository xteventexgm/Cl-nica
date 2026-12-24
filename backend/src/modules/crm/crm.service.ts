import { BadRequestException, Injectable } from '@nestjs/common';
import { EncounterStatus, PatientSegment } from '@prisma/client';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  assertBranchAccess,
  resolveAuthorizedBranchIds,
} from '../../common/utils/branch-scope.util';
import { PrismaService } from '../../database/prisma.service';
import {
  CreateEncounterDto,
  CreateOpportunityDto,
  CreatePatientAlertDto,
  CreatePatientDto,
  UpdateOpportunityStageDto,
} from './crm.dto';

@Injectable()
export class CrmService {
  constructor(private readonly prisma: PrismaService) {}

  async listPatients(user: AuthUser, branchId?: string, segment?: PatientSegment) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.patient.findMany({
      where: {
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
        ...(segment ? { segment } : {}),
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        _count: { select: { encounters: true, opportunities: true, alerts: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createPatient(dto: CreatePatientDto, user: AuthUser) {
    assertBranchAccess(user, dto.branchId);
    return this.prisma.patient.create({
      data: {
        branchId: dto.branchId,
        documentNumber: dto.documentNumber,
        fullName: dto.fullName,
        email: dto.email,
        phone: dto.phone,
        birthDate: dto.birthDate ? new Date(dto.birthDate) : undefined,
        segment: dto.segment ?? PatientSegment.ESTANDAR,
        allergies: dto.allergies,
        notes: dto.notes,
      },
    });
  }

  async getPatient360(patientId: string, user: AuthUser) {
    const patient = await this.prisma.patient.findUniqueOrThrow({
      where: { id: patientId },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        opportunities: {
          include: { assignedDoctor: { select: { id: true, fullName: true } } },
          orderBy: { createdAt: 'desc' },
        },
        encounters: {
          include: {
            attendingDoctor: { select: { id: true, fullName: true } },
            withdrawals: {
              include: {
                items: { include: { product: { select: { sku: true, name: true } } } },
              },
              orderBy: { createdAt: 'desc' },
            },
          },
          orderBy: { admittedAt: 'desc' },
        },
        alerts: { orderBy: { createdAt: 'desc' } },
        invoices: { orderBy: { issuedAt: 'desc' } },
      },
    });

    assertBranchAccess(user, patient.branchId);

    const totalBilledUsd = patient.invoices
      .filter((i) => i.status === 'EMITIDA')
      .reduce((sum, inv) => sum + Number(inv.totalUsd), 0);

    return {
      ...patient,
      summary360: {
        activeEncounters: patient.encounters.filter((e) => e.status === EncounterStatus.ACTIVO).length,
        openOpportunities: patient.opportunities.filter(
          (o) => o.stage !== 'GANADO' && o.stage !== 'PERDIDO',
        ).length,
        unresolvedAlerts: patient.alerts.filter((a) => !a.isResolved).length,
        totalBilledUsd: Number(totalBilledUsd.toFixed(2)),
      },
    };
  }

  async listOpportunities(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.careOpportunity.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: {
        patient: { select: { id: true, fullName: true, segment: true } },
        assignedDoctor: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createOpportunity(dto: CreateOpportunityDto, user: AuthUser) {
    assertBranchAccess(user, dto.branchId);
    const patient = await this.prisma.patient.findUniqueOrThrow({ where: { id: dto.patientId } });
    if (patient.branchId !== dto.branchId) {
      throw new BadRequestException({
        code: 'PATIENT_BRANCH_MISMATCH',
        message: 'El paciente pertenece a otra sede.',
      });
    }
    return this.prisma.careOpportunity.create({
      data: {
        branchId: dto.branchId,
        patientId: dto.patientId,
        title: dto.title,
        stage: dto.stage,
        estimatedCostUsd: dto.estimatedCostUsd ?? 0,
        assignedDoctorId: dto.assignedDoctorId ?? user.id,
        expectedDate: dto.expectedDate ? new Date(dto.expectedDate) : undefined,
        notes: dto.notes,
      },
    });
  }

  async updateOpportunityStage(id: string, dto: UpdateOpportunityStageDto, user: AuthUser) {
    const opp = await this.prisma.careOpportunity.findUniqueOrThrow({ where: { id } });
    assertBranchAccess(user, opp.branchId);
    return this.prisma.careOpportunity.update({
      where: { id },
      data: { stage: dto.stage, ...(dto.notes !== undefined ? { notes: dto.notes } : {}) },
    });
  }

  async listEncounters(user: AuthUser, branchId?: string, status?: EncounterStatus) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.encounter.findMany({
      where: {
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        patient: { select: { id: true, documentNumber: true, fullName: true, segment: true } },
        attendingDoctor: { select: { id: true, fullName: true } },
      },
      orderBy: { admittedAt: 'desc' },
    });
  }

  async createEncounter(dto: CreateEncounterDto, user: AuthUser) {
    assertBranchAccess(user, dto.branchId);
    const patient = await this.prisma.patient.findUniqueOrThrow({ where: { id: dto.patientId } });
    if (patient.branchId !== dto.branchId) {
      throw new BadRequestException({
        code: 'PATIENT_BRANCH_MISMATCH',
        message: 'El paciente pertenece a otra sede.',
      });
    }
    return this.prisma.encounter.create({
      data: {
        branchId: dto.branchId,
        patientId: dto.patientId,
        code: dto.code,
        procedureName: dto.procedureName,
        attendingDoctorId: dto.attendingDoctorId ?? user.id,
        notes: dto.notes,
      },
    });
  }

  async closeEncounter(id: string, user: AuthUser) {
    const encounter = await this.prisma.encounter.findUniqueOrThrow({ where: { id } });
    assertBranchAccess(user, encounter.branchId);
    return this.prisma.encounter.update({
      where: { id },
      data: { status: EncounterStatus.CERRADO, closedAt: new Date() },
    });
  }

  async listAlerts(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.patientAlert.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: { patient: { select: { id: true, fullName: true, segment: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createAlert(dto: CreatePatientAlertDto, user: AuthUser) {
    assertBranchAccess(user, dto.branchId);
    return this.prisma.patientAlert.create({
      data: {
        branchId: dto.branchId,
        patientId: dto.patientId,
        severity: dto.severity,
        category: dto.category,
        message: dto.message,
      },
    });
  }
}

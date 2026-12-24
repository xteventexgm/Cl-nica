import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SignJWT } from 'jose';
import {
  assertBranchAccess,
  resolveAuthorizedBranchIds,
} from '../../common/utils/branch-scope.util';
import { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import {
  CreateBranchDto,
  CreateCabinetDto,
  CreateUserDto,
  UpdateCabinetStatusDto,
  UpdateSettingDto,
} from './identity.dto';

@Injectable()
export class IdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async issueDevToken(email: string) {
    const authMode = this.config.get<string>('AUTH_MODE', 'hybrid');
    const nodeEnv = this.config.get<string>('NODE_ENV', 'development');
    if (authMode !== 'hybrid' || nodeEnv === 'production') {
      throw new ForbiddenException({
        code: 'DEV_TOKEN_DISABLED',
        message: 'La emisión de tokens locales está deshabilitada en producción/modo OIDC estricto.',
      });
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { branches: { include: { branch: true } } },
    });
    if (!user || !user.isActive) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'Usuario no encontrado.' });
    }

    const secret = new TextEncoder().encode(
      this.config.get<string>('DEV_JWT_SECRET', 'dev_only_hs256_secret_min_32_chars_change_me'),
    );

    const token = await new SignJWT({
      sub: user.oidcSub,
      email: user.email,
      role: user.role,
      branch_codes: user.branches.map((b) => b.branch.code),
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('8h')
      .sign(secret);

    return {
      accessToken: token,
      tokenType: 'Bearer',
      expiresIn: 28800,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        isGlobalScope: user.isGlobalScope,
        branches: user.branches.map((b) => ({
          id: b.branch.id,
          code: b.branch.code,
          name: b.branch.name,
        })),
      },
    };
  }

  async listBranches(user: AuthUser) {
    const branchIds = resolveAuthorizedBranchIds(user);
    return this.prisma.branch.findMany({
      where: branchIds ? { id: { in: branchIds } } : undefined,
      include: { cabinets: true },
      orderBy: { code: 'asc' },
    });
  }

  async createBranch(dto: CreateBranchDto) {
    const org = await this.prisma.organization.findFirstOrThrow();
    return this.prisma.branch.create({
      data: {
        organizationId: org.id,
        code: dto.code,
        name: dto.name,
        address: dto.address,
      },
    });
  }

  async listCabinets(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.cabinet.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: { branch: { select: { id: true, code: true, name: true } } },
      orderBy: [{ branchId: 'asc' }, { code: 'asc' }],
    });
  }

  async createCabinet(dto: CreateCabinetDto) {
    return this.prisma.cabinet.create({
      data: {
        branchId: dto.branchId,
        code: dto.code,
        name: dto.name,
        location: dto.location,
        tempMinC: dto.tempMinC ?? 2.0,
        tempMaxC: dto.tempMaxC ?? 8.0,
      },
    });
  }

  async updateCabinetStatus(id: string, dto: UpdateCabinetStatusDto, user: AuthUser) {
    const cabinet = await this.prisma.cabinet.findUniqueOrThrow({ where: { id } });
    assertBranchAccess(user, cabinet.branchId);
    return this.prisma.cabinet.update({
      where: { id },
      data: { status: dto.status },
    });
  }

  async listUsers() {
    return this.prisma.user.findMany({
      include: {
        branches: { include: { branch: { select: { id: true, code: true, name: true } } } },
      },
      orderBy: { email: 'asc' },
    });
  }

  async createUser(dto: CreateUserDto) {
    return this.prisma.user.create({
      data: {
        oidcSub: dto.oidcSub,
        email: dto.email,
        fullName: dto.fullName,
        role: dto.role,
        isGlobalScope: dto.isGlobalScope ?? false,
        branches: {
          create: dto.branchIds.map((branchId) => ({ branchId })),
        },
      },
      include: { branches: true },
    });
  }

  async listSettings() {
    return this.prisma.systemSetting.findMany({ orderBy: { key: 'asc' } });
  }

  async getNumberSetting(key: string, fallback: number): Promise<number> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key } });
    if (!row) return fallback;
    const parsed = Number(row.value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  async updateSetting(key: string, dto: UpdateSettingDto, user: AuthUser) {
    return this.prisma.systemSetting.upsert({
      where: { key },
      update: {
        value: dto.value,
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        updatedById: user.id,
      },
      create: {
        key,
        value: dto.value,
        description: dto.description,
        updatedById: user.id,
      },
    });
  }
}

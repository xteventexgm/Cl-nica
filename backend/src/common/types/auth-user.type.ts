import { RoleCode } from '@prisma/client';

export interface AuthUser {
  id: string;
  oidcSub: string;
  email: string;
  fullName: string;
  role: RoleCode;
  isGlobalScope: boolean;
  branchIds: string[];
  branchCodes: string[];
}

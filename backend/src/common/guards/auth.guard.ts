import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';
import { PrismaService } from '../../database/prisma.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthUser } from '../types/auth-user.type';

@Injectable()
export class OidcAuthGuard implements CanActivate {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet> | null;
  private readonly issuer: string;
  private readonly authMode: string;
  private readonly devSecret: Uint8Array;

  constructor(
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    this.issuer = this.config.get<string>(
      'KEYCLOAK_ISSUER_URL',
      'http://localhost:8080/realms/clinica-santa-lucia',
    );
    const jwksUri = this.config.get<string>('KEYCLOAK_JWKS_URI');
    this.jwks = jwksUri ? createRemoteJWKSet(new URL(jwksUri)) : null;
    this.authMode = this.config.get<string>('AUTH_MODE', 'hybrid');
    const secret = this.config.get<string>(
      'DEV_JWT_SECRET',
      'dev_only_hs256_secret_min_32_chars_change_me',
    );
    this.devSecret = new TextEncoder().encode(secret);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      query?: Record<string, string | undefined>;
      user?: AuthUser;
    }>();

    const authHeader = request.headers.authorization;
    const tokenFromQuery = request.query?.access_token; // útil para SSE EventSource
    const rawToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : tokenFromQuery;

    if (!rawToken) {
      throw new UnauthorizedException({
        code: 'MISSING_TOKEN',
        message: 'Se requiere token Bearer OIDC válido.',
      });
    }

    const payload = await this.verifyToken(rawToken);
    const sub = payload.sub;
    const email = typeof payload.email === 'string' ? payload.email : undefined;

    if (!sub && !email) {
      throw new UnauthorizedException({
        code: 'INVALID_TOKEN_CLAIMS',
        message: 'El token no contiene identificador de sujeto ni correo.',
      });
    }

    const dbUser = await this.prisma.user.findFirst({
      where: {
        isActive: true,
        OR: [
          ...(sub ? [{ oidcSub: sub }] : []),
          ...(email ? [{ email }] : []),
        ],
      },
      include: {
        branches: {
          include: { branch: { select: { id: true, code: true } } },
        },
      },
    });

    if (!dbUser) {
      throw new UnauthorizedException({
        code: 'USER_NOT_PROVISIONED',
        message: 'Usuario OIDC autenticado pero no provisionado o inactivo en el SIG.',
      });
    }

    request.user = {
      id: dbUser.id,
      oidcSub: dbUser.oidcSub,
      email: dbUser.email,
      fullName: dbUser.fullName,
      role: dbUser.role,
      isGlobalScope: dbUser.isGlobalScope,
      branchIds: dbUser.branches.map((b) => b.branch.id),
      branchCodes: dbUser.branches.map((b) => b.branch.code),
    };

    return true;
  }

  private async verifyToken(token: string): Promise<JWTPayload> {
    // 1. Intento estándar OIDC RS256 contra JWKS de Keycloak
    if (this.jwks) {
      try {
        const { payload } = await jwtVerify(token, this.jwks, {
          issuer: this.issuer,
        });
        return payload;
      } catch (oidcError) {
        if (this.authMode === 'oidc') {
          throw new UnauthorizedException({
            code: 'INVALID_OIDC_TOKEN',
            message: 'Token OIDC inválido o expirado.',
          });
        }
        // En modo hybrid (development/test), continuar hacia verificación local HS256
        void oidcError;
      }
    }

    // 2. Verificación HS256 de desarrollo/pruebas (solo cuando AUTH_MODE=hybrid)
    if (this.authMode === 'hybrid') {
      try {
        const { payload } = await jwtVerify(token, this.devSecret);
        return payload;
      } catch {
        throw new UnauthorizedException({
          code: 'INVALID_TOKEN',
          message: 'Token JWT inválido o expirado.',
        });
      }
    }

    throw new UnauthorizedException({
      code: 'AUTH_UNAVAILABLE',
      message: 'No se pudo validar el token de autenticación.',
    });
  }
}

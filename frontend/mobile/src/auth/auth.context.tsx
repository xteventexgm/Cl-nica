import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { useQueryClient } from '@tanstack/react-query';
import { RoleCode } from '@/api/api-types';
import { getDefaultApiUrl } from '@/api/client';
import { createApiClient } from '@/api/endpoints';
import { getPermissionsForRole, RolePermissions } from './permissions';

WebBrowser.maybeCompleteAuthSession();

const STORAGE_SESSION_KEY = 'sig_clinica_session_v1';
const STORAGE_API_URL_KEY = 'sig_clinica_api_url_v1';

export interface SeedAccount {
  email: string;
  label: string;
  role: RoleCode;
  scope: string;
}

export const MOBILE_SEED_ACCOUNTS: SeedAccount[] = [
  { email: 'enfermeria.norte@clinicasantalucia.ec', label: 'Lic. Lucía Paredes', role: 'ENFERMERIA', scope: 'sede-norte' },
  { email: 'farmacia.norte@clinicasantalucia.ec', label: 'QF. Andrés Vera', role: 'FARMACIA', scope: 'sede-norte' },
  { email: 'farmacia.sur@clinicasantalucia.ec', label: 'QF. María Elena Castro', role: 'FARMACIA', scope: 'sede-sur' },
  { email: 'medico.norte@clinicasantalucia.ec', label: 'Dr. Carlos Mendoza', role: 'MEDICO', scope: 'sede-norte' },
  { email: 'facturacion.norte@clinicasantalucia.ec', label: 'Sofía Zambrano', role: 'FACTURACION', scope: 'sede-norte' },
  { email: 'gerencia@clinicasantalucia.ec', label: 'Ing. Valeria Torres', role: 'GERENCIA', scope: 'Global' },
  { email: 'auditoria@clinicasantalucia.ec', label: 'CPA. Diego Rojas', role: 'AUDITORIA', scope: 'Solo lectura' },
  { email: 'admin.ti@clinicasantalucia.ec', label: 'Jairo Salvatierra', role: 'ADMIN_TI', scope: 'Global TI' },
];

export interface MobileSession {
  accessToken: string;
  authSource: 'dev-token' | 'keycloak-oidc';
  user: {
    id: string;
    email: string;
    fullName: string;
    role: RoleCode;
    isGlobalScope: boolean;
    branchIds: string[];
    branchCodes: string[];
  };
}

interface AuthContextValue {
  session: MobileSession | null;
  permissions: RolePermissions | null;
  apiUrl: string;
  isHydrating: boolean;
  setApiUrl: (url: string) => Promise<void>;
  loginWithDevAccount: (email: string) => Promise<void>;
  loginWithKeycloakOidc: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function secureGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key);
}

async function secureSet(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    } catch {
      // ignorar
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function secureDelete(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
    } catch {
      // ignorar
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<MobileSession | null>(null);
  const [apiUrl, setApiUrlState] = useState<string>(getDefaultApiUrl());
  const [isHydrating, setIsHydrating] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [savedUrl, savedSessionRaw] = await Promise.all([
          secureGet(STORAGE_API_URL_KEY),
          secureGet(STORAGE_SESSION_KEY),
        ]);
        if (!active) return;
        if (savedUrl) setApiUrlState(savedUrl);
        if (savedSessionRaw) {
          const parsed = JSON.parse(savedSessionRaw) as MobileSession;
          if (parsed?.accessToken && parsed?.user?.id) {
            setSession(parsed);
          }
        }
      } catch {
        // Sesión corrupta: ignorar y pedir nuevo login
      } finally {
        if (active) setIsHydrating(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const setApiUrl = useCallback(async (url: string) => {
    const clean = url.trim().replace(/\/+$/, '');
    setApiUrlState(clean);
    await secureSet(STORAGE_API_URL_KEY, clean);
  }, []);

  const loginWithDevAccount = useCallback(
    async (email: string) => {
      const api = createApiClient(apiUrl);
      const res = await api.devToken(email);
      const nextSession: MobileSession = {
        accessToken: res.accessToken,
        authSource: 'dev-token',
        user: {
          id: res.user.id,
          email: res.user.email,
          fullName: res.user.fullName,
          role: res.user.role,
          isGlobalScope: res.user.isGlobalScope,
          branchIds: res.user.branches.map((b) => b.id),
          branchCodes: res.user.branches.map((b) => b.code),
        },
      };
      // Limpiar caché de TanStack Query para garantizar cero fuga visual entre roles/sedes
      queryClient.clear();
      setSession(nextSession);
      await secureSet(STORAGE_SESSION_KEY, JSON.stringify(nextSession));
    },
    [apiUrl, queryClient],
  );

  const loginWithKeycloakOidc = useCallback(async () => {
    const issuer =
      process.env.EXPO_PUBLIC_KEYCLOAK_ISSUER ||
      'http://10.0.2.2:8080/realms/clinica-santa-lucia';
    const clientId = process.env.EXPO_PUBLIC_KEYCLOAK_CLIENT_ID || 'sig-mobile';
    const redirectUri = AuthSession.makeRedirectUri({ scheme: 'sigclinica', path: 'auth/callback' });

    const discovery = await AuthSession.fetchDiscoveryAsync(issuer);
    const request = new AuthSession.AuthRequest({
      clientId,
      redirectUri,
      scopes: ['openid', 'profile', 'email'],
      usePKCE: true,
      responseType: AuthSession.ResponseType.Code,
    });

    const result = await request.promptAsync(discovery);
    if (result.type !== 'success' || !result.params.code) {
      throw new Error('Autenticación OIDC cancelada por el usuario.');
    }

    const tokenResult = await AuthSession.exchangeCodeAsync(
      {
        clientId,
        code: result.params.code,
        redirectUri,
        extraParams: request.codeVerifier ? { code_verifier: request.codeVerifier } : undefined,
      },
      discovery,
    );

    if (!tokenResult.accessToken) {
      throw new Error('Keycloak no retornó un access_token válido.');
    }

    const api = createApiClient(apiUrl, tokenResult.accessToken);
    const me = await api.getMe();
    const nextSession: MobileSession = {
      accessToken: tokenResult.accessToken,
      authSource: 'keycloak-oidc',
      user: {
        id: me.data.id,
        email: me.data.email,
        fullName: me.data.fullName,
        role: me.data.role,
        isGlobalScope: me.data.isGlobalScope,
        branchIds: me.data.branchIds,
        branchCodes: me.data.branchCodes,
      },
    };
    queryClient.clear();
    setSession(nextSession);
    await secureSet(STORAGE_SESSION_KEY, JSON.stringify(nextSession));
  }, [apiUrl, queryClient]);

  const logout = useCallback(async () => {
    queryClient.clear();
    setSession(null);
    await secureDelete(STORAGE_SESSION_KEY);
  }, [queryClient]);

  const permissions = useMemo(
    () => (session ? getPermissionsForRole(session.user.role) : null),
    [session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      permissions,
      apiUrl,
      isHydrating,
      setApiUrl,
      loginWithDevAccount,
      loginWithKeycloakOidc,
      logout,
    }),
    [session, permissions, apiUrl, isHydrating, setApiUrl, loginWithDevAccount, loginWithKeycloakOidc, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider');
  }
  return ctx;
}

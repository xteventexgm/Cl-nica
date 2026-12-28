import { useMemo } from 'react';
import { createApiClient } from '@/api/endpoints';
import { useAuth } from '@/auth/auth.context';

export function useApi() {
  const { apiUrl, session } = useAuth();
  return useMemo(
    () => createApiClient(apiUrl, session?.accessToken),
    [apiUrl, session?.accessToken],
  );
}

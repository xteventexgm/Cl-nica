import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { SseAlertEnvelope } from '@/api/api-types';
import { subscribeToIotSse } from '@/api/sse';
import { useAuth } from '@/auth/auth.context';

export interface LiveAlertRecord extends SseAlertEnvelope {
  id: string;
}

interface SseContextValue {
  connected: boolean;
  liveAlerts: LiveAlertRecord[];
  clearAlerts: () => void;
}

const SseContext = createContext<SseContextValue>({
  connected: false,
  liveAlerts: [],
  clearAlerts: () => undefined,
});

export function SseProvider({ children }: { children: React.ReactNode }) {
  const { session, apiUrl } = useAuth();
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [liveAlerts, setLiveAlerts] = useState<LiveAlertRecord[]>([]);

  useEffect(() => {
    if (!session?.accessToken) {
      setConnected(false);
      setLiveAlerts([]);
      return;
    }

    const unsubscribe = subscribeToIotSse(apiUrl, session.accessToken, {
      onStatusChange: (isConn) => setConnected(isConn),
      onAlert: (envelope) => {
        setLiveAlerts((prev) => [
          { ...envelope, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
          ...prev.slice(0, 19),
        ]);
        // Refrescar automáticamente inventario, gabinetes y alertas al llegar R3/R4
        void queryClient.invalidateQueries({ queryKey: ['batches'] });
        void queryClient.invalidateQueries({ queryKey: ['iot-devices'] });
        void queryClient.invalidateQueries({ queryKey: ['iot-alerts'] });
        void queryClient.invalidateQueries({ queryKey: ['branches'] });
      },
    });

    return unsubscribe;
  }, [session?.accessToken, apiUrl, queryClient]);

  const clearAlerts = useCallback(() => setLiveAlerts([]), []);

  const value = useMemo(
    () => ({ connected, liveAlerts, clearAlerts }),
    [connected, liveAlerts, clearAlerts],
  );

  return <SseContext.Provider value={value}>{children}</SseContext.Provider>;
}

export function useSseAlerts() {
  return useContext(SseContext);
}

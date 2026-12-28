import { SseAlertEnvelope } from './api-types';

export interface SseSubscriptionHandlers {
  onAlert: (alert: SseAlertEnvelope) => void;
  onStatusChange?: (connected: boolean) => void;
}

/**
 * Suscripción SSE resiliente para React Native (Hermes) y Web:
 * Usa XMLHttpRequest incremental (compatible con Android/iOS en Expo Go y Dev Build)
 * y reconexión con backoff exponencial si el backend o red se interrumpen.
 */
export function subscribeToIotSse(
  baseUrl: string,
  token: string,
  handlers: SseSubscriptionHandlers,
): () => void {
  let stopped = false;
  let retryAttempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let activeXhr: XMLHttpRequest | null = null;

  const cleanUrl = `${baseUrl.replace(/\/+$/, '')}/iot/stream?access_token=${encodeURIComponent(token)}`;

  const scheduleReconnect = () => {
    if (stopped) return;
    handlers.onStatusChange?.(false);
    const delay = Math.min(15000, 1500 * Math.pow(2, retryAttempt));
    retryAttempt = Math.min(retryAttempt + 1, 4);
    retryTimer = setTimeout(connect, delay);
  };

  const connect = () => {
    if (stopped) return;
    if (typeof XMLHttpRequest === 'undefined') {
      handlers.onStatusChange?.(false);
      return;
    }

    const xhr = new XMLHttpRequest();
    activeXhr = xhr;
    let processedLength = 0;

    xhr.open('GET', cleanUrl, true);
    xhr.setRequestHeader('Accept', 'text/event-stream');
    xhr.setRequestHeader('Cache-Control', 'no-cache');

    xhr.onreadystatechange = () => {
      if (stopped) return;
      if (xhr.readyState === XMLHttpRequest.HEADERS_RECEIVED && xhr.status === 200) {
        retryAttempt = 0;
        handlers.onStatusChange?.(true);
      }
      if (xhr.readyState === XMLHttpRequest.LOADING || xhr.readyState === XMLHttpRequest.DONE) {
        const fullText = xhr.responseText || '';
        const chunk = fullText.slice(processedLength);
        processedLength = fullText.length;

        const frames = chunk.split('\n\n');
        for (const frame of frames) {
          const dataLine = frame
            .split('\n')
            .find((line) => line.startsWith('data:'));
          if (!dataLine) continue;
          const jsonRaw = dataLine.slice(5).trim();
          if (!jsonRaw) continue;
          try {
            const parsed = JSON.parse(jsonRaw) as SseAlertEnvelope;
            if (parsed && parsed.eventType) {
              handlers.onAlert(parsed);
            }
          } catch {
            // ignorar keep-alive o frame incompleto
          }
        }
      }
      if (xhr.readyState === XMLHttpRequest.DONE && !stopped) {
        scheduleReconnect();
      }
    };

    xhr.onerror = () => {
      if (!stopped) scheduleReconnect();
    };

    try {
      xhr.send();
    } catch {
      scheduleReconnect();
    }
  };

  connect();

  return () => {
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    try {
      activeXhr?.abort();
    } catch {
      // ignorar
    }
    handlers.onStatusChange?.(false);
  };
}

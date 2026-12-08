import { useEffect, useRef, useState } from 'react';
import { getAppConfig, getStoredToken } from '../api';

export function useRealtime(enabled: boolean, onMessage: (type: string) => void) {
  const [connected, setConnected] = useState(false);
  const [mode, setMode] = useState<'ws' | 'poll'>('ws');
  const cbRef = useRef(onMessage);
  cbRef.current = onMessage;

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let pollTimer: number | null = null;
    let stopped = false;

    const onVisibility = () => {
      if (!stopped && document.visibilityState === 'visible') {
        cbRef.current('refresh');
      }
    };

    getAppConfig().then((cfg) => {
      if (stopped) return;
      setMode(cfg.realtimeMode);

      if (cfg.realtimeMode === 'poll') {
        // Vercel Serverless mode: lightweight background refresh (12s) + instant Refresh button
        setConnected(true);
        document.addEventListener('visibilitychange', onVisibility);
        pollTimer = window.setInterval(() => {
          if (!stopped && document.visibilityState === 'visible') {
            cbRef.current('poll');
          }
        }, 12000);
        return;
      }

      function connect() {
        if (stopped) return;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const token = getStoredToken();
        const qs = token ? `?token=${encodeURIComponent(token)}` : '';
        ws = new WebSocket(`${proto}//${window.location.host}/ws${qs}`);

        ws.onopen = () => {
          setConnected(true);
          pingTimer = window.setInterval(() => {
            if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
          }, 25000);
        };

        ws.onmessage = (e) => {
          try {
            const data = JSON.parse(e.data);
            if (data.type && data.type !== 'connected' && data.type !== 'pong') {
              cbRef.current(data.type);
            }
          } catch {
            // ignore
          }
        };

        ws.onclose = () => {
          setConnected(false);
          if (pingTimer) clearInterval(pingTimer);
          if (!stopped) reconnectTimer = window.setTimeout(connect, 2500);
        };

        ws.onerror = () => ws?.close();
      }

      connect();
    });

    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (pollTimer) clearInterval(pollTimer);
      ws?.close();
    };
  }, [enabled]);

  return { connected, mode };
}

import { Router, Response } from 'express';
import {
  AuthenticatedRequest,
  verifyAuthToken,
} from '../middlewares/auth.middleware';
import {
  fetchRealtimeIceServers,
  InternalIceServerConfig,
} from '../services/realtime-notifier';

const router = Router();

const DEFAULT_PUBLIC_STUN_SERVERS: InternalIceServerConfig[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function parseUrlList(raw?: string): string[] {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function ensureIceScheme(url: string, defaultScheme: 'stun' | 'turn'): string {
  if (/^(stuns?|turns?):/i.test(url)) {
    return url;
  }
  return `${defaultScheme}:${url}`;
}

function getLocalIceServersFromEnv(): {
  iceServers: InternalIceServerConfig[];
  hasTurn: boolean;
  configuredLocally: boolean;
} {
  const rawJson = process.env.ICE_SERVERS_JSON?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const hasTurn = parsed.some((entry) => {
          const urls = (entry as { urls?: string | string[] })?.urls;
          const list = Array.isArray(urls) ? urls : urls ? [urls] : [];
          return list.some((u) => /^turns?:/i.test(u));
        });
        return {
          iceServers: parsed as InternalIceServerConfig[],
          hasTurn,
          configuredLocally: true,
        };
      }
    } catch {
      // Continúa con variables individuales
    }
  }

  const rawStun =
    process.env.STUN_URL?.trim() ||
    process.env.STUN_SERVER_URL?.trim() ||
    process.env.STUN_URLS?.trim() ||
    '';
  const rawTurn =
    process.env.TURN_URL?.trim() ||
    process.env.TURN_SERVER_URL?.trim() ||
    process.env.TURN_URLS?.trim() ||
    '';

  const stunUrls = Array.from(
    new Set(parseUrlList(rawStun).map((u) => ensureIceScheme(u, 'stun')))
  );
  const turnUrls = Array.from(
    new Set(parseUrlList(rawTurn).map((u) => ensureIceScheme(u, 'turn')))
  );

  const iceServers: InternalIceServerConfig[] = [];
  if (stunUrls.length > 0) {
    iceServers.push({
      urls: stunUrls.length === 1 ? stunUrls[0] : stunUrls,
    });
  }

  for (const fallback of DEFAULT_PUBLIC_STUN_SERVERS) {
    const fallbackUrl = Array.isArray(fallback.urls)
      ? fallback.urls[0]
      : fallback.urls;
    if (!stunUrls.includes(fallbackUrl)) {
      iceServers.push(fallback);
    }
  }

  const turnUsername = process.env.TURN_USERNAME?.trim() || '';
  const turnCredential = process.env.TURN_CREDENTIAL?.trim() || '';
  let hasTurn = false;

  if (turnUrls.length > 0 && turnUsername && turnCredential) {
    iceServers.push({
      urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls,
      username: turnUsername,
      credential: turnCredential,
    });
    hasTurn = true;
  }

  return {
    iceServers,
    hasTurn,
    configuredLocally: stunUrls.length > 0 || turnUrls.length > 0,
  };
}

/**
 * GET /api/ice-servers
 * Ruta privada (TS-03 / Sprint 4): Entrega la configuración STUN/TURN desde variables de entorno
 * (o desde backend-realtime vía canal interno seguro) sin exponer secretos en el repositorio.
 */
router.get(
  '/',
  verifyAuthToken,
  async (_req: AuthenticatedRequest, res: Response) => {
    const local = getLocalIceServersFromEnv();
    if (local.hasTurn) {
      return res.status(200).json({
        ok: true,
        iceServers: local.iceServers,
        hasTurn: true,
      });
    }

    const fromRealtime = await fetchRealtimeIceServers();
    if (fromRealtime && fromRealtime.iceServers.length > 0) {
      return res.status(200).json({
        ok: true,
        iceServers: fromRealtime.iceServers,
        hasTurn: fromRealtime.hasTurn,
      });
    }

    return res.status(200).json({
      ok: true,
      iceServers: local.iceServers,
      hasTurn: local.hasTurn,
    });
  }
);

export default router;

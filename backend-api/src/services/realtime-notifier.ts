const PRODUCTION_RENDER_REALTIME_URL =
  'https://studyroom-backend-realtime.onrender.com';
const DEFAULT_LOCAL_REALTIME_URL = 'http://localhost:4001';
const DEFAULT_INTERNAL_SECRET = 'studyroom-internal-realtime-secret';
const NOTIFY_TIMEOUT_MS = 8000;

function resolveRealtimeBaseUrl(): string {
  const raw =
    process.env.REALTIME_INTERNAL_URL ||
    process.env.BACKEND_REALTIME_URL ||
    process.env.REALTIME_URL;
  if (raw && raw.trim()) {
    return raw.trim().replace(/\/+$/, '');
  }
  if (process.env.RENDER === 'true' || process.env.NODE_ENV === 'production') {
    return PRODUCTION_RENDER_REALTIME_URL;
  }
  return DEFAULT_LOCAL_REALTIME_URL;
}

function resolveInternalSecret(): string {
  return (
    process.env.INTERNAL_API_SECRET ||
    process.env.REALTIME_INTERNAL_SECRET ||
    process.env.SESSION_SECRET ||
    DEFAULT_INTERNAL_SECRET
  );
}

async function postInternalEvent(
  path: string,
  payload: Record<string, unknown>
): Promise<boolean> {
  const baseUrl = resolveRealtimeBaseUrl();
  const url = `${baseUrl}${path}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), NOTIFY_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': resolveInternalSecret(),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      console.warn(
        `[backend-api] Aviso al notificar backend-realtime (${path}): HTTP ${response.status} ${bodyText}`
      );
      return false;
    }

    return true;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(
      `[backend-api] No se pudo notificar a backend-realtime (${url}): ${reason}`
    );
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

export async function notifyRealtimeRoomUpdated(params: {
  roomId: string;
  name: string;
  updatedAt: string;
}): Promise<boolean> {
  const encodedId = encodeURIComponent(params.roomId);
  return postInternalEvent(`/internal/rooms/${encodedId}/updated`, {
    roomId: params.roomId,
    name: params.name,
    updatedAt: params.updatedAt,
  });
}

export async function notifyRealtimeRoomDeleted(params: {
  roomId: string;
  roomName: string;
  message?: string;
}): Promise<boolean> {
  const encodedId = encodeURIComponent(params.roomId);
  return postInternalEvent(`/internal/rooms/${encodedId}/deleted`, {
    roomId: params.roomId,
    roomName: params.roomName,
    message: params.message || 'El anfitrión eliminó la sala.',
  });
}

export interface InternalIceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export async function fetchRealtimeIceServers(): Promise<{
  iceServers: InternalIceServerConfig[];
  hasTurn: boolean;
} | null> {
  const baseUrl = resolveRealtimeBaseUrl();
  const url = `${baseUrl}/internal/ice-servers`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-internal-secret': resolveInternalSecret(),
      },
      signal: controller.signal,
    });

    if (!response.ok) return null;

    const payload = (await response.json()) as {
      ok?: boolean;
      iceServers?: InternalIceServerConfig[];
      hasTurn?: boolean;
    };

    if (!payload?.ok || !Array.isArray(payload.iceServers)) {
      return null;
    }

    return {
      iceServers: payload.iceServers,
      hasTurn: Boolean(payload.hasTurn),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

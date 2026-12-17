export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceServersResponsePayload {
  iceServers: IceServerConfig[];
  hasTurn: boolean;
}

const DEFAULT_PUBLIC_STUN_SERVERS: IceServerConfig[] = [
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

function parseIceServersJson(raw?: string): IceServerConfig[] | null {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw.trim());
    if (!Array.isArray(parsed)) return null;
    const valid: IceServerConfig[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const urls = (item as { urls?: unknown }).urls;
      const isValidUrls =
        (typeof urls === 'string' && urls.trim().length > 0) ||
        (Array.isArray(urls) &&
          urls.length > 0 &&
          urls.every((u) => typeof u === 'string' && u.trim().length > 0));
      if (!isValidUrls) continue;

      const entry: IceServerConfig = {
        urls: typeof urls === 'string' ? urls.trim() : urls.map((u) => u.trim()),
      };
      const username = (item as { username?: unknown }).username;
      const credential = (item as { credential?: unknown }).credential;
      if (typeof username === 'string' && username.trim()) {
        entry.username = username.trim();
      }
      if (typeof credential === 'string' && credential.trim()) {
        entry.credential = credential.trim();
      }
      valid.push(entry);
    }
    return valid.length > 0 ? valid : null;
  } catch {
    return null;
  }
}

/**
 * Construye la configuración ICE (STUN / TURN) exclusivamente desde variables de entorno.
 * Nunca hardcodea credenciales privadas en el código fuente (TS-03 / S4-C06 / S4-C07).
 *
 * Variables soportadas:
 * - ICE_SERVERS_JSON (opcional, arreglo JSON de RTCIceServer)
 * - STUN_URL / STUN_SERVER_URL / STUN_URLS (lista separada por comas)
 * - TURN_URL / TURN_SERVER_URL / TURN_URLS (lista separada por comas)
 * - TURN_USERNAME
 * - TURN_CREDENTIAL
 */
export function getIceServersFromEnv(): IceServersResponsePayload {
  const fromJson = parseIceServersJson(process.env.ICE_SERVERS_JSON);
  if (fromJson) {
    const hasTurn = fromJson.some((entry) => {
      const list = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
      return list.some((u) => /^turns?:/i.test(u));
    });
    return { iceServers: fromJson, hasTurn };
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

  const uniqueStunUrls = Array.from(
    new Set(parseUrlList(rawStun).map((u) => ensureIceScheme(u, 'stun')))
  );
  const uniqueTurnUrls = Array.from(
    new Set(parseUrlList(rawTurn).map((u) => ensureIceScheme(u, 'turn')))
  );

  const iceServers: IceServerConfig[] = [];

  if (uniqueStunUrls.length > 0) {
    iceServers.push({
      urls: uniqueStunUrls.length === 1 ? uniqueStunUrls[0] : uniqueStunUrls,
    });
  }

  // Respaldo STUN público sin credenciales para mejorar la resiliencia P2P
  for (const fallback of DEFAULT_PUBLIC_STUN_SERVERS) {
    const fallbackUrl = Array.isArray(fallback.urls)
      ? fallback.urls[0]
      : fallback.urls;
    if (!uniqueStunUrls.includes(fallbackUrl)) {
      iceServers.push(fallback);
    }
  }

  const turnUsername = process.env.TURN_USERNAME?.trim() || '';
  const turnCredential = process.env.TURN_CREDENTIAL?.trim() || '';
  let hasTurn = false;

  if (uniqueTurnUrls.length > 0 && turnUsername && turnCredential) {
    iceServers.push({
      urls: uniqueTurnUrls.length === 1 ? uniqueTurnUrls[0] : uniqueTurnUrls,
      username: turnUsername,
      credential: turnCredential,
    });
    hasTurn = true;
  } else if (uniqueTurnUrls.length > 0) {
    console.warn(
      '[backend-realtime] TURN_URL/TURN_SERVER_URL está definido pero faltan TURN_USERNAME o TURN_CREDENTIAL; se omitirá TURN hasta configurarlos.'
    );
  }

  return { iceServers, hasTurn };
}

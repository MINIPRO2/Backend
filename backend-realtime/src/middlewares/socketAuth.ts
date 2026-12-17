import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { Socket } from 'socket.io';
import { initFirebase } from '../config/firebase';
import { AuthenticatedSocketUser } from '../types/firestore.types';

export interface SocketSessionData {
  user: AuthenticatedSocketUser;
  joinedRooms: Set<string>;
}

export interface AuthenticatedHttpRequest extends Request {
  user?: AuthenticatedSocketUser;
}

const SESSION_SECRET =
  process.env.SESSION_SECRET || 'studyroom-sprint1-firebase-session-secret';

function verifyBackendSessionToken(
  token: string
): AuthenticatedSocketUser | null {
  if (!token.startsWith('sr1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [, data, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(data)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(data, 'base64url').toString('utf8')
    ) as {
      uid?: string;
      email?: string;
      name?: string;
      picture?: string;
      provider?: string;
      exp?: number;
    };

    if (!parsed.uid || (parsed.exp && Date.now() > parsed.exp)) {
      return null;
    }

    return {
      uid: parsed.uid,
      email: parsed.email || '',
      name: parsed.name,
      picture: parsed.picture,
      provider: parsed.provider || 'password',
    };
  } catch {
    return null;
  }
}

function extractHandshakeToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim().length > 0) {
    const trimmed = authToken.trim();
    return trimmed.startsWith('Bearer ')
      ? trimmed.slice('Bearer '.length).trim()
      : trimmed;
  }

  const rawHeader = socket.handshake.headers?.authorization;
  if (typeof rawHeader === 'string' && rawHeader.trim().length > 0) {
    const trimmed = rawHeader.trim();
    if (trimmed.startsWith('Bearer ')) {
      const token = trimmed.slice('Bearer '.length).trim();
      return token || null;
    }
  }

  return null;
}

function extractHttpBearerToken(req: Request): string | null {
  const rawHeader = req.headers.authorization;
  if (typeof rawHeader !== 'string' || !rawHeader.trim()) return null;
  const trimmed = rawHeader.trim();
  if (!trimmed.startsWith('Bearer ')) return null;
  const token = trimmed.slice('Bearer '.length).trim();
  return token || null;
}

async function hydrateUserProfile(
  baseUser: AuthenticatedSocketUser
): Promise<AuthenticatedSocketUser> {
  const { db } = initFirebase();
  if (!db) return baseUser;

  try {
    const userDoc = await db.collection('users').doc(baseUser.uid).get();
    if (!userDoc.exists) return baseUser;

    const data = userDoc.data() || {};
    const fullName = `${data.firstName || ''} ${data.lastName || ''}`.trim();

    return {
      ...baseUser,
      name: fullName || baseUser.name,
      username:
        typeof data.username === 'string' && data.username.trim()
          ? data.username.trim()
          : baseUser.username,
      avatar:
        typeof data.avatar === 'string' && data.avatar.trim()
          ? data.avatar.trim()
          : baseUser.picture,
    };
  } catch {
    return baseUser;
  }
}

export type TokenVerificationResult =
  | { ok: true; user: AuthenticatedSocketUser }
  | { ok: false; status: 401 | 503; code: 'UNAUTHORIZED' | 'SERVICE_UNAVAILABLE'; message: string };

export async function verifyRealtimeAuthToken(
  token: string,
  hydrate = true
): Promise<TokenVerificationResult> {
  // 1. Respaldo para sesiones firmadas por backend-api (sr1.)
  const backendSession = verifyBackendSessionToken(token);
  if (backendSession) {
    return {
      ok: true,
      user: hydrate ? await hydrateUserProfile(backendSession) : backendSession,
    };
  }

  // 2. Verificación estricta del ID Token con Firebase Admin SDK
  const { auth, error } = initFirebase();

  if (!auth || error) {
    console.error('[backend-realtime] Error de Firebase Admin SDK:', error);
    return {
      ok: false,
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message:
        'SERVICE_UNAVAILABLE: No fue posible verificar la sesión en este momento.',
    };
  }

  try {
    const decoded = await auth.verifyIdToken(token);
    const verifiedUser: AuthenticatedSocketUser = {
      uid: decoded.uid,
      email: decoded.email || '',
      name: decoded.name,
      picture: decoded.picture,
      provider: decoded.firebase?.sign_in_provider || 'password',
    };

    return {
      ok: true,
      user: hydrate ? await hydrateUserProfile(verifiedUser) : verifiedUser,
    };
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      message:
        'UNAUTHORIZED: Token de autenticación inválido o expirado. Inicia sesión nuevamente.',
    };
  }
}

/**
 * Middleware REST autenticado para endpoints protegidos en backend-realtime (ej. GET /api/ice-servers).
 */
export async function httpAuthMiddleware(
  req: AuthenticatedHttpRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractHttpBearerToken(req);

  if (!token) {
    res.status(401).json({
      ok: false,
      error: 'No autorizado. Debes iniciar sesión para obtener la configuración ICE.',
    });
    return;
  }

  const verified = await verifyRealtimeAuthToken(token, false);
  if (!verified.ok) {
    res.status(verified.status).json({
      ok: false,
      error: verified.message,
    });
    return;
  }

  req.user = verified.user;
  next();
}

/**
 * Middleware de autenticación en el Handshake de Socket.IO (TS-02).
 * Exige un Firebase ID Token válido en `socket.handshake.auth.token`
 * o en el header `Authorization: Bearer <token>`.
 */
export async function socketAuthMiddleware(
  socket: Socket,
  next: (err?: Error) => void
): Promise<void> {
  const token = extractHandshakeToken(socket);

  if (!token) {
    next(
      new Error(
        'UNAUTHORIZED: Se requiere un token de autenticación válido para conectar.'
      )
    );
    return;
  }

  const verified = await verifyRealtimeAuthToken(token, true);
  if (!verified.ok) {
    next(new Error(verified.message));
    return;
  }

  socket.data.user = verified.user;
  socket.data.joinedRooms = new Set<string>();
  next();
}

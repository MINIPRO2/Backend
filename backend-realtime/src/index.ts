import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import http from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import { Server, Socket } from 'socket.io';
import { initFirebase } from './config/firebase';
import { getIceServersFromEnv } from './config/iceServers';
import {
  httpAuthMiddleware,
  socketAuthMiddleware,
} from './middlewares/socketAuth';
import {
  clearRoomAvState,
  registerRoomHandlers,
} from './sockets/roomHandlers';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 4001;
const INTERNAL_API_SECRET =
  process.env.INTERNAL_API_SECRET ||
  process.env.REALTIME_INTERNAL_SECRET ||
  process.env.SESSION_SECRET ||
  'studyroom-internal-realtime-secret';

function verifyInternalSecret(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const provided = req.header('x-internal-secret');
  if (!provided) {
    res.status(401).json({
      ok: false,
      error: 'No autorizado. Falta credencial interna.',
    });
    return;
  }

  const providedBuf = Buffer.from(provided);
  const expectedBuf = Buffer.from(INTERNAL_API_SECRET);
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    res.status(403).json({
      ok: false,
      error: 'Permiso denegado para el endpoint interno.',
    });
    return;
  }

  next();
}

const rawAllowedOrigins = process.env.CORS_ORIGIN || process.env.ALLOWED_ORIGIN;
const allowedOrigins = rawAllowedOrigins
  ? rawAllowedOrigins.split(',').map((origin) => origin.trim())
  : ['*'];

const corsOriginHandler = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => {
  if (
    !origin ||
    allowedOrigins.includes('*') ||
    allowedOrigins.includes(origin) ||
    origin.endsWith('.vercel.app')
  ) {
    callback(null, true);
  } else {
    callback(null, false);
  }
};

app.use(cors({ origin: corsOriginHandler, credentials: true }));
app.use(express.json());

const httpServer = http.createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: corsOriginHandler,
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

// Middleware obligatorio de autenticación en el handshake (TS-02)
io.use(socketAuthMiddleware);

// Health Check para Docker y Render
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    ok: true,
    status: 'ok',
    service: 'studyroom-realtime',
    connectedClients: io.engine.clientsCount,
    timestamp: new Date().toISOString(),
  });
});

// Configuración ICE (STUN/TURN) autenticada desde variables de entorno (TS-03 / Sprint 4)
app.get('/api/ice-servers', httpAuthMiddleware, (_req: Request, res: Response) => {
  const { iceServers, hasTurn } = getIceServersFromEnv();
  res.status(200).json({
    ok: true,
    iceServers,
    hasTurn,
  });
});

// Endpoint interno para compartir la configuración ICE hacia backend-api (Swagger / API unificada)
app.get('/internal/ice-servers', verifyInternalSecret, (_req: Request, res: Response) => {
  const { iceServers, hasTurn } = getIceServersFromEnv();
  res.status(200).json({
    ok: true,
    iceServers,
    hasTurn,
  });
});

// Endpoints internos protegidos para notificaciones desde backend-api (US-07)
app.post(
  '/internal/rooms/:id/updated',
  verifyInternalSecret,
  (req: Request, res: Response) => {
    const roomId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const updatedAt =
      typeof req.body?.updatedAt === 'string' && req.body.updatedAt.trim()
        ? req.body.updatedAt.trim()
        : new Date().toISOString();

    if (!roomId || !name) {
      return res.status(400).json({
        ok: false,
        error: 'Se requieren roomId y name válidos para emitir room:updated.',
      });
    }

    io.to(roomId).emit('room:updated', {
      roomId,
      name,
      updatedAt,
    });

    return res.status(200).json({
      ok: true,
      roomId,
      event: 'room:updated',
    });
  }
);

app.post(
  '/internal/rooms/:id/deleted',
  verifyInternalSecret,
  async (req: Request, res: Response) => {
    const roomId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const roomName =
      typeof req.body?.roomName === 'string' ? req.body.roomName.trim() : '';
    const message =
      typeof req.body?.message === 'string' && req.body.message.trim()
        ? req.body.message.trim()
        : 'El anfitrión eliminó la sala.';

    if (!roomId) {
      return res.status(400).json({
        ok: false,
        error: 'Se requiere roomId válido para emitir room:deleted.',
      });
    }

    io.to(roomId).emit('room:deleted', {
      roomId,
      roomName,
      message,
    });

    const roomSockets = await io.in(roomId).fetchSockets();
    for (const roomSocket of roomSockets) {
      if (roomSocket.data?.joinedRooms instanceof Set) {
        (roomSocket.data.joinedRooms as Set<string>).delete(roomId);
      }
    }
    clearRoomAvState(roomId);
    io.in(roomId).socketsLeave(roomId);

    return res.status(200).json({
      ok: true,
      roomId,
      event: 'room:deleted',
      evictedSockets: roomSockets.length,
    });
  }
);

io.on('connection', (socket: Socket) => {
  registerRoomHandlers(io, socket);
});

const firebaseInit = initFirebase();
if (firebaseInit.error) {
  console.warn(`[backend-realtime] Aviso Firebase Admin: ${firebaseInit.error}`);
}

httpServer.listen(PORT, () => {
  console.log(
    `[backend-realtime] Servidor Socket.IO escuchando en el puerto ${PORT}`
  );
});

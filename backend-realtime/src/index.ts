import express, { Request, Response } from 'express';
import http from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import { Server, Socket } from 'socket.io';
import { initFirebase } from './config/firebase';
import { socketAuthMiddleware } from './middlewares/socketAuth';
import { registerRoomHandlers } from './sockets/roomHandlers';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 4001;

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
    allowedOrigins.includes(origin)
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

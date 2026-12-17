import express, { Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './config/swagger';
import sprint0Router from './routes/sprint0.routes';
import userRouter from './routes/user.routes';
import roomRouter from './routes/room.routes';
import iceRouter from './routes/ice.routes';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 4000;

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim())
  : ['*'];

app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        allowedOrigins.includes('*') ||
        allowedOrigins.includes(origin)
      ) {
        callback(null, true);
      } else {
        callback(null, true); // Permite pruebas desde despliegues preview de Vercel
      }
    },
    credentials: true,
  })
);

app.use(express.json());

// Documentación Swagger
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// Endpoint de salud general
app.get('/api/health', (_req: Request, res: Response) => {
  res.status(200).json({
    ok: true,
    service: 'studyroom-backend-api',
    timestamp: new Date().toISOString(),
  });
});

// Rutas de estado del sistema y Firestore
app.use('/api/system', sprint0Router);
app.use('/api/sprint0', sprint0Router);

// Rutas de identidad y usuarios
app.use('/api/users', userRouter);

// Rutas de salas de estudio (US-06, US-07, US-08, US-11)
app.use('/api/rooms', roomRouter);

// Configuración ICE (STUN/TURN) autenticada para WebRTC (TS-03 / Sprint 4)
app.use('/api/ice-servers', iceRouter);

// Ruta raíz informativa
app.get('/', (_req: Request, res: Response) => {
  res.status(200).json({
    service: 'Salón de Estudio Colaborativo - Backend API',
    status: 'online',
    docs: '/api-docs',
    statusEndpoint: '/api/system/status',
    userEndpoints: [
      'GET /api/users/check-username?username=...',
      'GET /api/users/me',
      'PUT /api/users/me',
      'PATCH /api/users/me',
      'DELETE /api/users/me',
      'POST /api/users/register',
      'POST /api/users/google-sync',
      'PUT /api/users/username',
      'PUT /api/users/profile',
    ],
    roomEndpoints: [
      'POST /api/rooms',
      'GET /api/rooms',
      'GET /api/rooms/joined',
      'GET /api/rooms/:id',
      'POST /api/rooms/:id/join',
      'PATCH /api/rooms/:id',
      'DELETE /api/rooms/:id',
      'GET /api/rooms/:id/messages?limit=50&before=<createdAt>',
    ],
    webrtcEndpoints: ['GET /api/ice-servers'],
  });
});

app.listen(PORT, () => {
  console.log(`[backend-api] Servidor escuchando en el puerto ${PORT}`);
  console.log(`[backend-api] Swagger UI disponible en http://localhost:${PORT}/api-docs`);
});

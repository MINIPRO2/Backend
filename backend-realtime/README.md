# Backend Tiempo Real (`backend-realtime`)

Servidor independiente en **Node.js + TypeScript + Express + Socket.IO + Firebase Admin SDK** encargado de:
- Autenticación obligatoria en el handshake WebSocket validando el **Firebase ID Token** (`io.use`).
- Gestión de presencia en salas de estudio (`join-room` / `room:join`, `leave-room` / `room:leave`, `disconnect`).
- Enrutamiento en tiempo real de mensajes de chat (`chat:message`) con identidad verificada.
- Señalización WebRTC (`webrtc:signal`, `media:state-change`) para audio, video y compartición de pantalla.

Consulta el contrato completo de eventos, payloads y modelos de Firestore en [`REALTIME_EVENTS.md`](./REALTIME_EVENTS.md).

---

## Estructura del Proyecto

```text
src/
├── config/
│   └── firebase.ts          # Inicialización Firebase Admin SDK (soporta \n en PRIVATE_KEY y JSON/Base64)
├── middlewares/
│   └── socketAuth.ts        # Verificación de Firebase ID Token en el handshake de Socket.IO
├── sockets/
│   └── roomHandlers.ts      # Handlers modulares (join-room, leave-room, chat:message, webrtc:signal, disconnect)
├── types/
│   └── firestore.types.ts   # Interfaces TypeScript para colecciones rooms y messages
└── index.ts                 # Servidor HTTP + Express (/health) + Socket.IO + CORS
```

---

## Configuración y Ejecución Local

1. Copiar variables de entorno (sin subir credenciales reales al repositorio):
   ```bash
   cp .env.example .env
   ```
2. Completar las variables de **Firebase Admin SDK** (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` o `FIREBASE_SERVICE_ACCOUNT_JSON`) y `CORS_ORIGIN`.
3. Instalar dependencias y levantar en modo desarrollo:
   ```bash
   npm install
   npm run dev
   ```
4. Verificar salud del servicio:
   - `GET http://localhost:4001/health` → `200 OK` (`{ ok: true, status: "ok", service: "studyroom-realtime", ... }`).

---

## Ejecución con Docker

Desde este directorio:
```bash
docker build -t studyroom-backend-realtime .
docker run -p 4001:4001 --env-file .env studyroom-backend-realtime
```

O levantando los 3 servicios (`frontend`, `backend-api` y `backend-realtime`) desde la raíz del repositorio:
```bash
docker compose up -d --build
```

---

## Despliegue en Render

1. Crear un **Web Service** en Render.
2. Configurar **Root Directory**: `backend-realtime` y **Environment**: `Docker`.
3. Configurar **Health Check Path**: `/health`.
4. Definir las variables de entorno:
   - `PORT=4001`
   - `CORS_ORIGIN=https://tu-app.vercel.app`
   - `FIREBASE_SERVICE_ACCOUNT_JSON` (o `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`)

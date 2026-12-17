# Backend Tiempo Real (`backend-realtime`)

Servidor independiente en **Node.js + TypeScript + Express + Socket.IO + Firebase Admin SDK** encargado de:
- Autenticación obligatoria en el handshake WebSocket (`io.use`) y en `GET /api/ice-servers` validando el **Firebase ID Token**.
- Entrega segura de configuración **STUN / TURN** desde variables de entorno (`STUN_URL`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`) sin credenciales hardcodeadas (`TS-03`).
- Gestión en memoria del estado AV de cada participante por sala (`join-room`, `leave-room`, `disconnect`, llegada tardía `US-13`).
- Señalización **WebRTC P2P** aislada por sala y sin almacenar medios (`webrtc:offer`, `webrtc:answer`, `webrtc:ice-candidate`) y sincronización de micrófono/cámara (`room:av-state-change`).
- Enrutamiento y persistencia en Cloud Firestore de mensajes de chat (`chat:message`, `chat:typing`, `room:pin-message`).

Consulta el contrato completo de eventos, payloads y diagrama de conexión en [`REALTIME_EVENTS.md`](./REALTIME_EVENTS.md).

---

## Estructura del Proyecto

```text
src/
├── config/
│   ├── firebase.ts          # Inicialización Firebase Admin SDK (soporta \n en PRIVATE_KEY y JSON/Base64)
│   └── iceServers.ts        # Lectura de servidores ICE (STUN/TURN) exclusivamente desde variables de entorno
├── middlewares/
│   └── socketAuth.ts        # Verificación de Firebase ID Token para Socket.IO y endpoints REST protegidos
├── sockets/
│   └── roomHandlers.ts      # Estado AV en memoria, señalización WebRTC (TS-03), presencia y chat persistente
├── types/
│   └── firestore.types.ts   # Interfaces TypeScript para salas, mensajes, presencia AV y señalización WebRTC
└── index.ts                 # Servidor HTTP + Express (/health, /api/ice-servers, /internal/*) + Socket.IO + CORS
```

---

## Configuración y Ejecución Local

1. Copiar variables de entorno (sin subir credenciales reales al repositorio):
   ```bash
   cp .env.example .env
   ```
2. Completar las variables de **Firebase Admin SDK** (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` o `FIREBASE_SERVICE_ACCOUNT_JSON`), `CORS_ORIGIN` y servidores ICE (`STUN_URL`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`).
3. Instalar dependencias y levantar en modo desarrollo:
   ```bash
   npm install
   npm run dev
   ```
4. Verificar salud y configuración ICE:
   - `GET http://localhost:4001/health` → `200 OK`
   - `GET http://localhost:4001/api/ice-servers` (con `Authorization: Bearer <token>`) → `200 OK` (`401` sin token)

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
4. Definir las variables de entorno en Render:
   - `PORT=4001`
   - `CORS_ORIGIN=https://tu-app.vercel.app`
   - `FIREBASE_SERVICE_ACCOUNT_JSON` (o `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`)
   - `STUN_URL`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`
   - `INTERNAL_API_SECRET`

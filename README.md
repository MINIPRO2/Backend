# StudyRoom — Backend (`MINIPRO2/Backend`)

Repositorio de servicios de servidor para **StudyRoom (Salón de Estudio Colaborativo en Tiempo Real)**, organizado con arquitectura separada y contenerizada con Docker (Sprints 0 a 4).

---

## Estructura del Repositorio

```text
backend/
├── backend-api/          # API REST principal (Node.js + TypeScript + Express + Cloud Firestore + Swagger v1.6)
│   ├── src/
│   │   ├── config/       # Inicialización de Firebase Admin SDK y especificación OpenAPI/Swagger
│   │   ├── middlewares/  # Verificación de Firebase ID Token (verifyAuthToken)
│   │   ├── routes/       # Rutas HTTP (/api/system, /api/users, /api/rooms, /api/ice-servers)
│   │   ├── services/     # Lógica de negocio y notificación interna a backend-realtime
│   │   ├── repositories/ # Acceso a datos en Cloud Firestore
│   │   └── index.ts      # Punto de entrada del servidor Express
│   ├── .env.example      # Ejemplo de variables de entorno sin credenciales reales
│   └── Dockerfile        # Contenedor multi-etapa para despliegue en Render
├── backend-realtime/     # Servidor de Tiempo Real (Node.js + TypeScript + Socket.IO + Señalización WebRTC)
│   ├── src/
│   │   ├── config/       # Firebase Admin SDK y lectura de servidores ICE (STUN/TURN) desde env
│   │   ├── middlewares/  # Autenticación obligatoria en handshake Socket.IO y REST (/api/ice-servers)
│   │   ├── sockets/      # Presencia AV en memoria, señalización WebRTC (TS-03) y chat persistente
│   │   └── index.ts      # Servidor HTTP + Express + Socket.IO + CORS
│   ├── REALTIME_EVENTS.md # Contrato completo de eventos Socket.IO/WebRTC y diagrama de conexión
│   ├── .env.example      # Variables de entorno de ejemplo (STUN/TURN, Firebase y orígenes permitidos)
│   └── Dockerfile        # Contenedor multi-etapa para despliegue en Render
└── docker-compose.yml    # Levanta ambos servicios de backend con Docker Compose
```

---

## Ejecución en Local

### 1. Con Node.js / npm
```bash
# 1. Iniciar Backend API (Puerto 4000)
cd backend-api
cp .env.example .env
# Configurar credenciales de Firebase Admin SDK en .env
npm install
npm run dev

# 2. Iniciar Backend Realtime (Puerto 4001)
cd ../backend-realtime
cp .env.example .env
# Configurar Firebase Admin SDK y servidores ICE (STUN_URL, TURN_URL, TURN_USERNAME, TURN_CREDENTIAL)
npm install
npm run dev
```

### 2. Con Docker Compose
```bash
docker compose up --build
```

---

## Endpoints Principales

### `backend-api` (Puerto `4000`)
- **`GET /api/health`**: Verificación de salud del contenedor.
- **`GET /api/system/status`**: Consulta en tiempo real a Cloud Firestore (TS-00).
- **`/api/users/*`**: Identidad, registro manual/Google, perfil y eliminación de cuenta (TS-01, US-01 a US-05).
- **`/api/rooms/*`**: Creación, unión, edición/eliminación por anfitrión e historial paginado de chat (US-06, US-07, US-08, US-11).
- **`GET /api/ice-servers`**: Configuración STUN/TURN autenticada desde variables de entorno para WebRTC (TS-03 / Sprint 4).
- **`GET /api-docs`**: Documentación interactiva publicada con **Swagger UI** (`v1.6.0`).

### `backend-realtime` (Puerto `4001`)
- **`GET /health`**: Estado del servidor Socket.IO y clientes conectados.
- **`GET /api/ice-servers`**: Endpoint REST autenticado que entrega la configuración STUN/TURN leída desde variables de entorno.
- **Socket.IO (autenticado en handshake)**: Presencia y estado AV en memoria (`join-room`, `leave-room`, `room:participants`, `room:av-state-change`), señalización WebRTC sin almacenar medios (`webrtc:offer`, `webrtc:answer`, `webrtc:ice-candidate`) y chat persistente (`chat:message`, `chat:typing`, `room:pin-message`).

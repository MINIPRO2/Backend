# Eventos en Tiempo Real (`backend-realtime` — TS-02, US-07, US-10 y US-11)

Contrato técnico de **Socket.IO**, autenticación de handshake, persistencia en **Cloud Firestore**, presencia por sala y endpoints internos de notificación para el servidor `studyroom-realtime`.

---

## 1. Autenticación Obligatoria en el Handshake (`io.use`)

Toda conexión WebSocket requiere un **Firebase ID Token** válido antes de completar la conexión. El servidor valida el token usando **Firebase Admin SDK** (`verifyIdToken`) mediante `src/middlewares/socketAuth.ts`.

### Opciones soportadas por el cliente

1. **Recomendada (`socket.handshake.auth.token`):**
   ```ts
   import { io } from 'socket.io-client';

   const socket = io(import.meta.env.VITE_REALTIME_URL, {
     auth: {
       token: firebaseIdToken,
     },
     reconnection: true,
   });
   ```
2. **Alternativa por cabecera HTTP (`Authorization`):**
   ```ts
   const socket = io(import.meta.env.VITE_REALTIME_URL, {
     extraHeaders: {
       Authorization: `Bearer ${firebaseIdToken}`,
     },
   });
   ```

### Errores de rechazo en el handshake (`connect_error`)
- `UNAUTHORIZED: Se requiere un token de autenticación válido para conectar.`
- `UNAUTHORIZED: Token de autenticación inválido o expirado. Inicia sesión nuevamente.`
- `SERVICE_UNAVAILABLE: No fue posible verificar la sesión en este momento.`

Cuando el token es válido, el servidor hidrata el perfil desde `users/{uid}` en Firestore y adjunta la identidad verificada en `socket.data.user` (`uid`, `email`, `name`, `username`, `avatar`, `picture`, `provider`), además de inicializar `socket.data.joinedRooms`.

---

## 2. Catálogo de Eventos de Sala, Presencia y Ciclo de Vida (US-07 y US-10)

| Evento | Dirección | Payload | Quién lo recibe / Descripción |
| :--- | :---: | :--- | :--- |
| `join-room` *(alias `room:join`)* | Cliente → Servidor | `{ roomId: string, displayName?: string }` o `string` | Valida `roomId`, suscribe el socket a `socket.join(roomId)`, registra la sala en `socket.data.joinedRooms`, emite `room:user-joined` a los demás miembros y emite `room:participants` a toda la sala. Acepta `ack: (res: RoomActionAck) => void`. |
| `leave-room` *(alias `room:leave`)* | Cliente → Servidor | `{ roomId: string }` o `string` | Retira el socket de `socket.leave(roomId)`, actualiza `socket.data.joinedRooms`, emite `room:user-left` y actualiza `room:participants` para los miembros restantes. Acepta `ack` opcional. |
| `room:participants` | Servidor → Sala (`io.to(roomId)`) | `{ roomId: string, participants: RoomParticipant[] }` | **Todos los sockets conectados en `roomId`.** Lista en tiempo real de participantes conectados obtenida desde `io.in(roomId).fetchSockets()` (con `socketId`, `uid`, `username`, `name`, `displayName`, `avatar` y `picture`). Se emite en `join-room` / `room:join`, `leave-room` / `room:leave` y `disconnect`. |
| `room:user-joined` *(alias `user-joined`)* | Servidor → Sala (`socket.to(roomId)`) | `{ roomId, socketId, uid, username, name, avatar, picture, displayName, joinedAt }` | **Demás participantes de `roomId`.** Notifica que un estudiante autenticado ingresó a la sala (útil para anuncios `aria-live="polite"`). |
| `room:user-left` *(alias `user-left`)* | Servidor → Sala (`socket.to(roomId)`) | `{ roomId, socketId, uid, username, name, displayName, leftAt }` | **Participantes restantes de `roomId`.** Notifica que un estudiante salió voluntariamente o se desconectó. |
| `room:updated` | Servidor → Sala (`io.to(roomId)`) | `{ roomId: string, name: string, updatedAt: string }` | **Todos los sockets en `roomId`.** Disparado cuando el anfitrión edita el nombre de la sala mediante `PATCH /api/rooms/:id` (notificado vía endpoint interno seguro). |
| `room:deleted` | Servidor → Sala (`io.to(roomId)`) | `{ roomId: string, roomName: string, message: string }` | **Todos los sockets en `roomId`.** Disparado cuando el anfitrión elimina la sala mediante `DELETE /api/rooms/:id` (por defecto `message: "El anfitrión eliminó la sala."`). Tras emitir el evento, el servidor expulsa a todos los sockets de la sala (`socketsLeave(roomId)`). |
| `disconnect` | Automático | — | Recorre `socket.data.joinedRooms`, emite `room:user-left` / `user-left` y vuelve a emitir `room:participants` actualizado en cada sala. |
| `room:error` | Servidor → Cliente | `{ ok: false, error: string }` | Informa errores de validación, aislamiento o persistencia únicamente al socket emisor. |

### Tipos de presencia y acknowledgement (`src/types/firestore.types.ts`)
```ts
export interface RoomParticipant {
  socketId: string;
  uid: string;
  username: string | null;
  name: string | null;
  displayName: string;
  avatar: string | null;
  picture: string | null;
}

export interface RoomActionAck {
  ok: boolean;
  roomId?: string;
  error?: string;
  participants?: RoomParticipant[];
  message?: MessageDocument & { senderName: string };
}
```

---

## 3. Eventos de Chat Persistente y Señalización WebRTC (US-10 y US-11)

| Evento | Dirección | Payload | Quién lo recibe / Descripción |
| :--- | :---: | :--- | :--- |
| `chat:message` | Cliente → Servidor | `{ roomId: string, content: string, senderName?: string }` | Verifica que el socket esté suscrito a `roomId` (aislamiento estricto), valida `content` (`1–2000` caracteres tras `trim()`), **persiste el documento `MessageDocument` en la colección `messages` de Cloud Firestore** con ID generado por Firestore y timestamp ISO del servidor, y solo después lo retransmite. |
| `chat:message` | Servidor → Sala (`io.to(roomId)`) | `MessageDocument & { senderName: string }` | **Todos los sockets suscritos a `roomId` (y ninguna otra sala).** Incluye `id` (Firestore), `roomId`, `senderId`, `senderUsername`, `senderAvatar`, `senderName`, `content` y `createdAt` (ISO del servidor). |
| `chat:typing` | Cliente → Servidor → Sala | `{ roomId: string, isTyping: boolean }` → `{ roomId, uid, displayName, isTyping }` | Difunde a los demás participantes de `roomId` el estado «Escribiendo...» del estudiante sin afectar otras salas. |
| `room:pin-message` | Cliente → Servidor | `{ roomId: string, message: { id, content, senderUsername? } \| null }` | Guarda o limpia `pinnedMessage` en `rooms/{roomId}` en Firestore y emite `room:pinned-updated` a la sala. |
| `room:pinned-updated` | Servidor → Sala (`io.to(roomId)`) | `{ roomId: string, pinnedMessage: PinnedMessage \| null }` | Sincroniza en tiempo real el banner de mensajes fijados para todos los participantes de la sala. |
| `webrtc:signal` | Cliente A → Servidor → Cliente B | `{ targetSocketId: string, signal: unknown }` | Retransmite ofertas/respuestas SDP y candidatos ICE únicamente a `targetSocketId`, adjuntando `senderSocketId` y `senderUid` verificados. |
| `media:state-change` | Cliente → Servidor → Sala | `{ roomId, audioEnabled, videoEnabled, screenSharing }` | Sincroniza estado de micrófono, cámara y pantalla compartida dentro de `roomId`. |

---

## 4. Endpoints Internos Protegidos (`backend-api` → `backend-realtime`, US-07)

Requieren la cabecera `x-internal-secret` coincidente con `INTERNAL_API_SECRET` (o `REALTIME_INTERNAL_SECRET` / `SESSION_SECRET`).

| Método y Ruta | Cuerpo JSON | Efecto en Socket.IO |
| :--- | :--- | :--- |
| `POST /internal/rooms/:id/updated` | `{ roomId, name, updatedAt }` | Emite `room:updated` a `io.to(roomId)`. |
| `POST /internal/rooms/:id/deleted` | `{ roomId, roomName, message }` | Emite `room:deleted` a `io.to(roomId)` y expulsa de `roomId` a todos los sockets conectados (`socketsLeave(roomId)`). |

---

## 5. Modelado de Colecciones en Cloud Firestore (`src/types/firestore.types.ts`)

### Colección `rooms` (`RoomDocument`)
```ts
export interface RoomDocument {
  id: string;
  name: string;
  hostId: string;
  hostUsername: string;
  createdAt: string;
  updatedAt: string;
  isActive: boolean;
  participantIds?: string[];
}
```

### Colección `messages` (`MessageDocument`)
```ts
export interface MessageDocument {
  id: string;
  roomId: string;
  senderId: string | null;
  senderUsername: string | null;
  senderAvatar: string | null;
  content: string;
  createdAt: string;
  authorDeleted?: boolean;
}
```

---

## 6. Health Check (Docker / Render)

- **Ruta:** `GET /health`
- **Respuesta (`200 OK`):**
  ```json
  {
    "ok": true,
    "status": "ok",
    "service": "studyroom-realtime",
    "connectedClients": 0,
    "timestamp": "2026-12-10T18:00:00.000Z"
  }
  ```

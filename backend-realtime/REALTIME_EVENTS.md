# Eventos en Tiempo Real (`backend-realtime` — TS-02)

Contrato técnico de **Socket.IO**, autenticación de handshake y modelos de datos en **Cloud Firestore** para el servidor `studyroom-realtime`.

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

Cuando el token es válido, el servidor adjunta la identidad verificada en `socket.data.user` (`uid`, `email`, `name`, `username`, `avatar`, `provider`) e inicializa `socket.data.joinedRooms`.

---

## 2. Catálogo de Eventos de Sala y Presencia

| Evento | Dirección | Payload | Descripción |
| :--- | :---: | :--- | :--- |
| `join-room` *(alias `room:join`)* | Cliente → Servidor | `{ roomId: string, displayName?: string }` o `string` | Valida `roomId`, une el socket a la sala (`socket.join(roomId)`), registra la sala en `socket.data.joinedRooms` y notifica a los demás participantes. Acepta callback opcional `ack: (res: RoomActionAck) => void`. |
| `leave-room` *(alias `room:leave`)* | Cliente → Servidor | `{ roomId: string }` o `string` | Retira al socket de la sala (`socket.leave(roomId)`), actualiza `socket.data.joinedRooms` y avisa a los participantes restantes. Acepta `ack` opcional. |
| `room:user-joined` *(alias `user-joined`)* | Servidor → Sala | `{ roomId, socketId, uid, username, avatar, displayName, joinedAt }` | Notifica a los miembros actuales de la sala que un estudiante autenticado ingresó. |
| `room:user-left` *(alias `user-left`)* | Servidor → Sala | `{ roomId, socketId, uid, username, displayName, leftAt }` | Notifica a los miembros restantes que un estudiante salió voluntariamente o se desconectó. |
| `disconnect` | Automático | — | Recorre todas las salas activas del socket en `try/catch`, emite `room:user-left` / `user-left` y limpia su estado de presencia. |
| `room:error` | Servidor → Cliente | `{ ok: false, error: string }` | Informa errores de validación o de ejecución sin interrumpir el servidor. |

### Formato de Acknowledgement (`RoomActionAck`)
```ts
interface RoomActionAck {
  ok: boolean;
  roomId?: string;
  error?: string;
}
```

---

## 3. Eventos de Chat y Señalización WebRTC

| Evento | Dirección | Payload | Descripción |
| :--- | :---: | :--- | :--- |
| `chat:message` | Cliente → Servidor | `{ roomId: string, content: string, senderName?: string }` | Valida `roomId` y longitud de `content` (`1–2000`), construye el mensaje con `senderId`, `senderUsername` y `senderAvatar` desde el token verificado y lo retransmite a la sala. |
| `chat:message` | Servidor → Sala | `MessageDocument & { senderName: string }` | Entregado en tiempo real a todos los miembros conectados a `roomId`. |
| `webrtc:signal` | Cliente A → Servidor → Cliente B | `{ targetSocketId: string, signal: unknown }` | Retransmite ofertas/respuestas SDP y candidatos ICE adjuntando `senderSocketId` y `senderUid` verificados. |
| `media:state-change` | Cliente → Servidor → Sala | `{ roomId, audioEnabled, videoEnabled, screenSharing }` | Sincroniza estado de micrófono, cámara y pantalla compartida para la interfaz y anuncios `aria-live`. |

---

## 4. Modelado de Colecciones en Cloud Firestore (`src/types/firestore.types.ts`)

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

## 5. Health Check (Docker / Render)

- **Ruta:** `GET /health`
- **Respuesta (`200 OK`):**
  ```json
  {
    "ok": true,
    "status": "ok",
    "service": "studyroom-realtime",
    "connectedClients": 0,
    "timestamp": "2026-12-03T15:15:00.000Z"
  }
  ```

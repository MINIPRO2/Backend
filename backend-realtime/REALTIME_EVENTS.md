# Eventos en Tiempo Real (`backend-realtime` — TS-02, TS-03, US-07, US-09, US-10, US-11, US-12 y US-13)

Contrato técnico de **Socket.IO**, autenticación de handshake, persistencia en **Cloud Firestore**, presencia y estado AV en memoria, configuración ICE (`STUN`/`TURN`) y señalización **WebRTC P2P** para el servidor `studyroom-realtime`.

---

## 1. Autenticación Obligatoria (`io.use` y `GET /api/ice-servers`)

Toda conexión WebSocket y toda consulta a `/api/ice-servers` requiere un **Firebase ID Token** válido verificado con **Firebase Admin SDK** (`verifyIdToken`) mediante `src/middlewares/socketAuth.ts`.

### Conexión Socket.IO

```ts
import { io } from 'socket.io-client';

const socket = io(import.meta.env.VITE_REALTIME_URL, {
  auth: {
    token: firebaseIdToken,
  },
  reconnection: true,
});
```

### Errores de rechazo en el handshake (`connect_error`)
- `UNAUTHORIZED: Se requiere un token de autenticación válido para conectar.`
- `UNAUTHORIZED: Token de autenticación inválido o expirado. Inicia sesión nuevamente.`
- `SERVICE_UNAVAILABLE: No fue posible verificar la sesión en este momento.`

Cuando el token es válido, el servidor hidrata el perfil desde `users/{uid}` en Firestore y adjunta la identidad verificada en `socket.data.user` (`uid`, `email`, `name`, `username`, `avatar`, `picture`, `provider`), además de inicializar `socket.data.joinedRooms`.

---

## 2. Diagrama de Conexión de Participantes (WebRTC Mesh P2P + Socket.IO — TS-03)

```mermaid
sequenceDiagram
  autonumber
  participant A as Participante A (Wi-Fi)
  participant RT as backend-realtime (Socket.IO)
  participant TURN as Servidores STUN / TURN
  participant B as Participante B (Datos móviles)

  A->>RT: GET /api/ice-servers (Bearer Token)
  RT-->>A: 200 { iceServers: [STUN, TURN] }
  A->>RT: join-room { roomId, devices: { audio: false, video: false } }
  RT-->>A: ack { ok: true, participants: [A], iceServers }

  A->>RT: room:av-state-change { roomId, audio: true, video: true }
  Note over RT: Actualiza estado AV en memoria de la sala

  B->>RT: join-room { roomId, devices: { audio: false, video: false } }
  RT-->>B: ack { ok: true, participants: [A (audio:true, video:true), B], iceServers }
  RT-->>A: room:user-joined (B) + room:participants

  B->>RT: webrtc:offer { roomId, to: socketA, offer }
  RT-->>A: webrtc:offer { from: socketB, offer }
  A->>RT: webrtc:answer { roomId, to: socketB, answer }
  RT-->>B: webrtc:answer { from: socketA, answer }

  A->>RT: webrtc:ice-candidate { roomId, to: socketB, candidate }
  RT-->>B: webrtc:ice-candidate { from: socketA, candidate }
  B->>RT: webrtc:ice-candidate { roomId, to: socketA, candidate }
  RT-->>A: webrtc:ice-candidate { from: socketB, candidate }

  A<-->TURN: Negociación ICE / Relay TURN si NAT estricto
  B<-->TURN: Negociación ICE / Relay TURN si NAT estricto
  A<-->B: Audio y Video en tiempo real P2P (sin almacenar medios en el servidor)

  B->>RT: room:av-state-change { roomId, audio: false, video: false }
  RT-->>A: room:av-state-change { socketId: socketB, devices: { audio: false, video: false } }

  B->>RT: leave-room / disconnect
  Note over RT: Elimina socketB de la memoria de la sala
  RT-->>A: room:user-left + room:participants (A cierra RTCPeerConnection de B)
```

---

## 3. Endpoint REST Autenticado de Servidores ICE (`TS-03`)

- **Ruta:** `GET /api/ice-servers` (disponible en `backend-realtime` y documentado/expuesto también en `backend-api` Swagger `/api-docs`)
- **Cabecera obligatoria:** `Authorization: Bearer <Firebase ID Token>`
- **Variables de entorno soportadas:** `STUN_URL` (o `STUN_SERVER_URL`), `TURN_URL` (o `TURN_SERVER_URL`), `TURN_USERNAME`, `TURN_CREDENTIAL`, o `ICE_SERVERS_JSON`.
- **Respuesta (`200 OK`):**
  ```json
  {
    "ok": true,
    "hasTurn": true,
    "iceServers": [
      { "urls": "stun:free.expressturn.com:3478" },
      { "urls": "stun:stun.l.google.com:19302" },
      {
        "urls": "turn:free.expressturn.com:3478",
        "username": "...",
        "credential": "..."
      }
    ]
  }
  ```
- **Sin token o token inválido:** `401 Unauthorized`.

---

## 4. Catálogo de Eventos de Sala, Presencia y Ciclo de Vida (US-07, US-09 y US-13)

| Evento | Dirección | Payload | Quién lo recibe / Descripción |
| :--- | :---: | :--- | :--- |
| `join-room` *(alias `room:join`)* | Cliente → Servidor | `{ roomId: string, displayName?: string, role?: 'Anfitrión' \| 'Invitado', devices?: { audio: boolean, video: boolean } }` | Suscribe el socket a `socket.join(roomId)`, guarda el estado AV inicial en memoria (`devices: { audio: false, video: false }` por defecto), notifica a los demás con `room:user-joined`, emite `room:participants` con los estados de micrófono y cámara de todos (llegada tardía, US-13) y retorna `{ ok, roomId, participants, iceServers }` en el `ack`. |
| `leave-room` *(alias `room:leave`)* | Cliente → Servidor | `{ roomId: string }` | Retira el socket de `roomId`, elimina su estado AV de memoria, notifica `room:user-left` y actualiza `room:participants` para que los demás cierren su `RTCPeerConnection` y retiren su tarjeta de la cuadrícula. |
| `room:participants` | Servidor → Sala (`io.to(roomId)`) | `{ roomId: string, participants: RoomParticipant[] }` | Lista sincronizada en memoria de todos los participantes conectados en `roomId`, incluyendo `{ userId, uid, socketId, username, name, displayName, avatar, role, isHost, devices: { audio, video } }`. |
| `room:user-joined` *(alias `user-joined`)* | Servidor → Sala (`socket.to(roomId)`) | `{ roomId, socketId, userId, uid, username, name, avatar, displayName, role, isHost, devices, joinedAt }` | Demás participantes de `roomId`. Permite anuncios accesibles `aria-live="polite"` («{nombre} se unió a la sala.»). |
| `room:user-left` *(alias `user-left`)* | Servidor → Sala (`socket.to(roomId)`) | `{ roomId, socketId, userId, uid, username, name, displayName, leftAt }` | Participantes restantes de `roomId`. Dispara cierre de `RTCPeerConnection` y anuncio «{nombre} salió de la sala.». |
| `room:updated` | Servidor → Sala (`io.to(roomId)`) | `{ roomId: string, name: string, updatedAt: string }` | Emitido cuando el anfitrión actualiza el nombre vía `PATCH /api/rooms/:id`. |
| `room:deleted` | Servidor → Sala (`io.to(roomId)`) | `{ roomId: string, roomName: string, message: string }` | Emitido al eliminar la sala vía `DELETE /api/rooms/:id`; limpia el estado AV en memoria y expulsa todos los sockets de `roomId`. |
| `disconnect` | Automático | — | Limpia el socket del estado en memoria de cada sala, emite `room:user-left` y reenvía `room:participants`. |
| `room:error` | Servidor → Cliente | `{ ok: false, error: string }` | Reporta errores de validación o aislamiento únicamente al socket emisor. |

---

## 5. Catálogo de Señalización WebRTC y Control de Estados AV (TS-03, US-12 y US-13)

Todos los eventos WebRTC se validan por **aislamiento de sala** (emisor y receptor deben pertenecer a la misma sala activa) y se **retransmiten sin almacenar medios**.

| Evento | Dirección | Payload Cliente → Servidor | Payload Servidor → Destino | Descripción |
| :--- | :---: | :--- | :--- | :--- |
| `webrtc:offer` | Par A → Servidor → Par B | `{ roomId?, to: string, offer: RTCSessionDescriptionInit }` | `{ from: string, fromUserId: string, roomId: string, offer }` | Retransmite la oferta SDP al socket `to`. |
| `webrtc:answer` | Par B → Servidor → Par A | `{ roomId?, to: string, answer: RTCSessionDescriptionInit }` | `{ from: string, fromUserId: string, roomId: string, answer }` | Retransmite la respuesta SDP al socket `to`. |
| `webrtc:ice-candidate` | Par A ↔ Servidor ↔ Par B | `{ roomId?, to: string, candidate: RTCIceCandidateInit }` | `{ from: string, fromUserId: string, roomId: string, candidate }` | Retransmite candidatos ICE (STUN/TURN/host) al socket `to`. |
| `room:av-state-change` | Cliente → Servidor → Sala (`socket.to(roomId)`) | `{ roomId?, audio: boolean, video: boolean }` | `{ roomId, socketId, userId, uid, username, name, displayName, devices: { audio, video }, updatedAt }` | Actualiza el estado AV en memoria de la sala y lo difunde al instante al resto de participantes. Quien ingrese tarde recibe el estado actualizado en `join-room` / `room:participants`. |
| `webrtc:signal` *(alias legado)* | Par A → Servidor → Par B | `{ targetSocketId: string, roomId?, signal: unknown }` | `{ roomId, senderSocketId, senderUid, signal }` | Compatibilidad con señalización genérica con aislamiento de sala. |
| `media:state-change` *(alias legado)* | Cliente → Servidor → Sala | `{ roomId, audioEnabled, videoEnabled, screenSharing? }` | Reemite `media:state-change` y `room:av-state-change` | Compatibilidad sincronizada con el estado AV en memoria. |

---

## 6. Eventos de Chat Persistente (US-10 y US-11)

| Evento | Dirección | Payload | Descripción |
| :--- | :---: | :--- | :--- |
| `chat:message` | Cliente → Servidor → Sala | `{ roomId: string, content: string, senderName?: string }` → `MessageDocument & { senderName: string }` | Verifica suscripción a `roomId`, valida 1–2000 caracteres, persiste en Cloud Firestore (`messages`) y emite únicamente a `io.to(roomId)`. |
| `chat:typing` | Cliente → Servidor → Sala | `{ roomId: string, isTyping: boolean }` → `{ roomId, uid, displayName, isTyping }` | Difunde el indicador de escritura aislado por sala. |
| `room:pin-message` / `room:pinned-updated` | Cliente → Servidor → Sala | `{ roomId, message }` → `{ roomId, pinnedMessage }` | Persiste y sincroniza el mensaje fijado en `rooms/{roomId}`. |

---

## 7. Endpoints Internos Protegidos (`backend-api` ↔ `backend-realtime`)

Requieren la cabecera `x-internal-secret` coincidente con `INTERNAL_API_SECRET`.

| Método y Ruta | Descripción |
| :--- | :--- |
| `POST /internal/rooms/:id/updated` | Emite `room:updated` a `io.to(roomId)`. |
| `POST /internal/rooms/:id/deleted` | Emite `room:deleted`, limpia `roomAvState` en memoria y expulsa los sockets de `roomId`. |
| `GET /internal/ice-servers` | Comparte la configuración ICE desde variables de entorno hacia `backend-api` (para Swagger y respaldo unificado). |

---

## 8. Health Check (Docker / Render)

- **Ruta:** `GET /health`
- **Respuesta (`200 OK`):**
  ```json
  {
    "ok": true,
    "status": "ok",
    "service": "studyroom-realtime",
    "connectedClients": 0,
    "timestamp": "2026-12-17T16:30:00.000Z"
  }
  ```

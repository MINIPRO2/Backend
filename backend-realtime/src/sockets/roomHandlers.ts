import { Server, Socket } from 'socket.io';
import { initFirebase } from '../config/firebase';
import {
  AuthenticatedSocketUser,
  ChatMessagePayload,
  ChatTypingPayload,
  JoinRoomPayload,
  LeaveRoomPayload,
  MediaStateChangePayload,
  MessageDocument,
  PinnedMessage,
  PinMessagePayload,
  RoomActionAck,
  RoomParticipant,
  WebRtcSignalPayload,
} from '../types/firestore.types';

const MAX_ROOM_ID_LENGTH = 100;
const MAX_CHAT_CONTENT_LENGTH = 2000;
const ROOMS_COLLECTION = 'rooms';
const MESSAGES_COLLECTION = 'messages';

function extractRoomId(input: unknown): string | null {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    return trimmed.length > 0 && trimmed.length <= MAX_ROOM_ID_LENGTH
      ? trimmed
      : null;
  }

  if (input && typeof input === 'object' && 'roomId' in input) {
    const raw = (input as { roomId?: unknown }).roomId;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      return trimmed.length > 0 && trimmed.length <= MAX_ROOM_ID_LENGTH
        ? trimmed
        : null;
    }
  }

  return null;
}

function getSocketUser(socket: {
  id: string;
  data: Record<string, unknown>;
}): AuthenticatedSocketUser {
  return (
    (socket.data?.user as AuthenticatedSocketUser | undefined) || {
      uid: socket.id,
      email: '',
    }
  );
}

function getJoinedRooms(socket: Socket): Set<string> {
  if (!(socket.data.joinedRooms instanceof Set)) {
    socket.data.joinedRooms = new Set<string>();
  }
  return socket.data.joinedRooms as Set<string>;
}

function resolveDisplayName(
  user: AuthenticatedSocketUser,
  overrideName?: unknown
): string {
  if (typeof overrideName === 'string' && overrideName.trim()) {
    return overrideName.trim();
  }
  if (user.username) return user.username;
  if (user.name) return user.name;
  return 'Estudiante';
}

function emitRoomError(
  socket: Socket,
  message: string,
  ack?: (res: RoomActionAck) => void
): void {
  socket.emit('room:error', { ok: false, error: message });
  if (typeof ack === 'function') {
    ack({ ok: false, error: message });
  }
}

export async function getConnectedRoomParticipants(
  io: Server,
  roomId: string
): Promise<RoomParticipant[]> {
  const roomSockets = await io.in(roomId).fetchSockets();
  const byUid = new Map<string, RoomParticipant>();

  for (const roomSocket of roomSockets) {
    const sUser = getSocketUser(roomSocket);
    const participant: RoomParticipant = {
      socketId: roomSocket.id,
      uid: sUser.uid,
      username: sUser.username || null,
      name: sUser.name || null,
      displayName: resolveDisplayName(sUser),
      avatar: sUser.avatar || sUser.picture || null,
      picture: sUser.picture || null,
    };

    byUid.set(sUser.uid, participant);
  }

  return Array.from(byUid.values());
}

export async function broadcastRoomParticipants(
  io: Server,
  roomId: string
): Promise<RoomParticipant[]> {
  const participants = await getConnectedRoomParticipants(io, roomId);
  io.to(roomId).emit('room:participants', {
    roomId,
    participants,
  });
  return participants;
}

export function registerRoomHandlers(io: Server, socket: Socket): void {
  const user = getSocketUser(socket);
  const joinedRooms = getJoinedRooms(socket);

  const handleJoinRoom = async (
    payload: JoinRoomPayload | string,
    ack?: (res: RoomActionAck) => void
  ) => {
    try {
      const roomId = extractRoomId(payload);
      if (!roomId) {
        emitRoomError(
          socket,
          'El identificador de sala (roomId) es inválido.',
          ack
        );
        return;
      }

      const overrideName =
        payload && typeof payload === 'object' ? payload.displayName : undefined;
      const displayName = resolveDisplayName(user, overrideName);
      const alreadyInRoom = joinedRooms.has(roomId) && socket.rooms.has(roomId);

      await socket.join(roomId);
      joinedRooms.add(roomId);

      if (!alreadyInRoom) {
        const eventData = {
          roomId,
          socketId: socket.id,
          uid: user.uid,
          username: user.username || null,
          name: user.name || null,
          avatar: user.avatar || user.picture || null,
          picture: user.picture || null,
          displayName,
          joinedAt: new Date().toISOString(),
        };

        socket.to(roomId).emit('room:user-joined', eventData);
        socket.to(roomId).emit('user-joined', eventData);
      }

      const participants = await broadcastRoomParticipants(io, roomId);

      if (typeof ack === 'function') {
        ack({ ok: true, roomId, participants });
      }
    } catch (err) {
      console.error('[backend-realtime] Error en join-room:', err);
      emitRoomError(
        socket,
        'No fue posible unirte a la sala en este momento.',
        ack
      );
    }
  };

  const handleLeaveRoom = async (
    payload: LeaveRoomPayload | string,
    ack?: (res: RoomActionAck) => void
  ) => {
    try {
      const roomId = extractRoomId(payload);
      if (!roomId) {
        emitRoomError(
          socket,
          'El identificador de sala (roomId) es inválido.',
          ack
        );
        return;
      }

      const wasInRoom = joinedRooms.has(roomId) || socket.rooms.has(roomId);

      await socket.leave(roomId);
      joinedRooms.delete(roomId);

      if (wasInRoom) {
        const eventData = {
          roomId,
          socketId: socket.id,
          uid: user.uid,
          username: user.username || null,
          name: user.name || null,
          displayName: resolveDisplayName(user),
          leftAt: new Date().toISOString(),
        };

        socket.to(roomId).emit('room:user-left', eventData);
        socket.to(roomId).emit('user-left', eventData);
      }

      await broadcastRoomParticipants(io, roomId);

      if (typeof ack === 'function') {
        ack({ ok: true, roomId });
      }
    } catch (err) {
      console.error('[backend-realtime] Error en leave-room:', err);
      emitRoomError(
        socket,
        'No fue posible salir de la sala en este momento.',
        ack
      );
    }
  };

  // Eventos base de Sala (TS-02) + alias documentados en Sprint 0
  socket.on('join-room', handleJoinRoom);
  socket.on('room:join', handleJoinRoom);

  socket.on('leave-room', handleLeaveRoom);
  socket.on('room:leave', handleLeaveRoom);

  // Chat en tiempo real con identidad verificada y persistencia en Firestore (US-10 y US-11)
  socket.on(
    'chat:message',
    async (
      payload: ChatMessagePayload,
      ack?: (res: RoomActionAck) => void
    ) => {
      try {
        const roomId = extractRoomId(payload);
        const content =
          typeof payload?.content === 'string' ? payload.content.trim() : '';

        if (!roomId) {
          emitRoomError(socket, 'Sala inválida para enviar el mensaje.', ack);
          return;
        }

        // Aislamiento estricto: el socket debe estar suscrito a la sala destino
        if (!socket.rooms.has(roomId) || !joinedRooms.has(roomId)) {
          emitRoomError(
            socket,
            'Debes estar conectado a esta sala para enviar mensajes.',
            ack
          );
          return;
        }

        if (!content || content.length > MAX_CHAT_CONTENT_LENGTH) {
          emitRoomError(
            socket,
            `El mensaje debe tener entre 1 y ${MAX_CHAT_CONTENT_LENGTH} caracteres.`,
            ack
          );
          return;
        }

        const { db, error } = initFirebase();
        if (!db || error) {
          console.error(
            '[backend-realtime] Firestore no disponible al guardar mensaje:',
            error
          );
          emitRoomError(
            socket,
            'No fue posible guardar el mensaje en la base de datos. Inténtalo de nuevo.',
            ack
          );
          return;
        }

        const displayName = resolveDisplayName(user, payload?.senderName);
        const messageRef = db.collection(MESSAGES_COLLECTION).doc();
        const createdAt = new Date().toISOString();

        const persistedMessage: MessageDocument = {
          id: messageRef.id,
          roomId,
          senderId: user.uid,
          senderUsername: user.username || displayName,
          senderAvatar: user.avatar || user.picture || null,
          content,
          createdAt,
        };

        await messageRef.set(persistedMessage);

        const emittedMessage: MessageDocument & { senderName: string } = {
          ...persistedMessage,
          senderName: displayName,
        };

        io.to(roomId).emit('chat:message', emittedMessage);
        if (typeof ack === 'function') {
          ack({ ok: true, roomId, message: emittedMessage });
        }
      } catch (err) {
        console.error('[backend-realtime] Error en chat:message:', err);
        emitRoomError(socket, 'No fue posible enviar el mensaje.', ack);
      }
    }
  );

  // Indicador de escritura en tiempo real aislado por sala
  socket.on('chat:typing', (payload: ChatTypingPayload) => {
    try {
      const roomId = extractRoomId(payload);
      if (!roomId || !socket.rooms.has(roomId) || !joinedRooms.has(roomId)) {
        return;
      }

      socket.to(roomId).emit('chat:typing', {
        roomId,
        uid: user.uid,
        displayName: resolveDisplayName(user),
        isTyping: Boolean(payload?.isTyping),
      });
    } catch (err) {
      console.error('[backend-realtime] Error en chat:typing:', err);
    }
  });

  // Fijar o desfijar mensaje destacado en la sala (persistido en rooms/{roomId})
  socket.on(
    'room:pin-message',
    async (payload: PinMessagePayload, ack?: (res: RoomActionAck) => void) => {
      try {
        const roomId = extractRoomId(payload);
        if (!roomId || !socket.rooms.has(roomId) || !joinedRooms.has(roomId)) {
          emitRoomError(
            socket,
            'Debes estar conectado a esta sala para fijar mensajes.',
            ack
          );
          return;
        }

        const { db, error } = initFirebase();
        if (!db || error) {
          emitRoomError(
            socket,
            'No fue posible guardar el mensaje fijado en este momento.',
            ack
          );
          return;
        }

        let pinnedMessage: PinnedMessage | null = null;
        if (payload?.message) {
          const msgId =
            typeof payload.message.id === 'string'
              ? payload.message.id.trim()
              : '';
          const msgContent =
            typeof payload.message.content === 'string'
              ? payload.message.content.trim().slice(0, 300)
              : '';
          if (!msgId || !msgContent) {
            emitRoomError(socket, 'Mensaje inválido para fijar.', ack);
            return;
          }
          pinnedMessage = {
            id: msgId,
            content: msgContent,
            senderUsername:
              typeof payload.message.senderUsername === 'string' &&
              payload.message.senderUsername.trim()
                ? payload.message.senderUsername.trim()
                : null,
            pinnedBy: resolveDisplayName(user),
            pinnedAt: new Date().toISOString(),
          };
        }

        await db.collection(ROOMS_COLLECTION).doc(roomId).update({
          pinnedMessage,
          updatedAt: new Date().toISOString(),
        });

        io.to(roomId).emit('room:pinned-updated', {
          roomId,
          pinnedMessage,
        });

        if (typeof ack === 'function') {
          ack({ ok: true, roomId });
        }
      } catch (err) {
        console.error('[backend-realtime] Error en room:pin-message:', err);
        emitRoomError(socket, 'No fue posible actualizar el mensaje fijado.', ack);
      }
    }
  );

  // Señalización WebRTC P2P
  socket.on('webrtc:signal', (payload: WebRtcSignalPayload) => {
    try {
      const targetSocketId =
        typeof payload?.targetSocketId === 'string'
          ? payload.targetSocketId.trim()
          : '';
      if (!targetSocketId) return;

      io.to(targetSocketId).emit('webrtc:signal', {
        senderSocketId: socket.id,
        senderUid: user.uid,
        signal: payload.signal,
      });
    } catch (err) {
      console.error('[backend-realtime] Error en webrtc:signal:', err);
      emitRoomError(socket, 'Error al retransmitir la señal WebRTC.');
    }
  });

  // Sincronización de estado multimedia (micrófono, cámara, pantalla)
  socket.on('media:state-change', (payload: MediaStateChangePayload) => {
    try {
      const roomId = extractRoomId(payload);
      if (!roomId || !socket.rooms.has(roomId)) return;

      socket.to(roomId).emit('media:state-change', {
        roomId,
        socketId: socket.id,
        uid: user.uid,
        displayName: resolveDisplayName(user),
        audioEnabled: Boolean(payload.audioEnabled),
        videoEnabled: Boolean(payload.videoEnabled),
        screenSharing: Boolean(payload.screenSharing),
      });
    } catch (err) {
      console.error('[backend-realtime] Error en media:state-change:', err);
    }
  });

  // Limpieza segura al desconectarse
  socket.on('disconnect', async () => {
    try {
      const leftAt = new Date().toISOString();
      const displayName = resolveDisplayName(user);
      const roomsSnapshot = Array.from(joinedRooms);
      joinedRooms.clear();

      for (const roomId of roomsSnapshot) {
        const eventData = {
          roomId,
          socketId: socket.id,
          uid: user.uid,
          username: user.username || null,
          name: user.name || null,
          displayName,
          leftAt,
        };
        socket.to(roomId).emit('room:user-left', eventData);
        socket.to(roomId).emit('user-left', eventData);
        await broadcastRoomParticipants(io, roomId);
      }
    } catch (err) {
      console.error('[backend-realtime] Error en disconnect:', err);
    }
  });
}

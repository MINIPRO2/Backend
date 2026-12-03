import { Server, Socket } from 'socket.io';
import {
  AuthenticatedSocketUser,
  ChatMessagePayload,
  JoinRoomPayload,
  LeaveRoomPayload,
  MediaStateChangePayload,
  MessageDocument,
  RoomActionAck,
  WebRtcSignalPayload,
} from '../types/firestore.types';

const MAX_ROOM_ID_LENGTH = 100;
const MAX_CHAT_CONTENT_LENGTH = 2000;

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

function getSocketUser(socket: Socket): AuthenticatedSocketUser {
  return (
    (socket.data.user as AuthenticatedSocketUser | undefined) || {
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
        emitRoomError(socket, 'El identificador de sala (roomId) es inválido.', ack);
        return;
      }

      const overrideName =
        payload && typeof payload === 'object' ? payload.displayName : undefined;
      const displayName = resolveDisplayName(user, overrideName);

      await socket.join(roomId);
      joinedRooms.add(roomId);

      const eventData = {
        roomId,
        socketId: socket.id,
        uid: user.uid,
        username: user.username || null,
        avatar: user.avatar || user.picture || null,
        displayName,
        joinedAt: new Date().toISOString(),
      };

      socket.to(roomId).emit('room:user-joined', eventData);
      socket.to(roomId).emit('user-joined', eventData);

      if (typeof ack === 'function') {
        ack({ ok: true, roomId });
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
        emitRoomError(socket, 'El identificador de sala (roomId) es inválido.', ack);
        return;
      }

      await socket.leave(roomId);
      joinedRooms.delete(roomId);

      const eventData = {
        roomId,
        socketId: socket.id,
        uid: user.uid,
        username: user.username || null,
        displayName: resolveDisplayName(user),
        leftAt: new Date().toISOString(),
      };

      socket.to(roomId).emit('room:user-left', eventData);
      socket.to(roomId).emit('user-left', eventData);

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

  // Chat en tiempo real con identidad verificada desde el token de handshake
  socket.on(
    'chat:message',
    (payload: ChatMessagePayload, ack?: (res: RoomActionAck) => void) => {
      try {
        const roomId = extractRoomId(payload);
        const content =
          typeof payload?.content === 'string' ? payload.content.trim() : '';

        if (!roomId) {
          emitRoomError(socket, 'Sala inválida para enviar el mensaje.', ack);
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

        const displayName = resolveDisplayName(user, payload?.senderName);
        const message: MessageDocument & { senderName: string } = {
          id: `${Date.now()}-${socket.id}`,
          roomId,
          senderId: user.uid,
          senderUsername: user.username || displayName,
          senderAvatar: user.avatar || user.picture || null,
          senderName: displayName,
          content,
          createdAt: new Date().toISOString(),
        };

        io.to(roomId).emit('chat:message', message);
        if (typeof ack === 'function') {
          ack({ ok: true, roomId });
        }
      } catch (err) {
        console.error('[backend-realtime] Error en chat:message:', err);
        emitRoomError(socket, 'No fue posible enviar el mensaje.', ack);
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
      if (!roomId) return;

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
  socket.on('disconnect', () => {
    try {
      const leftAt = new Date().toISOString();
      const displayName = resolveDisplayName(user);

      for (const roomId of joinedRooms) {
        const eventData = {
          roomId,
          socketId: socket.id,
          uid: user.uid,
          username: user.username || null,
          displayName,
          leftAt,
        };
        socket.to(roomId).emit('room:user-left', eventData);
        socket.to(roomId).emit('user-left', eventData);
      }

      joinedRooms.clear();
    } catch (err) {
      console.error('[backend-realtime] Error en disconnect:', err);
    }
  });
}

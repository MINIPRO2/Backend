import { Server, Socket } from 'socket.io';
import { initFirebase } from '../config/firebase';
import { getIceServersFromEnv } from '../config/iceServers';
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
  RoomAvDevices,
  RoomAvStateChangePayload,
  RoomParticipant,
  RoomParticipantRole,
  WebRtcAnswerPayload,
  WebRtcIceCandidatePayload,
  WebRtcOfferPayload,
  WebRtcSignalPayload,
} from '../types/firestore.types';

const MAX_ROOM_ID_LENGTH = 100;
const MAX_CHAT_CONTENT_LENGTH = 2000;
const ROOMS_COLLECTION = 'rooms';
const MESSAGES_COLLECTION = 'messages';
const HOST_CACHE_TTL_MS = 5 * 60 * 1000;

// Estado AV en memoria por sala: roomId -> (socketId -> RoomParticipant)
const roomAvState = new Map<string, Map<string, RoomParticipant>>();
const roomHostCache = new Map<string, { hostId: string | null; expiresAt: number }>();

export function clearRoomAvState(roomId: string): void {
  const cleaned = roomId.trim();
  if (!cleaned) return;
  roomAvState.delete(cleaned);
  roomHostCache.delete(cleaned);
}

function getOrCreateRoomStateMap(roomId: string): Map<string, RoomParticipant> {
  let map = roomAvState.get(roomId);
  if (!map) {
    map = new Map<string, RoomParticipant>();
    roomAvState.set(roomId, map);
  }
  return map;
}

function removeSocketFromRoomState(roomId: string, socketId: string): void {
  const map = roomAvState.get(roomId);
  if (!map) return;
  map.delete(socketId);
  if (map.size === 0) {
    roomAvState.delete(roomId);
  }
}

async function resolveRoomHostId(roomId: string): Promise<string | null> {
  const now = Date.now();
  const cached = roomHostCache.get(roomId);
  if (cached && cached.expiresAt > now) {
    return cached.hostId;
  }

  const { db } = initFirebase();
  if (!db) {
    return cached?.hostId ?? null;
  }

  try {
    const doc = await db.collection(ROOMS_COLLECTION).doc(roomId).get();
    const hostId =
      doc.exists && typeof doc.data()?.hostId === 'string'
        ? (doc.data()?.hostId as string)
        : null;
    roomHostCache.set(roomId, { hostId, expiresAt: now + HOST_CACHE_TTL_MS });
    return hostId;
  } catch {
    return cached?.hostId ?? null;
  }
}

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
  if (user.name?.trim()) return user.name.trim();
  if (user.username?.trim()) return user.username.trim();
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

function resolveTargetRoomForSocket(
  socket: Socket,
  joinedRooms: Set<string>,
  explicitRoomId?: unknown
): string | null {
  const parsed = extractRoomId(explicitRoomId);
  if (parsed) {
    return socket.rooms.has(parsed) && joinedRooms.has(parsed) ? parsed : null;
  }

  if (joinedRooms.size === 1) {
    const [onlyRoom] = Array.from(joinedRooms);
    if (onlyRoom && socket.rooms.has(onlyRoom)) {
      return onlyRoom;
    }
  }

  return null;
}

function findSharedRoomWithTarget(
  io: Server,
  socket: Socket,
  joinedRooms: Set<string>,
  targetSocketId: string,
  explicitRoomId?: unknown
): string | null {
  if (!targetSocketId || targetSocketId === socket.id) return null;
  const targetSocket = io.sockets.sockets.get(targetSocketId);
  if (!targetSocket) return null;

  const explicit = extractRoomId(explicitRoomId);
  if (explicit) {
    if (
      joinedRooms.has(explicit) &&
      socket.rooms.has(explicit) &&
      targetSocket.rooms.has(explicit)
    ) {
      return explicit;
    }
    return null;
  }

  for (const roomId of joinedRooms) {
    if (socket.rooms.has(roomId) && targetSocket.rooms.has(roomId)) {
      return roomId;
    }
  }

  return null;
}

export async function getConnectedRoomParticipants(
  io: Server,
  roomId: string,
  excludeSocketId?: string
): Promise<RoomParticipant[]> {
  const roomSockets = (await io.in(roomId).fetchSockets()).filter(
    (s) => !excludeSocketId || s.id !== excludeSocketId
  );
  const activeSocketIds = new Set(roomSockets.map((s) => s.id));
  const stateMap = roomAvState.get(roomId);

  // Limpia cualquier socket desconectado que haya quedado en el mapa en memoria
  if (stateMap) {
    for (const storedSocketId of Array.from(stateMap.keys())) {
      if (!activeSocketIds.has(storedSocketId)) {
        stateMap.delete(storedSocketId);
      }
    }
    if (stateMap.size === 0) {
      roomAvState.delete(roomId);
    }
  }

  const hostId = await resolveRoomHostId(roomId);
  const participants: RoomParticipant[] = [];

  for (const roomSocket of roomSockets) {
    const existing = stateMap?.get(roomSocket.id);
    if (existing) {
      participants.push({
        ...existing,
        devices: { ...existing.devices },
      });
      continue;
    }

    const sUser = getSocketUser(roomSocket);
    const isHost = Boolean(hostId && hostId === sUser.uid);
    const participant: RoomParticipant = {
      userId: sUser.uid,
      uid: sUser.uid,
      socketId: roomSocket.id,
      username: sUser.username || null,
      name: sUser.name || null,
      displayName: resolveDisplayName(sUser),
      avatar: sUser.avatar || sUser.picture || null,
      picture: sUser.picture || null,
      role: isHost ? 'Anfitrión' : 'Invitado',
      isHost,
      devices: { audio: false, video: false },
    };

    getOrCreateRoomStateMap(roomId).set(roomSocket.id, participant);
    participants.push({
      ...participant,
      devices: { ...participant.devices },
    });
  }

  return participants;
}

export async function broadcastRoomParticipants(
  io: Server,
  roomId: string,
  excludeSocketId?: string
): Promise<RoomParticipant[]> {
  const participants = await getConnectedRoomParticipants(
    io,
    roomId,
    excludeSocketId
  );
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

      const payloadObj =
        payload && typeof payload === 'object' ? payload : undefined;
      const displayName = resolveDisplayName(user, payloadObj?.displayName);
      const alreadyInRoom = joinedRooms.has(roomId) && socket.rooms.has(roomId);

      await socket.join(roomId);
      joinedRooms.add(roomId);

      const hostId = await resolveRoomHostId(roomId);
      const isHost =
        hostId !== null
          ? hostId === user.uid
          : payloadObj?.role === 'Anfitrión';
      const role: RoomParticipantRole = isHost ? 'Anfitrión' : 'Invitado';

      const stateMap = getOrCreateRoomStateMap(roomId);
      const existingEntry = stateMap.get(socket.id);

      const initialDevices: RoomAvDevices = {
        audio:
          payloadObj?.devices?.audio !== undefined
            ? Boolean(payloadObj.devices.audio)
            : existingEntry?.devices.audio ?? false,
        video:
          payloadObj?.devices?.video !== undefined
            ? Boolean(payloadObj.devices.video)
            : existingEntry?.devices.video ?? false,
      };

      const participantState: RoomParticipant = {
        userId: user.uid,
        uid: user.uid,
        socketId: socket.id,
        username: user.username || null,
        name: user.name || null,
        displayName,
        avatar: user.avatar || user.picture || null,
        picture: user.picture || null,
        role,
        isHost,
        devices: initialDevices,
      };

      stateMap.set(socket.id, participantState);

      if (!alreadyInRoom) {
        const eventData = {
          roomId,
          socketId: socket.id,
          userId: user.uid,
          uid: user.uid,
          username: participantState.username,
          name: participantState.name,
          avatar: participantState.avatar,
          picture: participantState.picture,
          displayName: participantState.displayName,
          role: participantState.role,
          isHost: participantState.isHost,
          devices: { ...participantState.devices },
          joinedAt: new Date().toISOString(),
        };

        socket.to(roomId).emit('room:user-joined', eventData);
        socket.to(roomId).emit('user-joined', eventData);
      }

      const participants = await broadcastRoomParticipants(io, roomId);
      const { iceServers } = getIceServersFromEnv();

      if (typeof ack === 'function') {
        ack({ ok: true, roomId, participants, iceServers });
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
      const previousState = roomAvState.get(roomId)?.get(socket.id);

      await socket.leave(roomId);
      joinedRooms.delete(roomId);
      removeSocketFromRoomState(roomId, socket.id);

      if (wasInRoom) {
        const eventData = {
          roomId,
          socketId: socket.id,
          userId: user.uid,
          uid: user.uid,
          username: user.username || null,
          name: user.name || null,
          displayName: previousState?.displayName || resolveDisplayName(user),
          leftAt: new Date().toISOString(),
        };

        socket.to(roomId).emit('room:user-left', eventData);
        socket.to(roomId).emit('user-left', eventData);
      }

      await broadcastRoomParticipants(io, roomId, socket.id);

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

  // =========================================================================
  // Señalización WebRTC P2P sin almacenar medios (TS-03 / Sprint 4)
  // =========================================================================

  socket.on('webrtc:offer', (payload: WebRtcOfferPayload) => {
    try {
      const to = typeof payload?.to === 'string' ? payload.to.trim() : '';
      if (!to || !payload?.offer) return;

      const sharedRoomId = findSharedRoomWithTarget(
        io,
        socket,
        joinedRooms,
        to,
        payload.roomId
      );
      if (!sharedRoomId) return;

      io.to(to).emit('webrtc:offer', {
        from: socket.id,
        fromUserId: user.uid,
        roomId: sharedRoomId,
        offer: payload.offer,
      });
    } catch (err) {
      console.error('[backend-realtime] Error en webrtc:offer:', err);
    }
  });

  socket.on('webrtc:answer', (payload: WebRtcAnswerPayload) => {
    try {
      const to = typeof payload?.to === 'string' ? payload.to.trim() : '';
      if (!to || !payload?.answer) return;

      const sharedRoomId = findSharedRoomWithTarget(
        io,
        socket,
        joinedRooms,
        to,
        payload.roomId
      );
      if (!sharedRoomId) return;

      io.to(to).emit('webrtc:answer', {
        from: socket.id,
        fromUserId: user.uid,
        roomId: sharedRoomId,
        answer: payload.answer,
      });
    } catch (err) {
      console.error('[backend-realtime] Error en webrtc:answer:', err);
    }
  });

  socket.on('webrtc:ice-candidate', (payload: WebRtcIceCandidatePayload) => {
    try {
      const to = typeof payload?.to === 'string' ? payload.to.trim() : '';
      if (!to || !payload?.candidate) return;

      const sharedRoomId = findSharedRoomWithTarget(
        io,
        socket,
        joinedRooms,
        to,
        payload.roomId
      );
      if (!sharedRoomId) return;

      io.to(to).emit('webrtc:ice-candidate', {
        from: socket.id,
        fromUserId: user.uid,
        roomId: sharedRoomId,
        candidate: payload.candidate,
      });
    } catch (err) {
      console.error('[backend-realtime] Error en webrtc:ice-candidate:', err);
    }
  });

  // Alias legado de señalización genérica con aislamiento por sala
  socket.on('webrtc:signal', (payload: WebRtcSignalPayload) => {
    try {
      const targetSocketId =
        typeof payload?.targetSocketId === 'string'
          ? payload.targetSocketId.trim()
          : '';
      if (!targetSocketId) return;

      const sharedRoomId = findSharedRoomWithTarget(
        io,
        socket,
        joinedRooms,
        targetSocketId,
        payload.roomId
      );
      if (!sharedRoomId) return;

      io.to(targetSocketId).emit('webrtc:signal', {
        roomId: sharedRoomId,
        senderSocketId: socket.id,
        senderUid: user.uid,
        signal: payload.signal,
      });
    } catch (err) {
      console.error('[backend-realtime] Error en webrtc:signal:', err);
      emitRoomError(socket, 'Error al retransmitir la señal WebRTC.');
    }
  });

  // =========================================================================
  // Sincronización de estado AV en memoria (US-13 / Sprint 4)
  // =========================================================================

  socket.on(
    'room:av-state-change',
    (
      payload: RoomAvStateChangePayload,
      ack?: (res: RoomActionAck) => void
    ) => {
      try {
        const roomId = resolveTargetRoomForSocket(
          socket,
          joinedRooms,
          payload?.roomId
        );
        if (!roomId) {
          emitRoomError(
            socket,
            'Debes estar conectado a una sala para actualizar tu estado de audio y video.',
            ack
          );
          return;
        }

        const nextDevices: RoomAvDevices = {
          audio: Boolean(payload?.audio),
          video: Boolean(payload?.video),
        };

        const stateMap = getOrCreateRoomStateMap(roomId);
        const existing = stateMap.get(socket.id);
        const displayName = existing?.displayName || resolveDisplayName(user);

        if (existing) {
          existing.devices = nextDevices;
        } else {
          stateMap.set(socket.id, {
            userId: user.uid,
            uid: user.uid,
            socketId: socket.id,
            username: user.username || null,
            name: user.name || null,
            displayName,
            avatar: user.avatar || user.picture || null,
            picture: user.picture || null,
            role: 'Invitado',
            isHost: false,
            devices: nextDevices,
          });
        }

        const updatedAt = new Date().toISOString();

        socket.to(roomId).emit('room:av-state-change', {
          roomId,
          socketId: socket.id,
          userId: user.uid,
          uid: user.uid,
          username: user.username || null,
          name: user.name || null,
          displayName,
          devices: nextDevices,
          updatedAt,
        });

        if (typeof ack === 'function') {
          ack({ ok: true, roomId, devices: nextDevices });
        }
      } catch (err) {
        console.error('[backend-realtime] Error en room:av-state-change:', err);
        emitRoomError(
          socket,
          'No fue posible actualizar tu estado de micrófono y cámara.',
          ack
        );
      }
    }
  );

  // Alias legado sincronizado con el estado AV en memoria
  socket.on('media:state-change', (payload: MediaStateChangePayload) => {
    try {
      const roomId = extractRoomId(payload);
      if (!roomId || !socket.rooms.has(roomId) || !joinedRooms.has(roomId)) {
        return;
      }

      const nextDevices: RoomAvDevices = {
        audio: Boolean(payload.audioEnabled),
        video: Boolean(payload.videoEnabled),
      };

      const stateMap = getOrCreateRoomStateMap(roomId);
      const existing = stateMap.get(socket.id);
      if (existing) {
        existing.devices = nextDevices;
      }

      const displayName = existing?.displayName || resolveDisplayName(user);

      socket.to(roomId).emit('media:state-change', {
        roomId,
        socketId: socket.id,
        uid: user.uid,
        displayName,
        audioEnabled: nextDevices.audio,
        videoEnabled: nextDevices.video,
        screenSharing: Boolean(payload.screenSharing),
      });

      socket.to(roomId).emit('room:av-state-change', {
        roomId,
        socketId: socket.id,
        userId: user.uid,
        uid: user.uid,
        username: user.username || null,
        name: user.name || null,
        displayName,
        devices: nextDevices,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('[backend-realtime] Error en media:state-change:', err);
    }
  });

  // Limpieza segura al desconectarse (cierra referencias y notifica a la cuadrícula)
  socket.on('disconnect', async () => {
    try {
      const leftAt = new Date().toISOString();
      const roomsSnapshot = Array.from(joinedRooms);
      joinedRooms.clear();

      for (const roomId of roomsSnapshot) {
        const previousState = roomAvState.get(roomId)?.get(socket.id);
        removeSocketFromRoomState(roomId, socket.id);

        const eventData = {
          roomId,
          socketId: socket.id,
          userId: user.uid,
          uid: user.uid,
          username: user.username || null,
          name: user.name || null,
          displayName: previousState?.displayName || resolveDisplayName(user),
          leftAt,
        };
        socket.to(roomId).emit('room:user-left', eventData);
        socket.to(roomId).emit('user-left', eventData);
        await broadcastRoomParticipants(io, roomId, socket.id);
      }
    } catch (err) {
      console.error('[backend-realtime] Error en disconnect:', err);
    }
  });
}

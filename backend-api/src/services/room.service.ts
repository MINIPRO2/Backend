import {
  RoomNotFoundError,
  RoomRepository,
} from '../repositories/room.repository';
import { UserRepository } from '../repositories/user.repository';
import {
  MessageDocument,
  RoomDocument,
  RoomMemberProfile,
} from '../types/firestore.types';
import {
  notifyRealtimeRoomDeleted,
  notifyRealtimeRoomUpdated,
} from './realtime-notifier';
import { ValidationError } from './user.service';

export const ROOM_NAME_MIN_LENGTH = 3;
export const ROOM_NAME_MAX_LENGTH = 50;
export const MESSAGES_DEFAULT_LIMIT = 50;
export const MESSAGES_MAX_LIMIT = 100;

export class RoomForbiddenError extends Error {
  constructor(message = 'Solo el anfitrión puede realizar esta acción.') {
    super(message);
    this.name = 'RoomForbiddenError';
  }
}

export class RoomService {
  private readonly roomRepository: RoomRepository;
  private readonly userRepository: UserRepository;

  constructor(
    roomRepository = new RoomRepository(),
    userRepository = new UserRepository()
  ) {
    this.roomRepository = roomRepository;
    this.userRepository = userRepository;
  }

  validateRoomName(rawName: unknown): string {
    const name = typeof rawName === 'string' ? rawName.trim() : '';

    if (!name) {
      throw new ValidationError(
        `El nombre de la sala es obligatorio. Escribe entre ${ROOM_NAME_MIN_LENGTH} y ${ROOM_NAME_MAX_LENGTH} caracteres.`,
        'name'
      );
    }

    if (name.length < ROOM_NAME_MIN_LENGTH) {
      throw new ValidationError(
        `El nombre de la sala es demasiado corto. Debe tener al menos ${ROOM_NAME_MIN_LENGTH} caracteres.`,
        'name'
      );
    }

    if (name.length > ROOM_NAME_MAX_LENGTH) {
      throw new ValidationError(
        `El nombre de la sala supera la longitud máxima permitida (${ROOM_NAME_MAX_LENGTH} caracteres). Acórtalo para continuar.`,
        'name'
      );
    }

    return name;
  }

  async createRoom(params: {
    hostId: string;
    fallbackName?: string;
    fallbackEmail?: string;
    body: Record<string, unknown>;
  }): Promise<RoomDocument> {
    const rawName = params.body.name ?? params.body.nombre;
    const validName = this.validateRoomName(rawName);

    let hostUsername = '';
    try {
      const profile = await this.userRepository.findByUid(params.hostId);
      if (profile?.username) {
        hostUsername = profile.username;
      } else if (profile?.firstName) {
        hostUsername = `${profile.firstName} ${profile.lastName}`.trim();
      }
    } catch {
      // Usa el respaldo si la lectura del perfil falla temporalmente
    }

    if (!hostUsername) {
      hostUsername =
        params.fallbackName?.trim() ||
        params.fallbackEmail?.split('@')[0]?.trim() ||
        'anfitrion';
    }

    return this.roomRepository.createRoom({
      name: validName,
      hostId: params.hostId,
      hostUsername,
    });
  }

  async listMyRooms(uid: string): Promise<RoomDocument[]> {
    return this.roomRepository.findByHostOrParticipantId(uid);
  }

  async listJoinedRooms(uid: string): Promise<RoomDocument[]> {
    return this.roomRepository.findJoinedByParticipantId(uid);
  }

  async getRoomById(roomId: unknown): Promise<RoomDocument> {
    const cleanedId = typeof roomId === 'string' ? roomId.trim() : '';
    if (!cleanedId || cleanedId.length > 100) {
      throw new ValidationError(
        'El identificador de la sala no es válido.',
        'id'
      );
    }

    const room = await this.roomRepository.findById(cleanedId);
    if (!room) {
      throw new RoomNotFoundError();
    }

    return room;
  }

  async getRoomMembers(room: RoomDocument): Promise<RoomMemberProfile[]> {
    return this.roomRepository.getRoomMembers(room);
  }

  async joinRoom(
    roomId: unknown,
    uid: string
  ): Promise<{
    room: RoomDocument;
    isHost: boolean;
    members: RoomMemberProfile[];
  }> {
    const existingRoom = await this.getRoomById(roomId);
    const isHost = existingRoom.hostId === uid;

    const finalRoom = isHost
      ? existingRoom
      : await this.roomRepository.addParticipant(existingRoom.id, uid);

    const members = await this.roomRepository.getRoomMembers(finalRoom);
    return { room: finalRoom, isHost, members };
  }

  async updateRoom(params: {
    roomId: unknown;
    userId: string;
    body: Record<string, unknown>;
  }): Promise<RoomDocument> {
    const existingRoom = await this.getRoomById(params.roomId);

    if (existingRoom.hostId !== params.userId) {
      throw new RoomForbiddenError('Solo el anfitrión puede editar esta sala.');
    }

    const rawName = params.body.name ?? params.body.nombre;
    const validName = this.validateRoomName(rawName);

    const updatedRoom = await this.roomRepository.updateRoomName(
      existingRoom.id,
      validName
    );

    await notifyRealtimeRoomUpdated({
      roomId: updatedRoom.id,
      name: updatedRoom.name,
      updatedAt: updatedRoom.updatedAt,
    });

    return updatedRoom;
  }

  async deleteRoom(params: {
    roomId: unknown;
    userId: string;
  }): Promise<{ room: RoomDocument; deletedMessagesCount: number }> {
    const existingRoom = await this.getRoomById(params.roomId);

    if (existingRoom.hostId !== params.userId) {
      throw new RoomForbiddenError(
        'Solo el anfitrión puede eliminar esta sala.'
      );
    }

    // Notifica a backend-realtime ANTES de borrar para emitir room:deleted a todos los sockets en roomId
    await notifyRealtimeRoomDeleted({
      roomId: existingRoom.id,
      roomName: existingRoom.name,
      message: 'El anfitrión eliminó la sala.',
    });

    const { deletedMessagesCount } = await this.roomRepository.deleteRoomCascade(
      existingRoom.id
    );

    return {
      room: existingRoom,
      deletedMessagesCount,
    };
  }

  async getRoomMessages(params: {
    roomId: unknown;
    limit?: unknown;
    before?: unknown;
  }): Promise<{ data: MessageDocument[]; hasMore: boolean }> {
    const room = await this.getRoomById(params.roomId);

    let parsedLimit = MESSAGES_DEFAULT_LIMIT;
    if (params.limit !== undefined && params.limit !== '') {
      const raw = Number(params.limit);
      if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 1) {
        throw new ValidationError(
          `El parámetro limit debe ser un número entero entre 1 y ${MESSAGES_MAX_LIMIT}.`,
          'limit'
        );
      }
      parsedLimit = Math.min(raw, MESSAGES_MAX_LIMIT);
    }

    let beforeCursor: string | undefined;
    if (params.before !== undefined && params.before !== '') {
      if (typeof params.before !== 'string' || !params.before.trim()) {
        throw new ValidationError(
          'El parámetro before debe ser una marca de tiempo ISO válida.',
          'before'
        );
      }
      const trimmed = params.before.trim();
      if (Number.isNaN(Date.parse(trimmed))) {
        throw new ValidationError(
          'El parámetro before debe ser una fecha/hora ISO válida.',
          'before'
        );
      }
      beforeCursor = trimmed;
    }

    const { messages, hasMore } = await this.roomRepository.getRoomMessages({
      roomId: room.id,
      limit: parsedLimit,
      before: beforeCursor,
    });

    return {
      data: messages,
      hasMore,
    };
  }
}

export { RoomNotFoundError };

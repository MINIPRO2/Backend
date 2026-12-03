import {
  RoomNotFoundError,
  RoomRepository,
} from '../repositories/room.repository';
import { UserRepository } from '../repositories/user.repository';
import { RoomDocument } from '../types/firestore.types';
import { ValidationError } from './user.service';

export const ROOM_NAME_MIN_LENGTH = 3;
export const ROOM_NAME_MAX_LENGTH = 50;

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

  async listMyRooms(hostId: string): Promise<RoomDocument[]> {
    return this.roomRepository.findByHostId(hostId);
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
}

export { RoomNotFoundError };

import crypto from 'crypto';
import { initFirebase } from '../config/firebase';
import { RoomDocument } from '../types/firestore.types';

const ROOMS_COLLECTION = 'rooms';
const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID_LENGTH = 6;
const MAX_ID_ATTEMPTS = 5;

export class RoomNotFoundError extends Error {
  constructor(
    message = 'No encontramos la sala solicitada. Verifica el ID o vuelve al panel.'
  ) {
    super(message);
    this.name = 'RoomNotFoundError';
  }
}

function generateReadableRoomId(): string {
  const bytes = crypto.randomBytes(ID_LENGTH);
  let suffix = '';
  for (let i = 0; i < ID_LENGTH; i += 1) {
    suffix += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return `SR-${suffix}`;
}

export class RoomRepository {
  private getFirestore() {
    const { db, error } = initFirebase();
    if (!db || error) {
      throw new Error(
        error ||
          'No fue posible conectar con Cloud Firestore. Verifica las credenciales en el servidor.'
      );
    }
    return db;
  }

  async createRoom(input: {
    name: string;
    hostId: string;
    hostUsername: string;
  }): Promise<RoomDocument> {
    const db = this.getFirestore();
    const now = new Date().toISOString();

    for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
      const candidateId = generateReadableRoomId();
      const roomRef = db.collection(ROOMS_COLLECTION).doc(candidateId);

      const created = await db.runTransaction(async (tx) => {
        const existingSnap = await tx.get(roomRef);
        if (existingSnap.exists) {
          return null;
        }

        const room: RoomDocument = {
          id: candidateId,
          name: input.name,
          hostId: input.hostId,
          hostUsername: input.hostUsername,
          createdAt: now,
          updatedAt: now,
          isActive: true,
          participantIds: [input.hostId],
        };

        tx.set(roomRef, room);
        return room;
      });

      if (created) {
        return created;
      }
    }

    throw new Error(
      'No fue posible generar un identificador único para la sala. Inténtalo de nuevo.'
    );
  }

  async findByHostId(hostId: string): Promise<RoomDocument[]> {
    const db = this.getFirestore();
    const snap = await db
      .collection(ROOMS_COLLECTION)
      .where('hostId', '==', hostId)
      .get();

    const rooms = snap.docs.map((doc) =>
      this.mapDocToRoom(doc.id, doc.data() || {})
    );

    // Ordenado de la más reciente a la más antigua sin exigir índice compuesto manual
    rooms.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rooms;
  }

  async findById(roomId: string): Promise<RoomDocument | null> {
    const db = this.getFirestore();
    const trimmed = roomId.trim();
    if (!trimmed) return null;

    const exactSnap = await db.collection(ROOMS_COLLECTION).doc(trimmed).get();
    if (exactSnap.exists) {
      return this.mapDocToRoom(exactSnap.id, exactSnap.data() || {});
    }

    const upper = trimmed.toUpperCase();
    if (upper !== trimmed) {
      const upperSnap = await db.collection(ROOMS_COLLECTION).doc(upper).get();
      if (upperSnap.exists) {
        return this.mapDocToRoom(upperSnap.id, upperSnap.data() || {});
      }
    }

    return null;
  }

  private mapDocToRoom(
    id: string,
    data: FirebaseFirestore.DocumentData
  ): RoomDocument {
    return {
      id: typeof data.id === 'string' && data.id.trim() ? data.id.trim() : id,
      name: typeof data.name === 'string' ? data.name : '',
      hostId: typeof data.hostId === 'string' ? data.hostId : '',
      hostUsername:
        typeof data.hostUsername === 'string' && data.hostUsername.trim()
          ? data.hostUsername.trim()
          : 'anfitrion',
      createdAt:
        typeof data.createdAt === 'string'
          ? data.createdAt
          : new Date().toISOString(),
      updatedAt:
        typeof data.updatedAt === 'string'
          ? data.updatedAt
          : new Date().toISOString(),
      isActive: data.isActive !== false,
      participantIds: Array.isArray(data.participantIds)
        ? data.participantIds.filter((item): item is string => typeof item === 'string')
        : undefined,
    };
  }
}

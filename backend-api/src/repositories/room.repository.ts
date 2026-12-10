import crypto from 'crypto';
import admin from 'firebase-admin';
import { initFirebase } from '../config/firebase';
import {
  MessageDocument,
  PinnedMessage,
  RoomDocument,
  RoomMemberProfile,
} from '../types/firestore.types';

const ROOMS_COLLECTION = 'rooms';
const USERS_COLLECTION = 'users';
const MESSAGES_COLLECTION = 'messages';
const MAX_BATCH_OPERATIONS = 450;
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

  async findByHostOrParticipantId(uid: string): Promise<RoomDocument[]> {
    const db = this.getFirestore();
    const [hostedSnap, participantSnap] = await Promise.all([
      db.collection(ROOMS_COLLECTION).where('hostId', '==', uid).get(),
      db
        .collection(ROOMS_COLLECTION)
        .where('participantIds', 'array-contains', uid)
        .get(),
    ]);

    const roomMap = new Map<string, RoomDocument>();
    for (const doc of [...hostedSnap.docs, ...participantSnap.docs]) {
      const room = this.mapDocToRoom(doc.id, doc.data() || {});
      roomMap.set(room.id, room);
    }

    const rooms = Array.from(roomMap.values());
    rooms.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rooms;
  }

  async findJoinedByParticipantId(uid: string): Promise<RoomDocument[]> {
    const db = this.getFirestore();
    const snap = await db
      .collection(ROOMS_COLLECTION)
      .where('participantIds', 'array-contains', uid)
      .get();

    const rooms = snap.docs
      .map((doc) => this.mapDocToRoom(doc.id, doc.data() || {}))
      .filter((room) => room.hostId !== uid);

    rooms.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rooms;
  }

  async addParticipant(roomId: string, uid: string): Promise<RoomDocument> {
    const db = this.getFirestore();
    const roomRef = db.collection(ROOMS_COLLECTION).doc(roomId);

    await roomRef.update({
      participantIds: admin.firestore.FieldValue.arrayUnion(uid),
    });

    const updatedSnap = await roomRef.get();
    if (!updatedSnap.exists) {
      throw new RoomNotFoundError();
    }

    return this.mapDocToRoom(updatedSnap.id, updatedSnap.data() || {});
  }

  async updateRoomName(roomId: string, name: string): Promise<RoomDocument> {
    const db = this.getFirestore();
    const roomRef = db.collection(ROOMS_COLLECTION).doc(roomId);
    const now = new Date().toISOString();

    await roomRef.update({
      name,
      updatedAt: now,
    });

    const updatedSnap = await roomRef.get();
    if (!updatedSnap.exists) {
      throw new RoomNotFoundError();
    }

    return this.mapDocToRoom(updatedSnap.id, updatedSnap.data() || {});
  }

  async deleteRoomCascade(
    roomId: string
  ): Promise<{ deletedMessagesCount: number }> {
    const db = this.getFirestore();
    const roomRef = db.collection(ROOMS_COLLECTION).doc(roomId);

    const refsToDelete: FirebaseFirestore.DocumentReference[] = [];
    const seenPaths = new Set<string>();

    const queueDelete = (ref: FirebaseFirestore.DocumentReference) => {
      if (seenPaths.has(ref.path)) return;
      seenPaths.add(ref.path);
      refsToDelete.push(ref);
    };

    // 1. Eliminar documentos de la colección raíz messages donde roomId == id
    const messagesSnap = await db
      .collection(MESSAGES_COLLECTION)
      .where('roomId', '==', roomId)
      .get();

    for (const msgDoc of messagesSnap.docs) {
      queueDelete(msgDoc.ref);
    }

    // 2. Limpiar posibles subcolecciones bajo rooms/{id}
    const subcollections = await roomRef.listCollections();
    for (const subcol of subcollections) {
      const subDocsSnap = await subcol.get();
      for (const subDoc of subDocsSnap.docs) {
        queueDelete(subDoc.ref);
      }
    }

    // 3. Eliminar el documento principal rooms/{id}
    queueDelete(roomRef);

    // 4. Confirmar borrado en lotes seguros (<= 450 operaciones por WriteBatch)
    for (let i = 0; i < refsToDelete.length; i += MAX_BATCH_OPERATIONS) {
      const chunk = refsToDelete.slice(i, i + MAX_BATCH_OPERATIONS);
      const batch = db.batch();
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    return {
      deletedMessagesCount: messagesSnap.size,
    };
  }

  async getRoomMessages(params: {
    roomId: string;
    limit: number;
    before?: string;
  }): Promise<{ messages: MessageDocument[]; hasMore: boolean }> {
    const db = this.getFirestore();
    const { roomId, limit, before } = params;

    let descendingBatch: MessageDocument[] = [];

    try {
      let query: FirebaseFirestore.Query = db
        .collection(MESSAGES_COLLECTION)
        .where('roomId', '==', roomId)
        .orderBy('createdAt', 'desc');

      if (before) {
        query = query.where('createdAt', '<', before);
      }

      const snap = await query.limit(limit + 1).get();
      descendingBatch = snap.docs.map((doc) =>
        this.mapDocToMessage(doc.id, roomId, doc.data() || {})
      );
    } catch (err: unknown) {
      const errCode = (err as { code?: number | string })?.code;
      const errMsg = err instanceof Error ? err.message : String(err);
      const isMissingIndex =
        errCode === 9 ||
        errCode === 'failed-precondition' ||
        errMsg.includes('FAILED_PRECONDITION') ||
        errMsg.toLowerCase().includes('requires an index');

      if (!isMissingIndex) {
        throw err;
      }

      console.warn(
        '[backend-api] Índice compuesto (roomId, createdAt) pendiente en Firestore; usando ordenamiento en servidor como respaldo.'
      );

      const allSnap = await db
        .collection(MESSAGES_COLLECTION)
        .where('roomId', '==', roomId)
        .get();

      descendingBatch = allSnap.docs
        .map((doc) => this.mapDocToMessage(doc.id, roomId, doc.data() || {}))
        .filter((msg) => !before || msg.createdAt < before)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit + 1);
    }

    const hasMore = descendingBatch.length > limit;
    const pageDescending = hasMore
      ? descendingBatch.slice(0, limit)
      : descendingBatch;

    // Invierte el lote para entregarlo en orden cronológico ascendente (más antiguo -> más reciente)
    const messages = pageDescending.reverse();

    return { messages, hasMore };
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

  async getRoomMembers(room: RoomDocument): Promise<RoomMemberProfile[]> {
    const db = this.getFirestore();
    const orderedUids: string[] = [];
    const seen = new Set<string>();

    const pushUid = (raw?: string) => {
      const cleaned = typeof raw === 'string' ? raw.trim() : '';
      if (!cleaned || seen.has(cleaned)) return;
      seen.add(cleaned);
      orderedUids.push(cleaned);
    };

    pushUid(room.hostId);
    for (const pid of room.participantIds || []) {
      pushUid(pid);
    }

    if (orderedUids.length === 0) {
      return [];
    }

    const refs = orderedUids.map((uid) =>
      db.collection(USERS_COLLECTION).doc(uid)
    );
    const snaps = await db.getAll(...refs);

    return orderedUids.map((uid, idx) => {
      const snap = snaps[idx];
      const data = snap && snap.exists ? snap.data() || {} : {};
      const firstName =
        typeof data.firstName === 'string' ? data.firstName.trim() : '';
      const lastName =
        typeof data.lastName === 'string' ? data.lastName.trim() : '';
      const username =
        typeof data.username === 'string' && data.username.trim()
          ? data.username.trim()
          : uid === room.hostId
            ? room.hostUsername
            : null;
      const fullName =
        `${firstName} ${lastName}`.trim() || username || 'Estudiante';
      const avatar =
        typeof data.avatar === 'string' && data.avatar.trim()
          ? data.avatar.trim()
          : null;

      return {
        uid,
        firstName,
        lastName,
        fullName,
        username,
        avatar,
        isHost: uid === room.hostId,
      };
    });
  }

  private mapDocToRoom(
    id: string,
    data: FirebaseFirestore.DocumentData
  ): RoomDocument {
    let pinnedMessage: PinnedMessage | null | undefined;
    if (data.pinnedMessage && typeof data.pinnedMessage === 'object') {
      const rawPinned = data.pinnedMessage as Record<string, unknown>;
      if (
        typeof rawPinned.id === 'string' &&
        typeof rawPinned.content === 'string' &&
        rawPinned.content.trim()
      ) {
        pinnedMessage = {
          id: rawPinned.id,
          content: rawPinned.content.trim(),
          senderUsername:
            typeof rawPinned.senderUsername === 'string' &&
            rawPinned.senderUsername.trim()
              ? rawPinned.senderUsername.trim()
              : null,
          pinnedBy:
            typeof rawPinned.pinnedBy === 'string' ? rawPinned.pinnedBy : '',
          pinnedAt:
            typeof rawPinned.pinnedAt === 'string'
              ? rawPinned.pinnedAt
              : new Date().toISOString(),
        };
      }
    }

    const room: RoomDocument = {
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

    if (pinnedMessage !== undefined) {
      room.pinnedMessage = pinnedMessage;
    }

    return room;
  }

  private mapDocToMessage(
    docId: string,
    fallbackRoomId: string,
    data: FirebaseFirestore.DocumentData
  ): MessageDocument {
    const senderUsername =
      typeof data.senderUsername === 'string' && data.senderUsername.trim()
        ? data.senderUsername.trim()
        : typeof data.senderName === 'string' && data.senderName.trim()
          ? data.senderName.trim()
          : null;

    const message: MessageDocument = {
      id: typeof data.id === 'string' && data.id.trim() ? data.id.trim() : docId,
      roomId:
        typeof data.roomId === 'string' && data.roomId.trim()
          ? data.roomId.trim()
          : fallbackRoomId,
      senderId:
        typeof data.senderId === 'string' && data.senderId.trim()
          ? data.senderId.trim()
          : null,
      senderUsername,
      senderAvatar:
        typeof data.senderAvatar === 'string' && data.senderAvatar.trim()
          ? data.senderAvatar.trim()
          : null,
      content: typeof data.content === 'string' ? data.content : '',
      createdAt:
        typeof data.createdAt === 'string' && data.createdAt.trim()
          ? data.createdAt
          : new Date().toISOString(),
    };

    if (data.authorDeleted === true) {
      message.authorDeleted = true;
    }

    return message;
  }
}

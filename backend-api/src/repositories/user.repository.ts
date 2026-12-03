import crypto from 'crypto';
import admin from 'firebase-admin';
import { initFirebase } from '../config/firebase';

export interface UserProfileRecord {
  uid: string;
  firstName: string;
  lastName: string;
  username: string | null;
  usernameLower: string | null;
  email: string;
  avatar: string;
  provider: 'password' | 'google';
  requiresUsername: boolean;
  createdAt: string;
  updatedAt: string;
}

export class UsernameConflictError extends Error {
  public readonly field = 'username';
  constructor(
    message = 'Este nombre de usuario ya está ocupado. Elige otro diferente.'
  ) {
    super(message);
    this.name = 'UsernameConflictError';
  }
}

export class EmailConflictError extends Error {
  public readonly field = 'email';
  constructor(
    message = 'Este correo ya está registrado. Inicia sesión o usa otro correo.'
  ) {
    super(message);
    this.name = 'EmailConflictError';
  }
}

export class UserNotFoundError extends Error {
  constructor(message = 'No se encontró tu perfil en StudyRoom.') {
    super(message);
    this.name = 'UserNotFoundError';
  }
}

const USERS_COLLECTION = 'users';
const USERNAMES_COLLECTION = 'usernames';
const ROOMS_COLLECTION = 'rooms';
const MESSAGES_COLLECTION = 'messages';
const MAX_BATCH_OPERATIONS = 450;

export interface AccountDeletionSummary {
  usernameReleased: string | null;
  deletedRoomsCount: number;
  anonymizedMessagesCount: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  // Compatibilidad con hashes heredados SHA-256 si existiera alguno previo
  const legacyHex = crypto
    .createHash('sha256')
    .update(`studyroom_salt_${password}`)
    .digest('hex');
  const a = Buffer.from(legacyHex);
  const b = Buffer.from(storedHash);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Capa de Acceso a Datos (Repository) - TS-01:
 * Gestiona los perfiles de usuario en Cloud Firestore y garantiza la unicidad
 * del nombre de usuario y correo en el servidor mediante transacciones atómicas.
 */
export class UserRepository {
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

  async findByUid(uid: string): Promise<UserProfileRecord | null> {
    const db = this.getFirestore();
    const docSnap = await db.collection(USERS_COLLECTION).doc(uid).get();
    if (!docSnap.exists) {
      return null;
    }
    const data = docSnap.data() || {};
    return this.mapDocToProfile(uid, data);
  }

  async deleteAccountCascade(uid: string): Promise<AccountDeletionSummary> {
    const db = this.getFirestore();
    const now = new Date().toISOString();

    type BatchOp =
      | { type: 'delete'; ref: FirebaseFirestore.DocumentReference }
      | {
          type: 'update';
          ref: FirebaseFirestore.DocumentReference;
          data: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>;
        };

    const operations: BatchOp[] = [];
    const deletedPaths = new Set<string>();
    const anonymizedPaths = new Set<string>();

    const queueDelete = (ref: FirebaseFirestore.DocumentReference) => {
      if (deletedPaths.has(ref.path)) return;
      deletedPaths.add(ref.path);
      operations.push({ type: 'delete', ref });
    };

    const queueAnonymizeMessage = (ref: FirebaseFirestore.DocumentReference) => {
      if (deletedPaths.has(ref.path) || anonymizedPaths.has(ref.path)) return;
      anonymizedPaths.add(ref.path);
      operations.push({
        type: 'update',
        ref,
        data: {
          senderId: null,
          userId: null,
          senderName: 'Usuario eliminado',
          senderUsername: null,
          senderAvatar: null,
          authorDeleted: true,
          updatedAt: now,
        },
      });
    };

    // 1. Leer perfil actual y liberar reserva(s) de username
    const userRef = db.collection(USERS_COLLECTION).doc(uid);
    const [userSnap, ownedUsernamesSnap] = await Promise.all([
      userRef.get(),
      db.collection(USERNAMES_COLLECTION).where('uid', '==', uid).get(),
    ]);

    let usernameReleased: string | null = null;
    if (userSnap.exists) {
      const data = userSnap.data() || {};
      const rawUsername =
        typeof data.username === 'string' && data.username.trim()
          ? data.username.trim()
          : null;
      const usernameLower =
        typeof data.usernameLower === 'string' && data.usernameLower.trim()
          ? data.usernameLower.trim().toLowerCase()
          : rawUsername
            ? rawUsername.toLowerCase()
            : null;

      if (usernameLower) {
        usernameReleased = rawUsername || usernameLower;
        queueDelete(db.collection(USERNAMES_COLLECTION).doc(usernameLower));
      }
    }

    for (const usernameDoc of ownedUsernamesSnap.docs) {
      if (!usernameReleased) {
        const storedUsername = usernameDoc.data()?.username;
        usernameReleased =
          typeof storedUsername === 'string' && storedUsername.trim()
            ? storedUsername.trim()
            : usernameDoc.id;
      }
      queueDelete(usernameDoc.ref);
    }

    // 2. Eliminar salas creadas por el usuario (hostId == uid), sus subcolecciones y sus mensajes
    const hostedRoomsSnap = await db
      .collection(ROOMS_COLLECTION)
      .where('hostId', '==', uid)
      .get();

    const deletedRoomIds = new Set<string>();
    for (const roomDoc of hostedRoomsSnap.docs) {
      deletedRoomIds.add(roomDoc.id);

      const subcollections = await roomDoc.ref.listCollections();
      for (const subcol of subcollections) {
        const subDocsSnap = await subcol.get();
        for (const subDoc of subDocsSnap.docs) {
          queueDelete(subDoc.ref);
        }
      }

      const topLevelRoomMessagesSnap = await db
        .collection(MESSAGES_COLLECTION)
        .where('roomId', '==', roomDoc.id)
        .get();
      for (const msgDoc of topLevelRoomMessagesSnap.docs) {
        queueDelete(msgDoc.ref);
      }

      queueDelete(roomDoc.ref);
    }

    // 3. Anonimizar mensajes previos del usuario en otras salas (colección raíz y subcolecciones)
    const [messagesBySenderSnap, messagesByUserSnap] = await Promise.all([
      db.collection(MESSAGES_COLLECTION).where('senderId', '==', uid).get(),
      db.collection(MESSAGES_COLLECTION).where('userId', '==', uid).get(),
    ]);

    for (const msgDoc of [
      ...messagesBySenderSnap.docs,
      ...messagesByUserSnap.docs,
    ]) {
      queueAnonymizeMessage(msgDoc.ref);
    }

    try {
      const subcolMessagesSnap = await db
        .collectionGroup(MESSAGES_COLLECTION)
        .where('senderId', '==', uid)
        .get();
      for (const msgDoc of subcolMessagesSnap.docs) {
        queueAnonymizeMessage(msgDoc.ref);
      }
    } catch {
      // Si no existe índice de collectionGroup para subcolecciones de mensajes aún, se continúa sin bloquear
    }

    // 4. Limpiar membresías/participaciones del usuario en salas de otros anfitriones
    const [participantRoomsSnap, memberRoomsSnap] = await Promise.all([
      db
        .collection(ROOMS_COLLECTION)
        .where('participantIds', 'array-contains', uid)
        .get(),
      db
        .collection(ROOMS_COLLECTION)
        .where('memberIds', 'array-contains', uid)
        .get(),
    ]);

    const cleanedOtherRoomIds = new Set<string>();
    for (const roomDoc of participantRoomsSnap.docs) {
      if (deletedRoomIds.has(roomDoc.id)) continue;
      cleanedOtherRoomIds.add(roomDoc.id);
      operations.push({
        type: 'update',
        ref: roomDoc.ref,
        data: {
          participantIds: admin.firestore.FieldValue.arrayRemove(uid),
          updatedAt: now,
        },
      });
    }

    for (const roomDoc of memberRoomsSnap.docs) {
      if (deletedRoomIds.has(roomDoc.id)) continue;
      cleanedOtherRoomIds.add(roomDoc.id);
      operations.push({
        type: 'update',
        ref: roomDoc.ref,
        data: {
          memberIds: admin.firestore.FieldValue.arrayRemove(uid),
          updatedAt: now,
        },
      });
    }

    for (const otherRoomId of cleanedOtherRoomIds) {
      const participantDocRef = db
        .collection(ROOMS_COLLECTION)
        .doc(otherRoomId)
        .collection('participants')
        .doc(uid);
      const participantSnap = await participantDocRef.get();
      if (participantSnap.exists) {
        queueDelete(participantDocRef);
      }
    }

    // 5. Eliminar documento del perfil users/{uid}
    if (userSnap.exists) {
      queueDelete(userRef);
    }

    // 6. Ejecutar todas las operaciones en WriteBatch en lotes seguros (<= 450 ops)
    for (let i = 0; i < operations.length; i += MAX_BATCH_OPERATIONS) {
      const chunk = operations.slice(i, i + MAX_BATCH_OPERATIONS);
      const batch = db.batch();
      for (const op of chunk) {
        if (op.type === 'delete') {
          batch.delete(op.ref);
        } else {
          batch.update(op.ref, op.data);
        }
      }
      await batch.commit();
    }

    return {
      usernameReleased,
      deletedRoomsCount: deletedRoomIds.size,
      anonymizedMessagesCount: anonymizedPaths.size,
    };
  }

  async findByEmailWithCredentials(email: string): Promise<{
    profile: UserProfileRecord;
    passwordHash?: string;
  } | null> {
    const db = this.getFirestore();
    const normalizedEmail = email.trim().toLowerCase();
    const snap = await db
      .collection(USERS_COLLECTION)
      .where('email', '==', normalizedEmail)
      .limit(1)
      .get();

    if (snap.empty) {
      return null;
    }

    const doc = snap.docs[0];
    const data = doc.data() || {};
    return {
      profile: this.mapDocToProfile(doc.id, data),
      passwordHash:
        typeof data.passwordHash === 'string' ? data.passwordHash : undefined,
    };
  }

  async isUsernameAvailable(
    usernameLower: string,
    excludeUid?: string
  ): Promise<boolean> {
    const db = this.getFirestore();

    const usernameDoc = await db
      .collection(USERNAMES_COLLECTION)
      .doc(usernameLower)
      .get();

    if (usernameDoc.exists) {
      const ownerUid = usernameDoc.data()?.uid;
      if (!excludeUid || ownerUid !== excludeUid) {
        return false;
      }
    }

    const querySnap = await db
      .collection(USERS_COLLECTION)
      .where('usernameLower', '==', usernameLower)
      .limit(1)
      .get();

    if (!querySnap.empty) {
      const existingDoc = querySnap.docs[0];
      if (!excludeUid || existingDoc.id !== excludeUid) {
        return false;
      }
    }

    return true;
  }

  async isEmailAvailable(
    emailLower: string,
    excludeUid?: string
  ): Promise<boolean> {
    const db = this.getFirestore();
    const normalizedEmail = emailLower.trim().toLowerCase();
    const querySnap = await db
      .collection(USERS_COLLECTION)
      .where('email', '==', normalizedEmail)
      .limit(1)
      .get();

    if (!querySnap.empty) {
      const existingDoc = querySnap.docs[0];
      if (!excludeUid || existingDoc.id !== excludeUid) {
        return false;
      }
    }

    return true;
  }

  async registerManualProfile(input: {
    uid: string;
    firstName: string;
    lastName: string;
    username: string;
    usernameLower: string;
    email: string;
    avatar: string;
    passwordHash?: string;
  }): Promise<UserProfileRecord> {
    const db = this.getFirestore();
    const now = new Date().toISOString();

    const userRef = db.collection(USERS_COLLECTION).doc(input.uid);
    const usernameRef = db
      .collection(USERNAMES_COLLECTION)
      .doc(input.usernameLower);

    return db.runTransaction(async (tx) => {
      const [userSnap, usernameSnap, duplicateUsernameSnap, duplicateEmailSnap] =
        await Promise.all([
          tx.get(userRef),
          tx.get(usernameRef),
          tx.get(
            db
              .collection(USERS_COLLECTION)
              .where('usernameLower', '==', input.usernameLower)
              .limit(1)
          ),
          tx.get(
            db
              .collection(USERS_COLLECTION)
              .where('email', '==', input.email.toLowerCase())
              .limit(1)
          ),
        ]);

      if (
        !duplicateEmailSnap.empty &&
        duplicateEmailSnap.docs[0].id !== input.uid
      ) {
        throw new EmailConflictError();
      }

      if (usernameSnap.exists && usernameSnap.data()?.uid !== input.uid) {
        throw new UsernameConflictError();
      }

      if (
        !duplicateUsernameSnap.empty &&
        duplicateUsernameSnap.docs[0].id !== input.uid
      ) {
        throw new UsernameConflictError();
      }

      const previousUsernameLower = userSnap.exists
        ? (userSnap.data()?.usernameLower as string | null)
        : null;

      if (
        previousUsernameLower &&
        previousUsernameLower !== input.usernameLower
      ) {
        const oldUsernameRef = db
          .collection(USERNAMES_COLLECTION)
          .doc(previousUsernameLower);
        tx.delete(oldUsernameRef);
      }

      const createdAt =
        userSnap.exists && userSnap.data()?.createdAt
          ? String(userSnap.data()?.createdAt)
          : now;

      const record: UserProfileRecord = {
        uid: input.uid,
        firstName: input.firstName,
        lastName: input.lastName,
        username: input.username,
        usernameLower: input.usernameLower,
        email: input.email.toLowerCase(),
        avatar: input.avatar,
        provider: 'password',
        requiresUsername: false,
        createdAt,
        updatedAt: now,
      };

      const docPayload: Record<string, unknown> = { ...record };
      if (input.passwordHash) {
        docPayload.passwordHash = input.passwordHash;
      }

      tx.set(userRef, docPayload, { merge: true });
      tx.set(usernameRef, {
        uid: input.uid,
        username: input.username,
        updatedAt: now,
      });

      return record;
    });
  }

  async syncGoogleProfile(input: {
    uid: string;
    email: string;
    firstName: string;
    lastName: string;
    avatar: string;
  }): Promise<UserProfileRecord> {
    const db = this.getFirestore();
    const now = new Date().toISOString();
    const userRef = db.collection(USERS_COLLECTION).doc(input.uid);

    const existingSnap = await userRef.get();

    if (existingSnap.exists) {
      const existing = this.mapDocToProfile(
        input.uid,
        existingSnap.data() || {}
      );
      const updated: UserProfileRecord = {
        ...existing,
        email: input.email || existing.email,
        firstName: existing.firstName || input.firstName,
        lastName: existing.lastName || input.lastName,
        avatar: existing.avatar || input.avatar,
        requiresUsername: !existing.username,
        updatedAt: now,
      };
      await userRef.set(updated, { merge: true });
      return updated;
    }

    const newProfile: UserProfileRecord = {
      uid: input.uid,
      firstName: input.firstName,
      lastName: input.lastName,
      username: null,
      usernameLower: null,
      email: input.email,
      avatar: input.avatar,
      provider: 'google',
      requiresUsername: true,
      createdAt: now,
      updatedAt: now,
    };

    await userRef.set(newProfile);
    return newProfile;
  }

  async assignUniqueUsername(input: {
    uid: string;
    username: string;
    usernameLower: string;
    email: string;
    firstName?: string;
    lastName?: string;
    avatar?: string;
  }): Promise<UserProfileRecord> {
    const db = this.getFirestore();
    const now = new Date().toISOString();

    const userRef = db.collection(USERS_COLLECTION).doc(input.uid);
    const usernameRef = db
      .collection(USERNAMES_COLLECTION)
      .doc(input.usernameLower);

    return db.runTransaction(async (tx) => {
      const [userSnap, usernameSnap, duplicateQuerySnap] = await Promise.all([
        tx.get(userRef),
        tx.get(usernameRef),
        tx.get(
          db
            .collection(USERS_COLLECTION)
            .where('usernameLower', '==', input.usernameLower)
            .limit(1)
        ),
      ]);

      if (usernameSnap.exists && usernameSnap.data()?.uid !== input.uid) {
        throw new UsernameConflictError();
      }

      if (
        !duplicateQuerySnap.empty &&
        duplicateQuerySnap.docs[0].id !== input.uid
      ) {
        throw new UsernameConflictError();
      }

      const existingData = userSnap.exists ? userSnap.data() || {} : {};
      const previousUsernameLower = existingData.usernameLower as
        | string
        | null
        | undefined;

      if (
        previousUsernameLower &&
        previousUsernameLower !== input.usernameLower
      ) {
        const oldUsernameRef = db
          .collection(USERNAMES_COLLECTION)
          .doc(previousUsernameLower);
        tx.delete(oldUsernameRef);
      }

      const record: UserProfileRecord = {
        uid: input.uid,
        firstName:
          input.firstName || existingData.firstName || 'Estudiante',
        lastName: input.lastName ?? existingData.lastName ?? '',
        username: input.username,
        usernameLower: input.usernameLower,
        email: input.email || existingData.email || '',
        avatar: input.avatar || existingData.avatar || 'SM',
        provider: existingData.provider === 'password' ? 'password' : 'google',
        requiresUsername: false,
        createdAt: existingData.createdAt || now,
        updatedAt: now,
      };

      tx.set(userRef, record, { merge: true });
      tx.set(usernameRef, {
        uid: input.uid,
        username: input.username,
        updatedAt: now,
      });

      return record;
    });
  }

  async updateProfile(input: {
    uid: string;
    firstName: string;
    lastName: string;
    avatar: string;
    username: string;
    usernameLower: string;
    email: string;
  }): Promise<UserProfileRecord> {
    const db = this.getFirestore();
    const now = new Date().toISOString();
    const normalizedEmail = input.email.trim().toLowerCase();

    const userRef = db.collection(USERS_COLLECTION).doc(input.uid);
    const usernameRef = db
      .collection(USERNAMES_COLLECTION)
      .doc(input.usernameLower);

    return db.runTransaction(async (tx) => {
      const [userSnap, usernameSnap, duplicateUsernameSnap, duplicateEmailSnap] =
        await Promise.all([
          tx.get(userRef),
          tx.get(usernameRef),
          tx.get(
            db
              .collection(USERS_COLLECTION)
              .where('usernameLower', '==', input.usernameLower)
              .limit(1)
          ),
          tx.get(
            db
              .collection(USERS_COLLECTION)
              .where('email', '==', normalizedEmail)
              .limit(1)
          ),
        ]);

      if (!userSnap.exists) {
        throw new UserNotFoundError();
      }

      if (usernameSnap.exists && usernameSnap.data()?.uid !== input.uid) {
        throw new UsernameConflictError();
      }

      if (
        !duplicateUsernameSnap.empty &&
        duplicateUsernameSnap.docs[0].id !== input.uid
      ) {
        throw new UsernameConflictError();
      }

      if (
        !duplicateEmailSnap.empty &&
        duplicateEmailSnap.docs[0].id !== input.uid
      ) {
        throw new EmailConflictError(
          'Este correo ya está registrado por otro usuario. Usa un correo diferente.'
        );
      }

      const existingData = userSnap.data() || {};
      const previousUsernameLower = existingData.usernameLower as
        | string
        | null
        | undefined;

      if (
        previousUsernameLower &&
        previousUsernameLower !== input.usernameLower
      ) {
        const oldUsernameRef = db
          .collection(USERNAMES_COLLECTION)
          .doc(previousUsernameLower);
        tx.delete(oldUsernameRef);
      }

      const record: UserProfileRecord = {
        uid: input.uid,
        firstName: input.firstName,
        lastName: input.lastName,
        username: input.username,
        usernameLower: input.usernameLower,
        email: normalizedEmail,
        avatar: input.avatar,
        provider: existingData.provider === 'google' ? 'google' : 'password',
        requiresUsername: false,
        createdAt:
          typeof existingData.createdAt === 'string'
            ? existingData.createdAt
            : now,
        updatedAt: now,
      };

      tx.set(userRef, record, { merge: true });
      tx.set(usernameRef, {
        uid: input.uid,
        username: input.username,
        updatedAt: now,
      });

      return record;
    });
  }

  private mapDocToProfile(
    uid: string,
    data: FirebaseFirestore.DocumentData
  ): UserProfileRecord {
    const username =
      typeof data.username === 'string' && data.username.trim().length > 0
        ? data.username.trim()
        : null;
    return {
      uid,
      firstName: typeof data.firstName === 'string' ? data.firstName : '',
      lastName: typeof data.lastName === 'string' ? data.lastName : '',
      username,
      usernameLower: username ? username.toLowerCase() : null,
      email: typeof data.email === 'string' ? data.email : '',
      avatar: typeof data.avatar === 'string' ? data.avatar : 'SM',
      provider: data.provider === 'google' ? 'google' : 'password',
      requiresUsername: !username,
      createdAt:
        typeof data.createdAt === 'string'
          ? data.createdAt
          : new Date().toISOString(),
      updatedAt:
        typeof data.updatedAt === 'string'
          ? data.updatedAt
          : new Date().toISOString(),
    };
  }
}

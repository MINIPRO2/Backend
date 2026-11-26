import { initFirebase } from '../config/firebase';

export interface Sprint0StatusRecord {
  id: string;
  appName: string;
  message: string;
  accessibilityTarget: string;
  activeRoomsCount: number;
  updatedAt: string;
}

const COLLECTION_NAME = 'system_status';
const DOCUMENT_ID = 'sprint0';
const DEFAULT_STATUS_MESSAGE =
  'Conexión activa: Este dato proviene en tiempo real de Cloud Firestore a través de la API.';

function normalizeStatusMessage(rawMessage: unknown): string {
  if (
    typeof rawMessage !== 'string' ||
    !rawMessage.trim() ||
    /sprint\s*\d+|end-to-end/i.test(rawMessage)
  ) {
    return DEFAULT_STATUS_MESSAGE;
  }
  return rawMessage;
}

/**
 * Capa de Acceso a Datos (Repository):
 * Encapsula todas las lecturas y escrituras hacia Cloud Firestore.
 */
export class Sprint0Repository {
  async getOrCreateStatusDocument(): Promise<{
    source: string;
    record: Sprint0StatusRecord;
  }> {
    const { db, error } = initFirebase();

    if (!db || error) {
      throw new Error(
        error ||
          'No fue posible conectar con Cloud Firestore. Verifica las credenciales en las variables de entorno del servidor.'
      );
    }

    const docRef = db.collection(COLLECTION_NAME).doc(DOCUMENT_ID);
    const snapshot = await docRef.get();

    if (!snapshot.exists) {
      const initialData: Omit<Sprint0StatusRecord, 'id'> = {
        appName: 'StudyRoom - Salón de Estudio Colaborativo',
        message: DEFAULT_STATUS_MESSAGE,
        accessibilityTarget: 'WCAG 2.2 Nivel AA',
        activeRoomsCount: 3,
        updatedAt: new Date().toISOString(),
      };

      await docRef.set(initialData);

      return {
        source: 'Cloud Firestore',
        record: {
          id: 'status',
          ...initialData,
        },
      };
    }

    const docData = snapshot.data() || {};

    return {
      source: 'Cloud Firestore',
      record: {
        id: 'status',
        appName:
          docData.appName ?? 'StudyRoom - Salón de Estudio Colaborativo',
        message: normalizeStatusMessage(docData.message),
        accessibilityTarget:
          docData.accessibilityTarget ?? 'WCAG 2.2 Nivel AA',
        activeRoomsCount:
          typeof docData.activeRoomsCount === 'number'
            ? docData.activeRoomsCount
            : 1,
        updatedAt: docData.updatedAt ?? new Date().toISOString(),
      },
    };
  }
}

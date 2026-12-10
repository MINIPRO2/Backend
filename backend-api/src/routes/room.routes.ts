import { Router, Response } from 'express';
import {
  AuthenticatedRequest,
  verifyAuthToken,
} from '../middlewares/auth.middleware';
import {
  RoomForbiddenError,
  RoomNotFoundError,
  RoomService,
} from '../services/room.service';
import { ValidationError } from '../services/user.service';

const router = Router();
const roomService = new RoomService();

function handleRoomError(err: unknown, res: Response) {
  if (err instanceof ValidationError) {
    return res.status(400).json({
      ok: false,
      field: err.field,
      error: err.message,
    });
  }

  if (err instanceof RoomForbiddenError) {
    return res.status(403).json({
      ok: false,
      error: err.message,
    });
  }

  if (err instanceof RoomNotFoundError) {
    return res.status(404).json({
      ok: false,
      error: err.message,
    });
  }

  console.error('[backend-api] Error en rutas de salas:', err);
  return res.status(500).json({
    ok: false,
    error:
      'Ocurrió un inconveniente en el servidor al gestionar las salas. Inténtalo de nuevo en unos segundos.',
  });
}

/**
 * POST /api/rooms
 * Ruta privada (US-06): Crea una nueva sala de estudio y asigna al usuario autenticado como anfitrión.
 */
router.post(
  '/',
  verifyAuthToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const room = await roomService.createRoom({
        hostId: req.user!.uid,
        fallbackName: req.user!.name,
        fallbackEmail: req.user!.email,
        body: req.body || {},
      });

      return res.status(201).json({
        ok: true,
        message: 'Sala creada correctamente.',
        data: room,
      });
    } catch (err) {
      return handleRoomError(err, res);
    }
  }
);

/**
 * GET /api/rooms
 * Ruta privada (US-06 y US-08): Lista las salas donde el usuario es anfitrión
 * (hostId == uid) y aquellas a las que se ha unido (participantIds contiene uid).
 */
router.get(
  '/',
  verifyAuthToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const rooms = await roomService.listMyRooms(req.user!.uid);

      return res.status(200).json({
        ok: true,
        data: rooms,
      });
    } catch (err) {
      return handleRoomError(err, res);
    }
  }
);

/**
 * GET /api/rooms/joined
 * Ruta privada (US-08): Lista únicamente las salas a las que el usuario se ha unido como invitado.
 */
router.get(
  '/joined',
  verifyAuthToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const rooms = await roomService.listJoinedRooms(req.user!.uid);

      return res.status(200).json({
        ok: true,
        data: rooms,
      });
    } catch (err) {
      return handleRoomError(err, res);
    }
  }
);

/**
 * POST /api/rooms/:id/join
 * Ruta privada (US-08): Valida que la sala exista, registra al usuario en participantIds
 * si no es el anfitrión y retorna los detalles de la sala.
 */
router.post(
  '/:id/join',
  verifyAuthToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { room, isHost, members } = await roomService.joinRoom(
        req.params.id,
        req.user!.uid
      );

      return res.status(200).json({
        ok: true,
        isHost,
        data: room,
        members,
      });
    } catch (err) {
      return handleRoomError(err, res);
    }
  }
);

/**
 * GET /api/rooms/:id/messages
 * Ruta privada (US-11): Devuelve el historial paginado de mensajes de la sala en orden cronológico ascendente.
 */
router.get(
  '/:id/messages',
  verifyAuthToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { data, hasMore } = await roomService.getRoomMessages({
        roomId: req.params.id,
        limit: req.query.limit,
        before: req.query.before,
      });

      return res.status(200).json({
        ok: true,
        data,
        hasMore,
      });
    } catch (err) {
      return handleRoomError(err, res);
    }
  }
);

/**
 * GET /api/rooms/:id
 * Ruta privada (US-06): Obtiene el detalle de una sala por su ID (404 si no existe).
 */
router.get(
  '/:id',
  verifyAuthToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const room = await roomService.getRoomById(req.params.id);
      const members = await roomService.getRoomMembers(room);

      return res.status(200).json({
        ok: true,
        isHost: room.hostId === req.user!.uid,
        data: room,
        members,
      });
    } catch (err) {
      return handleRoomError(err, res);
    }
  }
);

/**
 * PATCH /api/rooms/:id
 * Ruta privada (US-07): Edita el nombre de la sala (solo permitido para el anfitrión; HTTP 403 si no coincide).
 */
router.patch(
  '/:id',
  verifyAuthToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const room = await roomService.updateRoom({
        roomId: req.params.id,
        userId: req.user!.uid,
        body: req.body || {},
      });

      return res.status(200).json({
        ok: true,
        message: 'Sala actualizada correctamente.',
        data: room,
      });
    } catch (err) {
      return handleRoomError(err, res);
    }
  }
);

/**
 * DELETE /api/rooms/:id
 * Ruta privada (US-07): Elimina la sala y sus mensajes (solo permitido para el anfitrión; HTTP 403 si no coincide).
 */
router.delete(
  '/:id',
  verifyAuthToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { deletedMessagesCount } = await roomService.deleteRoom({
        roomId: req.params.id,
        userId: req.user!.uid,
      });

      return res.status(200).json({
        ok: true,
        message: 'Sala eliminada correctamente.',
        deletedMessagesCount,
      });
    } catch (err) {
      return handleRoomError(err, res);
    }
  }
);

export default router;

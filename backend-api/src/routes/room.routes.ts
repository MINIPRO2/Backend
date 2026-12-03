import { Router, Response } from 'express';
import {
  AuthenticatedRequest,
  verifyAuthToken,
} from '../middlewares/auth.middleware';
import { RoomNotFoundError, RoomService } from '../services/room.service';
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

  if (err instanceof RoomNotFoundError) {
    return res.status(404).json({
      ok: false,
      error: err.message,
    });
  }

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
 * Ruta privada (US-06): Lista únicamente las salas creadas por el usuario autenticado (más recientes primero).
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
 * GET /api/rooms/:id
 * Ruta privada (US-06): Obtiene el detalle de una sala por su ID (404 si no existe).
 */
router.get(
  '/:id',
  verifyAuthToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const room = await roomService.getRoomById(req.params.id);

      return res.status(200).json({
        ok: true,
        isHost: room.hostId === req.user!.uid,
        data: room,
      });
    } catch (err) {
      return handleRoomError(err, res);
    }
  }
);

export default router;

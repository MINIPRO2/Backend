import { Router, Request, Response } from 'express';
import { Sprint0Service } from '../services/sprint0.service';

const router = Router();
const sprint0Service = new Sprint0Service();

/**
 * Capa de Rutas (Routes):
 * Recibe la petición HTTP, invoca la capa de lógica (Service) y maneja errores con mensajes claros.
 */
router.get('/status', async (_req: Request, res: Response) => {
  try {
    const result = await sprint0Service.obtenerEstadoBaseTecnica();
    return res.status(200).json(result);
  } catch (err) {
    console.error('[backend-api] Error al consultar Cloud Firestore:', err);
    return res.status(500).json({
      ok: false,
      error:
        'No fue posible consultar el estado de conexión con Cloud Firestore en este momento. Inténtalo de nuevo.',
    });
  }
});

export default router;

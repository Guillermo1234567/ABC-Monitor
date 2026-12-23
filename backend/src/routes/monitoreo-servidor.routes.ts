import { Router } from "express";
import { verificarAdministrador, verificarToken } from "../middlewares/auth.middleware";
import {
    historial,
    listar,
    obtener,
    verificar
} from "../controllers/monitoreo-servidor.controller";

const router = Router();

router.use(verificarToken);
router.get("/", listar);
router.get("/:id/historial", historial);
router.get("/:id", obtener);
router.post("/:id/verificar", verificarAdministrador, verificar);

export default router;

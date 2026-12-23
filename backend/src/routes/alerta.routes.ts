import { Router } from "express";
import { verificarAdministrador, verificarToken } from "../middlewares/auth.middleware";
import {
    atender,
    listar,
    obtener,
    resumen
} from "../controllers/alerta.controller";

const router = Router();

router.use(verificarToken);
router.get("/", listar);
router.get("/resumen", resumen);
router.get("/:id", obtener);
router.patch("/:id/atender", verificarAdministrador, atender);

export default router;

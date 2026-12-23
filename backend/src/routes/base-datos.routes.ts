import { Router } from "express";
import { verificarAdministrador, verificarToken } from "../middlewares/auth.middleware";
import {
    listar,
    obtener,
    registrar,
    actualizar,
    cambiarEstado
} from "../controllers/base-datos.controller";

const router = Router();

router.use(verificarToken);
router.get("/", listar);
router.get("/:id", obtener);
router.post("/", verificarAdministrador, registrar);
router.put("/:id", verificarAdministrador, actualizar);
router.patch("/:id/estado", verificarAdministrador, cambiarEstado);

export default router;

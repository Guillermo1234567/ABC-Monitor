import { Router } from "express";
import { crear, detalle, listar, resumen } from "../controllers/reporte.controller";
import { verificarAdministrador, verificarToken } from "../middlewares/auth.middleware";

const router = Router();
router.use(verificarToken);
router.get("/", listar);
router.get("/resumen", resumen);
router.get("/:id", detalle);
router.post("/", verificarAdministrador, crear);

export default router;

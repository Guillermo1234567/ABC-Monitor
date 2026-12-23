import { Router } from "express";
import { listar, resumen } from "../controllers/historial.controller";
import { verificarToken } from "../middlewares/auth.middleware";

const router = Router();

router.use(verificarToken);

router.get("/", listar);
router.get("/resumen", resumen);

export default router;

import { Router } from "express";
import { verificarToken } from "../middlewares/auth.middleware";
import { obtenerRendimientoDashboard, obtenerResumenDashboard } from "../services/dashboard.service";

const router = Router();
router.use(verificarToken);

router.get("/resumen", async (_req, res) => {
    try {
        res.json(await obtenerResumenDashboard());
    } catch {
        res.status(500).json({ mensaje: "No se pudo consultar el resumen del dashboard." });
    }
});

router.get("/rendimiento", async (req, res) => {
    const periodo = req.query.periodo ?? "24";
    if (periodo !== "24" && periodo !== "7") {
        res.status(400).json({ mensaje: "El periodo debe ser 24 horas o 7 días." });
        return;
    }
    try {
        res.json(await obtenerRendimientoDashboard(periodo));
    } catch {
        res.status(500).json({ mensaje: "No se pudo consultar el rendimiento." });
    }
});

export default router;

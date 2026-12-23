import { Router } from "express";
import { login } from "../controllers/auth.controller";
import { cerrarSesion, verificarToken } from "../middlewares/auth.middleware";
import { limitarLogin } from "../middlewares/login.middleware";

const router = Router();

router.post("/login", limitarLogin, login);
router.post("/logout", cerrarSesion);

router.get("/perfil", verificarToken, (_req, res) => {
    res.json({
        mensaje: "Sesión válida",
        usuario: res.locals.usuario
    });
});

export default router;

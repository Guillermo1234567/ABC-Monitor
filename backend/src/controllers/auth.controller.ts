import { Request, Response } from "express";
import { autenticarUsuario } from "../services/auth.service";
import { cookieSesion, opcionesCookie } from "../middlewares/auth.middleware";

export async function login(
    req: Request,
    res: Response
): Promise<void> {
    try {
        const { correo, contrasena } = req.body ?? {};

        if (
            typeof correo !== "string" ||
            typeof contrasena !== "string" ||
            !correo.trim() ||
            !contrasena ||
            correo.trim().length > 150 ||
            Buffer.byteLength(contrasena, "utf8") > 72
        ) {
            res.status(400).json({
                mensaje: "Ingrese su correo y contraseña"
            });

            return;
        }

        const resultado = await autenticarUsuario(
            correo.trim().toLowerCase(),
            contrasena
        );

        if (!resultado) {
            res.status(401).json({
                mensaje: "Credenciales incorrectas"
            });

            return;
        }

        res.cookie(cookieSesion, resultado.token, {
            ...opcionesCookie(req),
            expires: new Date(resultado.vence)
        }).set("Cache-Control", "no-store").status(200).json({
            mensaje: "Inicio de sesión exitoso",
            usuario: resultado.usuario
        });
    } catch (error) {
        console.error("Error de autenticación:", error);

        res.status(500).json({
            mensaje: "Error interno del servidor"
        });
    }
}

import { Request, Response, NextFunction } from "express";
import { RowDataPacket } from "mysql2";
import jwt from "jsonwebtoken";
import pool from "../config/database";
import { revocarSesion, sesionVigente } from "../services/sesion.service";
import { esQA, rutaApi } from "../config/ambiente";

export const origenesFrontend = esQA ? ["http://127.0.0.1:5502"] : [
    "http://127.0.0.1:8080",
    "http://localhost:8080",
    "http://127.0.0.1:5501"
];
export const cookieSesion = esQA ? "abc_sesion_qa" : "abc_sesion";

export function opcionesCookie(req: Request) {
    return { httpOnly: true, sameSite: "strict" as const, path: rutaApi, secure: req.secure };
}

function leerCookie(req: Request) {
    const prefijo = cookieSesion + "=";
    return req.headers.cookie?.split(";").map(valor => valor.trim())
        .find(valor => valor.startsWith(prefijo))?.slice(prefijo.length);
}

function leerSesion(token?: string) {
    if (!token || !process.env.JWT_SECRET) return null;
    try {
        const datos = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
        if (typeof datos === "string" || !Number.isSafeInteger(datos.idUsuario) ||
            typeof datos.jti !== "string" || !sesionVigente(datos.jti, datos.idUsuario)) return null;
        return { id: datos.jti, usuario: datos.idUsuario as number, rol: datos.rol };
    } catch {
        return null;
    }
}

function tokenBearer(req: Request) {
    return req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : undefined;
}

export function protegerOrigen(req: Request, res: Response, next: NextFunction) {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        next();
        return;
    }
    const origen = req.get("Origin");
    if ((origen && !origenesFrontend.includes(origen)) || (!origen && leerCookie(req))) {
        res.status(403).json({ mensaje: "Origen no permitido." });
        return;
    }
    next();
}

export async function verificarToken(req: Request, res: Response, next: NextFunction) {
    res.set("Cache-Control", "no-store");
    const sesion = leerSesion(tokenBearer(req) ?? leerCookie(req));
    if (!sesion) {
        res.status(401).json({ mensaje: "Sesión inválida o expirada." });
        return;
    }
    if (sesion.rol !== "Administrador" && sesion.rol !== "Operador") {
        res.status(403).json({ mensaje: "Rol no autorizado." });
        return;
    }

    try {
        const [[usuario]] = await pool.execute<RowDataPacket[]>(
            "SELECT idUsuario, nombre, correo, rol, estado FROM usuario WHERE idUsuario = ?",
            [sesion.usuario]
        );
        if (usuario?.estado !== "Activo" || usuario.rol !== sesion.rol || !sesionVigente(sesion.id, sesion.usuario)) {
            revocarSesion(sesion.id);
            res.status(401).json({ mensaje: "La sesión ya no está vigente." });
            return;
        }
        const { idUsuario, nombre, correo, rol } = usuario;
        res.locals.usuario = { idUsuario, nombre, correo, rol };
        next();
    } catch {
        res.status(503).json({ mensaje: "No se pudo verificar la sesión temporalmente." });
    }
}

export function cerrarSesion(req: Request, res: Response) {
    for (const token of [tokenBearer(req), leerCookie(req)]) {
        const sesion = leerSesion(token);
        if (sesion) revocarSesion(sesion.id);
    }
    res.clearCookie(cookieSesion, opcionesCookie(req)).status(204).end();
}

export function verificarAdministrador(_req: Request, res: Response, next: NextFunction) {
    if (res.locals.usuario?.rol !== "Administrador") {
        res.status(403).json({ mensaje: "No tienes permisos para realizar esta operación." });
        return;
    }
    next();
}

import { randomUUID } from "node:crypto";
import jwt, { SignOptions } from "jsonwebtoken";

const sesiones = new Map<string, { usuario: number; vence: number }>();
let siguienteLimpieza = 0;

export function emitirSesion(idUsuario: number, rol: string) {
    const secreto = process.env.JWT_SECRET;
    if (!secreto) throw new Error("JWT_SECRET no configurado");
    const ahora = Date.now();
    if (ahora >= siguienteLimpieza || sesiones.size >= 10000) {
        for (const [id, sesion] of sesiones) if (sesion.vence <= ahora) sesiones.delete(id);
        siguienteLimpieza = ahora + 60000;
    }
    if (sesiones.size >= 10000) throw new Error("Capacidad de sesiones agotada");
    const id = randomUUID();
    const token = jwt.sign({ idUsuario, rol }, secreto, {
        algorithm: "HS256",
        jwtid: id,
        expiresIn: (process.env.JWT_EXPIRES_IN || "8h") as SignOptions["expiresIn"]
    });
    const datos = jwt.decode(token);
    if (!datos || typeof datos === "string" || !datos.exp) throw new Error("Sesión sin expiración");
    const vence = datos.exp * 1000;
    sesiones.set(id, { usuario: idUsuario, vence });
    return { token, vence };
}

export function sesionVigente(id: string, usuario: number) {
    const sesion = sesiones.get(id);
    return sesion?.usuario === usuario && sesion.vence > Date.now();
}

export function revocarSesion(id: string) {
    sesiones.delete(id);
}

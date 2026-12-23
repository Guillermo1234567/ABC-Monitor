import { Request, Response, NextFunction } from "express";

const ventana = 15 * 60 * 1000;
const intentos = new Map<string, { cantidad: number; vence: number }>();
let siguienteLimpieza = 0;

export function limitarLogin(req: Request, res: Response, next: NextFunction) {
    const ahora = Date.now();
    if (ahora >= siguienteLimpieza) {
        for (const [clave, dato] of intentos) if (dato.vence <= ahora) intentos.delete(clave);
        siguienteLimpieza = ahora + 60000;
    }
    const correo = typeof req.body?.correo === "string" ? req.body.correo.trim().toLowerCase() : "";
    const claves: [string, number][] = [[`ip:${req.ip}`, 20]];
    if (correo && correo.length <= 150) claves.push([`cuenta:${correo}`, 5]);
    for (const [clave, maximo] of claves) {
        const dato = intentos.get(clave);
        if (dato && dato.vence > ahora && dato.cantidad >= maximo) {
            res.set("Retry-After", String(Math.ceil((dato.vence - ahora) / 1000)));
            res.status(429).json({ mensaje: "Demasiados intentos. Intente más tarde." });
            return;
        }
    }
    if (intentos.size + claves.length > 20000) {
        res.set("Retry-After", "60");
        res.status(429).json({ mensaje: "Demasiados intentos. Intente más tarde." });
        return;
    }
    for (const [clave] of claves) {
        const dato = intentos.get(clave);
        if (dato && dato.vence > ahora) dato.cantidad++;
        else intentos.set(clave, { cantidad: 1, vence: ahora + ventana });
    }
    res.on("finish", () => {
        if (res.statusCode === 200 && correo) intentos.delete(`cuenta:${correo}`);
    });
    next();
}

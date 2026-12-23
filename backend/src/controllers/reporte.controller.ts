import { Request, Response } from "express";
import { NuevoReporte, tiposReporte, tiposRecursoReporte } from "../models/reporte.model";
import { generarReporte, listarReportes, obtenerReporte, resumirReportes } from "../services/reporte.service";

class SolicitudInvalida extends Error {}

function texto(valor: unknown, campo: string, maximo: number) {
    if (typeof valor !== "string" || !valor.trim() || valor.trim().length > maximo) {
        throw new SolicitudInvalida(`${campo} debe contener entre 1 y ${maximo} caracteres.`);
    }
    return valor.trim();
}

function opcion<T extends string>(valor: unknown, opciones: readonly T[], campo: string): T {
    const resultado = opciones.find(elemento => elemento === valor);
    if (!resultado) throw new SolicitudInvalida(`${campo} no válido.`);
    return resultado;
}

function entero(valor: unknown, maximo: number, campo: string) {
    const cadena = texto(valor, campo, 16);
    const numero = Number(cadena);
    if (!/^\d+$/.test(cadena) || !Number.isSafeInteger(numero) || numero < 1 || numero > maximo) {
        throw new SolicitudInvalida(`${campo} no válido.`);
    }
    return numero;
}

function fecha(valor: unknown, campo: string) {
    const cadena = texto(valor, campo, 10);
    const utc = new Date(`${cadena}T00:00:00Z`);
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(cadena) || !Number.isFinite(utc.getTime()) ||
        utc.toISOString().slice(0, 10) !== cadena || cadena === "9999-12-31") {
        throw new SolicitudInvalida(`${campo} debe ser una fecha válida en formato AAAA-MM-DD.`);
    }
    return cadena;
}

export function validarNuevoReporte(body: unknown): NuevoReporte {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new SolicitudInvalida("Completa los datos del reporte.");
    }
    const campos = body as Record<string, unknown>;
    const titulo = texto(campos.titulo, "El título", 150);
    const tipoReporte = opcion(campos.tipoReporte, tiposReporte, "Tipo de reporte");
    const tipoRecurso = opcion(campos.tipoRecurso, tiposRecursoReporte, "Tipo de recurso");
    const fechaInicio = fecha(campos.fechaInicio, "La fecha inicial");
    const fechaFin = fecha(campos.fechaFin, "La fecha final");
    const dias = (Date.parse(fechaFin) - Date.parse(fechaInicio)) / 86400000 + 1;
    if (dias < 1) throw new SolicitudInvalida("La fecha final debe ser igual o posterior a la inicial.");
    if (tipoReporte === "Diario" && dias !== 1) throw new SolicitudInvalida("El reporte diario abarca un día.");
    if (tipoReporte === "Semanal" && dias !== 7) throw new SolicitudInvalida("El reporte semanal abarca siete días.");
    if (tipoReporte === "Mensual" && fechaInicio !== `${fechaFin.slice(0, 7)}-01`) {
        throw new SolicitudInvalida("El reporte mensual debe comenzar el primer día del mes seleccionado.");
    }
    return { titulo, tipoReporte, tipoRecurso, fechaInicio, fechaFin };
}

function responderError(res: Response, error: unknown) {
    if (error instanceof SolicitudInvalida) {
        res.status(400).json({ mensaje: error.message });
        return;
    }
    console.error("Error en reportes:", (error as { code?: string }).code);
    res.status(500).json({ mensaje: "No se pudo completar la operación de reportes." });
}

export async function listar(req: Request, res: Response) {
    try {
        const { tipoReporte, tipoRecurso, busqueda, pagina, limite } = req.query;
        const filtros = {
            tipoReporte: tipoReporte === undefined ? undefined : opcion(tipoReporte, tiposReporte, "Tipo de reporte"),
            tipoRecurso: tipoRecurso === undefined ? undefined : opcion(tipoRecurso, tiposRecursoReporte, "Tipo de recurso"),
            busqueda: busqueda === undefined ? undefined : texto(busqueda, "La búsqueda", 100)
        };
        res.json(await listarReportes(filtros,
            pagina === undefined ? 1 : entero(pagina, Number.MAX_SAFE_INTEGER, "Página"),
            limite === undefined ? 10 : entero(limite, 100, "Límite")));
    } catch (error) {
        responderError(res, error);
    }
}

export async function resumen(_req: Request, res: Response) {
    try {
        res.json(await resumirReportes());
    } catch (error) {
        responderError(res, error);
    }
}

export async function detalle(req: Request, res: Response) {
    try {
        const id = texto(req.params.id, "Identificador", 19);
        if (!/^[1-9]\d*$/.test(id) || BigInt(id) > 9223372036854775807n) {
            throw new SolicitudInvalida("Identificador no válido.");
        }
        const reporte = await obtenerReporte(id);
        if (!reporte) {
            res.status(404).json({ mensaje: "Reporte no encontrado." });
            return;
        }
        res.json(reporte);
    } catch (error) {
        responderError(res, error);
    }
}

export async function crear(req: Request, res: Response) {
    try {
        const idUsuario = res.locals.usuario?.idUsuario;
        if (!Number.isInteger(idUsuario) || idUsuario < 1 || idUsuario > 2147483647) {
            res.status(403).json({ mensaje: "La sesión no identifica a un administrador válido." });
            return;
        }
        const reporte = await generarReporte(validarNuevoReporte(req.body), idUsuario);
        if (!reporte) {
            res.status(403).json({ mensaje: "Se requiere un administrador activo para generar reportes." });
            return;
        }
        res.status(201).json(reporte);
    } catch (error) {
        responderError(res, error);
    }
}

import { Request, Response } from "express";
import { FiltrosHistorial } from "../models/historial.model";
import { listarHistorial, resumirHistorial } from "../services/historial.service";

function leerConsulta(consulta: Request["query"], paginado: boolean) {
    const parametros = new Set([
        "tipoRecurso", "idRecurso", "disponibilidad", "fechaDesde", "fechaHasta", "busqueda",
        ...(paginado ? ["pagina", "limite"] : [])
    ]);
    for (const [clave, valor] of Object.entries(consulta)) {
        if (!parametros.has(clave) || typeof valor !== "string") {
            throw new Error(`Parámetro inválido: ${clave}`);
        }
    }

    function texto(clave: string) {
        return (consulta[clave] as string | undefined)?.trim();
    }

    function entero(clave: string, maximo: number) {
        const valor = texto(clave);
        if (valor === undefined) return undefined;
        const numero = Number(valor);
        if (!/^\d+$/.test(valor) || numero < 1 || numero > maximo) {
            throw new Error(`${clave} debe ser un entero entre 1 y ${maximo}`);
        }
        return numero;
    }

    function fecha(clave: string) {
        const valor = texto(clave);
        if (valor === undefined) return undefined;
        const fechaUTC = new Date(`${valor}T00:00:00Z`);
        if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(valor) ||
            !Number.isFinite(fechaUTC.getTime()) || fechaUTC.toISOString().slice(0, 10) !== valor) {
            throw new Error(`${clave} debe ser una fecha válida en formato AAAA-MM-DD`);
        }
        return valor;
    }

    const tipoRecurso = texto("tipoRecurso");
    const disponibilidad = texto("disponibilidad");
    const idRecurso = entero("idRecurso", 2147483647);
    const fechaDesde = fecha("fechaDesde");
    const fechaHasta = fecha("fechaHasta");
    const busqueda = texto("busqueda");

    if (tipoRecurso !== undefined && tipoRecurso !== "Servidor" && tipoRecurso !== "Base de datos") {
        throw new Error("Tipo de recurso inválido");
    }
    if (idRecurso !== undefined && !tipoRecurso) {
        throw new Error("Selecciona un tipo para filtrar por recurso específico");
    }
    if (disponibilidad !== undefined && disponibilidad !== "Disponible" &&
        disponibilidad !== "No disponible" && disponibilidad !== "Sin verificar") {
        throw new Error("Disponibilidad inválida");
    }
    if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
        throw new Error("La fecha inicial no puede ser posterior a la final");
    }
    if (busqueda && busqueda.length > 100) {
        throw new Error("La búsqueda admite hasta 100 caracteres");
    }

    const filtros: FiltrosHistorial = {
        tipoRecurso, idRecurso, disponibilidad, fechaDesde, fechaHasta, busqueda: busqueda || undefined
    };
    return { filtros, pagina: entero("pagina", Number.MAX_SAFE_INTEGER) ?? 1, limite: entero("limite", 100) ?? 10 };
}

async function consultar(req: Request, res: Response, paginado: boolean) {
    let consulta: ReturnType<typeof leerConsulta>;
    try {
        consulta = leerConsulta(req.query, paginado);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    try {
        const { filtros, pagina, limite } = consulta;
        const resultado = paginado
            ? await listarHistorial(filtros, pagina, limite)
            : await resumirHistorial(filtros);
        res.json(resultado);
    } catch (error) {
        console.error("Error al consultar historial:", (error as { code?: string }).code);
        res.status(500).json({ mensaje: "No se pudo consultar el historial de monitoreo." });
    }
}

export function listar(req: Request, res: Response) {
    return consultar(req, res, true);
}

export function resumen(req: Request, res: Response) {
    return consultar(req, res, false);
}

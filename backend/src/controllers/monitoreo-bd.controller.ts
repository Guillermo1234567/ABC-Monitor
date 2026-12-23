import { Request, Response } from "express";
import {
    ErrorMonitoreoBD,
    listarMonitoreoBasesDatos,
    obtenerHistorialBaseDatos,
    obtenerMonitoreoBaseDatos,
    verificarBaseDatos
} from "../services/monitoreo-bd.service";

function validarEntero(
    valor: unknown,
    nombre: string,
    minimo: number,
    maximo?: number
) {
    if (typeof valor !== "string" || !/^\d+$/.test(valor)) {
        throw new Error(`${nombre} inválido`);
    }

    const numero = Number(valor);

    if (
        !Number.isSafeInteger(numero) ||
        numero < minimo ||
        (maximo != null && numero > maximo)
    ) {
        throw new Error(`${nombre} inválido`);
    }

    return numero;
}

function manejarError(res: Response, error: unknown) {
    if (error instanceof ErrorMonitoreoBD) {
        res.status(error.estadoHTTP).json({ mensaje: error.message });
        return;
    }

    console.error(error);
    res.status(500).json({ mensaje: "Error interno del servidor" });
}

export async function listar(_req: Request, res: Response) {
    try {
        const basesDatos = await listarMonitoreoBasesDatos();
        res.json(basesDatos);
    } catch (error) {
        manejarError(res, error);
    }
}

export async function obtener(req: Request, res: Response) {
    let id: number;

    try {
        id = validarEntero(req.params.id, "ID", 1);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    try {
        const baseDatos = await obtenerMonitoreoBaseDatos(id);

        if (!baseDatos) {
            res.status(404).json({ mensaje: "Base de datos no encontrada" });
            return;
        }

        res.json(baseDatos);
    } catch (error) {
        manejarError(res, error);
    }
}

export async function historial(req: Request, res: Response) {
    let id: number;
    let pagina: number;
    let limite: number;

    try {
        id = validarEntero(req.params.id, "ID", 1);
        pagina = req.query.pagina == null
            ? 1
            : validarEntero(req.query.pagina, "Página", 1);
        limite = req.query.limite == null
            ? 50
            : validarEntero(req.query.limite, "Límite", 1, 200);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    try {
        const resultado = await obtenerHistorialBaseDatos(
            id,
            limite,
            (pagina - 1) * limite
        );
        res.json({
            registros: resultado.registros,
            paginacion: {
                pagina,
                limite,
                total: resultado.total,
                totalPaginas: Math.ceil(resultado.total / limite)
            }
        });
    } catch (error) {
        manejarError(res, error);
    }
}

export async function verificar(req: Request, res: Response) {
    let id: number;

    try {
        id = validarEntero(req.params.id, "ID", 1);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    try {
        const medicion = await verificarBaseDatos(id);
        res.status(201).json({
            mensaje: "Verificación de MySQL completada correctamente",
            medicion
        });
    } catch (error) {
        manejarError(res, error);
    }
}

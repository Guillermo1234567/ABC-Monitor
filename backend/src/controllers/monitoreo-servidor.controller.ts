import { Request, Response } from "express";
import {
    ErrorMonitoreo,
    listarMonitoreoServidores,
    obtenerHistorialServidor,
    obtenerMonitoreoServidor,
    verificarServidor
} from "../services/monitoreo-servidor.service";

function valorSimple(valor: unknown) {
    return typeof valor === "string" ? valor : null;
}

function validarEntero(
    valor: unknown,
    nombre: string,
    minimo: number,
    maximo?: number
) {
    const texto = valorSimple(valor);

    if (!texto || !/^\d+$/.test(texto)) {
        throw new Error(`${nombre} inválido`);
    }

    const numero = Number(texto);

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
    if (error instanceof ErrorMonitoreo) {
        res.status(error.estadoHTTP).json({ mensaje: error.message });
        return;
    }

    console.error(error);
    res.status(500).json({ mensaje: "Error interno del servidor" });
}

export async function listar(_req: Request, res: Response) {
    try {
        const servidores = await listarMonitoreoServidores();
        res.json(servidores);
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
        const servidor = await obtenerMonitoreoServidor(id);

        if (!servidor) {
            res.status(404).json({ mensaje: "Servidor no encontrado" });
            return;
        }

        res.json(servidor);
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
        const desplazamiento = (pagina - 1) * limite;
        const resultado = await obtenerHistorialServidor(
            id,
            limite,
            desplazamiento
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
        const medicion = await verificarServidor(id);
        res.status(201).json({
            mensaje: "Verificación completada correctamente",
            medicion
        });
    } catch (error) {
        manejarError(res, error);
    }
}

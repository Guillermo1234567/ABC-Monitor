import { Request, Response } from "express";
import {
    EstadoAlerta,
    SeveridadAlerta,
    TipoRecursoAlerta
} from "../models/alerta.model";
import {
    atenderAlerta,
    listarAlertas,
    obtenerAlerta,
    obtenerResumenAlertas
} from "../services/alerta.service";

function valorSimple(valor: unknown) {
    return typeof valor === "string" ? valor.trim() : "";
}

function entero(
    valor: unknown,
    nombre: string,
    minimo: number,
    maximo?: number
) {
    const texto = valorSimple(valor);

    if (!/^\d+$/.test(texto)) {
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
    const estadoHTTP = (error as { estadoHTTP?: number }).estadoHTTP;

    if (estadoHTTP) {
        res.status(estadoHTTP).json({ mensaje: (error as Error).message });
        return;
    }

    console.error(error);
    res.status(500).json({ mensaje: "Error interno del servidor" });
}

export async function listar(req: Request, res: Response) {
    let pagina: number;
    let limite: number;

    try {
        pagina = req.query.pagina == null
            ? 1
            : entero(req.query.pagina, "Página", 1);
        limite = req.query.limite == null
            ? 50
            : entero(req.query.limite, "Límite", 1, 200);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    const severidad = valorSimple(req.query.severidad);
    const estado = valorSimple(req.query.estado);
    const tipoRecurso = valorSimple(req.query.tipoRecurso);

    if (severidad && !["Alta", "Media", "Baja"].includes(severidad)) {
        res.status(400).json({ mensaje: "Severidad inválida" });
        return;
    }

    if (estado && !["Activa", "Atendida"].includes(estado)) {
        res.status(400).json({ mensaje: "Estado inválido" });
        return;
    }

    if (
        tipoRecurso &&
        !["Servidor", "Base de datos"].includes(tipoRecurso)
    ) {
        res.status(400).json({ mensaje: "Tipo de recurso inválido" });
        return;
    }

    const busqueda = valorSimple(req.query.busqueda);

    if (busqueda.length > 100) {
        res.status(400).json({ mensaje: "Búsqueda demasiado extensa" });
        return;
    }

    try {
        const resultado = await listarAlertas({
            severidad: severidad as SeveridadAlerta || undefined,
            estado: estado as EstadoAlerta || undefined,
            tipoRecurso: tipoRecurso as TipoRecursoAlerta || undefined,
            busqueda: busqueda || undefined,
            limite,
            desplazamiento: (pagina - 1) * limite
        });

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

export async function resumen(_req: Request, res: Response) {
    try {
        res.json(await obtenerResumenAlertas());
    } catch (error) {
        manejarError(res, error);
    }
}

export async function obtener(req: Request, res: Response) {
    let id: number;

    try {
        id = entero(req.params.id, "ID", 1);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    try {
        const alerta = await obtenerAlerta(id);

        if (!alerta) {
            res.status(404).json({ mensaje: "Alerta no encontrada" });
            return;
        }

        res.json(alerta);
    } catch (error) {
        manejarError(res, error);
    }
}

export async function atender(req: Request, res: Response) {
    let id: number;

    try {
        id = entero(req.params.id, "ID", 1);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    const observacion = valorSimple(req.body?.observacion);

    if (!observacion) {
        res.status(400).json({ mensaje: "La observación es obligatoria" });
        return;
    }

    if (observacion.length > 500) {
        res.status(400).json({ mensaje: "La observación excede 500 caracteres" });
        return;
    }

    try {
        const alerta = await atenderAlerta(
            id,
            Number(res.locals.usuario.idUsuario),
            observacion
        );
        res.json({ mensaje: "Alerta atendida correctamente", alerta });
    } catch (error) {
        manejarError(res, error);
    }
}

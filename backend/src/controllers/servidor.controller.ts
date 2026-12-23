import { Request, Response } from "express";
import { isIPv4 } from "node:net";
import { DatosServidor } from "../models/servidor.model";
import * as servicio from "../services/servidor.service";

function validarDatos(body: unknown): DatosServidor {
    const datos = (body ?? {}) as Record<string, unknown>;

    function texto(campo: string, maximo: number, obligatorio = false) {
        const valor = datos[campo];

        if (valor != null && typeof valor !== "string") {
            throw new Error(`Campo inválido: ${campo}`);
        }

        const resultado = typeof valor === "string"
            ? valor.trim()
            : "";

        if (obligatorio && !resultado) {
            throw new Error(`Campo obligatorio: ${campo}`);
        }

        if (resultado.length > maximo) {
            throw new Error(`Longitud excedida: ${campo}`);
        }

        return resultado;
    }

    const nombreServidor = texto("nombreServidor", 100, true);
    const direccionIP = texto("direccionIP", 45, true);
    const tipoServidor = texto("tipoServidor", 50, true);
    const sistemaOperativo = texto("sistemaOperativo", 80, true);
    const versionSO = texto("versionSO", 50);
    const ubicacion = texto("ubicacion", 150) || null;
    const responsable = texto("responsable", 100) || null;
    const descripcion = texto("descripcion", 500) || null;

    const entorno = datos.entorno === "Producción"
        ? "Produccion"
        : datos.entorno;

    const estado = datos.estado ?? "Activo";

    if (!isIPv4(direccionIP)) {
        throw new Error("Ingresa una dirección IPv4 válida");
    }

    if (
        entorno !== "Produccion" &&
        entorno !== "Desarrollo" &&
        entorno !== "Pruebas"
    ) {
        throw new Error("Entorno inválido");
    }

    if (estado !== "Activo" && estado !== "Inactivo") {
        throw new Error("Estado inválido");
    }

    return {
        nombreServidor,
        direccionIP,
        tipoServidor,
        sistemaOperativo,
        versionSO,
        ubicacion,
        responsable,
        entorno,
        descripcion,
        estado
    };
}

function manejarError(res: Response, error: unknown) {
    const errorBD = error as { code?: string };

    if (errorBD.code === "ER_DUP_ENTRY") {
        res.status(409).json({
            mensaje: "El nombre o la dirección IP ya se encuentra registrado"
        });

        return;
    }

    console.error(error);

    res.status(500).json({
        mensaje: "Error interno del servidor"
    });
}

export async function listar(_req: Request, res: Response) {
    try {
        const servidores = await servicio.listarServidores();

        res.json(servidores);
    } catch (error) {
        manejarError(res, error);
    }
}

export async function obtener(req: Request, res: Response) {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
        res.status(400).json({ mensaje: "ID inválido" });
        return;
    }

    try {
        const servidor = await servicio.obtenerServidor(id);

        if (!servidor) {
            res.status(404).json({
                mensaje: "Servidor no encontrado"
            });

            return;
        }

        res.json(servidor);
    } catch (error) {
        manejarError(res, error);
    }
}

export async function registrar(req: Request, res: Response) {
    let datos: DatosServidor;

    try {
        datos = validarDatos(req.body);
    } catch (error) {
        res.status(400).json({
            mensaje: (error as Error).message
        });

        return;
    }

    try {
        const idUsuario = res.locals.usuario.idUsuario;

        const servidor = await servicio.registrarServidor(
            datos,
            idUsuario
        );

        res.status(201).json({
            mensaje: "Servidor registrado correctamente",
            servidor
        });
    } catch (error) {
        manejarError(res, error);
    }
}

export async function actualizar(req: Request, res: Response) {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
        res.status(400).json({ mensaje: "ID inválido" });
        return;
    }

    let datos: DatosServidor;

    try {
        datos = validarDatos(req.body);
    } catch (error) {
        res.status(400).json({
            mensaje: (error as Error).message
        });

        return;
    }

    try {
        const servidor = await servicio.actualizarServidor(id, datos);

        if (!servidor) {
            res.status(404).json({
                mensaje: "Servidor no encontrado"
            });

            return;
        }

        res.json({
            mensaje: "Servidor actualizado correctamente",
            servidor
        });
    } catch (error) {
        manejarError(res, error);
    }
}

export async function cambiarEstado(req: Request, res: Response) {
    const id = Number(req.params.id);
    const estado = req.body?.estado;

    if (!Number.isSafeInteger(id) || id <= 0) {
        res.status(400).json({ mensaje: "ID inválido" });
        return;
    }

    if (estado !== "Activo" && estado !== "Inactivo") {
        res.status(400).json({
            mensaje: "Estado inválido"
        });

        return;
    }

    try {
        const servidor = await servicio.cambiarEstadoServidor(
            id,
            estado
        );

        if (!servidor) {
            res.status(404).json({
                mensaje: "Servidor no encontrado"
            });

            return;
        }

        res.json({
            mensaje: "Estado actualizado correctamente",
            servidor
        });
    } catch (error) {
        manejarError(res, error);
    }
}

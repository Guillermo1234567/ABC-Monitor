import { Request, Response } from "express";
import { DatosBaseDatos } from "../models/base-datos.model";
import * as servicio from "../services/base-datos.service";

function validarFecha(valor: string) {
    const coincidencia = valor.match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (!coincidencia) {
        throw new Error("Fecha de instalación inválida");
    }

    const anio = Number(coincidencia[1]);
    const mes = Number(coincidencia[2]);
    const dia = Number(coincidencia[3]);
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));

    if (
        fecha.getUTCFullYear() !== anio ||
        fecha.getUTCMonth() !== mes - 1 ||
        fecha.getUTCDate() !== dia
    ) {
        throw new Error("Fecha de instalación inválida");
    }

    const actual = new Date();
    const hoy = [
        actual.getFullYear(),
        String(actual.getMonth() + 1).padStart(2, "0"),
        String(actual.getDate()).padStart(2, "0")
    ].join("-");

    if (valor > hoy) {
        throw new Error("La fecha de instalación no puede ser futura");
    }
}

function validarDatos(body: unknown): DatosBaseDatos {
    const datos = (body ?? {}) as Record<string, unknown>;

    function texto(campo: string, maximo: number, obligatorio = false) {
        const valor = datos[campo];

        if (valor != null && typeof valor !== "string") {
            throw new Error(`Campo inválido: ${campo}`);
        }

        const resultado = typeof valor === "string" ? valor.trim() : "";

        if (obligatorio && !resultado) {
            throw new Error(`Campo obligatorio: ${campo}`);
        }

        if (resultado.length > maximo) {
            throw new Error(`Longitud excedida: ${campo}`);
        }

        return resultado;
    }

    const idServidor = Number(datos.idServidor);

    if (!Number.isSafeInteger(idServidor) || idServidor <= 0) {
        throw new Error("Servidor asociado inválido");
    }

    const nombreBD = texto("nombreBD", 100, true);
    const motorBD = texto("motorBD", 50, true);
    const version = texto("version", 30, true);
    const edicion = texto("edicion", 50) || null;
    const fechaInstalacion = texto("fechaInstalacion", 10, true);
    const descripcion = texto("descripcion", 500) || null;
    const estado = datos.estado ?? "Activo";

    validarFecha(fechaInstalacion);

    if (estado !== "Activo" && estado !== "Inactivo") {
        throw new Error("Estado inválido");
    }

    return {
        idServidor,
        nombreBD,
        motorBD,
        version,
        edicion,
        fechaInstalacion,
        descripcion,
        estado
    };
}

function validarId(valor: unknown) {
    if (typeof valor !== "string") {
        throw new Error("ID inválido");
    }

    const id = Number(valor);

    if (!Number.isSafeInteger(id) || id <= 0) {
        throw new Error("ID inválido");
    }

    return id;
}

function manejarError(res: Response, error: unknown) {
    const errorBD = error as { code?: string };

    if (errorBD.code === "ER_DUP_ENTRY") {
        res.status(409).json({
            mensaje: "La base de datos ya está registrada con el mismo servidor y motor"
        });
        return;
    }

    if (errorBD.code === "ER_NO_REFERENCED_ROW_2") {
        res.status(400).json({
            mensaje: "El servidor asociado no existe"
        });
        return;
    }

    console.error(error);
    res.status(500).json({ mensaje: "Error interno del servidor" });
}

export async function listar(_req: Request, res: Response) {
    try {
        const basesDatos = await servicio.listarBasesDatos();
        res.json(basesDatos);
    } catch (error) {
        manejarError(res, error);
    }
}

export async function obtener(req: Request, res: Response) {
    let id: number;

    try {
        id = validarId(req.params.id);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    try {
        const baseDatos = await servicio.obtenerBaseDatos(id);

        if (!baseDatos) {
            res.status(404).json({ mensaje: "Base de datos no encontrada" });
            return;
        }

        res.json(baseDatos);
    } catch (error) {
        manejarError(res, error);
    }
}

export async function registrar(req: Request, res: Response) {
    let datos: DatosBaseDatos;

    try {
        datos = validarDatos(req.body);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    try {
        const servidor = await servicio.obtenerServidorAsociado(
            datos.idServidor
        );

        if (!servidor) {
            res.status(400).json({ mensaje: "El servidor asociado no existe" });
            return;
        }

        if (servidor.estado !== "Activo") {
            res.status(400).json({
                mensaje: "Solo se pueden asociar servidores activos"
            });
            return;
        }

        const baseDatos = await servicio.registrarBaseDatos(datos);

        res.status(201).json({
            mensaje: "Base de datos registrada correctamente",
            baseDatos
        });
    } catch (error) {
        manejarError(res, error);
    }
}

export async function actualizar(req: Request, res: Response) {
    let id: number;
    let datos: DatosBaseDatos;

    try {
        id = validarId(req.params.id);
        datos = validarDatos(req.body);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    try {
        const actual = await servicio.obtenerBaseDatos(id);

        if (!actual) {
            res.status(404).json({ mensaje: "Base de datos no encontrada" });
            return;
        }

        const servidor = await servicio.obtenerServidorAsociado(
            datos.idServidor
        );

        if (!servidor) {
            res.status(400).json({ mensaje: "El servidor asociado no existe" });
            return;
        }

        if (
            datos.idServidor !== actual.idServidor &&
            servidor.estado !== "Activo"
        ) {
            res.status(400).json({
                mensaje: "Solo se pueden asociar servidores activos"
            });
            return;
        }

        const baseDatos = await servicio.actualizarBaseDatos(id, datos);

        res.json({
            mensaje: "Base de datos actualizada correctamente",
            baseDatos
        });
    } catch (error) {
        manejarError(res, error);
    }
}

export async function cambiarEstado(req: Request, res: Response) {
    let id: number;

    try {
        id = validarId(req.params.id);
    } catch (error) {
        res.status(400).json({ mensaje: (error as Error).message });
        return;
    }

    const estado = req.body?.estado;

    if (estado !== "Activo" && estado !== "Inactivo") {
        res.status(400).json({ mensaje: "Estado inválido" });
        return;
    }

    try {
        const baseDatos = await servicio.cambiarEstadoBaseDatos(id, estado);

        if (!baseDatos) {
            res.status(404).json({ mensaje: "Base de datos no encontrada" });
            return;
        }

        res.json({
            mensaje: "Estado actualizado correctamente",
            baseDatos
        });
    } catch (error) {
        manejarError(res, error);
    }
}

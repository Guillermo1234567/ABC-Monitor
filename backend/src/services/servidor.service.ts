import { ResultSetHeader } from "mysql2";
import pool from "../config/database";
import { Servidor, DatosServidor } from "../models/servidor.model";

export async function listarServidores() {
    const [registros] = await pool.execute<Servidor[]>(
        "SELECT * FROM servidor ORDER BY idServidor ASC"
    );

    return registros;
}

export async function obtenerServidor(id: number) {
    const [registros] = await pool.execute<Servidor[]>(
        "SELECT * FROM servidor WHERE idServidor = ?",
        [id]
    );

    return registros[0] ?? null;
}

export async function registrarServidor(
    datos: DatosServidor,
    idUsuario: number
) {
    const [resultado] = await pool.execute<ResultSetHeader>(
        `INSERT INTO servidor (
            idUsuario,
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
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            idUsuario,
            datos.nombreServidor,
            datos.direccionIP,
            datos.tipoServidor,
            datos.sistemaOperativo,
            datos.versionSO,
            datos.ubicacion,
            datos.responsable,
            datos.entorno,
            datos.descripcion,
            datos.estado
        ]
    );

    return obtenerServidor(resultado.insertId);
}

export async function actualizarServidor(
    id: number,
    datos: DatosServidor
) {
    await pool.execute<ResultSetHeader>(
        `UPDATE servidor SET
            nombreServidor = ?,
            direccionIP = ?,
            tipoServidor = ?,
            sistemaOperativo = ?,
            versionSO = ?,
            ubicacion = ?,
            responsable = ?,
            entorno = ?,
            descripcion = ?,
            estado = ?
        WHERE idServidor = ?`,
        [
            datos.nombreServidor,
            datos.direccionIP,
            datos.tipoServidor,
            datos.sistemaOperativo,
            datos.versionSO,
            datos.ubicacion,
            datos.responsable,
            datos.entorno,
            datos.descripcion,
            datos.estado,
            id
        ]
    );

    return obtenerServidor(id);
}

export async function cambiarEstadoServidor(
    id: number,
    estado: "Activo" | "Inactivo"
) {
    await pool.execute<ResultSetHeader>(
        "UPDATE servidor SET estado = ? WHERE idServidor = ?",
        [estado, id]
    );

    return obtenerServidor(id);
}

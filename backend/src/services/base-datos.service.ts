import { ResultSetHeader, RowDataPacket } from "mysql2";
import pool from "../config/database";
import {
    BaseDatos,
    DatosBaseDatos
} from "../models/base-datos.model";

interface ServidorAsociado extends RowDataPacket {
    idServidor: number;
    estado: "Activo" | "Inactivo";
}

const consultaBase = `
    SELECT
        b.idBaseDatos,
        b.idServidor,
        b.nombreBD,
        b.motorBD,
        b.version,
        b.edicion,
        b.fechaInstalacion,
        b.descripcion,
        b.fechaRegistro,
        b.estado,
        s.nombreServidor,
        s.direccionIP,
        s.estado AS estadoServidor
    FROM base_datos b
    INNER JOIN servidor s ON s.idServidor = b.idServidor
`;

export async function listarBasesDatos() {
    const [registros] = await pool.execute<BaseDatos[]>(
        `${consultaBase} ORDER BY b.idBaseDatos ASC`
    );

    return registros;
}

export async function obtenerBaseDatos(id: number) {
    const [registros] = await pool.execute<BaseDatos[]>(
        `${consultaBase} WHERE b.idBaseDatos = ?`,
        [id]
    );

    return registros[0] ?? null;
}

export async function obtenerServidorAsociado(id: number) {
    const [registros] = await pool.execute<ServidorAsociado[]>(
        `SELECT idServidor, estado
         FROM servidor
         WHERE idServidor = ?`,
        [id]
    );

    return registros[0] ?? null;
}

export async function registrarBaseDatos(datos: DatosBaseDatos) {
    const [resultado] = await pool.execute<ResultSetHeader>(
        `INSERT INTO base_datos (
            idServidor,
            nombreBD,
            motorBD,
            version,
            edicion,
            fechaInstalacion,
            descripcion,
            estado
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            datos.idServidor,
            datos.nombreBD,
            datos.motorBD,
            datos.version,
            datos.edicion,
            datos.fechaInstalacion,
            datos.descripcion,
            datos.estado
        ]
    );

    return obtenerBaseDatos(resultado.insertId);
}

export async function actualizarBaseDatos(
    id: number,
    datos: DatosBaseDatos
) {
    await pool.execute<ResultSetHeader>(
        `UPDATE base_datos SET
            idServidor = ?,
            nombreBD = ?,
            motorBD = ?,
            version = ?,
            edicion = ?,
            fechaInstalacion = ?,
            descripcion = ?,
            estado = ?
        WHERE idBaseDatos = ?`,
        [
            datos.idServidor,
            datos.nombreBD,
            datos.motorBD,
            datos.version,
            datos.edicion,
            datos.fechaInstalacion,
            datos.descripcion,
            datos.estado,
            id
        ]
    );

    return obtenerBaseDatos(id);
}

export async function cambiarEstadoBaseDatos(
    id: number,
    estado: "Activo" | "Inactivo"
) {
    await pool.execute<ResultSetHeader>(
        "UPDATE base_datos SET estado = ? WHERE idBaseDatos = ?",
        [estado, id]
    );

    return obtenerBaseDatos(id);
}

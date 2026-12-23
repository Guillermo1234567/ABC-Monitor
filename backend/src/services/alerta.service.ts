import {
    PoolConnection,
    ResultSetHeader,
    RowDataPacket
} from "mysql2/promise";
import pool from "../config/database";
import {
    Alerta,
    IncidenciaEvaluada,
    ResumenAlertas,
    SeveridadAlerta,
    TipoRecursoAlerta
} from "../models/alerta.model";
import {
    crearClaveAlerta,
    resolverAccionAlerta
} from "./evaluador-alertas.service";

interface AlertaActiva extends RowDataPacket {
    idAlerta: number;
    severidad: SeveridadAlerta;
}

interface BloqueoNombrado extends RowDataPacket {
    adquirido: number;
}

interface TotalRegistros extends RowDataPacket {
    total: number;
}

interface ResumenRow extends RowDataPacket, ResumenAlertas {}

export interface FiltrosAlertas {
    severidad?: SeveridadAlerta;
    estado?: "Activa" | "Atendida";
    tipoRecurso?: TipoRecursoAlerta;
    busqueda?: string;
    limite: number;
    desplazamiento: number;
}

const consultaAlertas = `
    SELECT
        a.idAlerta,
        a.idMonitoreoServidor,
        a.idMonitoreoBD,
        a.idUsuario,
        a.tipoAlerta,
        a.descripcion,
        a.severidad,
        a.estado,
        a.fechaAlerta,
        a.fechaAtencion,
        a.observacion,
        CASE
            WHEN a.idMonitoreoServidor IS NOT NULL THEN 'Servidor'
            ELSE 'Base de datos'
        END AS tipoRecurso,
        COALESCE(ms.idServidor, mb.idBaseDatos) AS idRecurso,
        COALESCE(s.nombreServidor, b.nombreBD) AS nombreRecurso,
        COALESCE(ms.fechaRegistro, mb.fechaRegistro) AS fechaMedicion,
        u.nombre AS usuarioAtencion
    FROM alerta a
    LEFT JOIN monitoreo_servidor ms
        ON ms.idMonitoreoServidor = a.idMonitoreoServidor
    LEFT JOIN servidor s ON s.idServidor = ms.idServidor
    LEFT JOIN monitoreo_bd mb ON mb.idMonitoreoBD = a.idMonitoreoBD
    LEFT JOIN base_datos b ON b.idBaseDatos = mb.idBaseDatos
    LEFT JOIN usuario u ON u.idUsuario = a.idUsuario
`;

function construirFiltros(filtros: FiltrosAlertas) {
    const condiciones: string[] = [];
    const parametros: Array<string | number> = [];

    if (filtros.severidad) {
        condiciones.push("a.severidad = ?");
        parametros.push(filtros.severidad);
    }

    if (filtros.estado) {
        condiciones.push("a.estado = ?");
        parametros.push(filtros.estado);
    }

    if (filtros.tipoRecurso === "Servidor") {
        condiciones.push("a.idMonitoreoServidor IS NOT NULL");
    }

    if (filtros.tipoRecurso === "Base de datos") {
        condiciones.push("a.idMonitoreoBD IS NOT NULL");
    }

    if (filtros.busqueda) {
        condiciones.push(`(
            COALESCE(s.nombreServidor, b.nombreBD) LIKE ? OR
            a.tipoAlerta LIKE ? OR
            a.descripcion LIKE ?
        )`);
        const termino = `%${filtros.busqueda}%`;
        parametros.push(termino, termino, termino);
    }

    return {
        clausula: condiciones.length > 0
            ? ` WHERE ${condiciones.join(" AND ")}`
            : "",
        parametros
    };
}

export async function listarAlertas(filtros: FiltrosAlertas) {
    const { clausula, parametros } = construirFiltros(filtros);
    const [registros] = await pool.execute<Alerta[]>(
        `${consultaAlertas}
         ${clausula}
         ORDER BY a.fechaAlerta DESC, a.idAlerta DESC
         LIMIT ? OFFSET ?`,
        [...parametros, filtros.limite, filtros.desplazamiento]
    );
    const [totales] = await pool.execute<TotalRegistros[]>(
        `SELECT COUNT(*) AS total
         FROM alerta a
         LEFT JOIN monitoreo_servidor ms
            ON ms.idMonitoreoServidor = a.idMonitoreoServidor
         LEFT JOIN servidor s ON s.idServidor = ms.idServidor
         LEFT JOIN monitoreo_bd mb ON mb.idMonitoreoBD = a.idMonitoreoBD
         LEFT JOIN base_datos b ON b.idBaseDatos = mb.idBaseDatos
         ${clausula}`,
        parametros
    );

    return {
        registros,
        total: Number(totales[0]?.total || 0)
    };
}

export async function obtenerAlerta(id: number) {
    const [registros] = await pool.execute<Alerta[]>(
        `${consultaAlertas} WHERE a.idAlerta = ?`,
        [id]
    );

    return registros[0] ?? null;
}

export async function obtenerResumenAlertas() {
    const [resumen] = await pool.execute<ResumenRow[]>(
        `SELECT
            COUNT(*) AS total,
            SUM(estado = 'Activa') AS activas,
            SUM(estado = 'Activa' AND severidad = 'Alta') AS criticas,
            SUM(estado = 'Atendida') AS atendidas,
            SUM(estado = 'Activa' AND severidad = 'Alta') AS activasAlta,
            SUM(estado = 'Activa' AND severidad = 'Media') AS activasMedia,
            SUM(estado = 'Activa' AND severidad = 'Baja') AS activasBaja
         FROM alerta`
    );
    const [criticas] = await pool.execute<Alerta[]>(
        `${consultaAlertas}
         WHERE a.estado = 'Activa' AND a.severidad = 'Alta'
         ORDER BY a.fechaAlerta DESC, a.idAlerta DESC
         LIMIT 4`
    );
    const fila = resumen[0];

    return {
        total: Number(fila?.total || 0),
        activas: Number(fila?.activas || 0),
        criticas: Number(fila?.criticas || 0),
        atendidas: Number(fila?.atendidas || 0),
        activasAlta: Number(fila?.activasAlta || 0),
        activasMedia: Number(fila?.activasMedia || 0),
        activasBaja: Number(fila?.activasBaja || 0),
        alertasCriticas: criticas
    };
}

export async function atenderAlerta(
    id: number,
    idUsuario: number,
    observacion: string
) {
    const [usuario] = await pool.execute<RowDataPacket[]>(
        `SELECT idUsuario
         FROM usuario
         WHERE idUsuario = ? AND estado = 'Activo'`,
        [idUsuario]
    );

    if (!usuario[0]) {
        throw Object.assign(new Error("Usuario no autorizado"), {
            estadoHTTP: 403
        });
    }

    const [resultado] = await pool.execute<ResultSetHeader>(
        `UPDATE alerta SET
            estado = 'Atendida',
            idUsuario = ?,
            fechaAtencion = CURRENT_TIMESTAMP,
            observacion = ?
         WHERE idAlerta = ? AND estado = 'Activa'`,
        [idUsuario, observacion, id]
    );

    if (resultado.affectedRows === 0) {
        const alerta = await obtenerAlerta(id);

        if (!alerta) {
            throw Object.assign(new Error("Alerta no encontrada"), {
                estadoHTTP: 404
            });
        }

        throw Object.assign(new Error("La alerta ya fue atendida"), {
            estadoHTTP: 409
        });
    }

    return obtenerAlerta(id);
}

async function obtenerBloqueo(
    conexion: PoolConnection,
    clave: string
) {
    const [filas] = await conexion.execute<BloqueoNombrado[]>(
        "SELECT GET_LOCK(?, 5) AS adquirido",
        [clave]
    );

    return Number(filas[0]?.adquirido) === 1;
}

async function procesarIncidencia(
    tipoRecurso: TipoRecursoAlerta,
    idRecurso: number,
    idMedicion: number,
    incidencia: IncidenciaEvaluada
) {
    const conexion = await pool.getConnection();
    const clave = crearClaveAlerta(
        tipoRecurso,
        idRecurso,
        incidencia.tipoAlerta
    );
    let bloqueo = false;
    let consultaBloqueoPendiente = true;
    let transaccionPendiente = false;
    let descartar = false;

    try {
        bloqueo = await obtenerBloqueo(conexion, clave);
        consultaBloqueoPendiente = false;

        if (!bloqueo) {
            throw new Error("No se pudo adquirir el bloqueo de alerta");
        }

        transaccionPendiente = true;
        await conexion.beginTransaction();
        const origenServidor = tipoRecurso === "Servidor";
        const consulta = origenServidor
            ? `SELECT a.idAlerta, a.severidad
               FROM alerta a
               INNER JOIN monitoreo_servidor ms
                  ON ms.idMonitoreoServidor = a.idMonitoreoServidor
               WHERE ms.idServidor = ?
                 AND a.tipoAlerta = ?
                 AND a.estado = 'Activa'
               ORDER BY a.idAlerta ASC
               LIMIT 1
               FOR UPDATE`
            : `SELECT a.idAlerta, a.severidad
               FROM alerta a
               INNER JOIN monitoreo_bd mb
                  ON mb.idMonitoreoBD = a.idMonitoreoBD
               WHERE mb.idBaseDatos = ?
                 AND a.tipoAlerta = ?
                 AND a.estado = 'Activa'
               ORDER BY a.idAlerta ASC
               LIMIT 1
               FOR UPDATE`;
        const [existentes] = await conexion.execute<AlertaActiva[]>(
            consulta,
            [idRecurso, incidencia.tipoAlerta]
        );
        const existente = existentes[0];
        const accion = resolverAccionAlerta(
            existente?.severidad ?? null,
            incidencia.severidad
        );

        if (accion === "Crear") {
            await conexion.execute<ResultSetHeader>(
                `INSERT INTO alerta (
                    idMonitoreoServidor,
                    idMonitoreoBD,
                    tipoAlerta,
                    descripcion,
                    severidad
                 ) VALUES (?, ?, ?, ?, ?)`,
                [
                    origenServidor ? idMedicion : null,
                    origenServidor ? null : idMedicion,
                    incidencia.tipoAlerta,
                    incidencia.descripcion,
                    incidencia.severidad
                ]
            );
        }

        if (accion === "Actualizar" && existente) {
            await conexion.execute<ResultSetHeader>(
                `UPDATE alerta SET
                    idMonitoreoServidor = ?,
                    idMonitoreoBD = ?,
                    descripcion = ?,
                    severidad = ?
                 WHERE idAlerta = ? AND estado = 'Activa'`,
                [
                    origenServidor ? idMedicion : null,
                    origenServidor ? null : idMedicion,
                    incidencia.descripcion,
                    incidencia.severidad,
                    existente.idAlerta
                ]
            );
        }

        await conexion.commit();
        transaccionPendiente = false;
    } catch (error) {
        if (transaccionPendiente) {
            try {
                await conexion.rollback();
            } catch {
                descartar = true;
            }
        }
        throw error;
    } finally {
        try {
            if (bloqueo && !descartar) {
                const [[fila]] = await conexion.execute<(RowDataPacket & { liberado: number | null })[]>(
                    "SELECT RELEASE_LOCK(?) AS liberado", [clave]
                );
                descartar = Number(fila?.liberado) !== 1;
            }
        } catch {
            descartar = true;
        } finally {
            if (descartar || consultaBloqueoPendiente) conexion.destroy();
            else conexion.release();
        }
    }
}

export async function registrarAlertasServidor(
    idMedicion: number,
    idServidor: number,
    incidencias: IncidenciaEvaluada[]
) {
    for (const incidencia of incidencias) {
        await procesarIncidencia(
            "Servidor",
            idServidor,
            idMedicion,
            incidencia
        );
    }
}

export async function registrarAlertasBaseDatos(
    idMedicion: number,
    idBaseDatos: number,
    incidencias: IncidenciaEvaluada[]
) {
    for (const incidencia of incidencias) {
        await procesarIncidencia(
            "Base de datos",
            idBaseDatos,
            idMedicion,
            incidencia
        );
    }
}

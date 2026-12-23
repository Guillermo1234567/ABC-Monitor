import { RowDataPacket } from "mysql2";
import pool from "../config/database";
import { listarAlertas } from "./alerta.service";
import { calcularDisponibilidad } from "./historial.service";
import { obtenerIdBaseDatosLocal } from "./monitoreo-bd.service";
import { obtenerIdServidorLocal } from "./monitoreo-servidor.service";
import { tieneProcedencia } from "./procedencia.service";

type Estado = "Disponible" | "No disponible" | "Sin verificar";
export type PeriodoDashboard = "24" | "7";

interface Recurso extends RowDataPacket {
    disponibilidad: Estado;
}

interface Servidor extends Recurso {
    nombreServidor: string;
    direccionIP: string;
    cpu: string | null;
    memoriaRAM: string | null;
    almacenamiento: string | null;
}

interface ConteoAlertas extends RowDataPacket {
    activas: number;
    criticas: number;
}

interface Intervalo extends RowDataPacket {
    bloque: number;
    cpu: string | null;
    ram: string | null;
    almacenamiento: string | null;
}

function contar(recursos: Recurso[]) {
    const disponibles = recursos.filter(r => r.disponibilidad === "Disponible").length;
    const noDisponibles = recursos.filter(r => r.disponibilidad === "No disponible").length;
    return {
        total: recursos.length,
        disponibles,
        noDisponibles,
        sinVerificar: recursos.length - disponibles - noDisponibles
    };
}

const evidenciaServidor = (alias: string) =>
    `(${alias}.tiempoActividadSegundos IS NOT NULL OR ${alias}.estadoServicios IS NOT NULL
        OR ${alias}.espacioTotalGB IS NOT NULL OR ${alias}.espacioLibreGB IS NOT NULL)`;

export async function obtenerResumenDashboard() {
    const procedencia = await tieneProcedencia();
    const estadoConOrigen = procedencia
        ? "WHEN m.origen = 'Recolector' THEN m.disponibilidad WHEN TRUE THEN 'Sin verificar'"
        : "";
    const servidorReal = procedencia ? "m.origen = 'Recolector'" : evidenciaServidor("m");
    const idServidor = obtenerIdServidorLocal();
    const idBD = obtenerIdBaseDatosLocal();
    const [[servidores], [basesDatos], [[alertas]], recientes] = await Promise.all([
        pool.execute<Servidor[]>(
            `SELECT s.nombreServidor, s.direccionIP,
                    CASE ${estadoConOrigen} WHEN m.disponibilidad = 'Disponible' AND ${evidenciaServidor("m")}
                         THEN 'Disponible'
                         WHEN m.disponibilidad = 'No disponible' AND EXISTS (
                             SELECT 1 FROM monitoreo_servidor prev
                             WHERE prev.idServidor = s.idServidor
                               AND prev.idMonitoreoServidor < m.idMonitoreoServidor
                               AND prev.fechaRegistro <= m.fechaRegistro
                               AND prev.disponibilidad = 'Disponible' AND ${evidenciaServidor("prev")}
                         ) THEN 'No disponible' ELSE 'Sin verificar' END AS disponibilidad,
                    CASE WHEN m.disponibilidad = 'Disponible' AND ${servidorReal} THEN m.cpu END AS cpu,
                    CASE WHEN m.disponibilidad = 'Disponible' AND ${servidorReal} THEN m.memoriaRAM END AS memoriaRAM,
                    CASE WHEN m.disponibilidad = 'Disponible' AND ${servidorReal} THEN m.almacenamiento END AS almacenamiento
             FROM servidor s
             LEFT JOIN monitoreo_servidor m ON s.idServidor = ? AND s.estado = 'Activo' AND m.idMonitoreoServidor = (
                 SELECT ult.idMonitoreoServidor FROM monitoreo_servidor ult
                 WHERE ult.idServidor = s.idServidor
                 ORDER BY ult.fechaRegistro DESC, ult.idMonitoreoServidor DESC LIMIT 1
             )
             ORDER BY m.idMonitoreoServidor IS NULL, s.nombreServidor, s.idServidor`, [idServidor]
        ),
        pool.execute<Recurso[]>(
            `SELECT CASE ${estadoConOrigen} WHEN m.disponibilidad = 'Disponible' AND m.conexionesMaximas IS NOT NULL
                         THEN 'Disponible'
                         WHEN m.disponibilidad = 'No disponible' AND EXISTS (
                             SELECT 1 FROM monitoreo_bd prev WHERE prev.idBaseDatos = b.idBaseDatos
                               AND prev.idMonitoreoBD < m.idMonitoreoBD AND prev.fechaRegistro <= m.fechaRegistro
                               AND prev.disponibilidad = 'Disponible' AND prev.conexionesMaximas IS NOT NULL
                         ) THEN 'No disponible' ELSE 'Sin verificar' END AS disponibilidad
             FROM base_datos b INNER JOIN servidor s ON s.idServidor = b.idServidor
             LEFT JOIN monitoreo_bd m ON b.idBaseDatos = ? AND b.idServidor = ?
                 AND b.estado = 'Activo' AND s.estado = 'Activo'
                 AND LOWER(b.motorBD) = 'mysql' AND LOWER(b.nombreBD) = LOWER(?)
                 AND m.idMonitoreoBD = (
                     SELECT ult.idMonitoreoBD FROM monitoreo_bd ult WHERE ult.idBaseDatos = b.idBaseDatos
                     ORDER BY ult.fechaRegistro DESC, ult.idMonitoreoBD DESC LIMIT 1
                 )`, [idBD, idServidor, process.env.DB_NAME ?? null]
        ),
        pool.execute<ConteoAlertas[]>(
            `SELECT COUNT(CASE WHEN estado = 'Activa' THEN 1 END) AS activas,
                    COUNT(CASE WHEN estado = 'Activa' AND severidad = 'Alta' THEN 1 END) AS criticas
             FROM alerta`
        ),
        listarAlertas({ limite: 3, desplazamiento: 0 })
    ]);
    const estado = contar([...servidores, ...basesDatos]);
    return {
        procedenciaVerificada: procedencia,
        servidores: contar(servidores),
        basesDatos: contar(basesDatos),
        estado,
        disponibilidad: calcularDisponibilidad(estado.disponibles, estado.noDisponibles),
        alertas: { activas: Number(alertas.activas), criticas: Number(alertas.criticas) },
        incidencias: recientes.registros.map(({ tipoAlerta, nombreRecurso, descripcion, severidad }) =>
            ({ tipoAlerta, nombreRecurso, descripcion, severidad })),
        listaServidores: servidores
    };
}

export async function obtenerRendimientoDashboard(periodo: PeriodoDashboard) {
    const procedencia = await tieneProcedencia();
    const segundos = periodo === "24" ? 7200 : 86400;
    const cantidad = periodo === "24" ? 12 : 7;
    const [[reloj]] = await pool.execute<(RowDataPacket & { fin: number })[]>(
        "SELECT UNIX_TIMESTAMP() AS fin"
    );
    const fin = Number(reloj.fin);
    const inicio = fin - cantidad * segundos;
    const [filas] = await pool.execute<Intervalo[]>(
        `SELECT FLOOR((UNIX_TIMESTAMP(m.fechaRegistro) - ?) / ?) AS bloque,
                ROUND(AVG(m.cpu), 2) AS cpu, ROUND(AVG(m.memoriaRAM), 2) AS ram,
                ROUND(AVG(m.almacenamiento), 2) AS almacenamiento
         FROM monitoreo_servidor m
         WHERE m.idServidor = ?
           AND m.fechaRegistro >= FROM_UNIXTIME(?)
           AND m.fechaRegistro < FROM_UNIXTIME(?)
           AND UNIX_TIMESTAMP(m.fechaRegistro) >= ? AND UNIX_TIMESTAMP(m.fechaRegistro) < ?
           AND m.disponibilidad = 'Disponible' AND ${procedencia ? "m.origen = 'Recolector'" : evidenciaServidor("m")}
         GROUP BY bloque ORDER BY bloque`,
        [inicio, segundos, obtenerIdServidorLocal(), inicio - 86400, fin + 86400, inicio, fin]
    );
    const porBloque = new Map(filas.map(fila => [Number(fila.bloque), fila]));
    const numero = (valor?: string | null) => valor == null ? null : Number(valor);
    return {
        periodo,
        procedenciaVerificada: procedencia,
        serie: Array.from({ length: cantidad }, (_, indice) => {
            const bloque = porBloque.get(indice);
            return {
                fecha: new Date((inicio + indice * segundos) * 1000).toISOString(),
                cpu: numero(bloque?.cpu),
                ram: numero(bloque?.ram),
                almacenamiento: numero(bloque?.almacenamiento)
            };
        })
    };
}

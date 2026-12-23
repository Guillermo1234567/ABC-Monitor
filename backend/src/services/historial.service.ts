import { RowDataPacket } from "mysql2";
import pool from "../config/database";
import { tieneProcedencia } from "./procedencia.service";
import {
    FiltrosHistorial,
    MedicionHistorial,
    RecursoHistorial
} from "../models/historial.model";

const mediciones = (origen: boolean) => `
    SELECT 'Servidor' AS tipoRecurso, m.idMonitoreoServidor AS idMedicion,
           s.idServidor AS idRecurso, s.nombreServidor AS nombreRecurso,
           s.nombreServidor, m.fechaRegistro, m.disponibilidad,
           m.cpu, m.memoriaRAM, m.almacenamiento, m.espacioTotalGB,
           m.espacioLibreGB, m.tiempoActividadSegundos,
           NULL AS tiempoRespuesta, NULL AS tamanioMB, NULL AS conexionesActivas,
           NULL AS conexionesMaximas, NULL AS estadoConexion,
           ${origen ? "m.origen" : "NULL"} AS origenMedicion
    FROM monitoreo_servidor m
    INNER JOIN servidor s ON s.idServidor = m.idServidor
    UNION ALL
    SELECT 'Base de datos', m.idMonitoreoBD, b.idBaseDatos, b.nombreBD,
           s.nombreServidor, m.fechaRegistro, m.disponibilidad,
           NULL, NULL, NULL, NULL, NULL, NULL,
           m.tiempoRespuesta, m.tamanioMB, m.conexionesActivas,
           m.conexionesMaximas, m.estadoConexion, ${origen ? "m.origen" : "NULL"}
    FROM monitoreo_bd m
    INNER JOIN base_datos b ON b.idBaseDatos = m.idBaseDatos
    INNER JOIN servidor s ON s.idServidor = b.idServidor
`;

async function filtrar(filtros: FiltrosHistorial) {
    const condiciones: string[] = [];
    const valores: Array<string | number> = [];

    function agregar(condicion: string, valor: string | number | undefined) {
        if (valor === undefined) return;
        condiciones.push(condicion);
        valores.push(valor);
    }

    agregar("h.tipoRecurso = ?", filtros.tipoRecurso);
    agregar("h.idRecurso = ?", filtros.idRecurso);
    agregar("h.disponibilidad = ?", filtros.disponibilidad);
    agregar("h.fechaRegistro >= ?", filtros.fechaDesde);
    agregar("h.fechaRegistro <= ?", filtros.fechaHasta && `${filtros.fechaHasta} 23:59:59`);
    agregar("LOCATE(?, h.nombreRecurso) > 0", filtros.busqueda);

    return {
        origen: `FROM (${mediciones(await tieneProcedencia())}) h${condiciones.length
            ? ` WHERE ${condiciones.join(" AND ")}`
            : ""}`,
        valores
    };
}

interface Total extends RowDataPacket {
    total: number;
}

interface Resumen extends Total {
    servidores: number | null;
    basesDatos: number | null;
    disponibles: number | null;
    noDisponibles: number | null;
    sinVerificar: number | null;
    intervaloActual: number;
}

interface Actividad extends RowDataPacket {
    intervalo: number;
    servidores: number;
    basesDatos: number;
}

export function calcularDisponibilidad(disponibles: number, noDisponibles: number) {
    const validas = disponibles + noDisponibles;
    return validas ? Math.round(disponibles / validas * 10000) / 100 : null;
}

export async function listarHistorial(filtros: FiltrosHistorial, pagina: number, limite: number) {
    const { origen, valores } = await filtrar(filtros);
    const [totales] = await pool.execute<Total[]>(`SELECT COUNT(*) AS total ${origen}`, valores);
    const total = Number(totales[0].total);
    const totalPaginas = Math.ceil(total / limite);
    const paginaActual = Math.min(pagina, Math.max(1, totalPaginas));
    const [registros] = await pool.execute<MedicionHistorial[]>(
        `SELECT CONCAT(h.tipoRecurso, ':', h.idMedicion) AS idHistorial, h.*
         ${origen}
         ORDER BY h.fechaRegistro DESC, h.tipoRecurso ASC, h.idMedicion DESC
         LIMIT ? OFFSET ?`,
        [...valores, limite, (paginaActual - 1) * limite]
    );

    return { registros, paginacion: { pagina: paginaActual, limite, total, totalPaginas } };
}

export async function resumirHistorial(filtros: FiltrosHistorial) {
    const { origen, valores } = await filtrar(filtros);
    const [[fila]] = await pool.execute<Resumen[]>(
        `SELECT COUNT(*) AS total,
                SUM(h.tipoRecurso = 'Servidor') AS servidores,
                SUM(h.tipoRecurso = 'Base de datos') AS basesDatos,
                SUM(h.disponibilidad = 'Disponible') AS disponibles,
                SUM(h.disponibilidad = 'No disponible') AS noDisponibles,
                SUM(h.disponibilidad = 'Sin verificar') AS sinVerificar,
                FLOOR(UNIX_TIMESTAMP() / 300) AS intervaloActual
         ${origen}`, valores
    );
    const fin = Number(fila.intervaloActual);
    const inicio = fin - 11;
    const [[actividad], [recursos]] = await Promise.all([
        pool.execute<Actividad[]>(
            `SELECT FLOOR(UNIX_TIMESTAMP(a.fechaRegistro) / 300) AS intervalo,
                    SUM(a.tipoRecurso = 'Servidor') AS servidores,
                    SUM(a.tipoRecurso = 'Base de datos') AS basesDatos
             FROM (SELECT h.fechaRegistro, h.tipoRecurso ${origen}) a
             WHERE a.fechaRegistro >= FROM_UNIXTIME(?)
               AND a.fechaRegistro < FROM_UNIXTIME(?)
             GROUP BY intervalo`,
            [...valores, inicio * 300, (fin + 1) * 300]
        ),
        pool.execute<RecursoHistorial[]>(
            `SELECT 'Servidor' AS tipoRecurso, idServidor AS idRecurso,
                    nombreServidor AS nombreRecurso, nombreServidor
             FROM servidor
             UNION ALL
             SELECT 'Base de datos', b.idBaseDatos, b.nombreBD, s.nombreServidor
             FROM base_datos b INNER JOIN servidor s ON s.idServidor = b.idServidor
             ORDER BY nombreRecurso, tipoRecurso, idRecurso`
        )
    ]);
    const disponibles = Number(fila.disponibles ?? 0);
    const noDisponibles = Number(fila.noDisponibles ?? 0);
    const porIntervalo = new Map(actividad.map(bloque => [Number(bloque.intervalo), bloque]));

    return {
        total: Number(fila.total),
        servidores: Number(fila.servidores ?? 0),
        basesDatos: Number(fila.basesDatos ?? 0),
        disponibles,
        noDisponibles,
        sinVerificar: Number(fila.sinVerificar ?? 0),
        disponibilidadPorcentual: calcularDisponibilidad(disponibles, noDisponibles),
        actividad: Array.from({ length: 12 }, (_, indice) => {
            const intervalo = inicio + indice;
            const bloque = porIntervalo.get(intervalo);
            return {
                fecha: new Date(intervalo * 300000).toISOString(),
                servidores: Number(bloque?.servidores ?? 0),
                basesDatos: Number(bloque?.basesDatos ?? 0)
            };
        }),
        recursos
    };
}

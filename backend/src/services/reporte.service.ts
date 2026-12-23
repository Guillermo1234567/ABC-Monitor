import { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import pool from "../config/database";
import { FiltrosReporte, NuevoReporte, PeriodoReporte, Reporte } from "../models/reporte.model";
import { calcularDisponibilidad } from "./historial.service";

const consulta = `SELECT CAST(r.idReporte AS CHAR) AS idReporte, r.idUsuario,
    u.nombre AS usuarioGenerador, r.titulo, r.tipoReporte, r.tipoRecurso,
    DATE_FORMAT(r.fechaInicio, '%Y-%m-%d') AS fechaInicio,
    DATE_FORMAT(r.fechaFin, '%Y-%m-%d') AS fechaFin, r.fechaGeneracion,
    r.totalMediciones, r.totalRecursos, r.totalIncidencias, r.disponibilidadPromedio, r.conclusion
    FROM reporte r INNER JOIN usuario u ON u.idUsuario = r.idUsuario`;

const metricas = ["cpu", "ram", "disco", "respuesta", "conexiones"] as const;
type Metrica = typeof metricas[number];
type Grupo = RowDataPacket & {
    nombre: string;
    tipo: string;
    total: number;
    disponibles: string;
    noDisponibles: string;
} & Record<`suma_${Metrica}` | `cantidad_${Metrica}`, string | number | null>;

interface Incidencia extends RowDataPacket {
    nombreRecurso: string;
    tipoAlerta: string;
    fechaAlerta: Date;
    severidad: string;
    estado: string;
    descripcion: string;
}

function promedio(suma: number, cantidad: number) {
    return cantidad ? Math.round(suma / cantidad * 100) / 100 : null;
}

function seleccionarOrigen(periodo: PeriodoReporte, servidor: string, bd: string) {
    const consultas = [
        ...(periodo.tipoRecurso !== "Base de datos" ? [servidor] : []),
        ...(periodo.tipoRecurso !== "Servidor" ? [bd] : [])
    ];
    return {
        sql: consultas.join(" UNION ALL "),
        valores: consultas.flatMap(() => [periodo.fechaInicio, periodo.fechaFin])
    };
}

export async function calcularDetalle(periodo: PeriodoReporte, db: Pool | PoolConnection = pool) {
    const rango = (campo: string) => `${campo} >= ? AND ${campo} < DATE_ADD(?, INTERVAL 1 DAY)`;
    const mediciones = seleccionarOrigen(periodo,
        `SELECT 'Servidor' AS tipo, s.idServidor AS idRecurso, s.nombreServidor AS nombre,
                m.disponibilidad, m.cpu, m.memoriaRAM AS ram, m.almacenamiento AS disco,
                NULL AS respuesta, NULL AS conexiones
         FROM monitoreo_servidor m INNER JOIN servidor s ON s.idServidor = m.idServidor
         WHERE ${rango("m.fechaRegistro")}`,
        `SELECT 'Base de datos' AS tipo, b.idBaseDatos AS idRecurso, b.nombreBD AS nombre,
                m.disponibilidad, NULL AS cpu, NULL AS ram, NULL AS disco,
                m.tiempoRespuesta AS respuesta, m.conexionesActivas AS conexiones
         FROM monitoreo_bd m INNER JOIN base_datos b ON b.idBaseDatos = m.idBaseDatos
         WHERE ${rango("m.fechaRegistro")}`
    );
    const alertas = seleccionarOrigen(periodo,
        `SELECT a.idAlerta, s.nombreServidor AS nombreRecurso, a.tipoAlerta, a.fechaAlerta,
                a.severidad, a.estado, a.descripcion
         FROM alerta a INNER JOIN monitoreo_servidor m ON m.idMonitoreoServidor = a.idMonitoreoServidor
         INNER JOIN servidor s ON s.idServidor = m.idServidor WHERE ${rango("a.fechaAlerta")}`,
        `SELECT a.idAlerta, b.nombreBD AS nombreRecurso, a.tipoAlerta, a.fechaAlerta,
                a.severidad, a.estado, a.descripcion
         FROM alerta a INNER JOIN monitoreo_bd m ON m.idMonitoreoBD = a.idMonitoreoBD
         INNER JOIN base_datos b ON b.idBaseDatos = m.idBaseDatos WHERE ${rango("a.fechaAlerta")}`
    );

    const agregados = metricas.map(m => `SUM(${m}) AS suma_${m}, COUNT(${m}) AS cantidad_${m}`).join(", ");
    const [grupos] = await db.execute<Grupo[]>(
        `SELECT tipo, nombre, COUNT(*) AS total,
                SUM(disponibilidad = 'Disponible') AS disponibles,
                SUM(disponibilidad = 'No disponible') AS noDisponibles, ${agregados}
         FROM (${mediciones.sql}) m GROUP BY tipo, idRecurso, nombre ORDER BY tipo, nombre, idRecurso`,
        mediciones.valores
    );
    const [incidencias] = await db.execute<Incidencia[]>(
        `SELECT nombreRecurso, tipoAlerta, fechaAlerta, severidad, estado, descripcion
         FROM (${alertas.sql}) a ORDER BY fechaAlerta DESC, idAlerta DESC`, alertas.valores
    );

    const totales = { mediciones: 0, disponibles: 0, noDisponibles: 0 };
    const sumas = Object.fromEntries(metricas.map(m => [m, { suma: 0, cantidad: 0 }])) as
        Record<Metrica, { suma: number; cantidad: number }>;
    const recursos = grupos.map(grupo => {
        const total = Number(grupo.total);
        const disponibles = Number(grupo.disponibles);
        const noDisponibles = Number(grupo.noDisponibles);
        totales.mediciones += total;
        totales.disponibles += disponibles;
        totales.noDisponibles += noDisponibles;
        const promedios = Object.fromEntries(metricas.map(m => {
            const suma = Number(grupo[`suma_${m}`]);
            const cantidad = Number(grupo[`cantidad_${m}`]);
            sumas[m].suma += suma;
            sumas[m].cantidad += cantidad;
            return [m, promedio(suma, cantidad)];
        }));
        return {
            nombre: grupo.nombre, tipo: grupo.tipo, total, disponibles, noDisponibles,
            sinVerificar: total - disponibles - noDisponibles,
            porcentaje: calcularDisponibilidad(disponibles, noDisponibles),
            ...promedios
        };
    });
    const indicadores = {
        totalMediciones: totales.mediciones,
        totalRecursos: recursos.length,
        totalIncidencias: incidencias.length,
        disponibilidadPromedio: calcularDisponibilidad(totales.disponibles, totales.noDisponibles)
    };
    return {
        indicadores,
        recursos,
        incidencias,
        promedios: Object.fromEntries(metricas.map(m => [m, promedio(sumas[m].suma, sumas[m].cantidad)]))
    };
}

async function buscarReporte(id: string, db: Pool | PoolConnection = pool) {
    const [[reporte]] = await db.execute<Reporte[]>(`${consulta} WHERE r.idReporte = CAST(? AS SIGNED)`, [id]);
    return reporte;
}

export async function obtenerReporte(id: string) {
    const reporte = await buscarReporte(id);
    if (!reporte) return null;
    return { ...reporte, detalleRecalculado: await calcularDetalle(reporte) };
}

export async function listarReportes(filtros: FiltrosReporte, pagina: number, limite: number) {
    const condiciones: string[] = [];
    const valores: string[] = [];
    if (filtros.tipoReporte) {
        condiciones.push("r.tipoReporte = ?");
        valores.push(filtros.tipoReporte);
    }
    if (filtros.tipoRecurso) {
        condiciones.push("r.tipoRecurso = ?");
        valores.push(filtros.tipoRecurso);
    }
    if (filtros.busqueda) {
        condiciones.push("(LOCATE(?, r.titulo) > 0 OR LOCATE(?, u.nombre) > 0)");
        valores.push(filtros.busqueda, filtros.busqueda);
    }
    const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";
    const [[fila]] = await pool.execute<(RowDataPacket & { total: number })[]>(
        `SELECT COUNT(*) AS total FROM reporte r INNER JOIN usuario u ON u.idUsuario = r.idUsuario ${where}`, valores
    );
    const total = Number(fila.total);
    const totalPaginas = Math.ceil(total / limite);
    const actual = Math.min(pagina, Math.max(1, totalPaginas));
    const [registros] = await pool.execute<Reporte[]>(
        `${consulta} ${where} ORDER BY r.fechaGeneracion DESC, r.idReporte DESC LIMIT ? OFFSET ?`,
        [...valores, limite, (actual - 1) * limite]
    );
    return { registros, paginacion: { total, totalPaginas, pagina: actual, limite } };
}

export async function resumirReportes() {
    const [[fila]] = await pool.execute<RowDataPacket[]>(
        `SELECT COUNT(*) AS total,
                COUNT(CASE WHEN tipoRecurso = 'Todos' THEN 1 END) AS todos,
                COUNT(CASE WHEN tipoRecurso = 'Servidor' THEN 1 END) AS servidores,
                COUNT(CASE WHEN tipoRecurso = 'Base de datos' THEN 1 END) AS basesDatos
         FROM reporte`
    );
    return fila;
}

export async function generarReporte(datos: NuevoReporte, idUsuario: number) {
    const db = await pool.getConnection();
    let descartar = false;
    try {
        await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
        await db.beginTransaction();
        const detalle = await calcularDetalle(datos, db);
        const { totalMediciones, totalRecursos, totalIncidencias, disponibilidadPromedio } = detalle.indicadores;
        const disponibilidad = disponibilidadPromedio === null
            ? "No hay estados válidos para calcular la disponibilidad."
            : `La disponibilidad registrada fue de ${disponibilidadPromedio.toFixed(2)} %.`;
        const conclusion = `Se registraron ${totalMediciones} mediciones de ${totalRecursos} recursos y ${totalIncidencias} incidencias durante el periodo. ${disponibilidad}`;
        const [resultado] = await db.execute<ResultSetHeader>(
            `INSERT INTO reporte (idUsuario, titulo, tipoReporte, tipoRecurso, fechaInicio, fechaFin,
                totalMediciones, totalRecursos, totalIncidencias, disponibilidadPromedio, conclusion)
             SELECT idUsuario, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM usuario
             WHERE idUsuario = ? AND rol = 'Administrador' AND estado = 'Activo'`,
            [datos.titulo, datos.tipoReporte, datos.tipoRecurso, datos.fechaInicio, datos.fechaFin,
                totalMediciones, totalRecursos, totalIncidencias, disponibilidadPromedio, conclusion, idUsuario]
        );
        if (!resultado.affectedRows) {
            await db.rollback();
            return null;
        }
        const [[fila]] = await db.query<(RowDataPacket & { id: string })[]>("SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id");
        const reporte = await buscarReporte(fila.id, db);
        if (!reporte) throw new Error("No se pudo recuperar el reporte generado");
        await db.commit();
        return { ...reporte, detalleRecalculado: detalle };
    } catch (error) {
        try {
            await db.rollback();
        } catch {
            descartar = true;
        }
        throw error;
    } finally {
        if (descartar) db.destroy();
        else db.release();
    }
}

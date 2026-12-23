import { ResultSetHeader, RowDataPacket } from "mysql2";
import pool from "../config/database";
import {
    HistorialMonitoreoServidor,
    MetricasServidor,
    MonitoreoServidor
} from "../models/monitoreo-servidor.model";
import { obtenerMetricasLocales } from "./metricas-local.service";
import { evaluarIndicadoresServidor } from "./evaluador-alertas.service";
import { registrarAlertasServidor } from "./alerta.service";
import { tieneProcedencia } from "./procedencia.service";

interface ServidorEstado extends RowDataPacket {
    idServidor: number;
    estado: "Activo" | "Inactivo";
}

interface TotalRegistros extends RowDataPacket {
    total: number;
}

export class ErrorMonitoreo extends Error {
    constructor(
        mensaje: string,
        public estadoHTTP: number
    ) {
        super(mensaje);
    }
}

let verificacionEnCurso = false;

const consultaEstado = `
    SELECT
        s.idServidor,
        s.nombreServidor,
        s.direccionIP,
        s.sistemaOperativo,
        s.estado AS estadoAdministrativo,
        m.idMonitoreoServidor,
        m.fechaRegistro,
        m.cpu,
        m.memoriaRAM,
        m.almacenamiento,
        m.espacioTotalGB,
        m.espacioLibreGB,
        m.tiempoActividadSegundos,
        COALESCE(m.disponibilidad, 'Sin verificar') AS disponibilidad,
        m.estadoServicios
    FROM servidor s
    LEFT JOIN monitoreo_servidor m
        ON m.idMonitoreoServidor = (
            SELECT ms.idMonitoreoServidor
            FROM monitoreo_servidor ms
            WHERE ms.idServidor = s.idServidor
            ORDER BY ms.fechaRegistro DESC,
                     ms.idMonitoreoServidor DESC
            LIMIT 1
        )
`;

export function obtenerIdServidorLocal() {
    const valor = process.env.MONITOR_LOCAL_SERVER_ID;

    if (!valor) return null;

    const id = Number(valor);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function normalizarServicios(valor: unknown) {
    if (!valor) return null;

    if (Array.isArray(valor)) return valor;

    if (typeof valor === "string") {
        try {
            const resultado = JSON.parse(valor);
            return Array.isArray(resultado) ? resultado : null;
        } catch {
            return null;
        }
    }

    return null;
}

function prepararRegistro(registro: MonitoreoServidor) {
    const configurado = registro.idServidor === obtenerIdServidorLocal();

    if (!configurado) {
        return {
            ...registro,
            idMonitoreoServidor: null,
            fechaRegistro: null,
            cpu: null,
            memoriaRAM: null,
            almacenamiento: null,
            espacioTotalGB: null,
            espacioLibreGB: null,
            tiempoActividadSegundos: null,
            disponibilidad: "Sin verificar" as const,
            estadoServicios: null,
            configurado: false
        };
    }

    return {
        ...registro,
        estadoServicios: normalizarServicios(registro.estadoServicios),
        configurado: true
    };
}

export async function listarMonitoreoServidores() {
    const [registros] = await pool.execute<MonitoreoServidor[]>(
        `${consultaEstado} ORDER BY s.idServidor ASC`
    );

    return registros.map(prepararRegistro);
}

export async function obtenerMonitoreoServidor(id: number) {
    const [registros] = await pool.execute<MonitoreoServidor[]>(
        `${consultaEstado} WHERE s.idServidor = ?`,
        [id]
    );

    return registros[0] ? prepararRegistro(registros[0]) : null;
}

export async function obtenerHistorialServidor(
    id: number,
    limite: number,
    desplazamiento: number
) {
    const servidor = await obtenerServidorEstado(id);

    if (!servidor) {
        throw new ErrorMonitoreo("Servidor no encontrado", 404);
    }

    if (id !== obtenerIdServidorLocal()) {
        return { registros: [], total: 0 };
    }

    const [registros] = await pool.execute<HistorialMonitoreoServidor[]>(
        `SELECT
            idMonitoreoServidor,
            idServidor,
            fechaRegistro,
            cpu,
            memoriaRAM,
            almacenamiento,
            espacioTotalGB,
            espacioLibreGB,
            tiempoActividadSegundos,
            disponibilidad,
            estadoServicios
         FROM monitoreo_servidor
         WHERE idServidor = ?
         ORDER BY fechaRegistro DESC, idMonitoreoServidor DESC
         LIMIT ? OFFSET ?`,
        [id, limite, desplazamiento]
    );
    const [totales] = await pool.execute<TotalRegistros[]>(
        `SELECT COUNT(*) AS total
         FROM monitoreo_servidor
         WHERE idServidor = ?`,
        [id]
    );

    return {
        registros: registros.map(registro => ({
            ...registro,
            estadoServicios: normalizarServicios(registro.estadoServicios)
        })),
        total: Number(totales[0]?.total || 0)
    };
}

async function obtenerServidorEstado(id: number) {
    const [registros] = await pool.execute<ServidorEstado[]>(
        `SELECT idServidor, estado
         FROM servidor
         WHERE idServidor = ?`,
        [id]
    );

    return registros[0] ?? null;
}

async function guardarMedicion(id: number, metricas: MetricasServidor) {
    const origen = await tieneProcedencia();
    const [resultado] = await pool.execute<ResultSetHeader>(
        `INSERT INTO monitoreo_servidor (
            idServidor,
            cpu,
            memoriaRAM,
            almacenamiento,
            espacioTotalGB,
            espacioLibreGB,
            tiempoActividadSegundos,
            disponibilidad,
            estadoServicios${origen ? ", origen" : ""}
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?${origen ? ", 'Recolector'" : ""})`,
        [
            id,
            metricas.cpu,
            metricas.memoriaRAM,
            metricas.almacenamiento,
            metricas.espacioTotalGB,
            metricas.espacioLibreGB,
            metricas.tiempoActividadSegundos,
            metricas.disponibilidad,
            metricas.estadoServicios
                ? JSON.stringify(metricas.estadoServicios)
                : null
        ]
    );

    return resultado.insertId;
}

export async function verificarServidor(id: number) {
    const idLocal = obtenerIdServidorLocal();

    if (!idLocal) {
        throw new ErrorMonitoreo(
            "El monitoreo local no está configurado",
            400
        );
    }

    if (id !== idLocal) {
        throw new ErrorMonitoreo(
            "El servidor no tiene un mecanismo de recolección configurado",
            400
        );
    }

    const servidor = await obtenerServidorEstado(id);

    if (!servidor) {
        throw new ErrorMonitoreo("Servidor no encontrado", 404);
    }

    if (servidor.estado !== "Activo") {
        throw new ErrorMonitoreo(
            "No se puede verificar un servidor administrativamente inactivo",
            409
        );
    }

    if (verificacionEnCurso) {
        throw new ErrorMonitoreo(
            "Ya existe una verificación en curso",
            409
        );
    }

    verificacionEnCurso = true;

    try {
        let metricas: MetricasServidor;

        try {
            metricas = await obtenerMetricasLocales();
        } catch (error) {
            console.error("Error al obtener métricas locales:", error);
            metricas = {
                cpu: null,
                memoriaRAM: null,
                almacenamiento: null,
                espacioTotalGB: null,
                espacioLibreGB: null,
                tiempoActividadSegundos: null,
                disponibilidad: "No disponible",
                estadoServicios: null
            };
        }

        const idMonitoreoServidor = await guardarMedicion(id, metricas);

        try {
            await registrarAlertasServidor(
                idMonitoreoServidor,
                id,
                evaluarIndicadoresServidor(metricas)
            );
        } catch (error) {
            console.error("No se pudieron evaluar alertas del servidor:", error);
        }

        return obtenerMedicion(idMonitoreoServidor);
    } finally {
        verificacionEnCurso = false;
    }
}

async function obtenerMedicion(id: number) {
    const [registros] = await pool.execute<HistorialMonitoreoServidor[]>(
        `SELECT
            idMonitoreoServidor,
            idServidor,
            fechaRegistro,
            cpu,
            memoriaRAM,
            almacenamiento,
            espacioTotalGB,
            espacioLibreGB,
            tiempoActividadSegundos,
            disponibilidad,
            estadoServicios
         FROM monitoreo_servidor
         WHERE idMonitoreoServidor = ?`,
        [id]
    );
    const registro = registros[0];

    return registro ? {
        ...registro,
        estadoServicios: normalizarServicios(registro.estadoServicios)
    } : null;
}

export function hayVerificacionEnCurso() {
    return verificacionEnCurso;
}

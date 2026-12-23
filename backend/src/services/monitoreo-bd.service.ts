import { ResultSetHeader, RowDataPacket } from "mysql2";
import pool from "../config/database";
import {
    HistorialMonitoreoBD,
    MetricasBaseDatos,
    MonitoreoBaseDatos
} from "../models/monitoreo-bd.model";
import { obtenerMetricasMySQL } from "./metricas-mysql.service";
import { evaluarIndicadoresBaseDatos } from "./evaluador-alertas.service";
import { registrarAlertasBaseDatos } from "./alerta.service";
import { tieneProcedencia } from "./procedencia.service";

interface BaseDatosConfigurada extends RowDataPacket {
    idBaseDatos: number;
    idServidor: number;
    nombreBD: string;
    motorBD: string;
    estadoBD: "Activo" | "Inactivo";
    estadoServidor: "Activo" | "Inactivo";
}

interface TotalRegistros extends RowDataPacket {
    total: number;
}

export class ErrorMonitoreoBD extends Error {
    constructor(
        mensaje: string,
        public estadoHTTP: number
    ) {
        super(mensaje);
    }
}

let verificacionEnCurso = false;

const consultaEstado = (procedencia: boolean) => `
    SELECT
        b.idBaseDatos,
        b.idServidor,
        b.nombreBD,
        b.motorBD,
        b.version,
        b.edicion,
        b.estado AS estadoAdministrativoBD,
        s.nombreServidor,
        s.direccionIP,
        s.estado AS estadoAdministrativoServidor,
        m.idMonitoreoBD,
        m.fechaRegistro,
        m.tiempoRespuesta,
        m.tamanioMB,
        m.conexionesActivas,
        m.conexionesMaximas,
        COALESCE(m.estadoConexion, 'Pendiente') AS estadoConexion,
        COALESCE(m.disponibilidad, 'Sin verificar') AS disponibilidad
    FROM base_datos b
    INNER JOIN servidor s ON s.idServidor = b.idServidor
    LEFT JOIN monitoreo_bd m
        ON m.idMonitoreoBD = (
            SELECT mb.idMonitoreoBD
            FROM monitoreo_bd mb
            WHERE mb.idBaseDatos = b.idBaseDatos
              ${procedencia
                  ? "AND mb.origen = 'Recolector' AND mb.disponibilidad IN ('Disponible', 'No disponible')"
                  : "AND FALSE"}
            ORDER BY mb.fechaRegistro DESC, mb.idMonitoreoBD DESC
            LIMIT 1
        )
`;

export function obtenerIdBaseDatosLocal() {
    const valor = process.env.MONITOR_LOCAL_DB_ID;

    if (!valor) return null;

    const id = Number(valor);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function obtenerIdServidorLocal() {
    const valor = Number(process.env.MONITOR_LOCAL_SERVER_ID);
    return Number.isSafeInteger(valor) && valor > 0 ? valor : null;
}

function prepararRegistro(registro: MonitoreoBaseDatos) {
    const configurado = registro.idBaseDatos === obtenerIdBaseDatosLocal();

    if (!configurado) {
        return {
            ...registro,
            idMonitoreoBD: null,
            fechaRegistro: null,
            tiempoRespuesta: null,
            tamanioMB: null,
            conexionesActivas: null,
            conexionesMaximas: null,
            estadoConexion: "Pendiente" as const,
            disponibilidad: "Sin verificar" as const,
            configurado: false
        };
    }

    return { ...registro, configurado: true };
}

export async function listarMonitoreoBasesDatos() {
    const [registros] = await pool.execute<MonitoreoBaseDatos[]>(
        `${consultaEstado(await tieneProcedencia())} ORDER BY b.idBaseDatos ASC`
    );

    return registros.map(prepararRegistro);
}

export async function obtenerMonitoreoBaseDatos(id: number) {
    const [registros] = await pool.execute<MonitoreoBaseDatos[]>(
        `${consultaEstado(await tieneProcedencia())} WHERE b.idBaseDatos = ?`,
        [id]
    );

    return registros[0] ? prepararRegistro(registros[0]) : null;
}

export async function obtenerHistorialBaseDatos(
    id: number,
    limite: number,
    desplazamiento: number
) {
    const baseDatos = await obtenerBaseDatosConfigurada(id);

    if (!baseDatos) {
        throw new ErrorMonitoreoBD("Base de datos no encontrada", 404);
    }

    if (id !== obtenerIdBaseDatosLocal()) {
        return { registros: [], total: 0 };
    }

    const [registros] = await pool.execute<HistorialMonitoreoBD[]>(
        `SELECT
            idMonitoreoBD,
            idBaseDatos,
            fechaRegistro,
            tiempoRespuesta,
            tamanioMB,
            conexionesActivas,
            conexionesMaximas,
            estadoConexion,
            disponibilidad
         FROM monitoreo_bd
         WHERE idBaseDatos = ?
         ORDER BY fechaRegistro DESC, idMonitoreoBD DESC
         LIMIT ? OFFSET ?`,
        [id, limite, desplazamiento]
    );
    const [totales] = await pool.execute<TotalRegistros[]>(
        `SELECT COUNT(*) AS total
         FROM monitoreo_bd
         WHERE idBaseDatos = ?`,
        [id]
    );

    return {
        registros,
        total: Number(totales[0]?.total || 0)
    };
}

async function obtenerBaseDatosConfigurada(id: number) {
    const [registros] = await pool.execute<BaseDatosConfigurada[]>(
        `SELECT
            b.idBaseDatos,
            b.idServidor,
            b.nombreBD,
            b.motorBD,
            b.estado AS estadoBD,
            s.estado AS estadoServidor
         FROM base_datos b
         INNER JOIN servidor s ON s.idServidor = b.idServidor
         WHERE b.idBaseDatos = ?`,
        [id]
    );

    return registros[0] ?? null;
}

function validarConfiguracion(baseDatos: BaseDatosConfigurada) {
    const idServidorLocal = obtenerIdServidorLocal();
    const esquema = process.env.DB_NAME;

    if (!idServidorLocal) {
        throw new ErrorMonitoreoBD(
            "El servidor local no está configurado",
            400
        );
    }

    if (baseDatos.idServidor !== idServidorLocal) {
        throw new ErrorMonitoreoBD(
            "La base de datos no está asociada al servidor local configurado",
            400
        );
    }

    if (
        !esquema ||
        baseDatos.nombreBD.toLocaleLowerCase() !== esquema.toLocaleLowerCase()
    ) {
        throw new ErrorMonitoreoBD(
            "El registro no corresponde al esquema MySQL configurado",
            400
        );
    }

    if (baseDatos.motorBD.toLocaleLowerCase() !== "mysql") {
        throw new ErrorMonitoreoBD(
            "El registro configurado no utiliza el motor MySQL",
            400
        );
    }

    if (baseDatos.estadoBD !== "Activo") {
        throw new ErrorMonitoreoBD(
            "La base de datos está administrativamente inactiva",
            409
        );
    }

    if (baseDatos.estadoServidor !== "Activo") {
        throw new ErrorMonitoreoBD(
            "El servidor asociado está administrativamente inactivo",
            409
        );
    }
}

async function guardarMedicion(id: number, metricas: MetricasBaseDatos) {
    const origen = await tieneProcedencia();
    const [resultado] = await pool.execute<ResultSetHeader>(
        `INSERT INTO monitoreo_bd (
            idBaseDatos,
            tiempoRespuesta,
            tamanioMB,
            conexionesActivas,
            conexionesMaximas,
            estadoConexion,
            disponibilidad${origen ? ", origen" : ""}
        ) VALUES (?, ?, ?, ?, ?, ?, ?${origen ? ", 'Recolector'" : ""})`,
        [
            id,
            metricas.tiempoRespuesta,
            metricas.tamanioMB,
            metricas.conexionesActivas,
            metricas.conexionesMaximas,
            metricas.estadoConexion,
            metricas.disponibilidad
        ]
    );

    return resultado.insertId;
}

async function obtenerMedicion(id: number) {
    const [registros] = await pool.execute<HistorialMonitoreoBD[]>(
        `SELECT
            idMonitoreoBD,
            idBaseDatos,
            fechaRegistro,
            tiempoRespuesta,
            tamanioMB,
            conexionesActivas,
            conexionesMaximas,
            estadoConexion,
            disponibilidad
         FROM monitoreo_bd
         WHERE idMonitoreoBD = ?`,
        [id]
    );

    return registros[0] ?? null;
}

export async function verificarBaseDatos(id: number) {
    const idLocal = obtenerIdBaseDatosLocal();

    if (!idLocal) {
        throw new ErrorMonitoreoBD(
            "El monitoreo local de MySQL no está configurado",
            400
        );
    }

    if (id !== idLocal) {
        throw new ErrorMonitoreoBD(
            "La base de datos no tiene un mecanismo de recolección configurado",
            400
        );
    }

    const baseDatos = await obtenerBaseDatosConfigurada(id);

    if (!baseDatos) {
        throw new ErrorMonitoreoBD("Base de datos no encontrada", 404);
    }

    validarConfiguracion(baseDatos);

    if (verificacionEnCurso) {
        throw new ErrorMonitoreoBD(
            "Ya existe una verificación de base de datos en curso",
            409
        );
    }

    verificacionEnCurso = true;

    try {
        let metricas: MetricasBaseDatos;

        try {
            metricas = await obtenerMetricasMySQL();
        } catch (error) {
            console.error("No se pudo consultar la instancia MySQL local:", error);
            metricas = {
                tiempoRespuesta: null,
                tamanioMB: null,
                conexionesActivas: null,
                conexionesMaximas: null,
                estadoConexion: "Desconectado",
                disponibilidad: "No disponible"
            };
        }

        const idMonitoreoBD = await guardarMedicion(id, metricas);

        try {
            await registrarAlertasBaseDatos(
                idMonitoreoBD,
                id,
                evaluarIndicadoresBaseDatos(metricas)
            );
        } catch (error) {
            console.error("No se pudieron evaluar alertas de MySQL:", error);
        }

        return obtenerMedicion(idMonitoreoBD);
    } finally {
        verificacionEnCurso = false;
    }
}

export function hayVerificacionBDEnCurso() {
    return verificacionEnCurso;
}

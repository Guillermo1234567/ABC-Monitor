import mysql, { RowDataPacket } from "mysql2/promise";
import { MetricasBaseDatos } from "../models/monitoreo-bd.model";
import { esBaseQAConfigurada } from "../config/ambiente";

interface EsquemaActual extends RowDataPacket {
    esquema: string | null;
}

interface TotalEsquemas extends RowDataPacket {
    total: number;
}

interface TamanioEsquema extends RowDataPacket {
    tamanioBytes: string | number | null;
}

interface VariableEstado extends RowDataPacket {
    Value: string;
}

interface LimiteConexiones extends RowDataPacket {
    maxConnections: string | number;
}

const BYTES_POR_MB = 1024 ** 2;

function obtenerTimeout() {
    const valor = Number(process.env.MONITOR_DB_TIMEOUT_MS || 5000);
    return Number.isSafeInteger(valor) && valor >= 1000
        ? valor
        : 5000;
}

function validarInstanciaLocal() {
    const host = (process.env.DB_HOST || "").trim().toLocaleLowerCase();
    const locales = new Set(["127.0.0.1", "localhost", "::1"]);

    if (!locales.has(host) && !esBaseQAConfigurada()) {
        throw new Error("La conexión MySQL configurada no corresponde a una instancia local");
    }
}

function redondear(valor: number) {
    return Number(valor.toFixed(2));
}

async function valorOpcional<T>(
    nombre: string,
    operacion: () => Promise<T>
) {
    try {
        return await operacion();
    } catch (error) {
        console.error(`No se pudo obtener ${nombre}:`, error);
        return null;
    }
}

export async function obtenerMetricasMySQL(): Promise<MetricasBaseDatos> {
    validarInstanciaLocal();
    const esquemaConfigurado = process.env.DB_NAME;

    if (!esquemaConfigurado) {
        throw new Error("DB_NAME no está configurado");
    }

    const timeout = obtenerTimeout();
    const conexion = await mysql.createConnection({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: esquemaConfigurado,
        connectTimeout: timeout
    });

    try {
        const inicio = process.hrtime.bigint();
        await conexion.execute<RowDataPacket[]>({
            sql: "SELECT 1",
            timeout
        });
        const fin = process.hrtime.bigint();
        const tiempoRespuesta = redondear(Number(fin - inicio) / 1_000_000);
        const [esquemas] = await conexion.execute<EsquemaActual[]>({
            sql: "SELECT DATABASE() AS esquema",
            timeout
        });

        if (
            !esquemas[0]?.esquema ||
            esquemas[0].esquema.toLocaleLowerCase()
                !== esquemaConfigurado.toLocaleLowerCase()
        ) {
            throw new Error("La base de datos configurada no está accesible");
        }

        const [existencia] = await conexion.execute<TotalEsquemas[]>({
            sql: `SELECT COUNT(*) AS total
                  FROM information_schema.SCHEMATA
                  WHERE SCHEMA_NAME = ?`,
            timeout
        }, [esquemaConfigurado]);

        if (Number(existencia[0]?.total || 0) !== 1) {
            throw new Error("La base de datos configurada no existe");
        }

        const tamanioMB = await valorOpcional(
            "el tamaño estimado de la base de datos",
            async () => {
                const [registros] = await conexion.execute<TamanioEsquema[]>({
                    sql: `SELECT COALESCE(
                              SUM(DATA_LENGTH + INDEX_LENGTH),
                              0
                          ) AS tamanioBytes
                          FROM information_schema.TABLES
                          WHERE TABLE_SCHEMA = ?`,
                    timeout
                }, [esquemaConfigurado]);
                const bytes = Number(registros[0]?.tamanioBytes);
                return Number.isFinite(bytes) && bytes >= 0
                    ? redondear(bytes / BYTES_POR_MB)
                    : null;
            }
        );
        const conexionesActivas = await valorOpcional(
            "Threads_connected de la instancia MySQL",
            async () => {
                const [registros] = await conexion.query<VariableEstado[]>({
                    sql: "SHOW GLOBAL STATUS LIKE 'Threads_connected'",
                    timeout
                });
                const valor = Number(registros[0]?.Value);
                return Number.isSafeInteger(valor) && valor >= 0
                    ? valor
                    : null;
            }
        );
        const conexionesMaximas = await valorOpcional(
            "max_connections de la instancia MySQL",
            async () => {
                const [registros] = await conexion.query<LimiteConexiones[]>({
                    sql: "SELECT @@GLOBAL.max_connections AS maxConnections",
                    timeout
                });
                const valor = Number(registros[0]?.maxConnections);
                return Number.isSafeInteger(valor) && valor >= 0
                    ? valor
                    : null;
            }
        );

        return {
            tiempoRespuesta,
            tamanioMB,
            conexionesActivas,
            conexionesMaximas,
            estadoConexion: "Conectado",
            disponibilidad: "Disponible"
        };
    } finally {
        try {
            await conexion.end();
        } catch {
            conexion.destroy();
        }
    }
}

import {
    currentLoad,
    fsSize,
    mem,
    services,
    time
} from "systeminformation";
import { statfs } from "node:fs/promises";
import { parse } from "node:path";
import {
    EstadoServicio,
    MetricasServidor
} from "../models/monitoreo-servidor.model";

const BYTES_POR_GB = 1024 ** 3;
const SISTEMAS_EXCLUIDOS = new Set([
    "autofs",
    "binfmt_misc",
    "cgroup",
    "cgroup2",
    "cifs",
    "configfs",
    "debugfs",
    "devtmpfs",
    "efivarfs",
    "fusectl",
    "fuse.sshfs",
    "hugetlbfs",
    "mqueue",
    "nfs",
    "nfs4",
    "nsfs",
    "overlay",
    "proc",
    "pstore",
    "ramfs",
    "securityfs",
    "smbfs",
    "squashfs",
    "sysfs",
    "tmpfs",
    "tracefs",
    "9p"
]);

function listaConfigurada(nombre: string) {
    return (process.env[nombre] || "")
        .split(",")
        .map(valor => valor.trim())
        .filter(Boolean);
}

function redondear(valor: number, decimales = 2) {
    return Number(valor.toFixed(decimales));
}

function porcentaje(valor: number) {
    if (!Number.isFinite(valor) || valor < 0 || valor > 100) {
        throw new Error("Métrica porcentual fuera de rango");
    }

    return redondear(valor);
}

async function obtenerServiciosConfigurados() {
    const nombres = listaConfigurada("MONITOR_SERVICES");

    if (nombres.length === 0) return null;

    try {
        const resultados = await services(nombres);
        const porNombre = new Map(
            resultados.map(servicio => [
                servicio.name.toLocaleLowerCase(),
                servicio
            ])
        );

        return nombres.map<EstadoServicio>(nombre => {
            const servicio = porNombre.get(nombre.toLocaleLowerCase());

            if (!servicio) {
                return {
                    nombre,
                    estado: "No encontrado",
                    modoInicio: null
                };
            }

            return {
                nombre: servicio.name,
                estado: servicio.running ? "Operativo" : "Detenido",
                modoInicio: servicio.startmode || null
            };
        });
    } catch {
        return nombres.map(nombre => ({
            nombre,
            estado: "Sin verificar" as const,
            modoInicio: null
        }));
    }
}

export async function obtenerMetricasLocales(): Promise<MetricasServidor> {
    const [carga, memoria, sistemas, tiempo, estadoServicios] =
        await Promise.all([
            currentLoad(),
            mem(),
            fsSize(),
            time(),
            obtenerServiciosConfigurados()
        ]);

    if (memoria.total <= 0) {
        throw new Error("No fue posible determinar la memoria total");
    }

    const memoriaDisponible = Number.isFinite(memoria.available)
        ? memoria.available
        : memoria.free;
    const usoMemoria = (
        (memoria.total - memoriaDisponible) / memoria.total
    ) * 100;
    const rutasAlmacenamiento = listaConfigurada(
        "MONITOR_STORAGE_MOUNTS"
    );
    const montajesConfigurados = rutasAlmacenamiento.map(
        valor => valor.toLocaleLowerCase()
    );
    const vistos = new Set<string>();
    const sistemasValidos = sistemas.filter(sistema => {
        const tipo = sistema.type.toLocaleLowerCase();
        const montaje = sistema.mount.toLocaleLowerCase();
        const dispositivo = sistema.fs.toLocaleLowerCase();
        const clave = dispositivo || montaje;

        if (
            sistema.size <= 0 ||
            !montaje ||
            SISTEMAS_EXCLUIDOS.has(tipo) ||
            vistos.has(clave)
        ) {
            return false;
        }

        if (
            montajesConfigurados.length > 0 &&
            !montajesConfigurados.includes(montaje) &&
            !montajesConfigurados.includes(dispositivo)
        ) {
            return false;
        }

        vistos.add(clave);
        return true;
    });
    let totalBytes = sistemasValidos.reduce(
        (total, sistema) => total + sistema.size,
        0
    );
    let libreBytes = sistemasValidos.reduce(
        (total, sistema) => total + sistema.available,
        0
    );

    if (totalBytes <= 0) {
        const rutas = rutasAlmacenamiento.length > 0
            ? rutasAlmacenamiento
            : [parse(process.cwd()).root];
        const rutasUnicas = [...new Set(rutas)];
        const estadisticas = await Promise.all(
            rutasUnicas.map(async ruta => {
                try {
                    return await statfs(ruta);
                } catch {
                    return null;
                }
            })
        );

        totalBytes = estadisticas.reduce(
            (total, sistema) => sistema
                ? total + sistema.blocks * sistema.bsize
                : total,
            0
        );
        libreBytes = estadisticas.reduce(
            (total, sistema) => sistema
                ? total + sistema.bavail * sistema.bsize
                : total,
            0
        );
    }

    const usadoBytes = totalBytes - libreBytes;
    const almacenamiento = totalBytes > 0
        ? porcentaje((usadoBytes / totalBytes) * 100)
        : null;
    const uptime = tiempo?.uptime;

    return {
        cpu: porcentaje(carga.currentLoad),
        memoriaRAM: porcentaje(usoMemoria),
        almacenamiento,
        espacioTotalGB: totalBytes > 0
            ? redondear(totalBytes / BYTES_POR_GB)
            : null,
        espacioLibreGB: totalBytes > 0
            ? redondear(libreBytes / BYTES_POR_GB)
            : null,
        tiempoActividadSegundos:
            typeof uptime === "number" && uptime >= 0
                ? Math.floor(uptime)
                : null,
        disponibilidad: "Disponible",
        estadoServicios
    };
}

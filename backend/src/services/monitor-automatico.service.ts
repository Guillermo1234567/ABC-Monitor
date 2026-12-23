import {
    ErrorMonitoreo,
    obtenerIdServidorLocal,
    verificarServidor
} from "./monitoreo-servidor.service";

let temporizador: NodeJS.Timeout | null = null;
let activo = false;

function obtenerIntervalo() {
    const configurado = Number(process.env.MONITOR_INTERVAL_MS || 30000);

    if (!Number.isSafeInteger(configurado) || configurado < 1000) {
        return 30000;
    }

    return configurado;
}

async function ejecutarCiclo() {
    if (!activo) return;

    const idServidor = obtenerIdServidorLocal();

    if (idServidor) {
        try {
            await verificarServidor(idServidor);
        } catch (error) {
            if (
                !(error instanceof ErrorMonitoreo) ||
                error.estadoHTTP !== 409
            ) {
                console.error("Error en monitoreo automático:", error);
            }
        }
    }

    if (activo) {
        temporizador = setTimeout(ejecutarCiclo, obtenerIntervalo());
    }
}

export function iniciarMonitoreoAutomatico() {
    if (activo) return;

    activo = true;
    temporizador = setTimeout(ejecutarCiclo, obtenerIntervalo());
}

export function detenerMonitoreoAutomatico() {
    activo = false;

    if (temporizador) {
        clearTimeout(temporizador);
        temporizador = null;
    }
}

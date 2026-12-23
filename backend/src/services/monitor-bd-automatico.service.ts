import {
    ErrorMonitoreoBD,
    obtenerIdBaseDatosLocal,
    verificarBaseDatos
} from "./monitoreo-bd.service";

let temporizador: NodeJS.Timeout | null = null;
let activo = false;

function obtenerIntervalo() {
    const valor = Number(process.env.MONITOR_DB_INTERVAL_MS || 30000);
    return Number.isSafeInteger(valor) && valor >= 1000
        ? valor
        : 30000;
}

async function ejecutarCiclo() {
    if (!activo) return;

    const idBaseDatos = obtenerIdBaseDatosLocal();

    if (idBaseDatos) {
        try {
            await verificarBaseDatos(idBaseDatos);
        } catch (error) {
            if (
                !(error instanceof ErrorMonitoreoBD) ||
                error.estadoHTTP !== 409
            ) {
                console.error("Error en monitoreo automático de MySQL:", error);
            }
        }
    }

    if (activo) {
        temporizador = setTimeout(ejecutarCiclo, obtenerIntervalo());
    }
}

export function iniciarMonitoreoBDAutomatico() {
    if (activo) return;

    activo = true;
    temporizador = setTimeout(ejecutarCiclo, obtenerIntervalo());
}

export function detenerMonitoreoBDAutomatico() {
    activo = false;

    if (temporizador) {
        clearTimeout(temporizador);
        temporizador = null;
    }
}

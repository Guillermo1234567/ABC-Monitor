import "dotenv/config";
import app from "./app";
import pool, { verificarConexion } from "./config/database";
import { rutaApi } from "./config/ambiente";
import {
    detenerMonitoreoAutomatico,
    iniciarMonitoreoAutomatico
} from "./services/monitor-automatico.service";
import {
    detenerMonitoreoBDAutomatico,
    iniciarMonitoreoBDAutomatico
} from "./services/monitor-bd-automatico.service";

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
let servidorHTTP: ReturnType<typeof app.listen> | null = null;
let cerrando = false;

async function iniciarServidor(): Promise<void> {
    try {
        await verificarConexion();

        servidorHTTP = app.listen(PORT, HOST, () => {
            console.log("========================================");
            console.log("ABC MONITOR - BACKEND");
            console.log("========================================");
            console.log(`Servidor: http://${HOST}:${PORT}`);
            console.log(`Estado: http://${HOST}:${PORT}${rutaApi}/health`);
            console.log(`Base de datos: ${process.env.DB_NAME || "abc_monitor"}`);
            console.log("========================================");
            iniciarMonitoreoAutomatico();
            iniciarMonitoreoBDAutomatico();
        });
    } catch (error) {
        console.error("Error al iniciar el servidor:", error);
        process.exit(1);
    }
}

async function cerrarServidor(senal: string) {
    if (cerrando) return;

    cerrando = true;
    console.log(`Cerrando backend por ${senal}`);
    detenerMonitoreoAutomatico();
    detenerMonitoreoBDAutomatico();

    if (servidorHTTP) {
        await new Promise<void>(resolve => {
            servidorHTTP?.close(() => resolve());
        });
    }

    await pool.end();
}

process.on("SIGINT", () => {
    cerrarServidor("SIGINT")
        .then(() => process.exit(0))
        .catch(error => {
            console.error("Error durante el cierre:", error);
            process.exit(1);
        });
});

process.on("SIGTERM", () => {
    cerrarServidor("SIGTERM")
        .then(() => process.exit(0))
        .catch(error => {
            console.error("Error durante el cierre:", error);
            process.exit(1);
        });
});

iniciarServidor();

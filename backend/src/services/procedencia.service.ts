import { RowDataPacket } from "mysql2";
import pool from "../config/database";

let verificacion: Promise<boolean> | undefined;

export function tieneProcedencia() {
    if (!verificacion) {
        verificacion = pool.execute<(RowDataPacket & { total: number })[]>(
            "SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'origen' AND TABLE_NAME IN ('monitoreo_servidor', 'monitoreo_bd')"
        ).then(([[fila]]) => Number(fila?.total) === 2).catch(error => {
            verificacion = undefined;
            throw error;
        });
    }
    return verificacion;
}

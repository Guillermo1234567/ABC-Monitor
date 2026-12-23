import "dotenv/config";
import mysql from "mysql2/promise";
import { esQA, esBaseQAConfigurada } from "./ambiente";

if (esQA && !esBaseQAConfigurada()) {
    throw new Error("QA requiere la base abc_monitor_qa del servicio mysql.");
}

const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

export async function verificarConexion(): Promise<void> {
    const connection = await pool.getConnection();

    try {
        await connection.ping();
        console.log("Conexion con MySQL establecida correctamente");
    } finally {
        connection.release();
    }
}

export default pool;

import express from "express";
import cors from "cors";
import helmet from "helmet";
import pool from "./config/database";
import authRoutes from "./routes/auth.routes";
import servidorRoutes from "./routes/servidor.routes";
import baseDatosRoutes from "./routes/base-datos.routes";
import monitoreoServidorRoutes from "./routes/monitoreo-servidor.routes";
import monitoreoBDRoutes from "./routes/monitoreo-bd.routes";
import alertaRoutes from "./routes/alerta.routes";
import historialRoutes from "./routes/historial.routes";
import reporteRoutes from "./routes/reporte.routes";
import dashboardRoutes from "./routes/dashboard.routes";
import { origenesFrontend, protegerOrigen } from "./middlewares/auth.middleware";
import { rutaApi } from "./config/ambiente";

const app = express();

app.use(helmet());

app.use(cors({
    origin: origenesFrontend,
    credentials: true
}));

app.use(express.json());
app.use(rutaApi, protegerOrigen);

app.use(`${rutaApi}/auth`, authRoutes);
app.use(`${rutaApi}/servidores`, servidorRoutes);
app.use(`${rutaApi}/bases-datos`, baseDatosRoutes);
app.use(`${rutaApi}/monitoreo-servidores`, monitoreoServidorRoutes);
app.use(`${rutaApi}/monitoreo-bd`, monitoreoBDRoutes);
app.use(`${rutaApi}/alertas`, alertaRoutes);
app.use(`${rutaApi}/historial`, historialRoutes);
app.use(`${rutaApi}/reportes`, reporteRoutes);
app.use(`${rutaApi}/dashboard`, dashboardRoutes);

app.get("/", (_req, res) => {
    res.json({
        sistema: "ABC Monitor",
        version: "1.0.0",
        estado: "Operativo"
    });
});

app.get(`${rutaApi}/health`, async (_req, res) => {
    try {
        await pool.query("SELECT 1");

        res.json({
            sistema: "ABC Monitor",
            servidor: "Operativo",
            baseDatos: "Conectada",
            fecha: new Date().toISOString()
        });
    } catch {
        res.status(503).json({
            sistema: "ABC Monitor",
            servidor: "Operativo",
            baseDatos: "No disponible"
        });
    }
});

export default app;

import { RowDataPacket } from "mysql2";
import { MetricasServidor } from "./monitoreo-servidor.model";
import { MetricasBaseDatos } from "./monitoreo-bd.model";

export type TipoRecursoHistorial = "Servidor" | "Base de datos";

export interface FiltrosHistorial {
    tipoRecurso?: TipoRecursoHistorial;
    idRecurso?: number;
    disponibilidad?: MetricasServidor["disponibilidad"];
    fechaDesde?: string;
    fechaHasta?: string;
    busqueda?: string;
}

export interface RecursoHistorial extends RowDataPacket {
    tipoRecurso: TipoRecursoHistorial;
    idRecurso: number;
    nombreRecurso: string;
    nombreServidor: string;
}

export interface MedicionHistorial extends RecursoHistorial,
    Omit<MetricasServidor, "estadoServicios">,
    Omit<MetricasBaseDatos, "estadoConexion"> {
    idHistorial: string;
    origenMedicion: "Recolector" | "Demostracion" | null;
    fechaRegistro: Date;
    estadoConexion: MetricasBaseDatos["estadoConexion"] | null;
}

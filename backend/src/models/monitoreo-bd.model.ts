import { RowDataPacket } from "mysql2";

export type EstadoConexionBD = "Conectado" | "Desconectado" | "Pendiente";
export type DisponibilidadBD =
    | "Disponible"
    | "No disponible"
    | "Sin verificar";

export interface MetricasBaseDatos {
    tiempoRespuesta: number | null;
    tamanioMB: number | null;
    conexionesActivas: number | null;
    conexionesMaximas: number | null;
    estadoConexion: EstadoConexionBD;
    disponibilidad: DisponibilidadBD;
}

export interface MonitoreoBaseDatos
    extends RowDataPacket, MetricasBaseDatos {
    idMonitoreoBD: number | null;
    idBaseDatos: number;
    idServidor: number;
    nombreBD: string;
    motorBD: string;
    version: string;
    edicion: string | null;
    estadoAdministrativoBD: "Activo" | "Inactivo";
    nombreServidor: string;
    direccionIP: string;
    estadoAdministrativoServidor: "Activo" | "Inactivo";
    fechaRegistro: Date | null;
    configurado: boolean;
}

export interface HistorialMonitoreoBD
    extends RowDataPacket, MetricasBaseDatos {
    idMonitoreoBD: number;
    idBaseDatos: number;
    fechaRegistro: Date;
}

import { RowDataPacket } from "mysql2";

export type DisponibilidadServidor =
    | "Disponible"
    | "No disponible"
    | "Sin verificar";

export interface EstadoServicio {
    nombre: string;
    estado: "Operativo" | "Detenido" | "No encontrado" | "Sin verificar";
    modoInicio: string | null;
}

export interface MetricasServidor {
    cpu: number | null;
    memoriaRAM: number | null;
    almacenamiento: number | null;
    espacioTotalGB: number | null;
    espacioLibreGB: number | null;
    tiempoActividadSegundos: number | null;
    disponibilidad: DisponibilidadServidor;
    estadoServicios: EstadoServicio[] | null;
}

export interface MonitoreoServidor extends RowDataPacket, MetricasServidor {
    idMonitoreoServidor: number | null;
    idServidor: number;
    nombreServidor: string;
    direccionIP: string;
    sistemaOperativo: string;
    estadoAdministrativo: "Activo" | "Inactivo";
    fechaRegistro: Date | null;
    configurado: boolean;
}

export interface HistorialMonitoreoServidor
    extends RowDataPacket, MetricasServidor {
    idMonitoreoServidor: number;
    idServidor: number;
    fechaRegistro: Date;
}

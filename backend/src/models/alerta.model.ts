import { RowDataPacket } from "mysql2";

export type SeveridadAlerta = "Alta" | "Media" | "Baja";
export type EstadoAlerta = "Activa" | "Atendida";
export type TipoRecursoAlerta = "Servidor" | "Base de datos";

export interface IncidenciaEvaluada {
    tipoAlerta: string;
    descripcion: string;
    severidad: SeveridadAlerta;
}

export interface Alerta extends RowDataPacket {
    idAlerta: number;
    idMonitoreoServidor: number | null;
    idMonitoreoBD: number | null;
    idUsuario: number | null;
    tipoAlerta: string;
    descripcion: string;
    severidad: SeveridadAlerta;
    estado: EstadoAlerta;
    fechaAlerta: Date;
    fechaAtencion: Date | null;
    observacion: string | null;
    tipoRecurso: TipoRecursoAlerta;
    idRecurso: number;
    nombreRecurso: string;
    fechaMedicion: Date;
    usuarioAtencion: string | null;
}

export interface ResumenAlertas {
    total: number;
    activas: number;
    criticas: number;
    atendidas: number;
    activasAlta: number;
    activasMedia: number;
    activasBaja: number;
}

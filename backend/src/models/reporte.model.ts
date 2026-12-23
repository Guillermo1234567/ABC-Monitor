import { RowDataPacket } from "mysql2";

export const tiposReporte = ["Diario", "Semanal", "Mensual", "Personalizado"] as const;
export const tiposRecursoReporte = ["Todos", "Servidor", "Base de datos"] as const;
export type TipoReporte = typeof tiposReporte[number];
export type TipoRecursoReporte = typeof tiposRecursoReporte[number];

export interface PeriodoReporte {
    tipoRecurso: TipoRecursoReporte;
    fechaInicio: string;
    fechaFin: string;
}

export interface NuevoReporte extends PeriodoReporte {
    titulo: string;
    tipoReporte: TipoReporte;
}

export interface Reporte extends RowDataPacket, NuevoReporte {
    idReporte: string;
    idUsuario: number;
    usuarioGenerador: string;
    fechaGeneracion: Date;
    totalMediciones: number;
    totalRecursos: number;
    totalIncidencias: number;
    disponibilidadPromedio: string | null;
    conclusion: string | null;
}

export interface FiltrosReporte {
    tipoReporte?: TipoReporte;
    tipoRecurso?: TipoRecursoReporte;
    busqueda?: string;
}

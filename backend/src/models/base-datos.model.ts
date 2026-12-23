import { RowDataPacket } from "mysql2";

export interface BaseDatos extends RowDataPacket {
    idBaseDatos: number;
    idServidor: number;
    nombreBD: string;
    motorBD: string;
    version: string;
    edicion: string | null;
    fechaInstalacion: Date | null;
    descripcion: string | null;
    fechaRegistro: Date;
    estado: "Activo" | "Inactivo";
    nombreServidor: string;
    direccionIP: string;
    estadoServidor: "Activo" | "Inactivo";
}

export interface DatosBaseDatos {
    idServidor: number;
    nombreBD: string;
    motorBD: string;
    version: string;
    edicion: string | null;
    fechaInstalacion: string;
    descripcion: string | null;
    estado: "Activo" | "Inactivo";
}

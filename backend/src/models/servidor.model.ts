import { RowDataPacket } from "mysql2";

export interface Servidor extends RowDataPacket {
    idServidor: number;
    idUsuario: number;
    nombreServidor: string;
    direccionIP: string;
    tipoServidor: string;
    sistemaOperativo: string;
    versionSO: string;
    ubicacion: string | null;
    responsable: string | null;
    entorno: "Produccion" | "Desarrollo" | "Pruebas";
    descripcion: string | null;
    fechaRegistro: Date;
    estado: "Activo" | "Inactivo";
}

export interface DatosServidor {
    nombreServidor: string;
    direccionIP: string;
    tipoServidor: string;
    sistemaOperativo: string;
    versionSO: string;
    ubicacion: string | null;
    responsable: string | null;
    entorno: "Produccion" | "Desarrollo" | "Pruebas";
    descripcion: string | null;
    estado: "Activo" | "Inactivo";
}

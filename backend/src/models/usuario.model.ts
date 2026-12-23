import { RowDataPacket } from "mysql2";

export interface Usuario extends RowDataPacket {
    idUsuario: number;
    nombre: string;
    correo: string;
    contrasena: string;
    rol: "Administrador" | "Operador";
    estado: "Activo" | "Inactivo";
}

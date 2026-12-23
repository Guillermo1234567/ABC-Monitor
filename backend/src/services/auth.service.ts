import bcrypt from "bcryptjs";
import { emitirSesion } from "./sesion.service";
import pool from "../config/database";
import { Usuario } from "../models/usuario.model";

export async function autenticarUsuario(
    correo: string,
    contrasena: string
) {
    const [usuarios] = await pool.execute<Usuario[]>(
        `SELECT idUsuario, nombre, correo, contrasena, rol, estado
         FROM usuario
         WHERE correo = ?
         LIMIT 1`,
        [correo]
    );

    const usuario = usuarios[0];

    if (!usuario || usuario.estado !== "Activo" ||
        (usuario.rol !== "Administrador" && usuario.rol !== "Operador")) {
        return null;
    }

    const contrasenaValida = await bcrypt.compare(
        contrasena,
        usuario.contrasena
    );

    if (!contrasenaValida) {
        return null;
    }

    return {
        ...emitirSesion(usuario.idUsuario, usuario.rol),
        usuario: {
            idUsuario: usuario.idUsuario,
            nombre: usuario.nombre,
            correo: usuario.correo,
            rol: usuario.rol
        }
    };
}

const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
require('dotenv/config');

async function crearAdministrador() {
    const env = process.env;
    assert.ok(env.APP_ENV !== 'qa' && env.DB_NAME === 'abc_monitor' &&
        ['127.0.0.1', 'localhost', '::1'].includes(env.DB_HOST) &&
        Number(env.DB_PORT || 3306) === 3306, 'Se requiere un esquema abc_monitor local en DEV');
    const correo = (process.argv[2] || '').toLowerCase().trim();
    assert.ok(correo.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo), 'Indica un correo válido');
    assert.ok(!process.stdin.isTTY, 'Proporciona la contraseña mediante la entrada estándar');
    let entrada = '';
    process.stdin.setEncoding('utf8');
    for await (const parte of process.stdin) entrada += parte;
    const clave = entrada.replace(/\r?\n$/, '');
    assert.ok(clave.length >= 12 && Buffer.byteLength(clave, 'utf8') <= 72 && !/[\r\n]/.test(clave),
        'La contraseña debe tener al menos 12 caracteres y como máximo 72 bytes UTF-8');
    const contrasena = await bcrypt.hash(clave, 12);
    const conexion = await mysql.createConnection({
        host: env.DB_HOST, port: 3306, database: env.DB_NAME, user: env.DB_USER, password: env.DB_PASSWORD
    });
    try {
        await conexion.execute(
            "INSERT INTO usuario (nombre, correo, contrasena, rol, estado) VALUES (?, ?, ?, 'Administrador', 'Activo')",
            ['Administrador DEV', correo, contrasena]
        );
        console.log('Cuenta de Administrador DEV creada.');
    } finally {
        await conexion.end();
    }
}

crearAdministrador().catch(error => {
    console.error(error.code === 'ER_DUP_ENTRY' ? 'La cuenta ya existe; no se sobrescribió.' :
        (error.code || error.message));
    process.exitCode = 1;
});

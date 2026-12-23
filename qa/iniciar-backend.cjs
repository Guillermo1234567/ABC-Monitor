const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');

async function preparar() {
    const env = process.env;
    assert.ok(env.APP_ENV === 'qa' && env.DB_HOST === 'mysql' && env.DB_PORT === '3306' &&
        env.DB_NAME === 'abc_monitor_qa' && env.DB_USER === 'abc_qa', 'Destino QA no válido');
    const secretos = [env.DB_PASSWORD, env.JWT_SECRET, env.QA_ADMIN_PASSWORD, env.QA_OPERADOR_PASSWORD];
    assert.ok(secretos.every(valor => valor && valor.length >= 24) &&
        [env.QA_ADMIN_PASSWORD, env.QA_OPERADOR_PASSWORD].every(valor => Buffer.byteLength(valor, 'utf8') <= 72) &&
        new Set(secretos).size === secretos.length, 'Se requieren secretos QA exclusivos');
    const conexion = await mysql.createConnection({
        host: env.DB_HOST, port: 3306, database: env.DB_NAME,
        user: env.DB_USER, password: env.DB_PASSWORD
    });
    try {
        await conexion.beginTransaction();
        let idAdmin;
        for (const [correo, nombre, rol, clave] of [
            ['admin@qa.abc.test', 'Administrador QA', 'Administrador', env.QA_ADMIN_PASSWORD],
            ['operador@qa.abc.test', 'Operador QA', 'Operador', env.QA_OPERADOR_PASSWORD]
        ]) {
            const [[cuenta]] = await conexion.execute(
                'SELECT idUsuario, rol, estado, contrasena FROM usuario WHERE correo = ?', [correo]
            );
            let id;
            if (cuenta) {
                assert.ok(cuenta.rol === rol && cuenta.estado === 'Activo' && await bcrypt.compare(clave, cuenta.contrasena),
                    'La cuenta inicial QA no coincide con el volumen y .env.qa');
                id = cuenta.idUsuario;
            } else {
                const [resultado] = await conexion.execute(
                    'INSERT INTO usuario (nombre, correo, contrasena, rol) VALUES (?, ?, ?, ?)',
                    [nombre, correo, await bcrypt.hash(clave, 12), rol]
                );
                id = resultado.insertId;
            }
            if (rol === 'Administrador') idAdmin = id;
        }

        const ip = '192.0.2.20';
        const nombreServidor = 'SRV-DOCKER-QA';
        const [[servidor]] = await conexion.execute(
            'SELECT idServidor, nombreServidor, estado FROM servidor WHERE direccionIP = ?', [ip]
        );
        let idServidor = servidor?.idServidor;
        if (servidor) {
            assert.ok(servidor.nombreServidor === nombreServidor && servidor.estado === 'Activo', 'Servidor de prueba QA incompatible');
        } else {
            const [resultado] = await conexion.execute(
                'INSERT INTO servidor (idUsuario,nombreServidor,direccionIP,tipoServidor,sistemaOperativo,versionSO,entorno) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [idAdmin, nombreServidor, ip, 'Contenedor', 'Linux', 'Debian 12', 'Pruebas']
            );
            idServidor = resultado.insertId;
        }
        const [[base]] = await conexion.execute(
            "SELECT idBaseDatos, estado FROM base_datos WHERE idServidor = ? AND nombreBD = ? AND motorBD = 'MySQL'",
            [idServidor, env.DB_NAME]
        );
        let idBD = base?.idBaseDatos;
        if (base) {
            assert.equal(base.estado, 'Activo', 'Base de datos de prueba QA inactiva');
        } else {
            const [resultado] = await conexion.execute(
                'INSERT INTO base_datos (idServidor,nombreBD,motorBD,version,edicion,fechaInstalacion) VALUES (?,?,?,?,?,CURRENT_DATE)',
                [idServidor, env.DB_NAME, 'MySQL', '8.4', 'Community']
            );
            idBD = resultado.insertId;
        }
        await conexion.commit();
        env.MONITOR_LOCAL_SERVER_ID = String(idServidor);
        env.MONITOR_LOCAL_DB_ID = String(idBD);
    } catch (error) {
        await conexion.rollback();
        throw error;
    } finally {
        await conexion.end();
    }
}

preparar().then(() => require('./dist/server')).catch(error => {
    console.error('No se pudo iniciar QA:', error.code || (error.name === 'AssertionError' ? error.message : 'Error de inicialización'));
    process.exitCode = 1;
});

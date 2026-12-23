const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: esperar } = require('node:timers/promises');
const mysql = require('mysql2/promise');
require('dotenv/config');

const esquema = 'abc_monitor';
function localizarBinarios() {
    const directorios = [
        process.env.MYSQL_BIN_DIR,
        ...String(process.env.PATH || '').split(path.delimiter)
    ].filter(Boolean);
    if (process.env.ProgramFiles) {
        const carpeta = path.join(process.env.ProgramFiles, 'MySQL');
        if (fs.existsSync(carpeta)) {
            const instalaciones = fs.readdirSync(carpeta, { withFileTypes: true })
                .filter(x => x.isDirectory() && x.name.startsWith('MySQL Server '))
                .sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
            directorios.push(...instalaciones.map(x => path.join(carpeta, x.name, 'bin')));
        }
    }
    const encontrada = directorios.find(ruta => ['mysql.exe', 'mysqldump.exe', 'mysqld.exe']
        .every(binario => fs.existsSync(path.join(ruta, binario))));
    if (!encontrada) throw new Error('Agrega los binarios de MySQL al PATH o indica MYSQL_BIN_DIR.');
    return encontrada;
}

const binarios = localizarBinarios();
const tablasMedicion = ['monitoreo_bd', 'monitoreo_servidor'];
const opciones = { dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, connectTimeout: 5000 };
const base = {
    ...opciones,
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: esquema
};
const digest = valor => createHash('sha256').update(valor).digest('hex');
const identificador = valor => '`' + valor.replaceAll('`', '``') + '`';
const rutaMigracion = path.resolve(__dirname, '../../database/migrations/001_procedencia_monitoreo.sql');

function ejecutarBinario(programa, argumentos, extra = {}) {
    const resultado = spawnSync(path.join(binarios, programa + '.exe'), argumentos, {
        windowsHide: true, timeout: 60000, stdio: 'ignore', ...extra
    });
    if (resultado.error || resultado.status !== 0) {
        throw new Error(programa + ' no completó la operación (' + (resultado.error?.code || resultado.status) + ')');
    }
}

async function inventario(conexion, columnasOriginales) {
    const [columnas] = await conexion.execute(
        `SELECT C.TABLE_NAME AS tabla, C.COLUMN_NAME AS columna
         FROM information_schema.COLUMNS C INNER JOIN information_schema.TABLES T
           ON T.TABLE_SCHEMA = C.TABLE_SCHEMA AND T.TABLE_NAME = C.TABLE_NAME
         WHERE C.TABLE_SCHEMA = ? AND T.TABLE_TYPE = 'BASE TABLE'
         ORDER BY C.TABLE_NAME, C.ORDINAL_POSITION`, [esquema]
    );
    const porTabla = Object.groupBy(columnas, fila => fila.tabla);
    const [objetos] = await conexion.execute(
        `SELECT TABLE_NAME AS nombre, TABLE_TYPE AS tipo FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?
         UNION ALL SELECT ROUTINE_NAME, ROUTINE_TYPE FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ?
         UNION ALL SELECT TRIGGER_NAME, 'TRIGGER' FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?
         UNION ALL SELECT EVENT_NAME, 'EVENT' FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ?
         ORDER BY tipo, nombre`, [esquema, esquema, esquema, esquema]
    );
    const tablas = {};
    for (const [tabla, estructura] of Object.entries(porTabla)) {
        const nombres = columnasOriginales?.[tabla]?.columnas ?? estructura.map(c => c.columna);
        const consulta = 'SELECT ' + nombres.map(identificador).join(', ') + ' FROM ' + identificador(tabla);
        const [filas] = await conexion.query(consulta);
        tablas[tabla] = { columnas: nombres, cantidad: filas.length, huella: digest(JSON.stringify(filas.map(f => JSON.stringify(f)).sort())) };
    }
    return { objetos, tablas };
}

async function origen(conexion) {
    const [filas] = await conexion.execute(
        `SELECT TABLE_NAME AS tabla, COLUMN_TYPE AS tipo, IS_NULLABLE AS anulable, COLUMN_DEFAULT AS predeterminado
         FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND COLUMN_NAME = 'origen'
           AND TABLE_NAME IN ('monitoreo_bd', 'monitoreo_servidor') ORDER BY TABLE_NAME`, [esquema]
    );
    return filas;
}

function comprobarOrigen(filas) {
    assert.deepEqual(filas.map(f => f.tabla), tablasMedicion);
    for (const fila of filas) {
        assert.equal(fila.tipo, "enum('Recolector','Demostracion')");
        assert.equal(fila.anulable, 'YES');
        assert.equal(fila.predeterminado, null);
    }
}

async function usarInstanciaAislada(directorio, inicializar, operacion) {
    const datadir = path.join(directorio, 'restauracion-aislada');
    const mysqld = path.join(binarios, 'mysqld.exe');
    const log = '--log-error=' + path.join(datadir, 'servidor.log');
    if (inicializar) {
        fs.mkdirSync(datadir);
        ejecutarBinario('mysqld', ['--no-defaults', '--initialize-insecure', '--datadir=' + datadir, log]);
    }
    const pipe = 'abc_restore_' + randomUUID().replaceAll('-', '');
    const socketPath = '\\\\.\\pipe\\' + pipe;
    const proc = spawn(mysqld, ['--no-defaults', '--datadir=' + datadir, log, '--skip-networking',
        '--enable-named-pipe', '--socket=' + pipe, '--mysqlx=OFF'], { windowsHide: true, stdio: 'ignore' });
    const salida = new Promise(ok => { proc.once('exit', ok); proc.once('error', ok); });
    let conexion;
    const aislada = { ...opciones, user: 'root', socketPath, connectTimeout: 1000 };
    try {
        for (let i = 0; i < 25 && !conexion && proc.exitCode === null; i++) {
            try { conexion = await mysql.createConnection(aislada); } catch { await esperar(400); }
        }
        if (!conexion) throw new Error('No arrancó la instancia aislada por tubería local');
        await operacion(conexion, pipe, aislada);
    } finally {
        if (conexion) {
            try { await conexion.query('SHUTDOWN'); } catch {}
            conexion.destroy();
        }
        if (proc.exitCode === null) {
            const detenido = await Promise.race([salida.then(() => true), esperar(5000).then(() => false)]);
            if (!detenido) {
                proc.kill();
                await salida;
            }
        }
    }
}

async function restaurar(archivo, directorio, esperado) {
    await usarInstanciaAislada(directorio, true, async (conexion, pipe) => {
        await conexion.query('CREATE DATABASE abc_monitor');
        const fd = fs.openSync(archivo, 'r');
        try {
            const entorno = { ...process.env };
            delete entorno.MYSQL_PWD;
            ejecutarBinario('mysql', ['--no-defaults', '--protocol=PIPE', '--socket=' + pipe,
                '--user=root', '--default-character-set=utf8mb4', esquema],
            { env: entorno, stdio: [fd, 'ignore', 'ignore'] });
        } finally {
            fs.closeSync(fd);
        }
        await conexion.query('USE abc_monitor');
        assert.deepEqual(await inventario(conexion), esperado, 'La restauración difiere del origen');
        for (const objeto of esperado.objetos.filter(f => f.tipo === 'VIEW')) {
            await conexion.query('SELECT * FROM ' + identificador(objeto.nombre) + ' LIMIT 0');
        }
    });
}

async function verificarMonitoreo(directorio, evidencia, instrucciones) {
    await usarInstanciaAislada(directorio, false, async (conexion, _pipe, opcionesAisladas) => {
        await conexion.query('USE abc_monitor');
        if (!(await origen(conexion)).length) {
            assert.deepEqual(await inventario(conexion), evidencia.esperado);
            for (const instruccion of instrucciones) await conexion.query(instruccion);
        }
        comprobarOrigen(await origen(conexion));
        const destino = mysql.createPool({ ...opcionesAisladas, database: esquema });
        const pool = require('../dist/config/database').default;
        pool.execute = destino.execute.bind(destino);
        pool.query = destino.query.bind(destino);
        pool.getConnection = destino.getConnection.bind(destino);
        try {
            const { obtenerIdServidorLocal, verificarServidor } = require('../dist/services/monitoreo-servidor.service');
            const { obtenerIdBaseDatosLocal, verificarBaseDatos } = require('../dist/services/monitoreo-bd.service');
            const { listarHistorial } = require('../dist/services/historial.service');
            const { obtenerResumenDashboard, obtenerRendimientoDashboard } = require('../dist/services/dashboard.service');
            const servidor = obtenerIdServidorLocal();
            const bd = obtenerIdBaseDatosLocal();
            assert.ok(servidor && bd, 'Los dos recolectores deben estar configurados');
            const ms = await verificarServidor(servidor);
            const mb = await verificarBaseDatos(bd);
            assert.equal(ms?.disponibilidad, 'Disponible', 'La medición real del servidor no resultó disponible');
            assert.equal(mb?.disponibilidad, 'Disponible', 'La medición real de MySQL no resultó disponible');
            assert.ok(Number.isFinite(Number(ms.cpu)) && ms.cpu != null);
            assert.ok(Number.isFinite(Number(mb.tiempoRespuesta)) && mb.tiempoRespuesta != null);
            for (const [tipoRecurso, idRecurso, idMedicion] of [
                ['Servidor', servidor, ms.idMonitoreoServidor],
                ['Base de datos', bd, mb.idMonitoreoBD]
            ]) {
                const historial = await listarHistorial({ tipoRecurso, idRecurso }, 1, 10);
                const actual = historial.registros.find(f => f.idHistorial === tipoRecurso + ':' + idMedicion);
                assert.equal(actual?.origenMedicion, 'Recolector');
            }
            const resumen = await obtenerResumenDashboard();
            assert.equal(resumen.procedenciaVerificada, true);
            assert.ok(resumen.servidores.disponibles >= 1 && resumen.basesDatos.disponibles >= 1);
            const serie = await obtenerRendimientoDashboard('24');
            assert.equal(serie.procedenciaVerificada, true);
            assert.equal(serie.serie.length, 12);
            console.log('Monitoreo real verificado: servidor y MySQL disponibles; ambas escrituras de prueba en la copia y visibles como Recolector.');
        } finally {
            await destino.end();
            await pool.end();
        }
    });
}

async function main() {
    if (process.argv[2] === 'verificar-instalacion') {
        const temporal = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'ABCMonitor-instalacion-'));
        await usarInstanciaAislada(temporal, true, async (conexion, pipe) => {
            const instalador = path.resolve(__dirname, '../../database/instalar-dev.ps1');
            const cliente = path.join(binarios, 'mysql.exe');
            const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', instalador,
                '-Cliente', cliente, '-TuberiaDePrueba', pipe];
            function instalar() {
                return spawnSync('powershell.exe', args, { windowsHide: true, encoding: 'utf8', timeout: 60000 });
            }
            const resultado = instalar();
            if (resultado.status !== 0) throw new Error('Falló la instalación aislada: ' + (resultado.stderr || resultado.error?.code || resultado.status));
            comprobarOrigen(await origen(conexion));
            await conexion.query('USE abc_monitor');
            const primero = await inventario(conexion);
            assert.equal(Object.keys(primero.tablas).length, 7);
            assert.equal(primero.objetos.length, 15);
            assert.ok(primero.tablas.monitoreo_servidor.cantidad > 0);
            assert.notEqual(instalar().status, 0, 'El instalador aceptó un esquema existente');
            assert.deepEqual(await inventario(conexion), primero);
            console.log('Instalación DEV limpia verificada: 7 tablas, 15 objetos, migración aplicada y segunda instalación rechazada.');
        });
        return;
    }
    assert.equal(process.env.DB_NAME, esquema, 'Base configurada diferente de abc_monitor');
    assert.ok(['localhost', '127.0.0.1', '::1'].includes(base.host), 'El destino debe ser la instancia local');
    const conexion = await mysql.createConnection(base);
    try {
        if (process.argv[2] === 'backup') {
            const columnasOrigen = await origen(conexion);
            if (columnasOrigen.length) comprobarOrigen(columnasOrigen);
            let esperado;
            const directorio = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'ABCMonitor-respaldo-'));
            console.log('Directorio privado de respaldo:', directorio);
            const archivo = path.join(directorio, 'abc_monitor.sql');
            const entorno = { ...process.env, MYSQL_PWD: base.password || '' };
            for (let intento = 0; intento < 5 && !esperado; intento++) {
                const anterior = await inventario(conexion);
                ejecutarBinario('mysqldump', ['--no-defaults', '--protocol=TCP', '--host=' + base.host, '--port=' + base.port,
                    '--user=' + base.user, '--single-transaction', '--skip-lock-tables', '--quick', '--no-tablespaces',
                    '--routines', '--events', '--triggers', '--set-gtid-purged=OFF', '--result-file=' + archivo, esquema],
                { env: entorno });
                const posterior = await inventario(conexion);
                if (JSON.stringify(anterior) === JSON.stringify(posterior)) esperado = anterior;
            }
            assert.ok(esperado, 'Hubo cambios concurrentes durante todos los intentos de copia');
            assert.ok(fs.statSync(archivo).size > 0);
            await restaurar(archivo, directorio, esperado);
            fs.writeFileSync(path.join(directorio, 'verificacion.json'),
                JSON.stringify({ respaldo: digest(fs.readFileSync(archivo)), esperado }, null, 2), { flag: 'wx' });
            console.log('Restauración aislada verificada; tablas:', Object.keys(esperado.tablas).length,
                'objetos:', esperado.objetos.length, 'bytes de respaldo:', fs.statSync(archivo).size);
            return;
        }
        assert.ok(['aplicar-migracion-autorizada', 'verificar-monitoreo-aislado'].includes(process.argv[2]));
        const directorio = path.resolve(process.argv[3]);
        assert.equal(path.dirname(directorio).toLowerCase(), path.resolve(process.env.LOCALAPPDATA).toLowerCase());
        assert.match(path.basename(directorio), /^ABCMonitor-respaldo-/);
        const evidencia = JSON.parse(fs.readFileSync(path.join(directorio, 'verificacion.json'), 'utf8'));
        assert.equal(digest(fs.readFileSync(path.join(directorio, 'abc_monitor.sql'))), evidencia.respaldo);
        const instrucciones = fs.readFileSync(rutaMigracion, 'utf8').split(';').map(x => x.trim()).filter(Boolean);
        assert.equal(instrucciones.length, 2);
        const permitidas = tablasMedicion.map(tabla => `ALTER TABLE ${tabla} ADD COLUMN origen ENUM('Recolector','Demostracion') NULL DEFAULT NULL`);
        assert.deepEqual(instrucciones.map(s => s.replace(/\s+/g, ' ')).sort(), permitidas.sort());
        if (process.argv[2] === 'verificar-monitoreo-aislado') {
            comprobarOrigen(await origen(conexion));
            await verificarMonitoreo(directorio, evidencia, instrucciones);
            return;
        }
        assert.deepEqual(await inventario(conexion), evidencia.esperado, 'La base cambió desde el respaldo verificado');
        assert.equal((await origen(conexion)).length, 0);
        for (const instruccion of instrucciones) await conexion.query(instruccion);
        comprobarOrigen(await origen(conexion));
        assert.deepEqual(await inventario(conexion, evidencia.esperado.tablas), evidencia.esperado,
            'Difieren los datos de las columnas originales');
        for (const tabla of tablasMedicion) {
            const [[fila]] = await conexion.query('SELECT COUNT(*) AS total FROM ' + identificador(tabla) + ' WHERE origen IS NOT NULL');
            assert.equal(Number(fila.total), 0, 'Alguna medición anterior obtuvo origen');
        }
        console.log('Migración verificada. Filas originales intactas por tabla:', JSON.stringify(
            Object.fromEntries(Object.entries(evidencia.esperado.tablas).map(([k, v]) => [k, v.cantidad]))
        ));
    } finally {
        await conexion.end();
    }
}

main().catch(error => {
    console.error(error.code || (error instanceof assert.AssertionError ? 'Validación operativa fallida' : error.message));
    process.exitCode = 1;
});

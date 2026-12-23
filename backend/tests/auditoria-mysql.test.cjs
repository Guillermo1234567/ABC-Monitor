const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { emitirSesion } = require('../dist/services/sesion.service');
const app = require('../dist/app').default;
const pool = require('../dist/config/database').default;

const secreto = 'abc-auditoria-lectura-en-memoria';
let conexion;
let http;
let url;
let sql;
let cuentas;

before(async () => {
    process.env.JWT_SECRET = secreto;
    conexion = await pool.getConnection();
    sql = conexion.execute.bind(conexion);
    await conexion.query('START TRANSACTION READ ONLY');
    const [roles] = await sql("SELECT rol, MIN(idUsuario) AS idUsuario FROM usuario WHERE estado = 'Activo' GROUP BY rol");
    cuentas = new Map(roles.map(fila => [fila.rol, fila.idUsuario]));
    assert.ok(cuentas.size, 'Se requiere una cuenta activa para las consultas');
    const soloLectura = (consulta, valores) => {
        if (!/^\s*SELECT\b/i.test(consulta)) throw new Error('Consulta de escritura bloqueada por la auditoría');
        return sql(consulta, valores);
    };
    pool.execute = pool.query = soloLectura;
    pool.getConnection = async () => { throw new Error('Conexión adicional bloqueada'); };
    http = await new Promise(ok => {
        const s = app.listen(0, '127.0.0.1', () => ok(s));
    });
    url = 'http://127.0.0.1:' + http.address().port;
});

after(async () => {
    if (http) await new Promise(ok => http.close(ok));
    if (conexion) {
        await conexion.rollback();
        conexion.release();
    }
    await pool.end();
});

async function leer(ruta, rol = [...cuentas.keys()][0], esperado = 200) {
    const token = emitirSesion(cuentas.get(rol), rol).token;
    const respuesta = await fetch(url + ruta, { headers: { Authorization: 'Bearer ' + token } });
    assert.equal(respuesta.status, esperado, ruta + ' (' + rol + ')');
    return respuesta.json();
}

test('SQL-01 integración HTTP de las 21 lecturas con los roles disponibles', async () => {
    const grupos = [
        ['servidor', 'idServidor', ['/servidores', '/monitoreo-servidores']],
        ['base_datos', 'idBaseDatos', ['/bases-datos', '/monitoreo-bd']],
        ['alerta', 'idAlerta', ['/alertas']],
        ['reporte', 'idReporte', ['/reportes']]
    ];
    const rutas = [
        ['/auth/perfil', 200], ['/alertas/resumen', 200],
        ['/historial', 200], ['/historial/resumen', 200], ['/reportes/resumen', 200],
        ['/dashboard/resumen', 200], ['/dashboard/rendimiento', 200]
    ];
    let detallesDisponibles = 0;
    for (const [tabla, campo, prefijos] of grupos) {
        const [[fila]] = await sql(`SELECT CAST(MIN(${campo}) AS CHAR) AS id FROM ${tabla}`);
        for (const prefijo of prefijos) {
            rutas.push([prefijo, 200], [prefijo + '/' + (fila.id || '1'), fila.id ? 200 : 404]);
            if (fila.id) detallesDisponibles++;
            if (prefijo.startsWith('/monitoreo')) rutas.push([prefijo + '/' + (fila.id || '1') + '/historial', fila.id ? 200 : 404]);
        }
    }
    assert.equal(rutas.length, 21);
    for (const rol of cuentas.keys()) {
        for (const [ruta, estado] of rutas) await leer('/api' + ruta, rol, estado);
    }
    assert.equal((await fetch(url)).status, 200);
    assert.equal((await fetch(url + '/api/health')).status, 200);
    console.log('Detalles con registros existentes:', detallesDisponibles, 'de 6');
    console.log('Roles con cuenta activa contrastados:', cuentas.size, 'de 2');
});

test('SQL-02 totales de historial, dashboard y alertas, periodos y paginación', async () => {
    const [[inventario]] = await sql(`SELECT (SELECT COUNT(*) FROM servidor) AS servidores,
        (SELECT COUNT(*) FROM base_datos) AS bases,
        (SELECT COUNT(*) FROM reporte) AS reportes,
        (SELECT COUNT(*) FROM alerta WHERE estado = 'Activa') AS alertas,
        (SELECT COUNT(*) FROM alerta WHERE estado = 'Activa' AND severidad = 'Alta') AS criticas,
        (SELECT COUNT(*) FROM monitoreo_servidor) + (SELECT COUNT(*) FROM monitoreo_bd) AS mediciones`);
    const dashboard = await leer('/api/dashboard/resumen');
    assert.equal(dashboard.servidores.total, Number(inventario.servidores));
    assert.equal(dashboard.basesDatos.total, Number(inventario.bases));
    assert.equal(dashboard.alertas.activas, Number(inventario.alertas));
    assert.equal(dashboard.alertas.criticas, Number(inventario.criticas));
    const historial = await leer('/api/historial/resumen');
    assert.equal(historial.total, Number(inventario.mediciones));
    const verificados = historial.disponibles + historial.noDisponibles;
    assert.equal(historial.disponibilidadPorcentual, verificados ? Math.round(historial.disponibles * 10000 / verificados) / 100 : null);
    const alertas = await leer('/api/alertas/resumen');
    assert.equal(alertas.activas, Number(inventario.alertas));
    const reportes = await leer('/api/reportes?limite=1');
    assert.equal(reportes.paginacion.total, Number(inventario.reportes));
    assert.ok(reportes.registros.length <= 1);
    if (reportes.registros.length) {
        const detalle = await leer('/api/reportes/' + reportes.registros[0].idReporte);
        assert.equal(detalle.totalMediciones, reportes.registros[0].totalMediciones);
        assert.equal(detalle.conclusion, reportes.registros[0].conclusion);
    }
    assert.equal((await leer('/api/dashboard/rendimiento?periodo=24')).serie.length, 12);
    assert.equal((await leer('/api/dashboard/rendimiento?periodo=7')).serie.length, 7);
});

test('SQL-03 revisión agregada de formatos bcrypt sin recuperar hashes', async () => {
    const [[fila]] = await sql(`SELECT COUNT(*) AS cuentas,
        COUNT(CASE WHEN estado = 'Activo' AND NOT (
            CHAR_LENGTH(contrasena) = 60 AND LEFT(contrasena, 4) IN ('$2a$', '$2b$', '$2y$')
        ) THEN 1 END) AS activasFueraDeFormato
        FROM usuario`);
    assert.ok(Number(fila.cuentas) > 0);
    assert.equal(Number(fila.activasFueraDeFormato), 0, 'Cuentas activas fuera de formato bcrypt aparente');
});

test('SQL-05 orígenes anulables y etiquetas de procedencia expuestas por la API', async () => {
    const [columnas] = await sql(
        `SELECT TABLE_NAME AS tabla, IS_NULLABLE AS anulable, COLUMN_DEFAULT AS predeterminado
         FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
           AND COLUMN_NAME = 'origen' AND TABLE_NAME IN ('monitoreo_bd', 'monitoreo_servidor')
         ORDER BY TABLE_NAME`
    );
    assert.deepEqual(columnas.map(({ tabla, anulable, predeterminado }) => [tabla, anulable, predeterminado]), [
        ['monitoreo_bd', 'YES', null], ['monitoreo_servidor', 'YES', null]
    ]);
    const historial = await leer('/api/historial?limite=10');
    assert.ok(historial.registros.length);
    for (const fila of historial.registros) {
        const servidor = fila.tipoRecurso === 'Servidor';
        const tabla = servidor ? 'monitoreo_servidor' : 'monitoreo_bd';
        const clave = servidor ? 'idMonitoreoServidor' : 'idMonitoreoBD';
        const id = fila.idHistorial.split(':').at(-1);
        const [[medicion]] = await sql(`SELECT origen FROM ${tabla} WHERE ${clave} = CAST(? AS SIGNED)`, [id]);
        assert.equal(fila.origenMedicion, medicion.origen);
    }
    assert.equal((await leer('/api/dashboard/resumen')).procedenciaVerificada, true);
    assert.equal((await leer('/api/dashboard/rendimiento?periodo=7')).procedenciaVerificada, true);
});

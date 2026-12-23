const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { setTimeout: esperar } = require('node:timers/promises');
const { parseEnv } = require('node:util');
const { test } = require('node:test');
const vm = require('node:vm');

const env = parseEnv(readFileSync(resolve(__dirname, '../.env.qa'), 'utf8'));
const api = 'http://127.0.0.1:3001/qa-api';
const frontend = 'http://127.0.0.1:5502';

function pedir(ruta, { metodo = 'GET', cookie, datos, origen = frontend } = {}) {
    return fetch(api + ruta, {
        method: metodo,
        headers: { Origin: origen, ...(cookie ? { Cookie: cookie } : {}),
            ...(datos ? { 'Content-Type': 'application/json' } : {}) },
        body: datos ? JSON.stringify(datos) : undefined,
        signal: AbortSignal.timeout(15000)
    });
}

async function leer(ruta, cookie) {
    const respuesta = await pedir(ruta, { cookie });
    assert.equal(respuesta.status, 200, ruta);
    return respuesta.json();
}

async function entrar(correo, contrasena, rol) {
    const respuesta = await pedir('/auth/login', { metodo: 'POST', datos: { correo, contrasena } });
    assert.equal(respuesta.status, 200, 'Autenticación QA');
    assert.equal(respuesta.headers.get('access-control-allow-origin'), frontend);
    assert.equal(respuesta.headers.get('access-control-allow-credentials'), 'true');
    const cookie = respuesta.headers.get('set-cookie');
    assert.match(cookie, /^abc_sesion_qa=/);
    assert.match(cookie, /Path=\/qa-api(?:;|$)/i);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    const datos = await respuesta.json();
    assert.equal(datos.usuario.rol, rol);
    assert.equal(datos.token, undefined);
    return cookie.split(';')[0];
}

test('frontend identificado y limitado a la API QA', async () => {
    for (const pagina of ['/', '/dashboard.html']) {
        const respuesta = await fetch(frontend + pagina);
        assert.equal(respuesta.status, 200);
        assert.match(respuesta.headers.get('content-security-policy'), /connect-src 'self' http:\/\/127\.0\.0\.1:3001/);
        assert.match(await respuesta.text(), /Ambiente de pruebas/);
    }
    for (const archivo of ['auth', 'login', 'dashboard', 'servidores', 'bases-datos', 'alertas',
        'historial', 'reportes', 'monitoreo-bd', 'monitoreo-servidores']) {
        const respuesta = await fetch(frontend + '/js/' + archivo + '.js');
        assert.equal(respuesta.status, 200);
        const codigo = await respuesta.text();
        assert.match(codigo, /127\.0\.0\.1:3001\/qa-api/);
        assert.doesNotMatch(codigo, /:3000\b/);
    }
    assert.equal((await fetch('http://127.0.0.1:3001/api/health')).status, 404);
});

test('CORS con credenciales y rechazo entre ambientes', async () => {
    async function preflight(url, Origin) {
        return fetch(url, {
            method: 'OPTIONS',
            headers: { Origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }
        });
    }
    const qa = await preflight(api + '/auth/login', frontend);
    assert.equal(qa.status, 204);
    assert.equal(qa.headers.get('access-control-allow-origin'), frontend);
    assert.equal(qa.headers.get('access-control-allow-credentials'), 'true');
    assert.equal((await preflight(api + '/auth/login', 'http://127.0.0.1:5501')).headers.get('access-control-allow-origin'), null);
    assert.equal((await pedir('/auth/login', { metodo: 'POST', origen: 'http://127.0.0.1:5501', datos: {} })).status, 403);
});

test('ambos roles, módulos, verificación real y revocación en QA', async () => {
    const admin = await entrar('admin@qa.abc.test', env.QA_ADMIN_PASSWORD, 'Administrador');
    const operador = await entrar('operador@qa.abc.test', env.QA_OPERADOR_PASSWORD, 'Operador');
    const servidores = await leer('/servidores', admin);
    const bases = await leer('/bases-datos', admin);
    const servidor = servidores.find(fila => fila.nombreServidor === 'SRV-DOCKER-QA');
    const base = bases.find(fila => fila.nombreBD === 'abc_monitor_qa');
    assert.ok(servidor && base);
    const alerta = (await leer('/alertas?limite=1', admin)).registros[0];
    const reporte = (await leer('/reportes?limite=1', admin)).registros[0];
    assert.ok(alerta && reporte);
    for (const rol of [admin, operador]) {
        for (const ruta of ['/auth/perfil', '/servidores', '/servidores/' + servidor.idServidor,
            '/bases-datos', '/bases-datos/' + base.idBaseDatos, '/monitoreo-servidores',
            '/monitoreo-servidores/' + servidor.idServidor, '/monitoreo-servidores/' + servidor.idServidor + '/historial',
            '/monitoreo-bd', '/monitoreo-bd/' + base.idBaseDatos, '/monitoreo-bd/' + base.idBaseDatos + '/historial',
            '/alertas', '/alertas/resumen', '/alertas/' + alerta.idAlerta, '/historial', '/historial/resumen',
            '/reportes', '/reportes/resumen', '/reportes/' + reporte.idReporte, '/dashboard/resumen', '/dashboard/rendimiento']) {
            await leer(ruta, rol);
        }
    }
    for (const [ruta, tipo, id] of [
        ['/monitoreo-servidores/' + servidor.idServidor + '/verificar', 'Servidor', servidor.idServidor],
        ['/monitoreo-bd/' + base.idBaseDatos + '/verificar', 'Base de datos', base.idBaseDatos]
    ]) {
        assert.equal((await pedir(ruta, { metodo: 'POST', cookie: operador })).status, 403);
        let respuesta;
        for (let i = 0; i < 6; i++) {
            respuesta = await pedir(ruta, { metodo: 'POST', cookie: admin });
            if (respuesta.status !== 409) break;
            await esperar(500);
        }
        assert.ok(respuesta.ok, ruta + ' ' + respuesta.status);
        const verificacion = await respuesta.json();
        assert.equal(verificacion.medicion.disponibilidad, 'Disponible');
        const consulta = new URLSearchParams({ tipoRecurso: tipo, idRecurso: id });
        const historial = await leer('/historial?' + consulta, admin);
        assert.equal(historial.registros[0]?.origenMedicion, 'Recolector');
    }
    assert.equal((await pedir('/auth/logout', { metodo: 'POST', cookie: admin })).status, 204);
    assert.equal((await pedir('/auth/perfil', { cookie: admin })).status, 401);
    assert.equal((await pedir('/auth/logout', { metodo: 'POST', cookie: operador })).status, 204);
});

test('MySQL publicado contiene solo el esquema de aplicación QA', async () => {
    const mysql = require('../backend/node_modules/mysql2/promise');
    const conexion = await mysql.createConnection({
        host: '127.0.0.1', port: 3307, database: 'abc_monitor_qa',
        user: 'abc_qa', password: env.QA_MYSQL_PASSWORD, connectTimeout: 5000
    });
    try {
        const [[identidad]] = await conexion.query('SELECT DATABASE() AS esquema');
        assert.equal(identidad.esquema, 'abc_monitor_qa');
        const [esquemas] = await conexion.query('SHOW DATABASES');
        assert.ok(!esquemas.some(f => Object.values(f).includes('abc_monitor')));
        for (const tabla of ['monitoreo_servidor', 'monitoreo_bd']) {
            const [origenes] = await conexion.query(`SELECT origen, COUNT(*) AS cantidad FROM ${tabla} GROUP BY origen`);
            for (const origen of ['Demostracion', 'Recolector']) {
                assert.ok(origenes.some(fila => fila.origen === origen && Number(fila.cantidad) > 0), origen);
            }
        }
    } finally {
        await conexion.end();
    }
});

test('dashboard: promedios de ambas ventanas coinciden con las muestras reales en MySQL', async () => {
    const cookie = await entrar('operador@qa.abc.test', env.QA_OPERADOR_PASSWORD, 'Operador');
    const mysql = require('../backend/node_modules/mysql2/promise');
    const conexion = await mysql.createConnection({
        host: '127.0.0.1', port: 3307, database: 'abc_monitor_qa',
        user: 'abc_qa', password: env.QA_MYSQL_PASSWORD
    });
    try {
        for (const [periodo, cantidad, segundos] of [['24', 12, 7200], ['7', 7, 86400]]) {
            const datos = await leer('/dashboard/rendimiento?periodo=' + periodo, cookie);
            assert.equal(datos.procedenciaVerificada, true);
            assert.equal(datos.serie.length, cantidad);
            assert.ok(datos.serie.some(punto => punto.cpu !== null && punto.ram !== null), periodo);
            for (const [indice, punto] of datos.serie.entries()) {
                const inicio = Date.parse(punto.fecha) / 1000;
                if (indice) assert.equal(inicio - Date.parse(datos.serie[indice - 1].fecha) / 1000, segundos);
                const [[esperado]] = await conexion.execute(
                    `SELECT ROUND(AVG(m.cpu), 2) AS cpu, ROUND(AVG(m.memoriaRAM), 2) AS ram,
                            ROUND(AVG(m.almacenamiento), 2) AS almacenamiento
                     FROM monitoreo_servidor m JOIN servidor s ON s.idServidor = m.idServidor
                     WHERE s.nombreServidor = 'SRV-DOCKER-QA' AND m.origen = 'Recolector'
                       AND m.disponibilidad = 'Disponible' AND UNIX_TIMESTAMP(m.fechaRegistro) >= ?
                       AND UNIX_TIMESTAMP(m.fechaRegistro) < ?`, [inicio, inicio + segundos]
                );
                for (const campo of ['cpu', 'ram', 'almacenamiento']) {
                    assert.equal(punto[campo], esperado[campo] == null ? null : Number(esperado[campo]), campo + ' ' + periodo);
                }
            }
        }
    } finally {
        await conexion.end();
        await pedir('/auth/logout', { metodo: 'POST', cookie });
    }
});

test('inventario: detalle usa la disponibilidad del monitoreo y conserva los tres estados', async () => {
    const cookie = await entrar('operador@qa.abc.test', env.QA_OPERADOR_PASSWORD, 'Operador');
    try {
        const monitor = await leer('/monitoreo-bd', cookie);
        const configurada = monitor.find(bd => bd.nombreBD === 'abc_monitor_qa');
        const sinConfigurar = monitor.find(bd => !bd.configurado);
        assert.equal(configurada?.disponibilidad, 'Disponible');
        assert.equal(sinConfigurar?.disponibilidad, 'Sin verificar');
        const respuesta = await fetch(frontend + '/js/bases-datos.js');
        assert.ok(respuesta.ok);
        const codigo = await respuesta.text();
        const inicio = codigo.indexOf('async function verBD(id)');
        const fin = codigo.indexOf('async function cambiarEstado(id)', inicio);
        assert.ok(inicio >= 0 && fin > inicio);
        const detalle = {};
        const contexto = {
            obtenerBaseDatos: async id => leer('/bases-datos/' + id, cookie),
            solicitar: async ruta => leer(ruta, cookie),
            datosServidor: dato => ({ nombre: dato.nombreServidor, direccionIP: dato.direccionIP }),
            fechaParaMostrar: () => '—', escaparHTML: String, $: () => detalle,
            modalDetalle: { show() {} }, mostrarNotificacion: mensaje => assert.fail(mensaje)
        };
        vm.runInNewContext(codigo.slice(inicio, fin), contexto);
        for (const bd of [configurada, sinConfigurar]) {
            await contexto.verBD(bd.idBaseDatos);
            assert.match(detalle.innerHTML, new RegExp('Disponibilidad</small>\\s*<span>' + bd.disponibilidad + '</span>'));
        }
        contexto.solicitar = async () => ({ disponibilidad: 'No disponible' });
        await contexto.verBD(configurada.idBaseDatos);
        assert.match(detalle.innerHTML, /Disponibilidad<\/small>\s*<span>No disponible<\/span>/);
    } finally {
        await pedir('/auth/logout', { metodo: 'POST', cookie });
    }
});

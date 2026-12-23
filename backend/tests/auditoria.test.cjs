const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');
const { before, after, test } = require('node:test');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { emitirSesion } = require('../dist/services/sesion.service');
const dobleSQL = {};
let cuentaVigente = true;
let rolVigente;
const app = require('../dist/app').default;
const pool = require('../dist/config/database').default;
const servidor = require('../dist/services/monitoreo-servidor.service');
const bd = require('../dist/services/monitoreo-bd.service');
const alertas = require('../dist/services/alerta.service');
const evaluador = require('../dist/services/evaluador-alertas.service');
const { calcularDisponibilidad } = require('../dist/services/historial.service');
const { calcularDetalle } = require('../dist/services/reporte.service');
const { validarNuevoReporte } = require('../dist/controllers/reporte.controller');

const secreto = 'abc-auditoria-solo-en-memoria';
const frontend = resolve(__dirname, '../../frontend/js');
const lecturas = [
    '/auth/perfil', '/servidores', '/servidores/1', '/bases-datos', '/bases-datos/1',
    '/monitoreo-servidores', '/monitoreo-servidores/1', '/monitoreo-servidores/1/historial',
    '/monitoreo-bd', '/monitoreo-bd/1', '/monitoreo-bd/1/historial',
    '/alertas', '/alertas/resumen', '/alertas/1', '/historial', '/historial/resumen',
    '/reportes', '/reportes/resumen', '/reportes/1', '/dashboard/resumen', '/dashboard/rendimiento'
];
const escrituras = [
    ['POST', '/servidores'], ['PUT', '/servidores/1'], ['PATCH', '/servidores/1/estado'],
    ['POST', '/bases-datos'], ['PUT', '/bases-datos/1'], ['PATCH', '/bases-datos/1/estado'],
    ['POST', '/monitoreo-servidores/1/verificar'], ['POST', '/monitoreo-bd/1/verificar'],
    ['PATCH', '/alertas/1/atender'], ['POST', '/reportes']
];

let http;
let url;
function jwtPrueba(rol, expiresIn = 60) {
    const previo = process.env.JWT_EXPIRES_IN;
    process.env.JWT_EXPIRES_IN = String(expiresIn) + 's';
    try {
        return emitirSesion(rol === 'Operador' ? 2 : 1, rol).token;
    } finally {
        process.env.JWT_EXPIRES_IN = previo;
    }
}

function pedir(ruta, { token, metodo = 'GET', datos } = {}) {
    return fetch(url + '/api' + ruta, {
        method: metodo,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: datos === undefined ? undefined : JSON.stringify(datos)
    });
}

before(async () => {
    process.env.JWT_SECRET = secreto;
    process.env.JWT_EXPIRES_IN = '8h';
    for (const metodo of ['execute', 'query', 'getConnection']) {
        pool[metodo] = async () => { throw new Error('Acceso real a MySQL bloqueado en esta suite'); };
    }
    dobleSQL.execute = pool.execute;
    pool.execute = async (sql, valores) => {
        if (sql.includes('nombre, correo, rol, estado FROM usuario WHERE idUsuario')) {
            const idUsuario = valores[0];
            return [[{ idUsuario, rol: rolVigente || (idUsuario === 2 ? 'Operador' : 'Administrador'),
                estado: cuentaVigente ? 'Activo' : 'Inactivo' }]];
        }
        return dobleSQL.execute(sql, valores);
    };
    http = await new Promise(ok => {
        const s = app.listen(0, '127.0.0.1', () => ok(s));
    });
    url = 'http://127.0.0.1:' + http.address().port;
});

after(async () => {
    await new Promise(ok => http.close(ok));
    await pool.end();
});

test('AUT-01 autenticación con bcrypt, estados de cuenta y campos obligatorios', async t => {
    const clave = 'clave-de-una-cuenta-ficticia';
    const contrasena = await bcrypt.hash(clave, 4);
    const correo = "o'neil@example.test";
    let activo = true;
    const consultas = [];
    t.mock.method(dobleSQL, 'execute', async (sql, valores) => {
        consultas.push([sql, valores]);
        return [[{ idUsuario: 1, nombre: 'Persona de prueba', correo, contrasena,
            estado: activo ? 'Activo' : 'Inactivo', rol: 'Administrador' }]];
    });
    const login = (datos) => pedir('/auth/login', { metodo: 'POST', datos });
    assert.equal((await login({})).status, 400);
    assert.equal(consultas.length, 0);
    assert.equal((await login({ correo, contrasena: 'incorrecta' })).status, 401);
    const respuesta = await login({ correo: ' ' + correo.toUpperCase(), contrasena: clave });
    assert.equal(respuesta.status, 200);
    const datos = await respuesta.json();
    assert.equal(datos.usuario.contrasena, undefined);
    assert.equal(datos.token, undefined);
    const cookie = respuesta.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    const token = cookie.split(';')[0].split('=')[1];
    assert.equal(jwt.verify(token, secreto).rol, 'Administrador');
    assert.equal((await pedir('/auth/perfil', { token })).status, 200);
    activo = false;
    assert.equal((await login({ correo, contrasena: clave })).status, 401);
    for (const [sql, valores] of consultas) {
        assert.match(sql, /WHERE correo = \?/);
        assert.equal(sql.includes(correo), false);
        assert.deepEqual(valores, [correo]);
    }
});

test('AUT-02 protección de todas las rutas y expiración JWT', async () => {
    for (const ruta of lecturas) assert.equal((await pedir(ruta)).status, 401, ruta);
    for (const [metodo, ruta] of escrituras) assert.equal((await pedir(ruta, { metodo })).status, 401, ruta);
    for (const token of ['token-no-valido', jwtPrueba('Operador', -10)]) {
        assert.equal((await pedir('/auth/perfil', { token })).status, 401);
    }
});

test('AUT-03 operador no puede ejecutar las diez operaciones administrativas', async () => {
    for (const [metodo, ruta] of escrituras) {
        assert.equal((await pedir(ruta, { metodo, token: jwtPrueba('Operador') })).status, 403, ruta);
    }
});

test('SEG-01 el sexto intento de una cuenta recibe 429 antes de consultar MySQL', async t => {
    let consultas = 0;
    t.mock.method(dobleSQL, 'execute', async () => { consultas++; return [[]]; });
    const datos = { correo: 'limite@example.test', contrasena: 'credencial-aislada' };
    for (let i = 0; i < 5; i++) {
        assert.equal((await pedir('/auth/login', { metodo: 'POST', datos })).status, 401);
    }
    const respuesta = await pedir('/auth/login', { metodo: 'POST', datos });
    assert.equal(respuesta.status, 429);
    assert.ok(Number(respuesta.headers.get('retry-after')) > 0);
    assert.equal(consultas, 5);
});

test('SEG-01 el límite por IP se aplica también con correos distintos', async t => {
    t.mock.method(dobleSQL, 'execute', async () => [[]]);
    const estados = [];
    for (let i = 0; i < 22; i++) {
        const respuesta = await pedir('/auth/login', { metodo: 'POST',
            datos: { correo: `limite-ip-${i}@example.test`, contrasena: 'credencial-aislada' } });
        estados.push(respuesta.status);
    }
    const primero = estados.indexOf(429);
    assert.ok(primero >= 0 && primero <= 20);
    assert.ok(estados.slice(0, primero).every(estado => estado === 401));
    assert.ok(estados.slice(primero).every(estado => estado === 429));
});

test('SEG-02 logout revoca la cookie y una cuenta desactivada pierde acceso', async () => {
    const token = jwtPrueba('Operador');
    const cookie = 'abc_sesion=' + token;
    const enviar = (ruta, opciones) => fetch(url + '/api/auth/' + ruta, opciones);
    assert.equal((await enviar('perfil', { headers: { Cookie: cookie } })).status, 200);
    const rechazado = await enviar('logout', { method: 'POST', headers: { Cookie: cookie, Origin: 'http://otro.example' } });
    assert.equal(rechazado.status, 403);
    const logout = await enviar('logout', { method: 'POST', headers: { Cookie: cookie, Origin: 'http://127.0.0.1:8080' } });
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get('set-cookie'), /abc_sesion=;/);
    assert.equal((await pedir('/auth/perfil', { token })).status, 401);

    const segunda = jwtPrueba('Administrador');
    cuentaVigente = false;
    try {
        assert.equal((await pedir('/auth/perfil', { token: segunda })).status, 401);
    } finally {
        cuentaVigente = true;
    }
    assert.equal((await pedir('/auth/perfil', { token: segunda })).status, 401);
    const tercera = jwtPrueba('Administrador');
    rolVigente = 'Operador';
    try {
        assert.equal((await pedir('/auth/perfil', { token: tercera })).status, 401);
    } finally {
        rolVigente = undefined;
    }
});

test('SEG-04 rol no autorizado rechazado en todas las lecturas protegidas', async () => {
    const token = jwtPrueba('Otro');
    for (const ruta of lecturas) assert.equal((await pedir(ruta, { token })).status, 403, ruta);
});

test('FUN-01 una pérdida temporal de red conserva el estado local de sesión', async () => {
    const datos = new Map([['abc_sesion_activa', '1'], ['abc_usuario', '{}']]);
    const contexto = {
        sessionStorage: { getItem: k => datos.get(k), removeItem: k => datos.delete(k) },
        window: { location: { hostname: 'localhost', replace: () => assert.fail('Redirección inesperada') },
            addEventListener() {}, alert() {} },
        document: { addEventListener() {} },
        fetch: async () => { throw new Error('Red temporalmente indisponible'); }
    };
    vm.runInNewContext(readFileSync(resolve(frontend, 'auth.js'), 'utf8'), contexto);
    await new Promise(ok => setImmediate(ok));
    await contexto.window.cerrarSesion();
    assert.equal(datos.size, 2);
});

test('AUT-04 cierre de sesión del frontend en entorno DOM simulado', async () => {
    const datos = new Map([['abc_sesion_activa', '1'], ['abc_usuario', '{}']]);
    let destino;
    const contexto = {
        sessionStorage: { getItem: k => datos.get(k), removeItem: k => datos.delete(k) },
        window: { location: { hostname: '127.0.0.1', replace: ruta => { destino = ruta; } }, addEventListener() {} },
        document: { addEventListener() {} },
        fetch: async () => ({ ok: false, status: 401 })
    };
    vm.runInNewContext(readFileSync(resolve(frontend, 'auth.js'), 'utf8'), contexto);
    await new Promise(ok => setImmediate(ok));
    assert.equal(datos.size, 0);
    assert.equal(destino, 'index.html');
});

test('VAL-01 validación de cuerpos, identificadores, filtros y periodos', async () => {
    const token = jwtPrueba('Administrador');
    for (const [metodo, ruta] of escrituras) {
        const destino = ruta.endsWith('/verificar') ? ruta.replace('/1/', '/0/') : ruta;
        assert.equal((await pedir(destino, { metodo, token, datos: {} })).status, 400, destino);
    }
    for (const ruta of ['/servidores/0', '/bases-datos/0', '/alertas/0', '/historial?limite=0',
        '/reportes?limite=101', '/dashboard/rendimiento?periodo=0']) {
        assert.equal((await pedir(ruta, { token })).status, 400, ruta);
    }
});

test('VAL-02 traducción de duplicados de servidor y BD en creación y edición', async t => {
    const token = jwtPrueba('Administrador');
    const datosServidor = { nombreServidor: 'Servidor aislado', direccionIP: '192.0.2.1', tipoServidor: 'Web',
        sistemaOperativo: 'Linux', versionSO: '1', entorno: 'Pruebas' };
    const datosBD = { idServidor: 1, nombreBD: 'aislada', motorBD: 'MySQL', version: '8', fechaInstalacion: '2020-01-01' };
    t.mock.method(dobleSQL, 'execute', async (sql) => {
        if (/\b(?:INSERT|UPDATE)\b/.test(sql)) throw Object.assign(new Error('Duplicado simulado'), { code: 'ER_DUP_ENTRY' });
        return [[{ idServidor: 1, idBaseDatos: 1, estado: 'Activo' }]];
    });
    for (const [ruta, datos] of [['/servidores', datosServidor], ['/bases-datos', datosBD]]) {
        assert.equal((await pedir(ruta, { metodo: 'POST', token, datos })).status, 409, ruta);
        assert.equal((await pedir(ruta + '/1', { metodo: 'PUT', token, datos })).status, 409, ruta);
    }
});

test('CRUD-01 operaciones autorizadas de inventario y atención con persistencia simulada', async t => {
    const token = jwtPrueba('Administrador');
    const datosServidor = { nombreServidor: "O'Neil", direccionIP: '192.0.2.1', tipoServidor: 'Web',
        sistemaOperativo: 'Linux', versionSO: '1', entorno: 'Pruebas' };
    const datosBD = { idServidor: 1, nombreBD: 'aislada', motorBD: 'MySQL', version: '8', fechaInstalacion: '2020-01-01' };
    const mutaciones = [];
    let atendida = false;
    t.mock.method(dobleSQL, 'execute', async (sql, valores) => {
        if (/^\s*(?:INSERT|UPDATE)\b/.test(sql)) {
            mutaciones.push([sql, valores]);
            if (sql.includes('UPDATE alerta')) {
                if (atendida) return [{ affectedRows: 0 }];
                atendida = true;
            }
            return [{ insertId: 1, affectedRows: 1 }];
        }
        if (sql.includes('FROM alerta')) return [[{ idAlerta: 1, estado: atendida ? 'Atendida' : 'Activa' }]];
        return [[{ idServidor: 1, idBaseDatos: 1, idUsuario: 1, estado: 'Activo' }]];
    });
    for (const [ruta, datos] of [['/servidores', datosServidor], ['/bases-datos', datosBD]]) {
        assert.equal((await pedir(ruta, { metodo: 'POST', token, datos })).status, 201);
        assert.equal((await pedir(ruta + '/1', { metodo: 'PUT', token, datos })).status, 200);
        assert.equal((await pedir(ruta + '/1/estado', { metodo: 'PATCH', token, datos: { estado: 'Inactivo' } })).status, 200);
    }
    assert.equal((await pedir('/alertas/1/atender', { metodo: 'PATCH', token, datos: { observacion: 'Revisión aislada' } })).status, 200);
    assert.equal((await pedir('/alertas/1/atender', { metodo: 'PATCH', token, datos: { observacion: 'Segunda revisión' } })).status, 409);
    assert.equal(mutaciones.length, 8);
    assert.equal(mutaciones[0][0].includes(datosServidor.nombreServidor), false);
    assert.ok(mutaciones[0][1].includes(datosServidor.nombreServidor));
    assert.deepEqual(mutaciones[6][1], [1, 'Revisión aislada', 1]);
});

test('REP-02 creación de reporte vacío con autor del JWT y transacción simulada', async t => {
    let valores;
    let commits = 0;
    t.mock.method(pool, 'getConnection', async () => ({
        query: async sql => sql.includes('LAST_INSERT_ID') ? [[{ id: '1' }]] : [[]],
        beginTransaction: async () => {}, commit: async () => { commits++; }, rollback: async () => {}, release() {},
        async execute(sql, parametros) {
            if (sql.includes('INSERT INTO reporte')) {
                valores = parametros;
                return [{ affectedRows: 1 }];
            }
            if (sql.includes('FROM reporte r')) return [[{ idReporte: '1', disponibilidadPromedio: null }]];
            return [[]];
        }
    }));
    const datos = { titulo: 'Aislado', tipoReporte: 'Diario', tipoRecurso: 'Todos',
        fechaInicio: '1900-01-01', fechaFin: '1900-01-01', idUsuario: 99 };
    const respuesta = await pedir('/reportes', { metodo: 'POST', token: jwtPrueba('Administrador'), datos });
    assert.equal(respuesta.status, 201);
    assert.equal(commits, 1);
    assert.deepEqual(valores.slice(5, 9), [0, 0, 0, null]);
    assert.equal(valores.at(-1), 1);
});

test('INT-01 pérdida de conexión: respuesta 503 y mensaje HTTP genérico', async t => {
    t.mock.method(console, 'error', () => {});
    const fallo = async () => { throw Object.assign(new Error('Detalle interno simulado'), { code: 'ECONNREFUSED' }); };
    t.mock.method(dobleSQL, 'execute', fallo);
    t.mock.method(pool, 'query', fallo);
    assert.equal((await pedir('/health')).status, 503);
    for (const ruta of ['/historial', '/reportes', '/dashboard/resumen', '/servidores']) {
        const respuesta = await pedir(ruta, { token: jwtPrueba('Operador') });
        assert.equal(respuesta.status, 500);
        assert.doesNotMatch(await respuesta.text(), /ECONNREFUSED|Detalle interno/);
    }
});

test('MON-01 ambos planificadores inician, ejecutan su ciclo y se detienen', async t => {
    for (const [archivo, servicio, id, verificar, iniciar, detener] of [
        ['monitor-automatico', servidor, 'obtenerIdServidorLocal', 'verificarServidor', 'iniciarMonitoreoAutomatico', 'detenerMonitoreoAutomatico'],
        ['monitor-bd-automatico', bd, 'obtenerIdBaseDatosLocal', 'verificarBaseDatos', 'iniciarMonitoreoBDAutomatico', 'detenerMonitoreoBDAutomatico']
    ]) {
        const cola = new Map();
        const reloj = t.mock.method(global, 'setTimeout', (fn) => {
            const handle = {};
            cola.set(handle, fn);
            return handle;
        });
        const limpiar = t.mock.method(global, 'clearTimeout', handle => cola.delete(handle));
        const configurado = t.mock.method(servicio, id, () => 5);
        const ids = [];
        const verificacion = t.mock.method(servicio, verificar, async valor => ids.push(valor));
        const planificador = require('../dist/services/' + archivo + '.service');
        try {
            planificador[iniciar]();
            planificador[iniciar]();
            assert.equal(cola.size, 1);
            const [[handle, ciclo]] = cola;
            cola.delete(handle);
            await ciclo();
            assert.deepEqual(ids, [5]);
            assert.equal(cola.size, 1);
        } finally {
            planificador[detener]();
            assert.equal(cola.size, 0);
            for (const mock of [reloj, limpiar, configurado, verificacion]) mock.mock.restore();
        }
    }
});

test('ALE-01 umbrales, severidad máxima, nulos y escalamiento', () => {
    const datos = { disponibilidad: 'Disponible', cpu: 90, memoriaRAM: null, almacenamiento: null };
    const previo = [process.env.ALERT_CPU_MEDIA, process.env.ALERT_CPU_ALTA];
    process.env.ALERT_CPU_MEDIA = '75';
    process.env.ALERT_CPU_ALTA = '90';
    try {
        assert.deepEqual(evaluador.evaluarIndicadoresServidor(datos).map(x => x.severidad), ['Alta']);
        assert.deepEqual(evaluador.evaluarIndicadoresServidor({ ...datos, disponibilidad: 'Sin verificar' }), []);
        assert.equal(evaluador.resolverAccionAlerta('Media', 'Alta'), 'Actualizar');
        assert.equal(evaluador.resolverAccionAlerta('Alta', 'Media'), 'Conservar');
        assert.equal(evaluador.evaluarIndicadoresBaseDatos({ disponibilidad: 'Disponible', conexionesActivas: null }).length, 0);
    } finally {
        for (const [i, k] of ['ALERT_CPU_MEDIA', 'ALERT_CPU_ALTA'].entries()) {
            if (previo[i] === undefined) delete process.env[k];
            else process.env[k] = previo[i];
        }
    }
});

test('MON-02 las verificaciones guardan la medición antes de disparar alertas', async t => {
    const token = jwtPrueba('Administrador');
    const variables = { MONITOR_LOCAL_SERVER_ID: '1', MONITOR_LOCAL_DB_ID: '2', DB_NAME: 'fixture',
        ALERT_CPU_MEDIA: '75', ALERT_CPU_ALTA: '90', ALERT_DB_RESPONSE_MS_MEDIA: '200', ALERT_DB_RESPONSE_MS_ALTA: '500' };
    const anteriores = Object.fromEntries(Object.keys(variables).map(k => [k, process.env[k]]));
    Object.assign(process.env, variables);
    const llamadas = [];
    const local = require('../dist/services/metricas-local.service');
    const mysql = require('../dist/services/metricas-mysql.service');
    t.mock.method(local, 'obtenerMetricasLocales', async () => ({ cpu: 99, memoriaRAM: null,
        almacenamiento: null, espacioTotalGB: null, espacioLibreGB: null, tiempoActividadSegundos: 20,
        disponibilidad: 'Disponible', estadoServicios: null }));
    t.mock.method(mysql, 'obtenerMetricasMySQL', async () => ({ tiempoRespuesta: 600, tamanioMB: null,
        conexionesActivas: null, conexionesMaximas: null, estadoConexion: 'Conectado', disponibilidad: 'Disponible' }));
    t.mock.method(alertas, 'registrarAlertasServidor', async (medicion, id, incidencias) => {
        assert.deepEqual([medicion, id, incidencias[0].severidad], [11, 1, 'Alta']);
        llamadas.push('alerta servidor');
    });
    t.mock.method(alertas, 'registrarAlertasBaseDatos', async (medicion, id, incidencias) => {
        assert.deepEqual([medicion, id, incidencias[0].severidad], [12, 2, 'Alta']);
        llamadas.push('alerta BD');
    });
    t.mock.method(dobleSQL, 'execute', async sql => {
        if (sql.includes('INSERT INTO monitoreo_servidor')) {
            assert.match(sql, /'Recolector'/);
            llamadas.push('medición servidor');
            return [{ insertId: 11 }];
        }
        if (sql.includes('INSERT INTO monitoreo_bd')) {
            assert.match(sql, /'Recolector'/);
            llamadas.push('medición BD');
            return [{ insertId: 12 }];
        }
        if (sql.includes('FROM base_datos')) return [[{ idServidor: 1, estadoBD: 'Activo',
            estadoServidor: 'Activo', nombreBD: 'fixture', motorBD: 'MySQL' }]];
        if (sql.includes('information_schema.COLUMNS')) return [[{ total: 2 }]];
        return [[{ idServidor: 1, estado: 'Activo', disponibilidad: 'Disponible', estadoServicios: null }]];
    });
    try {
        for (const ruta of ['/monitoreo-servidores/1/verificar', '/monitoreo-bd/2/verificar']) {
            const respuesta = await pedir(ruta, { metodo: 'POST', token });
            assert.ok(respuesta.ok, ruta + ': ' + respuesta.status);
        }
        assert.deepEqual(llamadas, ['medición servidor', 'alerta servidor', 'medición BD', 'alerta BD']);
    } finally {
        for (const [k, v] of Object.entries(anteriores)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    }
});

test('ALE-02 deduplicación con dos llamadas y bloqueo simulado', async t => {
    let retenido = false;
    const espera = [];
    let activa;
    let escrituras = 0;
    t.mock.method(pool, 'getConnection', async () => ({
        beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
        async execute(sql, valores) {
            if (sql.includes('GET_LOCK')) {
                if (retenido) await new Promise(ok => espera.push(ok));
                retenido = true;
                return [[{ adquirido: 1 }]];
            }
            if (sql.includes('RELEASE_LOCK')) {
                const siguiente = espera.shift();
                if (siguiente) siguiente();
                else retenido = false;
                return [[{ liberado: 1 }]];
            }
            if (sql.includes('SELECT a.idAlerta')) return [activa ? [activa] : []];
            if (sql.includes('INSERT INTO alerta')) {
                escrituras++;
                activa = { idAlerta: 1, severidad: valores[4] };
            } else if (sql.includes('UPDATE alerta')) {
                activa.severidad = valores[3];
            } else assert.fail('SQL inesperado');
            return [{ affectedRows: 1 }];
        }
    }));
    const incidencia = { tipoAlerta: 'CPU elevada', descripcion: 'Muestra aislada' };
    await Promise.all([
        alertas.registrarAlertasServidor(1, 1, [{ ...incidencia, severidad: 'Media' }]),
        alertas.registrarAlertasServidor(2, 1, [{ ...incidencia, severidad: 'Alta' }])
    ]);
    assert.equal(escrituras, 1);
    assert.equal(activa.severidad, 'Alta');
});

test('FUN-02 una sesión MySQL se descarta si falla liberar el bloqueo', async t => {
    let destruidas = 0;
    t.mock.method(pool, 'getConnection', async () => ({
        beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {},
        release: () => assert.fail('La conexión con bloqueo incierto volvió al pool'),
        destroy: () => { destruidas++; },
        execute: async sql => {
            if (sql.includes('GET_LOCK')) return [[{ adquirido: 1 }]];
            if (sql.includes('RELEASE_LOCK')) throw new Error('Conexión interrumpida');
            return [[]];
        }
    }));
    await alertas.registrarAlertasServidor(1, 1, [{ tipoAlerta: 'CPU', descripcion: 'Aislada', severidad: 'Alta' }]);
    assert.equal(destruidas, 1);
});

test('SEG-05 la cuenta de demostración está inactiva en instalaciones nuevas', () => {
    const semilla = readFileSync(resolve(__dirname, '../../database/abc_monitor.sql'), 'utf8');
    assert.match(semilla, /INSERT INTO usuario\(nombre,correo,contrasena,rol,estado\).*CUENTA_DE_PRUEBA_SIN_HASH_VALIDO','Administrador','Inactivo'/);
});

test('SEG-03 referencias estáticas jsDelivr con SRI y CORS anónimo', () => {
    const directorio = resolve(frontend, '..');
    const referencias = readdirSync(directorio).filter(n => n.endsWith('.html'))
        .flatMap(n => readFileSync(resolve(directorio, n), 'utf8').match(/<(?:script|link)\b[^>]*https:\/\/cdn\.jsdelivr\.net[^>]*>/g) || []);
    assert.ok(referencias.length > 0);
    for (const referencia of referencias) {
        assert.match(referencia, /integrity="sha384-[a-zA-Z0-9+/]{64}"/);
        assert.match(referencia, /crossorigin="anonymous"/);
    }
});

test('REP-01 rango de reporte, métricas nulas y disponibilidad', async () => {
    const datos = { titulo: 'Aislado', tipoReporte: 'Semanal', tipoRecurso: 'Todos',
        fechaInicio: '2024-02-26', fechaFin: '2024-03-03' };
    assert.deepEqual(validarNuevoReporte(datos), datos);
    assert.throws(() => validarNuevoReporte({ ...datos, fechaFin: '2024-03-04' }));
    const consultas = [];
    const detalle = await calcularDetalle(datos, { execute: async (sql, valores) => {
        consultas.push([sql, valores]);
        return [[]];
    } });
    assert.match(consultas[0][0], /fechaRegistro < DATE_ADD/);
    assert.deepEqual(consultas[0][1], [datos.fechaInicio, datos.fechaFin, datos.fechaInicio, datos.fechaFin]);
    assert.equal(detalle.indicadores.totalMediciones, 0);
    assert.equal(detalle.indicadores.disponibilidadPromedio, null);
    assert.equal(detalle.promedios.cpu, null);
    assert.equal(calcularDisponibilidad(2, 1), 66.67);
});

test('XSS-01 escape de texto dinámico en los ocho módulos con plantillas', () => {
    const archivos = readdirSync(frontend).filter(n => !['auth.js', 'login.js'].includes(n));
    assert.equal(archivos.length, 8);
    for (const archivo of archivos) {
        const codigo = readFileSync(resolve(frontend, archivo), 'utf8');
        const funcion = codigo.match(/^function escaparHTML\([^\n]*\) \{[\s\S]*?^\}/m);
        assert.ok(funcion, archivo);
        const salida = vm.runInNewContext(funcion[0] + '\nescaparHTML(muestra)', { muestra: '<texto> & "cita" \'dato\'' });
        assert.doesNotMatch(salida, /[<>"']/);
        assert.match(salida, /&lt;texto&gt; &amp;/);
    }
});

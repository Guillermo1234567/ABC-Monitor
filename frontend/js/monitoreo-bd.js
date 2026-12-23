const API_URL = `http://${window.location.hostname}:3000/api`;
const token = sessionStorage.getItem('abc_sesion_activa');
const INTERVALO = 30;
const UMBRAL_ADVERTENCIA = 200;
const UMBRAL_CRITICO = 500;
const $ = id => document.getElementById(id);

let monitoreo = [];
let segundosRestantes = INTERVALO;
let solicitudEnCurso = false;
let usuario = null;

try {
    usuario = JSON.parse(sessionStorage.getItem('abc_usuario'));
} catch {
    usuario = null;
}

const esAdministrador = usuario?.rol === 'Administrador';

class ErrorAPI extends Error {
    constructor(mensaje, estado) {
        super(mensaje);
        this.estado = estado;
    }
}

function escaparHTML(valor) {
    const caracteres = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    };
    return String(valor ?? '').replace(
        /[&<>"']/g,
        caracter => caracteres[caracter]
    );
}

function numeroONull(valor) {
    if (valor == null || valor === '') return null;
    const numero = Number(valor);
    return Number.isFinite(numero) ? numero : null;
}

function normalizarMetrica(metrica) {
    return {
        ...metrica,
        idBaseDatos: Number(metrica.idBaseDatos),
        idServidor: Number(metrica.idServidor),
        idMonitoreoBD: numeroONull(metrica.idMonitoreoBD),
        tiempoRespuesta: numeroONull(metrica.tiempoRespuesta),
        tamanioMB: numeroONull(metrica.tamanioMB),
        conexionesActivas: numeroONull(metrica.conexionesActivas),
        conexionesMaximas: numeroONull(metrica.conexionesMaximas),
        configurado: metrica.configurado === true
    };
}

function formatearHora(fecha) {
    if (!fecha) return '—';
    const valor = new Date(fecha);
    if (Number.isNaN(valor.getTime())) return '—';
    return valor.toLocaleTimeString('es-PE', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}

function formatearTamanio(mb) {
    if (mb == null) return '—';
    return mb >= 1024
        ? `${(mb / 1024).toFixed(2)} GB`
        : `${mb.toFixed(2)} MB`;
}

function claseLatencia(valor) {
    if (valor == null) return 'text-secondary';
    if (valor >= UMBRAL_CRITICO) return 'latencia-critica';
    if (valor >= UMBRAL_ADVERTENCIA) return 'latencia-advertencia';
    return 'latencia-normal';
}

function descripcionLatencia(valor) {
    if (valor == null) return 'Sin datos';
    if (valor >= UMBRAL_CRITICO) return 'Respuesta crítica';
    if (valor >= UMBRAL_ADVERTENCIA) return 'Respuesta elevada';
    return 'Rendimiento normal';
}

function mensajePorEstado(estado, mensaje) {
    if (mensaje) return mensaje;
    if (estado === 400) return 'La configuración de monitoreo no es válida.';
    if (estado === 403) return 'No tienes permisos para verificar bases de datos.';
    if (estado === 404) return 'La base de datos solicitada no fue encontrada.';
    if (estado === 409) return 'La verificación no puede ejecutarse en este momento.';
    return 'No se pudo completar la operación.';
}

async function solicitar(ruta, opciones = {}) {
    const headers = {

        ...opciones.headers
    };
    if (opciones.body) headers['Content-Type'] = 'application/json';
    let respuesta;

    try {
        respuesta = await fetch(`${API_URL}${ruta}`, {
            credentials: 'include',
            ...opciones,
            headers,
            cache: 'no-store'
        });
    } catch {
        throw new ErrorAPI('No se pudo conectar con el backend de monitoreo.', 0);
    }

    let datos = null;
    try {
        datos = await respuesta.json();
    } catch {
        datos = null;
    }

    if (respuesta.status === 401) {
        window.setTimeout(() => window.finalizarSesion(), 500);
        throw new ErrorAPI('La sesión expiró.', 401);
    }

    if (!respuesta.ok) {
        throw new ErrorAPI(
            mensajePorEstado(respuesta.status, datos?.mensaje),
            respuesta.status
        );
    }

    return datos;
}

function estadoVisible(bd) {
    if (bd.estadoAdministrativoBD === 'Inactivo') return 'Inactiva';
    if (bd.estadoAdministrativoServidor === 'Inactivo') {
        return 'Servidor inactivo';
    }
    return bd.disponibilidad || 'Sin verificar';
}

function claseEstado(bd) {
    const estado = estadoVisible(bd);
    if (estado === 'Disponible') return 'estado-disponible';
    if (estado === 'No disponible') return 'estado-no-disponible';
    return 'estado-inactivo';
}

function tieneAdvertencia(bd) {
    return estadoVisible(bd) === 'Disponible'
        && bd.tiempoRespuesta != null
        && bd.tiempoRespuesta >= UMBRAL_ADVERTENCIA;
}

function actualizarIndicadores() {
    const configuradas = monitoreo.filter(bd =>
        bd.configurado
        && bd.estadoAdministrativoBD === 'Activo'
        && bd.estadoAdministrativoServidor === 'Activo'
    ).length;
    const disponibles = monitoreo.filter(
        bd => estadoVisible(bd) === 'Disponible'
    );
    const noDisponibles = monitoreo.filter(
        bd => estadoVisible(bd) === 'No disponible'
    ).length;
    const latencias = disponibles
        .map(bd => bd.tiempoRespuesta)
        .filter(valor => valor != null && Number.isFinite(valor));
    const promedio = latencias.length > 0
        ? latencias.reduce((total, valor) => total + valor, 0)
            / latencias.length
        : null;

    $('totalMonitoreadas').textContent =
        String(configuradas).padStart(2, '0');
    $('totalDisponibles').textContent =
        String(disponibles.length).padStart(2, '0');
    $('totalNoDisponibles').textContent =
        String(noDisponibles).padStart(2, '0');
    $('respuestaPromedio').textContent = promedio == null
        ? '—'
        : `${promedio.toFixed(2)} ms`;
    $('estadoMonitoreoBD').textContent = monitoreo.some(bd => bd.configurado)
        ? 'Monitoreo automático de MySQL configurado'
        : 'Monitoreo pendiente de configuración';
}

function cargarSelectores() {
    const selector = $('selectorBD');
    const seleccionado = selector.value;
    selector.replaceChildren();

    monitoreo.forEach(bd => {
        selector.add(new Option(
            `${bd.nombreBD} — ${estadoVisible(bd)}`,
            bd.idBaseDatos
        ));
    });

    if (monitoreo.some(bd => String(bd.idBaseDatos) === seleccionado)) {
        selector.value = seleccionado;
    }
    selector.disabled = monitoreo.length === 0;

    const filtro = $('filtroMotor');
    const motorSeleccionado = filtro.value;
    const motores = [...new Set(monitoreo.map(bd => bd.motorBD))]
        .filter(Boolean)
        .sort();
    filtro.replaceChildren(new Option('Todos los motores', ''));
    motores.forEach(motor => filtro.add(new Option(motor, motor)));
    filtro.value = motores.includes(motorSeleccionado)
        ? motorSeleccionado
        : '';
    actualizarBotonVerificacion();
}

function tarjetaMetrica(clase, icono, valor, titulo, descripcion) {
    return `
        <div class="tarjeta-metrica-bd ${clase}">
            <i class="bi ${icono}"></i>
            <div>
                <div class="valor-metrica-bd">${escaparHTML(valor)}</div>
                <h4>${escaparHTML(titulo)}</h4>
                <p>${escaparHTML(descripcion)}</p>
            </div>
        </div>
    `;
}

function renderizarDetalle() {
    const id = Number($('selectorBD').value);
    const bd = monitoreo.find(registro => registro.idBaseDatos === id);

    if (!bd) {
        $('detalleRendimiento').innerHTML = `
            <div class="monitoreo-vacio">
                <i class="bi bi-database"></i>
                No hay bases de datos registradas para monitorear.
            </div>
        `;
        $('detalleConexion').innerHTML = `
            <div class="monitoreo-vacio">No hay información de conexión.</div>
        `;
        return;
    }

    const estado = estadoVisible(bd);
    const conexiones = bd.conexionesActivas == null
        ? '—'
        : String(bd.conexionesActivas);
    const limite = bd.conexionesMaximas == null
        ? 'Límite sin datos'
        : `Límite de instancia: ${bd.conexionesMaximas}`;

    $('detalleRendimiento').innerHTML = `
        <div class="servidor-seleccionado">
            <div class="servidor-icono"><i class="bi bi-database"></i></div>
            <div class="servidor-informacion">
                <h3>${escaparHTML(bd.nombreBD)}</h3>
                <p>
                    ${escaparHTML(bd.motorBD)} ${escaparHTML(bd.version)} ·
                    ${escaparHTML(bd.nombreServidor)}
                </p>
            </div>
            <span class="estado ${claseEstado(bd)}">
                ${escaparHTML(estado)}
            </span>
        </div>
        <div class="metricas-bd">
            ${tarjetaMetrica(
                'metrica-respuesta',
                'bi-speedometer2',
                bd.tiempoRespuesta == null
                    ? '—'
                    : `${bd.tiempoRespuesta.toFixed(2)} ms`,
                'Tiempo de respuesta',
                descripcionLatencia(bd.tiempoRespuesta)
            )}
            ${tarjetaMetrica(
                'metrica-tamanio',
                'bi-device-hdd',
                formatearTamanio(bd.tamanioMB),
                'Tamaño estimado',
                'Datos e índices según information_schema'
            )}
            ${tarjetaMetrica(
                'metrica-conexiones',
                'bi-diagram-3',
                conexiones,
                'Conexiones abiertas',
                limite
            )}
        </div>
        <div class="datos-adicionales">
            <div class="dato-monitoreo">
                <i class="bi bi-hdd-network"></i>
                <div>
                    <small>Servidor asociado</small>
                    <span>${escaparHTML(bd.nombreServidor)}</span>
                </div>
            </div>
            <div class="dato-monitoreo">
                <i class="bi bi-globe"></i>
                <div>
                    <small>Dirección IP</small>
                    <span>${escaparHTML(bd.direccionIP)}</span>
                </div>
            </div>
            <div class="dato-monitoreo">
                <i class="bi bi-database-check"></i>
                <div>
                    <small>Alcance de conexiones</small>
                    <span>Instancia MySQL completa</span>
                </div>
            </div>
            <div class="dato-monitoreo">
                <i class="bi bi-arrow-repeat"></i>
                <div>
                    <small>Última verificación</small>
                    <span>${formatearHora(bd.fechaRegistro)}</span>
                </div>
            </div>
        </div>
    `;

    renderizarConexion(bd);
}

function renderizarConexion(bd) {
    const conectado = bd.estadoConexion === 'Conectado';
    const desconectado = bd.estadoConexion === 'Desconectado';
    const detalles = [
        ['Motor', bd.motorBD],
        ['Versión', bd.version],
        ['Edición', bd.edicion || 'No especificada'],
        ['Servidor', bd.nombreServidor],
        ['Dirección IP', bd.direccionIP],
        ['Última verificación', formatearHora(bd.fechaRegistro)]
    ];
    const explicacion = conectado
        ? 'Conexión verificada con SELECT 1. Threads_connected representa todas las conexiones abiertas de la instancia MySQL.'
        : bd.configurado
            ? 'No existe una medición de conexión disponible en este momento.'
            : 'Esta base de datos no tiene un mecanismo de recolección configurado.';

    $('detalleConexion').innerHTML = `
        <div class="conexion-principal">
            <div class="conexion-icono ${conectado
                ? 'conexion-correcta'
                : desconectado ? 'conexion-fallida' : ''}">
                <i class="bi ${conectado
                    ? 'bi-check-circle'
                    : desconectado ? 'bi-x-circle' : 'bi-question-circle'}"></i>
            </div>
            <div>
                <h3>${escaparHTML(bd.estadoConexion)}</h3>
                <p>${escaparHTML(estadoVisible(bd))}</p>
            </div>
        </div>
        ${detalles.map(([etiqueta, valor]) => `
            <div class="conexion-dato">
                <small>${escaparHTML(etiqueta)}</small>
                <span>${escaparHTML(valor)}</span>
            </div>
        `).join('')}
        <div class="resumen-conexion">
            <i class="bi bi-info-circle me-2"></i>
            ${escaparHTML(explicacion)}
        </div>
    `;
}

function renderizarTabla() {
    const busqueda = $('buscarBD').value.trim().toLowerCase();
    const motor = $('filtroMotor').value;
    const disponibilidad = $('filtroDisponibilidad').value;
    const filtrados = monitoreo.filter(bd => {
        const texto = [bd.nombreBD, bd.motorBD, bd.nombreServidor]
            .join(' ')
            .toLowerCase();
        const coincideEstado = !disponibilidad
            || (disponibilidad === 'Advertencia'
                ? tieneAdvertencia(bd)
                : estadoVisible(bd) === disponibilidad);
        return texto.includes(busqueda)
            && (!motor || bd.motorBD === motor)
            && coincideEstado;
    });
    const tabla = $('tablaMonitoreo');

    if (filtrados.length === 0) {
        tabla.innerHTML = `
            <tr>
                <td colspan="8" class="tabla-vacia">
                    <i class="bi bi-database"></i>
                    No se encontraron bases de datos.
                </td>
            </tr>
        `;
    } else {
        tabla.innerHTML = filtrados.map(bd => `
            <tr>
                <td>
                    <div class="servidor-celda">
                        <div class="servidor-icono"><i class="bi bi-database"></i></div>
                        <div>
                            <p class="servidor-nombre">
                                ${escaparHTML(bd.nombreBD)}
                            </p>
                            <span class="servidor-tipo">
                                ${escaparHTML(bd.motorBD)}
                            </span>
                        </div>
                    </div>
                </td>
                <td>
                    ${escaparHTML(bd.nombreServidor)}
                    <span class="sistema-version">
                        ${escaparHTML(bd.direccionIP)}
                    </span>
                </td>
                <td>
                    <span class="latencia-tabla ${claseLatencia(bd.tiempoRespuesta)}">
                        ${bd.tiempoRespuesta == null
                            ? '—'
                            : `<span class="latencia-punto"></span>${bd.tiempoRespuesta.toFixed(2)} ms`}
                    </span>
                </td>
                <td>${formatearTamanio(bd.tamanioMB)}</td>
                <td>${bd.conexionesActivas ?? '—'}</td>
                <td>
                    <span class="estado ${claseEstado(bd)}">
                        ${escaparHTML(estadoVisible(bd))}
                    </span>
                </td>
                <td>${formatearHora(bd.fechaRegistro)}</td>
                <td>
                    <button class="boton-accion"
                            data-bd="${bd.idBaseDatos}"
                            title="Ver rendimiento"
                            aria-label="Ver rendimiento">
                        <i class="bi bi-eye"></i>
                    </button>
                </td>
            </tr>
        `).join('');
    }

    $('cantidadRegistros').textContent =
        `Mostrando ${filtrados.length} de ${monitoreo.length} bases de datos`;
}

function renderizarTodo() {
    actualizarIndicadores();
    cargarSelectores();
    renderizarDetalle();
    renderizarTabla();
}

async function cargarMonitoreo() {
    if (solicitudEnCurso) return false;
    solicitudEnCurso = true;
    segundosRestantes = INTERVALO;
    $('cuentaRegresiva').textContent = segundosRestantes;

    try {
        const datos = await solicitar('/monitoreo-bd');
        monitoreo = Array.isArray(datos)
            ? datos.map(normalizarMetrica)
            : [];
        $('ultimaActualizacion').textContent = formatearHora(new Date());
        renderizarTodo();
        return true;
    } catch (error) {
        if (error.estado !== 401) {
            $('estadoMonitoreoBD').textContent = error.message;
        }
        return false;
    } finally {
        solicitudEnCurso = false;
        actualizarBotonVerificacion();
    }
}

function actualizarBotonVerificacion() {
    const boton = $('actualizarMonitoreo');
    const id = Number($('selectorBD').value);
    const bd = monitoreo.find(registro => registro.idBaseDatos === id);
    boton.hidden = !esAdministrador;
    boton.disabled = solicitudEnCurso
        || !bd?.configurado
        || bd.estadoAdministrativoBD !== 'Activo'
        || bd.estadoAdministrativoServidor !== 'Activo';
}

async function verificarAhora() {
    if (solicitudEnCurso || !esAdministrador) return;
    const id = Number($('selectorBD').value);
    const bd = monitoreo.find(registro => registro.idBaseDatos === id);

    if (!bd?.configurado) {
        window.alert('La base de datos no tiene recolección configurada.');
        return;
    }

    solicitudEnCurso = true;
    actualizarBotonVerificacion();
    const boton = $('actualizarMonitoreo');
    const contenido = boton.innerHTML;
    boton.innerHTML = `
        <span class="spinner-border spinner-border-sm me-2"></span>
        Verificando...
    `;

    try {
        const resultado = await solicitar(
            `/monitoreo-bd/${id}/verificar`,
            { method: 'POST' }
        );
        window.alert(resultado?.mensaje || 'Verificación completada.');
    } catch (error) {
        if (error.estado !== 401) window.alert(error.message);
    } finally {
        solicitudEnCurso = false;
        boton.innerHTML = contenido;
        await cargarMonitoreo();
    }
}

$('actualizarMonitoreo').addEventListener('click', verificarAhora);
$('selectorBD').addEventListener('change', () => {
    renderizarDetalle();
    actualizarBotonVerificacion();
});
$('buscarBD').addEventListener('input', renderizarTabla);
$('filtroMotor').addEventListener('change', renderizarTabla);
$('filtroDisponibilidad').addEventListener('change', renderizarTabla);
$('tablaMonitoreo').addEventListener('click', event => {
    const boton = event.target.closest('button[data-bd]');
    if (!boton) return;
    $('selectorBD').value = boton.dataset.bd;
    renderizarDetalle();
    actualizarBotonVerificacion();
    $('detalleRendimiento').scrollIntoView({
        behavior: 'smooth',
        block: 'center'
    });
});

function cerrarMenu() {
    $('sidebar').classList.remove('abierto');
    $('sidebarOverlay').classList.remove('visible');
    $('botonMenu').setAttribute('aria-expanded', 'false');
}

$('botonMenu').addEventListener('click', () => {
    const abierto = $('sidebar').classList.toggle('abierto');
    $('sidebarOverlay').classList.toggle('visible', abierto);
    $('botonMenu').setAttribute('aria-expanded', String(abierto));
});
$('sidebarOverlay').addEventListener('click', cerrarMenu);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') cerrarMenu();
});

cargarMonitoreo();
setInterval(() => {
    segundosRestantes = Math.max(0, segundosRestantes - 1);
    $('cuentaRegresiva').textContent = segundosRestantes;
    if (segundosRestantes === 0 && !solicitudEnCurso) {
        cargarMonitoreo();
    }
}, 1000);
